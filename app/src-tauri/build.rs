fn main() {
    println!("cargo:rerun-if-changed=../capture");
    println!("cargo:rerun-if-changed=../overlay");
    println!("cargo:rerun-if-changed=src/shim.js");
    println!("cargo:rerun-if-changed=src/relay.html");
    println!("cargo:rerun-if-changed=src/tiktok-live.js");
    println!("cargo:rerun-if-changed=src/android-bridge.js");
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
            "set_source_visible",
            "reload_source",
            "get_overlay_config",
            "set_overlay_config",
            "send_test_message",
            "clear_overlay",
            "new_overlay_link",
            "set_online_base",
            "uninstall_info",
            "uninstall_app",
            "background_status",
            "allow_background",
            "open_link",
            "ingest",
            "capture_settings",
            "source_ready",
            "source_notice",
        ]),
    ))
    .expect("failed to run tauri-build");
}
