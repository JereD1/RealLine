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
/// Finds which streams a YouTube channel has on and opens their chat.
const YOUTUBE_CHANNEL: &str = include_str!("youtube-channel.js");
/// A small page on YouTube with nothing on it, where that script starts.
const YOUTUBE_EMPTY: &str = "https://www.youtube.com/robots.txt";
const SCHEMA_JS: &str = include_str!("../../ui/schema.js");
const RELAY_HTML: &str = include_str!("relay.html");
/// Built-in address of the online overlay page, published to Netlify from app/overlay by
/// netlify.toml. Users can host their own and set it under Set up OBS > Host the overlay page yourself.
const ONLINE_OVERLAY: &str = "https://realline.netlify.app/";
const FIRST_PORT: u16 = 8789;
/// Windows: browser settings for every RealLine window, so chat pages and the online link
/// keep full speed while hidden or minimized (Edge otherwise slows hidden pages' timers to
/// once a minute after a few minutes). Pages of the same site share one process, which for a
/// YouTube channel with 8 streams saves about 400 MB. Must match "additionalBrowserArgs" in
/// tauri.conf.json: windows sharing a data folder need the same settings.
#[cfg(windows)]
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,IntensiveWakeUpThrottling,CalculateNativeWinOcclusion --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --process-per-site";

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
    /// YouTube channels: streams (video ids) the person chose not to read.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    skip: Vec<String>,
    /// Turned off by the person: kept in the list, but its chat isn't read.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    off: bool,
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

/// A live stream on a YouTube channel.
#[derive(Clone, Default, PartialEq, Debug, Serialize, Deserialize)]
struct LiveStream {
    video: String,
    #[serde(default)]
    title: String,
}

/// What youtube-channel.js found for a source that is a YouTube channel.
#[derive(Clone, Default, Serialize, Deserialize)]
struct Channel {
    #[serde(default)]
    name: String,
    /// The streams on now, the channel's main one first.
    #[serde(default)]
    streams: Vec<LiveStream>,
    /// The stream the source's own page reads.
    #[serde(default, skip_deserializing)]
    reading: Option<String>,
    /// Checks in a row that didn't list that stream.
    #[serde(skip)]
    missed: u8,
}

/// The chat page for one more stream of a YouTube channel. These come and go with the
/// channel's streams, so they aren't saved.
struct ExtraPage {
    source: Source,
    channel: String,
    video: String,
    missed: u8,
}

/// The hidden page that finds YouTube channels for the "Add YouTube" window.
#[derive(Default)]
struct Lookup {
    id: u64,
    question: Option<Value>,
    answer: Option<tokio::sync::oneshot::Sender<Value>>,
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
    /// YouTube channels by source id.
    channels: Mutex<HashMap<String, Channel>>,
    extras: Mutex<Vec<ExtraPage>>,
    lookup: Mutex<Lookup>,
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

    /// A saved source, or the page of one of a channel's other streams.
    fn source(&self, id: &str) -> Option<Source> {
        let saved = self.saved.lock().unwrap().sources.iter().find(|s| s.id == id).cloned();
        saved.or_else(|| self.extras.lock().unwrap().iter().find(|e| e.source.id == id).map(|e| e.source.clone()))
    }

    /// Notes whether a source's chat page is on screen.
    fn set_visible(&self, id: &str, visible: bool) {
        if let Some(s) = self.saved.lock().unwrap().sources.iter_mut().find(|s| s.id == id) {
            s.visible = visible;
        }
        if let Some(e) = self.extras.lock().unwrap().iter_mut().find(|e| e.source.id == id) {
            e.source.visible = visible;
        }
        self.persist();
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
        return Ok(Url::parse(YOUTUBE_EMPTY).unwrap());
    }
    Ok(url)
}

fn open_source_window(app: &AppHandle, src: &Source) -> Result<(), String> {
    if src.off {
        return Ok(());
    }
    open_page(app, src, page_url(&src.url)?, &build_init_script(&src.id, &src.url)?)
}

