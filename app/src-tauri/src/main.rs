// Desktop entry point. The app itself is in lib.rs, which the Android build also uses.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    realline_lib::run()
}
