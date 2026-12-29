fn main() {
    println!("cargo:rerun-if-changed=../capture");
    println!("cargo:rerun-if-changed=../overlay");
    println!("cargo:rerun-if-changed=src/shim.js");
    println!("cargo:rerun-if-changed=src/relay.html");
    println!("cargo:rerun-if-changed=src/tiktok-live.js");
    println!("cargo:rerun-if-changed=src/youtube-channel.js");
    println!("cargo:rerun-if-changed=src/mobile-bridge.js");
    println!("cargo:rerun-if-changed=../ui");

    // Declaring the app's commands lets capabilities grant them per window.
    // Chat windows (remote sites) get only the three capture commands.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "app_info",
            "list_sources",
            "check_source_url",
            "add_source",
            "remove_source",
            "set_source_on",
            "rename_source",
            "set_source_visible",
            "reload_source",
            "get_overlay_config",
            "set_overlay_config",
            "send_test_message",
            "clear_overlay",
            "overlay_html",
            "new_overlay_link",
            "set_online_base",
            "uninstall_info",
            "uninstall_app",
            "background_status",
            "allow_background",
            "open_link",
            "tiktok_account",
            "tiktok_login",
            "tiktok_logout",
            "ingest",
            "capture_settings",
            "source_ready",
            "source_notice",
            "channel_streams",
            "set_channel_streams",
            "youtube_lookup_page",
            "youtube_lookup",
            "lookup_next",
            "lookup_done",
        ]),
    ))
    .expect("failed to run tauri-build");

    // iPhone: RealLine's Swift code (ios/) holds the chat pages, like android/ does on Android.
    #[cfg(target_os = "macos")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios") {
        link_ios_plugin();
    }
}

/// Builds the Swift package in ios/ and links it into the app. The package builds against
/// Tauri's own Swift library, copied next to it into ios/.tauri/ (not kept in git).
#[cfg(target_os = "macos")]
fn link_ios_plugin() {
    use std::path::Path;
    fn copy_dir(from: &Path, to: &Path) {
        std::fs::create_dir_all(to).expect("create ios/.tauri");
        for entry in std::fs::read_dir(from).expect("read Tauri's Swift library").flatten() {
            let name = entry.file_name();
            if matches!(name.to_str(), Some(".build" | "Tests" | "Package.resolved")) {
                continue;
            }
            let path = entry.path();
            if path.is_dir() {
                copy_dir(&path, &to.join(&name));
            } else {
                std::fs::copy(&path, to.join(&name)).expect("copy Tauri's Swift library");
            }
        }
    }
    let tauri_api = std::env::var("DEP_TAURI_IOS_LIBRARY_PATH").expect("tauri didn't say where its Swift library is");
    let dest = Path::new("ios/.tauri/tauri-api");
    let _ = std::fs::remove_dir_all(dest);
    copy_dir(Path::new(&tauri_api), dest);
    println!("cargo:rerun-if-changed=ios/Package.swift");
    println!("cargo:rerun-if-changed=ios/Sources");
    tauri_utils::build::link_apple_library("RealLineCapture", "ios");
}
