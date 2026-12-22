use std::collections::HashMap;
use std::convert::Infallible;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::OnceLock;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::{Path as AxPath, Query, State as AxState};
use axum::http::{header, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use futures_util::stream::{self, Stream, StreamExt};
use include_dir::{include_dir, Dir};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[cfg(desktop)]
use tauri::utils::config::BackgroundThrottlingPolicy;
#[cfg(desktop)]
use tauri::WebviewUrl;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewWindowBuilder, WindowEvent};
use tokio::sync::broadcast;
use tokio_stream::wrappers::BroadcastStream;

static CAPTURE: Dir = include_dir!("$CARGO_MANIFEST_DIR/../capture");
static OVERLAY: Dir = include_dir!("$CARGO_MANIFEST_DIR/../overlay");
const SHIM: &str = include_str!("shim.js");
/// Reads TikTok chat from the page's live data, logged in or not.
const TIKTOK_LIVE: &str = include_str!("tiktok-live.js");
/// Finds what a YouTube channel is streaming and opens that stream's chat.
const YOUTUBE_CHANNEL: &str = include_str!("youtube-channel.js");
const SCHEMA_JS: &str = include_str!("../../ui/schema.js");
const RELAY_HTML: &str = include_str!("relay.html");
/// Built-in address of the online overlay page, published to Netlify from app/overlay by
/// netlify.toml. Users can host their own and set it under OBS help > Overlay web address.
const ONLINE_OVERLAY: &str = "https://realline.netlify.app/";
const FIRST_PORT: u16 = 8789;
/// Windows: browser settings for every RealLine window, so chat pages and the online link
/// keep full speed while hidden or minimized (Edge otherwise slows hidden pages' timers to
/// once a minute after a few minutes). Must match "additionalBrowserArgs" in tauri.conf.json:
/// windows sharing a data folder need the same settings.
#[cfg(windows)]
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,IntensiveWakeUpThrottling,CalculateNativeWinOcclusion --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";

// ---------- state ----------

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Source {
    id: String,
    platform: String,
    label: String,
    url: String,
    #[serde(default = "default_true")]
    visible: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceStatus {
    messages: u64,
    last_message_at: u64,
    capturing: Option<bool>,
    current_url: String,
    last_error: Option<String>,
    /// What the chat site shows instead of chat, as its capture script reports it
    /// (for example TikTok asking to log in, or the live having ended).
    notice: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    #[serde(default)]
    sources: Vec<Source>,
    #[serde(default)]
    overlay: Value,
    #[serde(default)]
    capture: Value,
    /// Private code that ties the online overlay link to this app.
    #[serde(default)]
    session: String,
    /// Where the online overlay page is hosted, if not the built-in address.
    #[serde(default)]
    online_base: String,
    /// Settings from a newer RealLine that this version doesn't know, kept so saving here
    /// doesn't erase them.
    #[serde(flatten)]
    extra: serde_json::Map<String, Value>,
}

struct Shared {
    saved: Mutex<Saved>,
    status: Mutex<HashMap<String, SourceStatus>>,
    tx: broadcast::Sender<String>,
    port: Mutex<u16>,
    config_path: PathBuf,
    next_msg_id: AtomicU64,
    /// Overlay pages connected right now, not counting the editor's preview (i.e. OBS).
    obs_clients: AtomicUsize,
    /// Online overlay pages connected through the relay window.
    remote_clients: AtomicUsize,
    app: OnceLock<AppHandle>,
    /// Phones: secret that the app's chat pages send with each call to /bridge.
    #[cfg(mobile)]
    bridge_token: String,
}

impl Shared {
    fn obs_changed(&self) {
        if let Some(app) = self.app.get() {
            let _ = app.emit_to("main", "obs", self.overlay_clients());
        }
    }

    fn overlay_clients(&self) -> usize {
        self.obs_clients.load(Ordering::Relaxed) + self.remote_clients.load(Ordering::Relaxed)
    }

    /// The online overlay link, or None while no web address is set.
    fn online_url(&self) -> Option<String> {
        let saved = self.saved.lock().unwrap();
        let base = if saved.online_base.is_empty() { ONLINE_OVERLAY } else { saved.online_base.as_str() };
        (!base.is_empty()).then(|| format!("{base}?session={}", saved.session))
    }

    fn links(&self) -> Value {
        let port = *self.port.lock().unwrap();
        let local = format!("http://127.0.0.1:{port}/overlay");
        let online = self.online_url();
        json!({
            "overlayUrl": online.clone().unwrap_or_else(|| local.clone()),
            "onlineUrl": online,
            "localUrl": local,
            "onlineBase": self.saved.lock().unwrap().online_base,
            "builtInBase": ONLINE_OVERLAY,
        })
    }

    fn persist(&self) {
        let saved = self.saved.lock().unwrap();
        if let Ok(text) = serde_json::to_string_pretty(&*saved) {
            if let Some(dir) = self.config_path.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            let tmp = self.config_path.with_extension("json.tmp");
            if std::fs::write(&tmp, text).is_ok() {
                let _ = std::fs::rename(&tmp, &self.config_path);
            }
        }
    }

    fn broadcast(&self, kind: &str, data: Value) {
        let line = json!({ "kind": kind, "data": data }).to_string();
        let _ = self.tx.send(line);
    }
}

type St<'a> = tauri::State<'a, Arc<Shared>>;

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn require_main(window: &tauri::Window) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("not allowed from this window".into())
    }
}

fn require_source(window: &tauri::Window, source: &str) -> Result<(), String> {
    if window.label() == format!("src-{source}") {
        Ok(())
    } else {
        Err("source mismatch".into())
    }
}

// ---------- capture script injection ----------

fn pattern_host_matches(pattern: &str, host: &str) -> bool {
    let Some(rest) = pattern.split("://").nth(1) else { return false };
    let phost = rest.split('/').next().unwrap_or("");
    if phost == "*" {
        return true;
    }
    if let Some(base) = phost.strip_prefix("*.") {
        return host == base || host.ends_with(&format!(".{base}"));
    }
    phost == host
}

fn capture_entries() -> Vec<Value> {
    CAPTURE
        .get_file("manifest-lite.json")
        .and_then(|f| f.contents_utf8())
        .and_then(|t| serde_json::from_str(t).ok())
        .unwrap_or_default()
}

