# RealLine

A lightweight, portable chat capture and overlay app. It reuses Social Stream Ninja's
chat capture scripts and keeps only two parts: **Sources** (add chat sources) and a
redesigned **Chat Overlay Editor**. Status & Logs, Event Flow Editor, Remote Camera Feed,
Stream Deck and Sessions are gone.

Built with Rust + [Tauri 2](https://tauri.app). It draws its screens with the web engine
already in the operating system (WebView2 on Windows, WebKit on macOS), so there is no
bundled browser: on Windows the whole app is one ~7.7 MB `.exe` with no installer.

## Run it

Downloads are on the [Releases](https://github.com/JereD1/RealLine/releases/latest) page.

**Windows 10/11:** run `realline-setup-X.Y.Z.exe` to install RealLine with a Start menu
shortcut, or double-click the portable `realline-portable.exe`, which you can copy anywhere
(USB stick, another PC).

**macOS 11 or later:** pick `arm64` for Apple Silicon or `x64` for Intel. Open the `.dmg`
and drag RealLine to Applications, or unzip the `.zip` and run `RealLine.app` from
anywhere. The Mac build isn't notarized by Apple, so macOS blocks the first launch:
try to open it once, then go to **System Settings → Privacy & Security** and click
**Open Anyway**.

For capture to keep running in hidden chat windows on a Mac, use macOS 14 or later.
Older versions pause hidden windows after about 5 minutes, so leave those windows open
(they can sit behind other windows).

| | Windows | macOS |
|---|---|---|
| Settings | `%APPDATA%\app.realline.desktop\realline.json` | `~/Library/Application Support/app.realline.desktop/realline.json` |
| Chat site sign-ins | `%LOCALAPPDATA%\app.realline.desktop` | `~/Library/WebKit/app.realline.desktop` |

### Uninstall

In RealLine click **⋯** (top right) → **Uninstall RealLine…**:

- **Installer:** opens Windows' uninstaller (also in **Start → Uninstall RealLine** and
  **Settings → Apps**). Tick **Delete the application data** there to remove settings and sign-ins.
- **Portable exe:** deletes `RealLine.exe` and, if ticked, the settings and sign-in folders above.
- **Mac:** deletes `RealLine.app` and, if ticked, its folders in `~/Library`. If RealLine runs from
  the disk image, drag it from Applications to the Trash afterwards.

The installer's extra Start menu entry comes from `app/src-tauri/windows/installer-hooks.nsh`.

## Use it

1. **Sources** → pick a platform → enter the channel or live link. A small chat window opens;
   sign in there if the site asks. Hiding that window keeps capturing. Source windows are
   muted, so a live stream playing in them stays silent.
2. **Chat Overlay Editor** → choose a look, then adjust it. **Simple** shows the 8 settings most people
   need; **All settings** shows everything. Changes save automatically and update OBS live.
   Demo messages only show in the preview.
3. In OBS add a **Browser** source with the overlay link (**Copy link** at the top right).
   Width 600, height 800 is a good start. The top bar shows **OBS connected** once OBS
   opens it; the **?** button has step-by-step help.

### The overlay link

The link is `https://realline.netlify.app/?session=<your code>`. It works in OBS on any
computer and in any streaming app that can show a web page. RealLine sends chat to it peer-to-peer over
[VDO.Ninja](https://vdo.ninja)'s data channel; VDO.Ninja's server only connects the two
sides. RealLine has to be running. The session code is made on first launch; **Make a new
link** in the OBS help replaces it.

Without internet, `http://127.0.0.1:8789/overlay` (in the OBS help) works in OBS on the same
computer.

The page is published to Netlify from this repo on every push: `netlify.toml` runs
`app/tools/build_overlay_site.py`, which puts `app/overlay/overlay.html` (as `index.html`),
`app/ui/schema.js` and the icons into `dist/overlay-site/`. The address is `ONLINE_OVERLAY`
in `app/src-tauri/src/main.rs`.

To use your own copy of the page instead: run the script, upload `dist/overlay-site/` to any
https host, and paste its address in RealLine under OBS help (**?**) → **Host the overlay page
yourself**.

Status for each source is also readable at `http://127.0.0.1:8789/status`.

## Project layout

| Path | What it is |
|---|---|
| `app/src-tauri/src/main.rs` | Rust core: source windows, message relay, local overlay server |
| `app/src-tauri/src/shim.js` | Stand-in for the browser-extension API the capture scripts expect |
| `app/src-tauri/src/relay.html` | Hidden page that sends overlay traffic to the online overlay |
| `app/ui/` | Main window (Sources, Chat Overlay Editor). Design rules: `DESIGN.md` |
| `app/ui/schema.js` | Every overlay setting and preset; drives the editor and the overlay |
| `app/overlay/overlay.html` | The page OBS loads, from RealLine or from a web host |
| `app/capture/` | Capture scripts copied from Social Stream (generated) |
| `app/tools/sync_capture.py` | Re-copies capture scripts from an updated Social Stream checkout |
| `app/tools/build_overlay_site.py` | Builds the overlay page folder Netlify publishes (see `netlify.toml`) |
| `.github/workflows/build.yml` | Cloud build for macOS and Windows, and GitHub Releases |
| `build-mac.sh` | Builds the Mac app on a Mac |
| `RELEASE_NOTES.md` | Notes for the current version |
| `upstream/`, `ssn_app/` | Reference checkouts of Social Stream and its desktop app (not part of the app) |

## Build

### Windows

Needs Rust and the Microsoft C++ Build Tools (both already installed on this PC).

```powershell
cd app\src-tauri
cargo build --release
copy target\release\realline.exe ..\..\RealLine.exe
```

### macOS

A Mac app has to be built on a Mac. Two ways:

- **On GitHub (no Mac needed):** push this folder to a GitHub repository. In the
  **Actions** tab, run the **Build** workflow. It builds on GitHub's Mac and Windows machines
  and attaches the Windows installer and portable exe and the Mac `.dmg`/`.zip` for Apple
  Silicon and Intel to the run.
- **Releasing:** set the new version in `app/src-tauri/tauri.conf.json` and `Cargo.toml`,
  update "What's new" in [RELEASE_NOTES.md](RELEASE_NOTES.md), then push a matching tag
  (`git tag v0.1.2`, `git push origin v0.1.2`). The workflow publishes a "v0.1.2 RELEASE"
  page with the notes, the how-to picture (`docs/how-to.png`), a downloads table and all
  eight files.
- **On a Mac:** run `./build-mac.sh`. It installs what's missing (Apple's command line
  tools, the Tauri CLI) and builds a universal app and disk image into
  `app/src-tauri/target/universal-apple-darwin/release/bundle/`. Install Rust first from
  [rustup.rs](https://rustup.rs).

### Updating the capture scripts

When platforms change their chat pages, pull the latest Social Stream and refresh the
capture scripts before rebuilding:

```powershell
git -C upstream pull
python app\tools\sync_capture.py upstream
```

## License

Social Stream Ninja is GPL-3.0, and this app includes its capture scripts, so RealLine is
GPL-3.0 too. If you share the app, share its source under the same license.