/// Phones: the chat page runs in a web view behind the app's screen (android/CapturePlugin.kt,
/// ios/Sources/CapturePlugin.swift).
#[cfg(mobile)]
fn open_page(_app: &AppHandle, src: &Source, url: Url, script: &str) -> Result<(), String> {
    let script = format!("{}\n;\n{script}", native::BRIDGE);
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
    native::call("background", json!({ "count": shared.saved.lock().unwrap().sources.iter().filter(|s| !s.off).count() }));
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
fn window_title(src: &Source) -> String {
    format!("{} – {} chat · RealLine", src.label, platform_name(&src.platform))
}

#[cfg(desktop)]
fn open_page(app: &AppHandle, src: &Source, url: Url, script: &str) -> Result<(), String> {
    let label = format!("src-{}", src.id);
    if app.get_webview_window(&label).is_some() {
        return Ok(());
    }
    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(url))
        .title(window_title(src))
        .inner_size(460.0, 720.0)
        .visible(src.visible)
        // macOS (14+) otherwise suspends hidden web views after ~5 minutes, which stops capture.
        // Windows and Linux ignore this setting.
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .initialization_script(script);
    #[cfg(windows)]
    let window = window.additional_browser_args(BROWSER_ARGS);
    let window = window.build().map_err(|e| e.to_string())?;
    mute(&window);
    rest_when_settled(app, label, rests_undrawn(&src.platform));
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

/// Sites known to keep their chat going while Windows doesn't draw the page (tested one by
/// one, together with the frames shim.js hands out meanwhile). Pages of other sites stay drawn:
/// Kick would fall behind and miss messages, TikTok would no longer show who joined.
#[cfg(desktop)]
fn rests_undrawn(platform: &str) -> bool {
    matches!(platform, "youtube" | "twitch")
}

/// A window out of sight only has to run its page. WebView2 can't tell by itself: it keeps
/// drawing the page and holding on to memory as if it were on screen. `undrawn`: also stop
/// drawing it. The page's scripts, connections and videos carry on either way.
#[cfg(windows)]
fn rest(window: &tauri::WebviewWindow, resting: bool, undrawn: bool) {
    let _ = window.with_webview(move |webview| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;
        let controller = webview.controller();
        let _ = controller.SetIsVisible(!(resting && undrawn));
        if let Ok(core) = controller.CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_19>()) {
            let _ = core.SetMemoryUsageTargetLevel(if resting {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            });
        }
    });
}

#[cfg(all(desktop, not(windows)))]
fn rest(_window: &tauri::WebviewWindow, _resting: bool, _undrawn: bool) {}

/// Lets a page that just started loading load like any other, then rest if it's out of sight.
#[cfg(windows)]
fn rest_when_settled(app: &AppHandle, label: String, undrawn: bool) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(30)).await;
        if let Some(window) = app.get_webview_window(&label) {
            if !window.is_visible().unwrap_or(true) {
                rest(&window, true, undrawn);
            }
        }
    });
}

#[cfg(all(desktop, not(windows)))]
fn rest_when_settled(_app: &AppHandle, _label: String, _undrawn: bool) {}

// ---------- commands ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceView {
    #[serde(flatten)]
    source: Source,
    status: SourceStatus,
    /// For the page of a YouTube channel's other stream: the source it belongs to.
    #[serde(skip_serializing_if = "Option::is_none")]
    parent: Option<String>,
    /// For a YouTube channel: its name, its live streams and the one this source reads.
    #[serde(skip_serializing_if = "Option::is_none")]
    channel: Option<Channel>,
}

fn source_views(shared: &Shared) -> Vec<SourceView> {
    let saved = shared.saved.lock().unwrap();
    let status = shared.status.lock().unwrap();
    let channels = shared.channels.lock().unwrap();
    let extras = shared.extras.lock().unwrap();
    let view = |s: &Source, parent: Option<String>| SourceView {
        source: s.clone(),
        status: status.get(&s.id).cloned().unwrap_or_default(),
        parent,
        channel: channels.get(&s.id).cloned(),
    };
    let mut views = Vec::new();
    for s in &saved.sources {
        views.push(view(s, None));
        views.extend(extras.iter().filter(|e| e.channel == s.id).map(|e| view(&e.source, Some(s.id.clone()))));
    }
    views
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
    rest_when_settled(app, "relay".into(), true);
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
    skip: Option<Vec<String>>,
) -> Result<SourceView, String> {
    require_main(&window)?;
    let id = format!("{:x}", now_ms() * 1000 + (state.next_msg_id.fetch_add(1, Ordering::Relaxed) % 1000));
    // The chat page starts out of sight; "Open chat page" brings it up if the site wants a
    // log-in or a check.
    let src = Source { id: id.clone(), platform, label, url, visible: false, skip: skip.unwrap_or_default(), off: false };
    open_source_window(&app, &src)?;
    state.saved.lock().unwrap().sources.push(src.clone());
    state.persist();
    update_background(&state);
    emit_sources(&app, &state);
    Ok(SourceView { source: src, status: SourceStatus::default(), parent: None, channel: None })
}