/// Builds the document-start script for a source window: the extension shim plus
/// every capture script whose match patterns target the source's site.
fn build_init_script(source_id: &str, url: &str) -> Result<String, String> {
    let parsed = Url::parse(url).map_err(|_| "That isn't a valid link. Copy it again from your browser's address bar.".to_string())?;
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let mut parts = Vec::new();
    for entry in capture_entries() {
        let patterns: Vec<String> = serde_json::from_value(entry["matches"].clone()).unwrap_or_default();
        if !patterns.iter().any(|p| pattern_host_matches(p, &host)) {
            continue;
        }
        let files: Vec<String> = serde_json::from_value(entry["js"].clone()).unwrap_or_default();
        let mut body = String::new();
        for f in &files {
            let text = CAPTURE
                .get_file(f)
                .and_then(|x| x.contents_utf8())
                .ok_or_else(|| format!("capture script missing: {f}"))?;
            body.push_str(text);
            body.push_str("\n;\n");
        }
        parts.push(format!(
            "{{matches:{},exclude:{},runAt:{},files:{},run:function(){{\n{}\n}}}}",
            entry["matches"], entry["exclude"], entry["runAt"], entry["js"], body
        ));
    }
    if parts.is_empty() {
        return Err(format!("RealLine can't read chat from {host} yet. Check the link, or use the site's chat pop-out link."));
    }
    let id_json = serde_json::to_string(source_id).unwrap();
    let mut script = SHIM
        .replacen("__SOURCE_ID__", &id_json, 1)
        .replacen("__ENTRIES__", &format!("[\n{}\n]", parts.join(",\n")), 1);
    if let Some(channel) = youtube_channel(&parsed) {
        let find = YOUTUBE_CHANNEL.replacen("__SOURCE_ID__", &id_json, 1).replacen("__CHANNEL__", &channel.to_string(), 1);
        script = format!("{find}\n;\n{script}");
    }
    if host == "tiktok.com" || host.ends_with(".tiktok.com") {
        script.push_str("\n;\n");
        script.push_str(TIKTOK_LIVE);
    }
    Ok(script)
}

/// The channel in a YouTube link, for youtube-channel.js: {"path": "/@name"}, or {"search": name}
/// for a search link (how the app saves a channel typed by name). None for any other link.
fn youtube_channel(url: &Url) -> Option<Value> {
    if !matches!(url.host_str()?, "youtube.com" | "www.youtube.com" | "m.youtube.com") {
        return None;
    }
    if url.path() == "/results" {
        let name = url.query_pairs().find(|(k, _)| k == "search_query")?.1.trim().to_string();
        return (!name.is_empty()).then(|| json!({ "search": name }));
    }
    let mut parts = url.path_segments()?;
    let first = parts.next()?;
    if first.len() > 1 && first.starts_with('@') {
        return Some(json!({ "path": format!("/{first}") }));
    }
    let name = parts.next().filter(|n| !n.is_empty())?;
    matches!(first, "channel" | "c" | "user").then(|| json!({ "path": format!("/{first}/{name}") }))
}

/// The page a source's window opens. A YouTube channel starts on an empty YouTube page,
/// where youtube-channel.js finds the stream's chat; everything else opens its own link.
fn page_url(link: &str) -> Result<Url, String> {
    let url: Url = link.parse().map_err(|e| format!("Invalid URL: {e}"))?;
    if url.scheme() != "https" {
        return Err("Chat URLs must start with https://".into());
    }
    if youtube_channel(&url).is_some() {
        return Ok(Url::parse("https://www.youtube.com/robots.txt").unwrap());
    }
    Ok(url)
}

/// Phones: the chat page runs in a web view behind the app's screen (android/CapturePlugin.kt,
/// ios/Sources/CapturePlugin.swift).
#[cfg(mobile)]
fn open_source_window(_app: &AppHandle, src: &Source) -> Result<(), String> {
    let url = page_url(&src.url)?;
    let script = format!("{}\n;\n{}", native::BRIDGE, build_init_script(&src.id, &src.url)?);
    native::call(
        "open",
        json!({
            "id": src.id,
            "url": url.as_str(),
            "script": script,
            "title": format!("{} – {}", src.label, src.platform),
            "visible": src.visible,
        }),
    );
    Ok(())
}

/// Phones: talks to the app's own native plugin (Kotlin on Android: android/CapturePlugin.kt;
/// Swift on iPhone: ios/Sources/CapturePlugin.swift), which holds the chat pages and the
/// online-link relay. Calls go in order through one worker thread, since waiting for the
/// plugin on the app's main thread would block it.
#[cfg(mobile)]
mod native {
    use serde_json::Value;
    use std::sync::{mpsc, OnceLock};

    pub const BRIDGE: &str = include_str!("mobile-bridge.js");
    static NATIVE: OnceLock<mpsc::Sender<(&'static str, Value)>> = OnceLock::new();
    static HANDLE: OnceLock<tauri::plugin::PluginHandle<tauri::Wry>> = OnceLock::new();

    // Defined in ios/Sources/CapturePlugin.swift, which build.rs compiles into the app.
    #[cfg(target_os = "ios")]
    tauri::ios_plugin_binding!(init_plugin_realline_capture);

    pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
        tauri::plugin::Builder::new("realline-capture")
            .setup(|_app, api| {
                #[cfg(target_os = "android")]
                let handle = api.register_android_plugin("app.realline.desktop", "CapturePlugin")?;
                #[cfg(target_os = "ios")]
                let handle = api.register_ios_plugin(init_plugin_realline_capture)?;
                let _ = HANDLE.set(handle);
                let (tx, rx) = mpsc::channel::<(&'static str, Value)>();
                std::thread::spawn(move || {
                    for (cmd, payload) in rx {
                        if let Some(handle) = HANDLE.get() {
                            if let Err(e) = handle.run_mobile_plugin::<Value>(cmd, payload) {
                                eprintln!("native {cmd}: {e}");
                            }
                        }
                    }
                });
                let _ = NATIVE.set(tx);
                Ok(())
            })
            .build()
    }

    pub fn call(cmd: &'static str, payload: Value) {
        if let Some(tx) = NATIVE.get() {
            let _ = tx.send((cmd, payload));
        }
    }

    /// Calls the plugin and waits for its answer. Not on the app's main thread.
    pub fn ask(cmd: &'static str, payload: Value) -> Result<Value, String> {
        HANDLE.get().ok_or("not ready")?.run_mobile_plugin::<Value>(cmd, payload).map_err(|e| e.to_string())
    }
}

/// Android: RealLine keeps running in the background (a foreground service with a
/// notification) while it has sources to read. iPhone: RealLine asks for the few extra
/// seconds iOS allows after switching away; it can't keep reading chat after that.
fn update_background(shared: &Shared) {
    #[cfg(mobile)]
    native::call("background", json!({ "count": shared.saved.lock().unwrap().sources.len() }));
    #[cfg(not(mobile))]
    let _ = shared;
}

/// Whether the phone's battery saving leaves RealLine alone in the background. Always true
/// on computers and iPhones, where there is nothing to allow.
#[tauri::command]
async fn background_status(window: tauri::Window) -> Result<Value, String> {
    require_main(&window)?;
    #[cfg(mobile)]
    return native::ask("backgroundStatus", json!({}));
    #[cfg(not(mobile))]
    Ok(json!({ "allowed": true }))
}

/// RealLine's own web pages (downloads, help, source code, credits). The About box and the
/// update notice link to these; nothing else opens.
const OWN_PAGES: &[&str] = &["https://github.com/JereD1/RealLine", "https://realline.netlify.app", "https://socialstream.ninja"];

/// Opens one of RealLine's own web pages in the person's browser.
#[tauri::command]
fn open_link(window: tauri::Window, url: String) -> Result<(), String> {
    require_main(&window)?;
    let own = OWN_PAGES.iter().any(|base| {
        url.strip_prefix(base).is_some_and(|rest| rest.is_empty() || rest.starts_with('/') || rest.starts_with('?'))
    });
    if !own || url.contains(char::is_whitespace) {
        return Err("RealLine only opens its own web pages.".into());
    }
    #[cfg(mobile)]
    native::call("openLink", json!({ "url": url }));
    #[cfg(windows)]
    let opened = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", &url]).spawn();
    #[cfg(target_os = "macos")]
    let opened = std::process::Command::new("open").arg(&url).spawn();
    #[cfg(all(desktop, not(windows), not(target_os = "macos")))]
    let opened = std::process::Command::new("xdg-open").arg(&url).spawn();
    #[cfg(desktop)]
    opened.map_err(|e| format!("Couldn't open your browser: {e}"))?;
    Ok(())
}

/// Android: opens the system prompt that lets RealLine run without battery limits.
#[tauri::command]
fn allow_background(window: tauri::Window) -> Result<(), String> {
    require_main(&window)?;
    #[cfg(mobile)]
    native::call("allowBackground", json!({}));
    Ok(())
}

/// How a platform is written for people, e.g. in a chat window's title.
#[cfg(desktop)]
fn platform_name(id: &str) -> String {
    match id {
        "youtube" => "YouTube".into(),
        "tiktok" => "TikTok".into(),
        "x" => "X".into(),
        "instagram" | "instagramlive" => "Instagram".into(),
        "other" => "Live".into(),
        _ => {
            let mut c = id.chars();
            c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default()
        }
    }
}

#[cfg(desktop)]
fn open_source_window(app: &AppHandle, src: &Source) -> Result<(), String> {
    let label = format!("src-{}", src.id);
    if app.get_webview_window(&label).is_some() {
        return Ok(());
    }
    let url = page_url(&src.url)?;
    let script = build_init_script(&src.id, &src.url)?;
    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(url))
        .title(format!("{} – {} chat · RealLine", src.label, platform_name(&src.platform)))
        .inner_size(460.0, 720.0)
        .visible(src.visible)
        // macOS (14+) otherwise suspends hidden web views after ~5 minutes, which stops capture.
        // Windows and Linux ignore this setting.
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .initialization_script(&script);
    #[cfg(windows)]
    let window = window.additional_browser_args(BROWSER_ARGS);
    let window = window.build().map_err(|e| e.to_string())?;
    mute(&window);
    Ok(())
}

/// Source windows only exist to read chat, so they never play sound (TikTok and others
/// autoplay the live stream). The capture script also silences media inside the page,
/// which covers macOS, where the web view has no public mute switch.
#[cfg(windows)]
fn mute(window: &tauri::WebviewWindow) {
    let _ = window.with_webview(|webview| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
        use windows_core::Interface;
        if let Ok(core) = webview.controller().CoreWebView2() {
            if let Ok(core) = core.cast::<ICoreWebView2_8>() {
                let _ = core.SetIsMuted(true);
            }
        }
    });
}

#[cfg(all(desktop, not(windows)))]
fn mute(_window: &tauri::WebviewWindow) {}

// ---------- commands ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceView {
    #[serde(flatten)]
    source: Source,
    status: SourceStatus,
}

fn source_views(shared: &Shared) -> Vec<SourceView> {
    let saved = shared.saved.lock().unwrap();
    let status = shared.status.lock().unwrap();
    saved
        .sources
        .iter()
        .map(|s| SourceView { source: s.clone(), status: status.get(&s.id).cloned().unwrap_or_default() })
        .collect()
}

fn emit_sources(app: &AppHandle, shared: &Shared) {
    let _ = app.emit_to("main", "sources", &source_views(shared));
}

#[tauri::command]
fn app_info(window: tauri::Window, state: St<'_>) -> Result<Value, String> {
    require_main(&window)?;
    let port = *state.port.lock().unwrap();
    let mut info = json!({
        "port": port,
        "version": env!("CARGO_PKG_VERSION"),
        "configPath": state.config_path.to_string_lossy(),
        "obsClients": state.overlay_clients(),
        "platform": if cfg!(target_os = "android") { "android" } else if cfg!(target_os = "ios") { "ios" } else { "desktop" },
    });
    if let (Some(info), Value::Object(links)) = (info.as_object_mut(), state.links()) {
        info.extend(links);
    }
    Ok(info)
}

/// Sets where the online overlay page is hosted ("" goes back to the built-in address).
#[tauri::command]
fn set_online_base(window: tauri::Window, state: St<'_>, url: String) -> Result<Value, String> {
    require_main(&window)?;
    let url = url.trim();
    let base = if url.is_empty() {
        String::new()
    } else {
        let with_scheme = if url.contains("://") { url.to_string() } else { format!("https://{url}") };
        let mut parsed = Url::parse(&with_scheme).map_err(|_| "That isn't a web address. Copy it from your browser's address bar.".to_string())?;
        if parsed.scheme() != "https" {
            return Err("The address must start with https:// so OBS and browsers can load it.".into());
        }
        parsed.set_query(None);
        parsed.set_fragment(None);
        let mut base = parsed.to_string();
        // Point at the folder that holds index.html.
        if base.ends_with("index.html") {
            base.truncate(base.len() - "index.html".len());
        }
        if !base.ends_with('/') {
            base.push('/');
        }
        base
    };
    state.saved.lock().unwrap().online_base = base;
    state.persist();
    Ok(state.links())
}