#[tauri::command]
fn remove_source(app: AppHandle, window: tauri::Window, state: St<'_>, id: String) -> Result<(), String> {
    require_main(&window)?;
    state.saved.lock().unwrap().sources.retain(|s| s.id != id);
    close_pages(&app, &state, &id);
    state.persist();
    update_background(&state);
    emit_sources(&app, &state);
    Ok(())
}

/// Turns a source off, which closes its chat pages and keeps it in the list, or on again.
#[tauri::command]
async fn set_source_on(app: AppHandle, window: tauri::Window, state: St<'_>, id: String, on: bool) -> Result<(), String> {
    require_main(&window)?;
    let src = {
        let mut saved = state.saved.lock().unwrap();
        let s = saved.sources.iter_mut().find(|s| s.id == id).ok_or("unknown source")?;
        if s.off != on {
            return Ok(());
        }
        s.off = !on;
        s.visible = false;
        s.clone()
    };
    if on {
        // Turned off just now: its old window is still there for a moment, and would be taken
        // for the new one.
        #[cfg(desktop)]
        for _ in 0..60 {
            if app.get_webview_window(&format!("src-{id}")).is_none() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        open_source_window(&app, &src)?;
    } else {
        close_pages(&app, &state, &id);
    }
    state.persist();
    update_background(&state);
    emit_sources(&app, &state);
    Ok(())
}

#[tauri::command]
fn rename_source(app: AppHandle, window: tauri::Window, state: St<'_>, id: String, label: String) -> Result<(), String> {
    require_main(&window)?;
    let label: String = label.trim().chars().take(60).collect();
    if label.is_empty() {
        return Err("Type a name.".into());
    }
    {
        let mut saved = state.saved.lock().unwrap();
        let s = saved.sources.iter_mut().find(|s| s.id == id).ok_or("unknown source")?;
        s.label = label;
        #[cfg(desktop)]
        if let Some(w) = app.get_webview_window(&format!("src-{id}")) {
            let _ = w.set_title(&window_title(s));
        }
    }
    state.persist();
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
    state.set_visible(&id, visible);
    let src = state.source(&id).ok_or("unknown source")?;
    #[cfg(desktop)]
    match app.get_webview_window(&format!("src-{id}")) {
        Some(w) => {
            rest(&w, !visible, rests_undrawn(&src.platform));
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
    emit_sources(&app, &state);
    Ok(())
}

#[tauri::command]
async fn reload_source(app: AppHandle, window: tauri::Window, state: St<'_>, id: String) -> Result<(), String> {
    require_main(&window)?;
    let src = state.source(&id).ok_or("unknown source")?;
    load_again(&app, &state, &src)?;
    emit_sources(&app, &state);
    Ok(())
}

/// Loads a chat page again in the same window. Closing it and opening a new one doesn't
/// work: the old window is still there for a moment, so no new one was opened.
fn load_again(app: &AppHandle, shared: &Shared, src: &Source) -> Result<(), String> {
    if src.off {
        return Ok(());
    }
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

/// Closes all chat pages of a source: its own, and those of a YouTube channel's other streams.
fn close_pages(app: &AppHandle, shared: &Shared, id: &str) {
    shared.channels.lock().unwrap().remove(id);
    let extras: Vec<String> = shared.extras.lock().unwrap().iter().filter(|e| e.channel == id).map(|e| e.source.id.clone()).collect();
    close_page(app, shared, id);
    for extra in &extras {
        close_page(app, shared, extra);
    }
}

/// Closes a source's chat page and forgets its status.
fn close_page(app: &AppHandle, shared: &Shared, id: &str) {
    if let Some(w) = app.get_webview_window(&format!("src-{id}")) {
        let _ = w.destroy();
    }
    #[cfg(mobile)]
    native::call("close", json!({ "id": id }));
    shared.extras.lock().unwrap().retain(|e| e.source.id != id);
    shared.status.lock().unwrap().remove(id);
}

// ---------- YouTube channels ----------
//
// A channel can have several live streams, each with a chat of its own. The source's own page
// reads one of them and asks YouTube every minute what else is on (youtube-channel.js);
// RealLine opens a page for each of the others and closes it when that stream is over.

/// Chat pages for one channel at most: each is a web page of its own.
const MAX_STREAMS: usize = 8;
/// A stream missing from this many checks in a row (a minute apart) is over. More than one,
/// so a hiccup on YouTube's side doesn't close a chat that is still going.
const MISSED_CHECKS: u8 = 2;

/// What to do after a check of a channel's streams.
#[derive(Default, PartialEq, Debug)]
struct StreamPlan {
    /// The source's own page should stop reading its stream.
    leave: bool,
    /// The stream it should open, if it isn't reading one.
    open: Option<String>,
    /// Streams to open a page for, and to close the page of.
    add: Vec<LiveStream>,
    close: Vec<String>,
}

/// `missed` counts for the stream being read and for each extra page include this check.
fn plan_streams(streams: &[LiveStream], skip: &[String], reading: Option<(&str, u8)>, extras: &[(&str, u8)]) -> StreamPlan {
    let over = |video: &str, missed: u8| skip.iter().any(|s| s == video) || missed >= MISSED_CHECKS;
    let mut plan = StreamPlan {
        leave: reading.is_some_and(|(v, missed)| over(v, missed)),
        close: extras.iter().filter(|(v, missed)| over(v, *missed)).map(|(v, _)| v.to_string()).collect(),
        ..Default::default()
    };
    // Its page comes back within a second to ask for another stream.
    if plan.leave {
        return plan;
    }
    // Around-the-clock channels have dozens of streams: read only the main one until the
    // person has picked.
    let room = if skip.is_empty() && streams.len() > MAX_STREAMS { 1 } else { MAX_STREAMS };
    let mut count = usize::from(reading.is_some()) + extras.len() - plan.close.len();
    for s in streams {
        let taken = reading.is_some_and(|(v, _)| v == s.video) || extras.iter().any(|(v, _)| *v == s.video);
        if taken || count >= room || skip.contains(&s.video) {
            continue;
        }
        if reading.is_none() && plan.open.is_none() {
            plan.open = Some(s.video.clone());
        } else {
            plan.add.push(s.clone());
        }
        count += 1;
    }
    plan
}

/// Takes in what a channel's page found: answers what that page should do, and opens and
/// closes the pages of the channel's other streams.
fn update_channel(app: &AppHandle, shared: &Shared, id: &str, reading: Option<String>, mut found: Channel) -> Value {
    // Only a source that is a YouTube channel has other streams to open.
    let is_channel = |s: &Source| Url::parse(&s.url).is_ok_and(|u| youtube_channel(&u).is_some());
    let Some(src) = shared.source(id).filter(|s| is_channel(s) && !s.off) else { return Value::Null };
    let safe = |v: &str| v.len() == 11 && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    found.streams.retain(|s| safe(&s.video));
    found.streams.truncate(200);
    let live = |v: &str| found.streams.iter().any(|s| s.video == v);
    let mut channels = shared.channels.lock().unwrap();
    let before = channels.get(id).cloned().unwrap_or_default();
    found.missed = match &reading {
        Some(v) if !live(v) => if before.reading == reading { before.missed.saturating_add(1) } else { 1 },
        _ => 0,
    };
    let plan = {
        let mut extras = shared.extras.lock().unwrap();
        for e in extras.iter_mut().filter(|e| e.channel == id) {
            e.missed = if live(&e.video) { 0 } else { e.missed.saturating_add(1) };
        }
        let mine: Vec<(&str, u8)> = extras.iter().filter(|e| e.channel == id).map(|e| (e.video.as_str(), e.missed)).collect();
        plan_streams(&found.streams, &src.skip, reading.as_deref().map(|v| (v, found.missed)), &mine)
    };
    found.reading = if plan.leave { None } else { reading.or_else(|| plan.open.clone()) };
    channels.insert(id.to_string(), found);
    drop(channels);

    for video in &plan.close {
        close_page(app, shared, &extra_id(id, video));
    }
    for s in &plan.add {
        let extra = Source {
            id: extra_id(id, &s.video),
            platform: src.platform.clone(),
            label: if s.title.is_empty() { src.label.clone() } else { s.title.clone() },
            url: format!("https://www.youtube.com/live_chat?is_popout=1&v={}", s.video),
            visible: false,
            skip: Vec::new(),
            off: false,
        };
        shared.extras.lock().unwrap().push(ExtraPage { source: extra.clone(), channel: id.to_string(), video: s.video.clone(), missed: 0 });
        if let Err(e) = open_source_window(app, &extra) {
            eprintln!("could not open stream {}: {e}", s.video);
            close_page(app, shared, &extra.id);
        }
    }
    emit_sources(app, shared);
    let others = shared.extras.lock().unwrap().iter().filter(|e| e.channel == id).count();
    json!({ "leave": plan.leave, "open": plan.open, "others": others })
}

fn extra_id(channel: &str, video: &str) -> String {
    format!("{channel}-{video}")
}

#[tauri::command]
async fn channel_streams(
    app: AppHandle,
    window: tauri::Window,
    state: St<'_>,
    source: String,
    reading: Option<String>,
    channel: Channel,
) -> Result<Value, String> {
    require_source(&window, &source)?;
    Ok(update_channel(&app, &state, &source, reading, channel))
}

/// Which of a channel's streams to leave out. New streams are read unless they're in here.
#[tauri::command]
async fn set_channel_streams(app: AppHandle, window: tauri::Window, state: St<'_>, id: String, skip: Vec<String>) -> Result<(), String> {
    require_main(&window)?;
    let src = {
        let mut saved = state.saved.lock().unwrap();
        let s = saved.sources.iter_mut().find(|s| s.id == id).ok_or("unknown source")?;
        s.skip = skip.into_iter().take(500).collect();
        s.clone()
    };
    state.persist();
    let Some(known) = state.channels.lock().unwrap().get(&id).cloned() else { return Ok(()) };
    let answer = update_channel(&app, &state, &id, known.reading.clone(), known);
    // The page reads a stream that is now left out, or has none and there is one for it.
    if answer["leave"] == true || answer["open"].is_string() {
        load_again(&app, &state, &src)?;
        emit_sources(&app, &state);
    }
    Ok(())
}

/// The lookup page's id among the source pages.
const LOOKUP: &str = "lookup";

/// Opens or closes the hidden page that finds channels, along with the "Add YouTube" window.
#[tauri::command]
async fn youtube_lookup_page(app: AppHandle, window: tauri::Window, state: St<'_>, open: bool) -> Result<(), String> {
    require_main(&window)?;
    if !open {
        *state.lookup.lock().unwrap() = Lookup::default();
        close_page(&app, &state, LOOKUP);
        return Ok(());
    }
    let page = Source {
        id: LOOKUP.into(),
        platform: "youtube".into(),
        label: "Find a channel".into(),
        url: String::new(),
        visible: false,
        skip: Vec::new(),
        off: false,
    };
    let script = YOUTUBE_CHANNEL
        .replacen("__SOURCE_ID__", &json!(LOOKUP).to_string(), 1)
        .replacen("__CHANNEL__", &json!({ "lookup": true }).to_string(), 1);
    open_page(&app, &page, Url::parse(YOUTUBE_EMPTY).unwrap(), &script)
}

/// Finds a channel and its live streams: {"found": {name, picture, streams} or null}, or {"error"}.
#[tauri::command]
async fn youtube_lookup(app: AppHandle, window: tauri::Window, state: St<'_>, url: String) -> Result<Value, String> {
    let parsed = Url::parse(&url).map_err(|e| e.to_string())?;
    let channel = youtube_channel(&parsed).ok_or("not a channel")?;
    youtube_lookup_page(app, window, state.clone(), true).await?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    {
        let mut lookup = state.lookup.lock().unwrap();
        // A newer question replaces the one before it, whose asker gets an error.
        lookup.id += 1;
        lookup.question = Some(json!({ "id": lookup.id, "channel": channel }));
        lookup.answer = Some(tx);
    }
    match tokio::time::timeout(std::time::Duration::from_secs(20), rx).await {
        Ok(Ok(answer)) => Ok(answer),
        Ok(Err(_)) => Err("replaced".into()),
        Err(_) => Ok(json!({ "error": "can't reach YouTube" })),
    }
}

fn next_lookup(shared: &Shared) -> Value {
    shared.lookup.lock().unwrap().question.take().unwrap_or(Value::Null)
}

fn finish_lookup(shared: &Shared, id: u64, result: Value) {
    let mut lookup = shared.lookup.lock().unwrap();
    if lookup.id == id {
        if let Some(answer) = lookup.answer.take() {
            let _ = answer.send(result);
        }
    }
}

#[tauri::command]
fn lookup_next(window: tauri::Window, state: St<'_>, source: String) -> Result<Value, String> {
    require_source(&window, &source)?;
    if source != LOOKUP {
        return Err("not allowed from this window".into());
    }
    Ok(next_lookup(&state))
}

#[tauri::command]
fn lookup_done(window: tauri::Window, state: St<'_>, source: String, id: u64, result: Value) -> Result<(), String> {
    require_source(&window, &source)?;
    if source == LOOKUP {
        finish_lookup(&state, id, result);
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

/// The overlay page, for the preview in the app's own window.
#[tauri::command]
fn overlay_html(window: tauri::Window) -> Result<&'static str, String> {
    require_main(&window)?;
    OVERLAY.get_file("overlay.html").and_then(|f| f.contents_utf8()).ok_or_else(|| "the overlay page is missing".into())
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

fn record_ready(app: &AppHandle, shared: &Shared, id: String, url: String, capturing: bool, error: Option<String>) {
    {
        let mut status = shared.status.lock().unwrap();
        let st = status.entry(id.clone()).or_default();
        st.capturing = Some(capturing);
        st.current_url = url;
        st.last_error = error.map(|e| e.chars().take(300).collect());
    }
    // A new page (the first one, a reload, or a channel's next stream).
    #[cfg(desktop)]
    if let (Some(window), Some(src)) = (app.get_webview_window(&format!("src-{id}")), shared.source(&id)) {
        rest(&window, false, true);
        rest_when_settled(app, window.label().to_string(), rests_undrawn(&src.platform));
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
    // The page that finds channels for the "Add YouTube" window.
    if source == LOOKUP {
        let value = match req["cmd"].as_str().unwrap_or("") {
            "lookup_next" => next_lookup(&shared),
            "lookup_done" => {
                finish_lookup(&shared, args["id"].as_u64().unwrap_or(0), args["result"].clone());
                Value::Null
            }
            _ => Value::Null,
        };
        return ([(header::CONTENT_TYPE, "application/json")], json!({ "ok": true, "value": value }).to_string()).into_response();
    }
    let known = shared.source(&source).is_some();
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
            "channel_streams" => match serde_json::from_value::<Channel>(args["channel"].clone()) {
                Ok(channel) => Ok(update_channel(app, &shared, &source, args["reading"].as_str().map(String::from), channel)),
                Err(e) => Err(e.to_string()),
            },
            // The chat page was put away with Done or Back.
            "set_visible" => {
                shared.set_visible(&source, args["visible"].as_bool().unwrap_or(false));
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
                channels: Mutex::new(HashMap::new()),
                extras: Mutex::new(Vec::new()),
                lookup: Mutex::new(Lookup::default()),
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
                        #[cfg(desktop)]
                        if let (Some(w), Some(src)) = (app.get_webview_window(&label), shared.source(id)) {
                            rest(&w, true, rests_undrawn(&src.platform));
                        }
                        shared.set_visible(id, false);
                        emit_sources(app, &shared);
                    }
                } else if label == "main" {
                    window.app_handle().exit(0);
                }
            }
            // RealLine itself rests while it's minimized, which it mostly is during a stream.
            #[cfg(windows)]
            if let (WindowEvent::Resized(_), "main") = (event, window.label()) {
                static MINIMIZED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
                let minimized = window.is_minimized().unwrap_or(false);
                if MINIMIZED.swap(minimized, Ordering::Relaxed) != minimized {
                    if let Some(main) = window.app_handle().get_webview_window("main") {
                        rest(&main, minimized, true);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            list_sources,
            check_source_url,
            add_source,
            remove_source,
            set_source_on,
            rename_source,
            set_source_visible,
            reload_source,
            get_overlay_config,
            set_overlay_config,
            send_test_message,
            clear_overlay,
            overlay_html,
            new_overlay_link,
            set_online_base,
            uninstall_info,
            uninstall_app,
            ingest,
            capture_settings,
            source_ready,
            source_notice,
            channel_streams,
            set_channel_streams,
            youtube_lookup_page,
            youtube_lookup,
            lookup_next,
            lookup_done,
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

#[cfg(test)]
mod tests {
    use super::*;

    fn live(videos: &[&str]) -> Vec<LiveStream> {
        videos.iter().map(|v| LiveStream { video: v.to_string(), title: String::new() }).collect()
    }
    fn added(plan: &StreamPlan) -> Vec<&str> {
        plan.add.iter().map(|s| s.video.as_str()).collect()
    }

    #[test]
    fn reads_every_stream() {
        let plan = plan_streams(&live(&["a", "b", "c"]), &[], None, &[]);
        assert_eq!((plan.open.as_deref(), added(&plan)), (Some("a"), vec!["b", "c"]));
        // The next check finds everything in place.
        assert_eq!(plan_streams(&live(&["a", "b", "c"]), &[], Some(("a", 0)), &[("b", 0), ("c", 0)]), StreamPlan::default());
    }

    #[test]
    fn follows_streams_starting_and_ending() {
        let plan = plan_streams(&live(&["a", "b"]), &[], Some(("a", 0)), &[]);
        assert_eq!((plan.open.as_deref(), added(&plan)), (None, vec!["b"]));
        // Missing once can be a hiccup; twice in a row is over.
        assert_eq!(plan_streams(&live(&["a"]), &[], Some(("a", 0)), &[("b", 1)]), StreamPlan::default());
        assert_eq!(plan_streams(&live(&["a"]), &[], Some(("a", 0)), &[("b", 2)]).close, ["b"]);
        assert!(plan_streams(&live(&["b"]), &[], Some(("a", 2)), &[("b", 0)]).leave);
        // Its own stream over, the other one has its page already: nothing to open.
        assert_eq!(plan_streams(&live(&["b"]), &[], None, &[("b", 0)]), StreamPlan::default());
        assert_eq!(plan_streams(&live(&["c", "b"]), &[], None, &[("b", 0)]).open.as_deref(), Some("c"));
        assert_eq!(plan_streams(&[], &[], None, &[]), StreamPlan::default());
    }

    #[test]
    fn leaves_out_what_was_unticked() {
        let skip = ["a".to_string(), "c".to_string()];
        let plan = plan_streams(&live(&["a", "b", "c", "d"]), &skip, None, &[]);
        assert_eq!((plan.open.as_deref(), added(&plan)), (Some("b"), vec!["d"]));
        let plan = plan_streams(&live(&["a", "b", "c"]), &skip, Some(("a", 0)), &[("b", 0), ("c", 0)]);
        assert!(plan.leave && plan.close == ["c"]);
    }

    #[test]
    fn keeps_the_number_of_pages_down() {
        let names: Vec<String> = (0..22).map(|n| format!("v{n}")).collect();
        let many = live(&names.iter().map(String::as_str).collect::<Vec<_>>());
        // Nothing picked yet: only the main stream.
        let plan = plan_streams(&many, &[], None, &[]);
        assert_eq!((plan.open.as_deref(), plan.add.len()), (Some("v0"), 0));
        // Picked, but more than fit: the first eight.
        let plan = plan_streams(&many, &["v0".to_string()], None, &[]);
        assert_eq!((plan.open.as_deref(), plan.add.len()), (Some("v1"), MAX_STREAMS - 1));
        // A ninth stream starts: the eight being read stay.
        let extras: Vec<(&str, u8)> = names[1..8].iter().map(|v| (v.as_str(), 0)).collect();
        assert_eq!(plan_streams(&many[..9], &[], Some(("v0", 0)), &extras), StreamPlan::default());
    }

    #[test]
    fn remembers_what_is_off() {
        // Saved by an older version: on.
        let old = r#"{"id":"1","platform":"kick","label":"Nova","url":"https://kick.com/popout/nova/chat","visible":false}"#;
        let mut src: Source = serde_json::from_str(old).unwrap();
        assert!(!src.off);
        assert!(!serde_json::to_string(&src).unwrap().contains("off"));
        src.off = true;
        assert!(serde_json::from_str::<Source>(&serde_json::to_string(&src).unwrap()).unwrap().off);
    }

    #[test]
    fn tells_channels_from_other_links() {
        let channel = |u: &str| youtube_channel(&Url::parse(u).unwrap());
        assert_eq!(channel("https://www.youtube.com/@LofiGirl/live"), Some(json!({ "path": "/@LofiGirl" })));
        assert_eq!(channel("https://www.youtube.com/results?search_query=Lofi%20Girl"), Some(json!({ "search": "Lofi Girl" })));
        assert_eq!(channel("https://www.youtube.com/live_chat?is_popout=1&v=4t4AQ15yj1M"), None);
    }
}