/// Replaces the online link with a new one; anyone using the old link stops getting chat.
#[tauri::command]
fn new_overlay_link(app: AppHandle, window: tauri::Window, state: St<'_>) -> Result<Value, String> {
    require_main(&window)?;
    state.saved.lock().unwrap().session = new_session_code();
    state.persist();
    state.remote_clients.store(0, Ordering::Relaxed);
    state.obs_changed();
    if let Some(relay) = app.get_webview_window("relay") {
        let _ = relay.eval("location.reload()");
    }
    #[cfg(mobile)]
    native::call("relay", json!({ "url": "" }));
    Ok(state.links())
}

fn new_session_code() -> String {
    use std::hash::{BuildHasher, Hasher};
    const ABC: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";
    let mut out = String::new();
    for i in 0..2u64 {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u64(now_ms() ^ i);
        h.write_u32(std::process::id());
        let mut v = h.finish();
        for _ in 0..6 {
            out.push(ABC[(v % ABC.len() as u64) as usize] as char);
            v /= ABC.len() as u64;
        }
    }
    out
}

/// Hidden window that forwards overlay traffic to the online overlay page.
#[cfg(desktop)]
fn open_relay_window(app: &AppHandle, port: u16) {
    let Ok(url) = Url::parse(&format!("http://127.0.0.1:{port}/relay")) else { return };
    let builder = WebviewWindowBuilder::new(app, "relay", WebviewUrl::External(url))
        .title("RealLine online link")
        .visible(false)
        .skip_taskbar(true)
        .background_throttling(BackgroundThrottlingPolicy::Disabled);
    #[cfg(windows)]
    let builder = builder.additional_browser_args(BROWSER_ARGS);
    let _ = builder.build();
}

#[tauri::command]
fn list_sources(window: tauri::Window, state: St<'_>) -> Result<Vec<SourceView>, String> {
    require_main(&window)?;
    Ok(source_views(&state))
}

#[tauri::command]
fn check_source_url(window: tauri::Window, url: String) -> Result<(), String> {
    require_main(&window)?;
    build_init_script("check", &url).map(|_| ())
}

#[tauri::command]
async fn add_source(
    app: AppHandle,
    window: tauri::Window,
    state: St<'_>,
    platform: String,
    label: String,
    url: String,
) -> Result<SourceView, String> {
    require_main(&window)?;
    let id = format!("{:x}", now_ms() * 1000 + (state.next_msg_id.fetch_add(1, Ordering::Relaxed) % 1000));
    // The chat page starts out of sight; "Open chat page" brings it up if the site wants a
    // log-in or a check.
    let src = Source { id: id.clone(), platform, label, url, visible: false };
    open_source_window(&app, &src)?;
    state.saved.lock().unwrap().sources.push(src.clone());
    state.persist();
    update_background(&state);
    emit_sources(&app, &state);
    Ok(SourceView { source: src, status: SourceStatus::default() })
}

#[tauri::command]
fn remove_source(app: AppHandle, window: tauri::Window, state: St<'_>, id: String) -> Result<(), String> {
    require_main(&window)?;
    if let Some(w) = app.get_webview_window(&format!("src-{id}")) {
        let _ = w.destroy();
    }
    #[cfg(mobile)]
    native::call("close", json!({ "id": id }));
    state.saved.lock().unwrap().sources.retain(|s| s.id != id);
    state.status.lock().unwrap().remove(&id);
    state.persist();
    update_background(&state);
    emit_sources(&app, &state);
    Ok(())
}

#[tauri::command]
async fn set_source_visible(
    app: AppHandle,
    window: tauri::Window,
    state: St<'_>,
    id: String,
    visible: bool,
) -> Result<(), String> {
    require_main(&window)?;
    let src = {
        let mut saved = state.saved.lock().unwrap();
        let s = saved.sources.iter_mut().find(|s| s.id == id).ok_or("unknown source")?;
        s.visible = visible;
        s.clone()
    };
    #[cfg(desktop)]
    match app.get_webview_window(&format!("src-{id}")) {
        Some(w) => {
            if visible {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            } else {
                let _ = w.hide();
            }
        }
        None => open_source_window(&app, &src)?,
    }
    #[cfg(mobile)]
    {
        let _ = &src;
        native::call("show", json!({ "id": id, "visible": visible }));
    }
    state.persist();
    emit_sources(&app, &state);
    Ok(())
}

#[tauri::command]
async fn reload_source(app: AppHandle, window: tauri::Window, state: St<'_>, id: String) -> Result<(), String> {
    require_main(&window)?;
    let src = state
        .saved
        .lock()
        .unwrap()
        .sources
        .iter()
        .find(|s| s.id == id)
        .cloned()
        .ok_or("unknown source")?;
    load_again(&app, &state, &src)?;
    emit_sources(&app, &state);
    Ok(())
}

/// Loads a chat page again in the same window. Closing it and opening a new one doesn't
/// work: the old window is still there for a moment, so no new one was opened.
fn load_again(app: &AppHandle, shared: &Shared, src: &Source) -> Result<(), String> {
    shared.status.lock().unwrap().remove(&src.id);
    #[cfg(mobile)]
    {
        let _ = app;
        native::call("reload", json!({ "id": src.id, "url": page_url(&src.url)?.as_str() }));
    }
    #[cfg(not(mobile))]
    match app.get_webview_window(&format!("src-{}", src.id)) {
        Some(w) => {
            w.navigate(page_url(&src.url)?).map_err(|e| e.to_string())?;
        }
        None => open_source_window(app, src)?,
    }
    Ok(())
}

// ---------- TikTok account ----------
//
// TikTok lets logged-out viewers watch about 15 minutes of LIVE a day. Logging in happens on
// TikTok's own page, in a window that gets no RealLine script and can't call the app. RealLine
// never sees the password: it only looks whether TikTok's session cookie is there, the same
// one its TikTok chat pages use.

const TIKTOK_LOGIN_URL: &str = "https://www.tiktok.com/login";
/// The login window's label on desktop, and its id in the phones' native plugin.
const TIKTOK_LOGIN: &str = "tiktok-login";

#[cfg(desktop)]
fn tiktok_cookies(app: &AppHandle) -> Vec<tauri::webview::Cookie<'static>> {
    // All RealLine windows share one cookie store. Not on the app's main thread: this waits for it.
    let cookies = app.get_webview_window("main").and_then(|w| w.cookies().ok()).unwrap_or_default();
    cookies.into_iter().filter(|c| c.domain().is_some_and(|d| d == "tiktok.com" || d.ends_with(".tiktok.com"))).collect()
}

fn tiktok_logged_in(app: &AppHandle) -> bool {
    #[cfg(desktop)]
    return tiktok_cookies(app).iter().any(|c| c.name() == "sessionid" && !c.value().is_empty());
    #[cfg(mobile)]
    {
        let _ = app;
        native::ask("tiktokAccount", json!({})).is_ok_and(|r| r["loggedIn"].as_bool().unwrap_or(false))
    }
}

/// Removes TikTok's cookies. False if the login is still there after that.
fn forget_tiktok_login(app: &AppHandle) -> bool {
    #[cfg(desktop)]
    if let Some(main) = app.get_webview_window("main") {
        for mut c in tiktok_cookies(app) {
            // Reading a cookie's domain drops the dot that marks "and its subdomains", and
            // without it the browser finds nothing to delete. Try both.
            let _ = main.delete_cookie(c.clone());
            if let Some(domain) = c.domain().map(|d| format!("..{d}")) {
                c.set_domain(domain);
                let _ = main.delete_cookie(c);
            }
        }
    }
    #[cfg(mobile)]
    {
        let _ = app;
        let _ = native::ask("tiktokLogout", json!({}));
    }
    // The browser deletes cookies in its own time, so give it a moment.
    (0..15).any(|_| {
        std::thread::sleep(std::time::Duration::from_millis(200));
        !tiktok_logged_in(app)
    })
}

/// Loads TikTok chat pages again, so they use the account (or stop using it), and tells the app.
fn tiktok_account_changed(app: &AppHandle, shared: &Shared, logged_in: bool) {
    let sources: Vec<Source> = shared.saved.lock().unwrap().sources.iter().filter(|s| s.platform == "tiktok").cloned().collect();
    for src in &sources {
        let _ = load_again(app, shared, src);
    }
    emit_sources(app, shared);
    let _ = app.emit_to("main", "tiktok", json!({ "loggedIn": logged_in }));
}

#[tauri::command]
async fn tiktok_account(app: AppHandle, window: tauri::Window) -> Result<Value, String> {
    require_main(&window)?;
    Ok(json!({ "loggedIn": tiktok_logged_in(&app) }))
}

/// Opens TikTok's login page. It closes by itself once TikTok has logged the person in.
#[tauri::command]
async fn tiktok_login(app: AppHandle, window: tauri::Window, state: St<'_>) -> Result<(), String> {
    require_main(&window)?;
    #[cfg(desktop)]
    if let Some(w) = app.get_webview_window(TIKTOK_LOGIN) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    // Asked to log in while a login is saved: TikTok no longer accepts it, so start clean.
    if tiktok_logged_in(&app) {
        forget_tiktok_login(&app);
    }
    #[cfg(mobile)]
    {
        let _ = &state;
        native::call("tiktokLogin", json!({ "id": TIKTOK_LOGIN, "url": TIKTOK_LOGIN_URL, "title": "Log in to TikTok" }));
    }
    #[cfg(desktop)]
    {
        let url: Url = TIKTOK_LOGIN_URL.parse().map_err(|e| format!("Invalid URL: {e}"))?;
        let login = WebviewWindowBuilder::new(&app, TIKTOK_LOGIN, WebviewUrl::External(url))
            .title("Log in to TikTok · RealLine")
            .inner_size(480.0, 760.0)
            .center();
        #[cfg(windows)]
        let login = login.additional_browser_args(BROWSER_ARGS);
        let login = login.build().map_err(|e| e.to_string())?;
        mute(&login);
        let shared = state.inner().clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_secs(1));
            let open = app.get_webview_window(TIKTOK_LOGIN);
            if tiktok_logged_in(&app) {
                if let Some(w) = open {
                    // Let TikTok finish saving the login first.
                    std::thread::sleep(std::time::Duration::from_millis(1500));
                    let _ = w.destroy();
                }
                tiktok_account_changed(&app, &shared, true);
                return;
            }
            if open.is_none() {
                return;
            }
        });
    }
    Ok(())
}

#[tauri::command]
async fn tiktok_logout(app: AppHandle, window: tauri::Window, state: St<'_>) -> Result<(), String> {
    require_main(&window)?;
    if !forget_tiktok_login(&app) {
        return Err("Couldn't log out of TikTok. Try again.".into());
    }
    tiktok_account_changed(&app, &state, false);
    Ok(())
}

#[tauri::command]
fn get_overlay_config(window: tauri::Window, state: St<'_>) -> Result<Value, String> {
    require_main(&window)?;
    Ok(state.saved.lock().unwrap().overlay.clone())
}

#[tauri::command]
fn set_overlay_config(window: tauri::Window, state: St<'_>, config: Value) -> Result<(), String> {
    require_main(&window)?;
    state.saved.lock().unwrap().overlay = config.clone();
    state.persist();
    state.broadcast("config", config);
    Ok(())
}

#[tauri::command]
fn send_test_message(app: AppHandle, window: tauri::Window, state: St<'_>, payload: Value) -> Result<(), String> {
    require_main(&window)?;
    relay_message(&app, &state, "test", payload);
    Ok(())
}

#[tauri::command]
fn clear_overlay(window: tauri::Window, state: St<'_>) -> Result<(), String> {
    require_main(&window)?;
    state.broadcast("clear", Value::Null);
    Ok(())
}

fn relay_message(app: &AppHandle, shared: &Shared, source: &str, mut payload: Value) {
    if let Value::Object(map) = &mut payload {
        map.insert("_id".into(), json!(shared.next_msg_id.fetch_add(1, Ordering::Relaxed)));
        map.insert("_source".into(), json!(source));
        map.insert("_ts".into(), json!(now_ms()));
    } else {
        return;
    }
    shared.broadcast("message", payload.clone());
    let _ = app.emit_to("main", "chat", payload);
}

// What chat pages report. On desktop they call these as Tauri commands from their window;
// on phones they arrive through /bridge (see `bridge`).

fn record_message(app: &AppHandle, shared: &Shared, source: String, payload: Value) {
    let had_notice = {
        let mut status = shared.status.lock().unwrap();
        let st = status.entry(source.clone()).or_default();
        st.messages += 1;
        st.last_message_at = now_ms();
        st.notice.take().is_some()
    };
    relay_message(app, shared, &source, payload);
    if had_notice {
        emit_sources(app, shared);
    }
}

fn record_notice(app: &AppHandle, shared: &Shared, source: String, notice: Option<String>) {
    let notice = notice.map(|n| n.chars().take(200).collect::<String>()).filter(|n| !n.trim().is_empty());
    {
        let mut status = shared.status.lock().unwrap();
        let st = status.entry(source).or_default();
        if st.notice == notice {
            return;
        }
        st.notice = notice;
    }
    emit_sources(app, shared);
}

fn settings_for_capture(shared: &Shared) -> Value {
    // Capture everything the chat shows by default. Without `discord` the Discord script
    // reads nothing; the others turn on lines the chat page shows (watch streaks, joins).
    let mut out = json!({
        "discord": true,
        "showtwitchwatchstreaks": true,
        "capturejoinedevent": true,
    });
    if let (Some(base), Some(saved)) = (out.as_object_mut(), shared.saved.lock().unwrap().capture.as_object()) {
        for (k, v) in saved {
            base.insert(k.clone(), v.clone());
        }
    }
    out
}

fn record_ready(app: &AppHandle, shared: &Shared, source: String, url: String, capturing: bool, error: Option<String>) {
    {
        let mut status = shared.status.lock().unwrap();
        let st = status.entry(source).or_default();
        st.capturing = Some(capturing);
        st.current_url = url;
        st.last_error = error.map(|e| e.chars().take(300).collect());
    }
    emit_sources(app, shared);
}

#[tauri::command]
fn ingest(app: AppHandle, window: tauri::Window, state: St<'_>, source: String, payload: Value) -> Result<(), String> {
    require_source(&window, &source)?;
    record_message(&app, &state, source, payload);
    Ok(())
}

/// The chat site is showing something instead of chat (`notice`), or chat is back (`None`).
#[tauri::command]
fn source_notice(app: AppHandle, window: tauri::Window, state: St<'_>, source: String, notice: Option<String>) -> Result<(), String> {
    require_source(&window, &source)?;
    record_notice(&app, &state, source, notice);
    Ok(())
}

#[tauri::command]
fn capture_settings(window: tauri::Window, state: St<'_>, source: String) -> Result<Value, String> {
    require_source(&window, &source)?;
    Ok(settings_for_capture(&state))
}

#[tauri::command]
fn source_ready(
    app: AppHandle,
    window: tauri::Window,
    state: St<'_>,
    source: String,
    url: String,
    capturing: bool,
    error: Option<String>,
) -> Result<(), String> {
    require_source(&window, &source)?;
    record_ready(&app, &state, source, url, capturing, error);
    Ok(())
}

/// Phones: calls from chat pages, sent by CapturePlugin.kt/.swift with the source they belong to and
/// the launch's secret token. Answers {"ok": bool, "value": ...}.
#[cfg(mobile)]
async fn bridge(AxState(shared): AxState<Arc<Shared>>, headers: axum::http::HeaderMap, body: String) -> Response {
    let token = headers.get("x-realline-token").and_then(|h| h.to_str().ok()).unwrap_or("");
    if token.is_empty() || token != shared.bridge_token {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(req) = serde_json::from_str::<Value>(&body) else { return StatusCode::BAD_REQUEST.into_response() };
    let Some(app) = shared.app.get() else { return StatusCode::SERVICE_UNAVAILABLE.into_response() };
    let source = req["source"].as_str().unwrap_or("").to_string();
    let args = &req["args"];
    // The TikTok login page was closed. Its id can't come from a chat page: the native code
    // fills in `source`, and the login page has no bridge.
    if source == TIKTOK_LOGIN {
        if req["cmd"] == "tiktok_account" && args["loggedIn"].as_bool().unwrap_or(false) {
            tiktok_account_changed(app, &shared, true);
        }
        return ([(header::CONTENT_TYPE, "application/json")], json!({ "ok": true, "value": null }).to_string()).into_response();
    }
    let known = shared.saved.lock().unwrap().sources.iter().any(|s| s.id == source);
    let result: Result<Value, String> = if !known {
        Err("unknown source".into())
    } else {
        match req["cmd"].as_str().unwrap_or("") {
            "ingest" => {
                record_message(app, &shared, source, args["payload"].clone());
                Ok(Value::Null)
            }
            "source_notice" => {
                record_notice(app, &shared, source, args["notice"].as_str().map(String::from));
                Ok(Value::Null)
            }
            "capture_settings" => Ok(settings_for_capture(&shared)),
            "source_ready" => {
                record_ready(
                    app,
                    &shared,
                    source,
                    args["url"].as_str().unwrap_or("").to_string(),
                    args["capturing"].as_bool().unwrap_or(false),
                    args["error"].as_str().map(String::from),
                );
                Ok(Value::Null)
            }
            // The chat page was put away with Done or Back.
            "set_visible" => {
                let visible = args["visible"].as_bool().unwrap_or(false);
                if let Some(s) = shared.saved.lock().unwrap().sources.iter_mut().find(|s| s.id == source) {
                    s.visible = visible;
                }
                shared.persist();
                emit_sources(app, &shared);
                Ok(Value::Null)
            }
            _ => Err("unknown command".into()),
        }
    };
    let reply = match result {
        Ok(v) => json!({ "ok": true, "value": v }),
        Err(e) => json!({ "ok": false, "value": e }),
    };
    ([(header::CONTENT_TYPE, "application/json")], reply.to_string()).into_response()
}

// ---------- uninstall ----------

/// How this copy was installed, which decides how it is removed, and what to remove or run:
/// "installed" (Windows installer: its uninstall.exe), "portable" (Windows: the exe itself),
/// "mac" (the RealLine.app bundle, if it can be deleted) or "other".
fn install_kind() -> (&'static str, Option<PathBuf>) {
    let Ok(exe) = std::env::current_exe() else { return ("other", None) };
    if cfg!(windows) {
        let uninstaller = exe.with_file_name("uninstall.exe");
        return if uninstaller.is_file() { ("installed", Some(uninstaller)) } else { ("portable", Some(exe)) };
    }
    if cfg!(target_os = "macos") {
        // …/RealLine.app/Contents/MacOS/realline. An app run from the disk image or from a
        // quarantine copy can't be deleted from here; the person drags it to the Trash instead.
        let bundle = exe
            .ancestors()
            .nth(3)
            .filter(|p| p.extension().is_some_and(|e| e == "app"))
            .filter(|p| {
                let s = p.to_string_lossy();
                !s.starts_with("/Volumes/") && !s.contains("/AppTranslocation/")
            })
            .map(Path::to_path_buf);
        return ("mac", bundle);
    }
    ("other", None)
}

/// Every folder and file where RealLine keeps settings, sources and the chat sites' sign-ins.
fn data_paths(app: &AppHandle) -> Vec<PathBuf> {
    let id = app.config().identifier.clone();
    let p = app.path();
    let mut v: Vec<PathBuf> =
        [p.app_config_dir(), p.app_data_dir(), p.app_local_data_dir(), p.app_cache_dir(), p.app_log_dir()]
            .into_iter()
            .flatten()
            .collect();
    if cfg!(target_os = "macos") {
        if let Ok(home) = p.home_dir() {
            let lib = home.join("Library");
            v.push(lib.join("WebKit").join(&id));
            v.push(lib.join("HTTPStorages").join(&id));
            v.push(lib.join("HTTPStorages").join(format!("{id}.binarycookies")));
            v.push(lib.join("Saved Application State").join(format!("{id}.savedState")));
            v.push(lib.join("Preferences").join(format!("{id}.plist")));
        }
    }
    // Never touch anything that isn't named after the app.
    v.retain(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(id.as_str())));
    v.sort();
    v.dedup();
    v
}

/// Deletes `remove` and then opens `then_open`, once RealLine has quit and let go of its files.
#[cfg(windows)]
fn run_after_exit(remove: &[PathBuf], then_open: Option<&Path>) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let q = |p: &Path| format!("\"{}\"", p.to_string_lossy().replace('%', "%%"));
    let mut s = String::from("@echo off\r\nchcp 65001 >nul\r\nset n=0\r\n:again\r\nping -n 2 127.0.0.1 >nul\r\n");
    for p in remove {
        let cmd = if p.is_dir() { "rmdir /s /q" } else { "del /f /q" };
        s += &format!("if exist {0} {cmd} {0}\r\n", q(p));
    }
    // The chat windows' browser processes can hold files for a moment after RealLine quits.
    s += "set /a n+=1\r\nif %n% geq 15 goto done\r\n";
    for p in remove {
        s += &format!("if exist {} goto again\r\n", q(p));
    }
    s += ":done\r\n";
    if let Some(p) = then_open {
        s += &format!("start \"\" {}\r\n", q(p));
    }
    s += "(goto) 2>nul & del \"%~f0\"\r\n";
    let script = std::env::temp_dir().join(format!("realline-uninstall-{}.cmd", std::process::id()));
    std::fs::write(&script, s).map_err(|e| format!("Couldn't start uninstalling: {e}"))?;
    std::process::Command::new("cmd")
        .arg("/c")
        .arg(&script)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Couldn't start uninstalling: {e}"))?;
    Ok(())
}

#[cfg(not(windows))]
fn run_after_exit(remove: &[PathBuf], then_open: Option<&Path>) -> Result<(), String> {
    let _ = then_open;
    std::process::Command::new("/bin/sh")
        .arg("-c")
        .arg("sleep 2; rm -rf \"$@\"")
        .arg("sh")
        .args(remove)
        .spawn()
        .map_err(|e| format!("Couldn't start uninstalling: {e}"))?;
    Ok(())
}

#[tauri::command]
fn uninstall_info(window: tauri::Window) -> Result<Value, String> {
    require_main(&window)?;
    let (kind, path) = install_kind();
    Ok(json!({ "kind": kind, "path": path.map(|p| p.to_string_lossy().into_owned()) }))
}

/// Removes RealLine from this computer and quits. With the Windows installer this opens its
/// uninstaller, which has its own "Delete the application data" choice.
#[tauri::command]
fn uninstall_app(app: AppHandle, window: tauri::Window, delete_data: bool) -> Result<(), String> {
    require_main(&window)?;
    let (kind, path) = install_kind();
    let mut remove = if delete_data && kind != "installed" { data_paths(&app) } else { Vec::new() };
    match (kind, path) {
        ("installed", Some(uninstaller)) => run_after_exit(&[], Some(&uninstaller))?,
        ("portable", Some(exe)) => {
            remove.push(exe);
            run_after_exit(&remove, None)?
        }
        ("mac", bundle) => {
            remove.extend(bundle);
            run_after_exit(&remove, None)?
        }
        _ => return Err("RealLine can't uninstall itself on this computer.".into()),
    }
    app.exit(0);
    Ok(())
}

// ---------- overlay server (for OBS browser sources) ----------

async fn overlay_page() -> Response {
    match OVERLAY.get_file("overlay.html").and_then(|f| f.contents_utf8()) {
        Some(html) => Html(html.to_string()).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn relay_page(AxState(shared): AxState<Arc<Shared>>) -> Response {
    let session = shared.saved.lock().unwrap().session.clone();
    ([(header::CACHE_CONTROL, "no-store")], Html(RELAY_HTML.replace("__SESSION__", &session))).into_response()
}

async fn remote_count(AxState(shared): AxState<Arc<Shared>>, headers: axum::http::HeaderMap, body: String) -> StatusCode {
    // Only the relay page sends this header; a web page elsewhere can't without asking first.
    if !headers.contains_key("x-realline") {
        return StatusCode::FORBIDDEN;
    }
    let Ok(n) = body.trim().parse::<usize>() else { return StatusCode::BAD_REQUEST };
    shared.remote_clients.store(n.min(1000), Ordering::Relaxed);
    shared.obs_changed();
    StatusCode::NO_CONTENT
}

async fn overlay_schema() -> Response {
    ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], SCHEMA_JS).into_response()
}

async fn overlay_status(AxState(shared): AxState<Arc<Shared>>) -> Response {
    let views = source_views(&shared);
    ([(header::CONTENT_TYPE, "application/json"), (header::CACHE_CONTROL, "no-store")], serde_json::to_string(&views).unwrap_or_default()).into_response()
}

async fn overlay_config(AxState(shared): AxState<Arc<Shared>>) -> Response {
    let cfg = shared.saved.lock().unwrap().overlay.clone();
    ([(header::CACHE_CONTROL, "no-store"), (header::CONTENT_TYPE, "application/json")], cfg.to_string()).into_response()
}

async fn overlay_icon(AxPath(name): AxPath<String>) -> Response {
    let ok = name.ends_with(".png") && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_');
    match OVERLAY.get_file(format!("icons/{name}")).filter(|_| ok) {
        Some(f) => ([(header::CONTENT_TYPE, "image/png"), (header::CACHE_CONTROL, "max-age=86400")], f.contents()).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

/// Counts an OBS overlay connection for as long as its event stream is open.
struct ObsClient(Option<Arc<Shared>>);

impl Drop for ObsClient {
    fn drop(&mut self) {
        if let Some(shared) = self.0.take() {
            shared.obs_clients.fetch_sub(1, Ordering::Relaxed);
            shared.obs_changed();
        }
    }
}

async fn overlay_events(
    AxState(shared): AxState<Arc<Shared>>,
    Query(params): Query<HashMap<String, String>>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    // The editor preview and the relay window aren't OBS, so they don't count as one.
    let guard = if params.contains_key("preview") || params.contains_key("relay") {
        ObsClient(None)
    } else {
        shared.obs_clients.fetch_add(1, Ordering::Relaxed);
        shared.obs_changed();
        ObsClient(Some(shared.clone()))
    };
    let rx = shared.tx.subscribe();
    let first = json!({ "kind": "config", "data": shared.saved.lock().unwrap().overlay.clone() }).to_string();
    let initial = stream::once(async move { Ok(Event::default().data(first)) });
    let live = BroadcastStream::new(rx).filter_map(|r| async move { r.ok().map(|line| Ok(Event::default().data(line))) });
    let tracked = initial.chain(live).map(move |item| {
        let _ = &guard; // dropped with the stream when OBS disconnects
        item
    });
    Sse::new(tracked).keep_alive(KeepAlive::default())
}

/// Answers only requests addressed to this computer, so a web page can't reach the overlay
/// server by pointing its own domain name at 127.0.0.1.
async fn local_only(req: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
    let name = match host.rsplit_once(':') {
        Some((name, port)) if port.bytes().all(|b| b.is_ascii_digit()) => name,
        _ => host,
    };
    if matches!(name, "127.0.0.1" | "localhost" | "[::1]") {
        next.run(req).await
    } else {
        StatusCode::FORBIDDEN.into_response()
    }
}

fn bind_overlay_port() -> Option<(std::net::TcpListener, u16)> {
    (FIRST_PORT..FIRST_PORT + 20).find_map(|p| std::net::TcpListener::bind(("127.0.0.1", p)).ok().map(|l| (l, p)))
}

fn start_overlay_server(shared: Arc<Shared>, listener: std::net::TcpListener) {
    tauri::async_runtime::spawn(async move {
        let _ = listener.set_nonblocking(true);
        let Ok(listener) = tokio::net::TcpListener::from_std(listener) else { return };
        let router = Router::new()
            .route("/", get(overlay_page))
            .route("/overlay", get(overlay_page))
            .route("/config", get(overlay_config))
            .route("/schema.js", get(overlay_schema))
            .route("/status", get(overlay_status))
            .route("/events", get(overlay_events))
            .route("/icons/{name}", get(overlay_icon))
            .route("/relay", get(relay_page))
            .route("/remote", post(remote_count));
        #[cfg(mobile)]
        let router = router.route("/bridge", post(bridge));
        let router = router
            .layer(axum::middleware::from_fn(local_only))
            .with_state(shared);
        let _ = axum::serve(listener, router).await;
    });
}

// ---------- main ----------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Opening RealLine again brings back the window that's already open, instead of
    // starting a second copy that would overwrite the first one's settings.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.unminimize();
            let _ = main.show();
            let _ = main.set_focus();
        }
    }));
    #[cfg(mobile)]
    let builder = builder.plugin(native::plugin());
    builder
        .setup(|app| {
            let config_path = app.path().app_config_dir()?.join("realline.json");
            let saved: Saved = std::fs::read_to_string(&config_path)
                .ok()
                .and_then(|t| serde_json::from_str(t.trim_start_matches('\u{feff}')).ok())
                .unwrap_or_default();
            let mut saved: Saved = saved;
            let new_session = saved.session.is_empty();
            if new_session {
                saved.session = new_session_code();
            }
            let (tx, _) = broadcast::channel(512);
            let shared = Arc::new(Shared {
                saved: Mutex::new(saved),
                status: Mutex::new(HashMap::new()),
                tx,
                port: Mutex::new(0),
                config_path,
                next_msg_id: AtomicU64::new(1),
                obs_clients: AtomicUsize::new(0),
                remote_clients: AtomicUsize::new(0),
                app: OnceLock::new(),
                #[cfg(mobile)]
                bridge_token: format!("{}{}", new_session_code(), new_session_code()),
            });
            let _ = shared.app.set(app.handle().clone());
            if let Some((listener, port)) = bind_overlay_port() {
                *shared.port.lock().unwrap() = port;
                start_overlay_server(shared.clone(), listener);
                #[cfg(desktop)]
                open_relay_window(app.handle(), port);
                #[cfg(mobile)]
                {
                    native::call("setup", json!({ "port": port, "token": shared.bridge_token }));
                    native::call("relay", json!({ "url": format!("http://127.0.0.1:{port}/relay") }));
                }
            }
            // On a phone, chat pages start behind the app instead of covering it.
            #[cfg(mobile)]
            for s in shared.saved.lock().unwrap().sources.iter_mut() {
                s.visible = false;
            }
            if new_session {
                shared.persist();
            }
            let sources = shared.saved.lock().unwrap().sources.clone();
            update_background(&shared);
            app.manage(shared);
            // The main window is opened here ("create": false in tauri.conf.json), after the
            // app's state exists. Tauri opens config windows before this setup runs, and a
            // window that loaded quickly failed its first calls, leaving the 127.0.0.1
            // placeholder link and default overlay settings on screen.
            if let Some(main) = app.config().app.windows.iter().find(|w| w.label == "main") {
                WebviewWindowBuilder::from_config(app.handle(), main)?.build()?;
            }
            for src in &sources {
                if let Err(e) = open_source_window(app.handle(), src) {
                    eprintln!("could not reopen source {}: {e}", src.id);
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let label = window.label().to_string();
                if let Some(id) = label.strip_prefix("src-") {
                    // Closing a chat window only hides it, so capture keeps running.
                    api.prevent_close();
                    let _ = window.hide();
                    let app = window.app_handle();
                    if let Some(shared) = app.try_state::<Arc<Shared>>() {
                        {
                            let mut saved = shared.saved.lock().unwrap();
                            if let Some(s) = saved.sources.iter_mut().find(|s| s.id == id) {
                                s.visible = false;
                            }
                        }
                        shared.persist();
                        emit_sources(app, &shared);
                    }
                } else if label == "main" {
                    window.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            list_sources,
            check_source_url,
            add_source,
            remove_source,
            set_source_visible,
            reload_source,
            get_overlay_config,
            set_overlay_config,
            send_test_message,
            clear_overlay,
            new_overlay_link,
            set_online_base,
            uninstall_info,
            uninstall_app,
            ingest,
            capture_settings,
            source_ready,
            source_notice,
            background_status,
            allow_background,
            open_link,
            tiktok_account,
            tiktok_login,
            tiktok_logout
        ])
        .run(tauri::generate_context!())
        .expect("error while running RealLine");
}
