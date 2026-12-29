# RealLine

**Free live chat overlay for streamers.** RealLine reads your live chat from TikTok, YouTube,
Twitch, Kick, Facebook, Instagram, Rumble, X, Discord and more, and shows it on stream in OBS
(or any streaming app that can show a web page) in the style you pick.

**[Download RealLine](https://github.com/JereD1/RealLine/releases/latest)** for Windows and Mac.

- **One app for every platform.** Add your channels and all chat lands in one overlay and one live feed.
- **TikTok LIVE chat and gifts**, read straight from the stream. Click **Log in to TikTok** once on TikTok's
  own page; without a login, TikTok allows about 15 minutes of LIVE a day.
- **YouTube by channel name.** Add your channel once and RealLine finds all its live streams by itself, also when several run at once. Tick the ones you want.
- **Style it in seconds.** Pick a look, then change colours, fonts, sizes and animations with a live preview.
- **One link for OBS.** Copy it once; it works in OBS on any computer and updates live as you edit.
- **Small and private.** About 8 MB, no account, no ads. Chat goes from RealLine to your overlay
  peer-to-peer and isn't stored anywhere online.
- **Free and open source** (GPL-3.0), built on [Social Stream Ninja](https://socialstream.ninja)'s
  chat capture.

RealLine is a lightweight take on Social Stream Ninja with just two pages: **Chats** (what it
reads) and **Overlay** (how it looks on stream). It's built with Rust + [Tauri 2](https://tauri.app)
and draws its screens with the web engine already in the operating system (WebView2 on Windows,
WebKit on macOS), so there is no bundled browser: on Windows the whole app is one small `.exe`.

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

In RealLine click **Help** → **Uninstall RealLine**:

- **Installer:** opens Windows' uninstaller (also in **Start → Uninstall RealLine** and
  **Settings → Apps**). Tick **Delete the application data** there to remove settings and sign-ins.
- **Portable exe:** deletes `RealLine.exe` and, if ticked, the settings and sign-in folders above.
- **Mac:** deletes `RealLine.app` and, if ticked, its folders in `~/Library`. If RealLine runs from
  the disk image, drag it from Applications to the Trash afterwards.

The installer's extra Start menu entry comes from `app/src-tauri/windows/installer-hooks.nsh`.

## Use it

1. Type your channel name in the box at the top, or paste a link. RealLine looks for the name on
   YouTube, Twitch, Kick, TikTok and Instagram; click **Add** on yours. It opens that chat page
   out of sight and reads it. For YouTube, RealLine waits until the channel goes live. Chat pages
   are muted, so a live stream playing in them stays silent.
   Click a chat in the list to turn it off, rename it, reload it or remove it. If a site needs you
   to log in, RealLine says so: choose **Open chat page**, log in, then close the page. For TikTok,
   choose **Log in to TikTok**: TikTok's own login page opens and closes by itself when you're done.
2. **Overlay** → choose a look, then change any of the 51 settings. **Simple** shows the 8 most
   people need. Changes save automatically and update OBS live. Demo messages only show in the preview.
3. In OBS add a **Browser** source with the overlay link (**Copy OBS link** at the top right).
   Width 600, height 800 is a good start. The top bar shows **OBS connected** once OBS
   opens it; **Set up OBS** has step-by-step help.

### The overlay link

The link is `https://realline.netlify.app/?session=<your code>`. It works in OBS on any
computer and in any streaming app that can show a web page. RealLine sends chat to it peer-to-peer over
[VDO.Ninja](https://vdo.ninja)'s data channel; VDO.Ninja's server only connects the two
sides. RealLine has to be running. The session code is made on first launch; **Make a new
link** under **Set up OBS** replaces it.

Without internet, `http://127.0.0.1:8789/overlay` (under **Set up OBS**) works in OBS on the same
computer.

The page is published to Netlify from this repo on every push: `netlify.toml` runs
`app/tools/build_overlay_site.py`, which puts `app/overlay/overlay.html` (as `index.html`),
`app/ui/schema.js` and the icons into `dist/overlay-site/`. The address is `ONLINE_OVERLAY`
in `app/src-tauri/src/lib.rs`.

The same address without a session code shows the RealLine website (`app/site/`). The script adds
it to the overlay page, so overlay links and OBS never show it.

To use your own copy of the page instead: run the script, upload `dist/overlay-site/` to any
https host, and paste its address in RealLine under **Set up OBS** → **Host the overlay page
yourself**.

Status for each source is also readable at `http://127.0.0.1:8789/status`.

## Project layout

| Path | What it is |
|---|---|
| `app/src-tauri/src/lib.rs` | Rust core: source windows, message relay, local overlay server (`main.rs` starts it on desktop) |
| `app/src-tauri/src/tiktok-live.js` | Reads TikTok LIVE chat and gifts from the stream's data |
| `app/src-tauri/src/youtube-channel.js` | Finds which live streams a YouTube channel has on and opens their chats |
| `app/src-tauri/android/` | Android: chat pages, background service (built by `.github/workflows/android.yml`) |
| `app/src-tauri/src/shim.js` | Stand-in for the browser-extension API the capture scripts expect |
| `app/src-tauri/src/relay.html` | Hidden page that sends overlay traffic to the online overlay |
| `app/ui/` | Main window (Chats, Overlay). Design rules: `DESIGN.md` |
| `app/ui/schema.js` | Every overlay setting and preset; drives the editor and the overlay |
| `app/overlay/overlay.html` | The page OBS loads, from RealLine or from a web host |
| `app/site/` | The website at realline.netlify.app: text, styles, downloads, the line map and the looks demo (see "The website" in `DESIGN.md`) |
| `app/capture/` | Capture scripts copied from Social Stream (generated) |
| `app/tools/sync_capture.py` | Re-copies capture scripts from an updated Social Stream checkout |
| `app/tools/ui_dev.py` | Shows the app's screens in a browser, without building the app |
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
  page with the notes, their pictures (`docs/release/`), a downloads table and all the files.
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

RealLine is free software under the [GNU GPL v3](LICENSE). Social Stream Ninja is GPL-3.0, and
this app includes its capture scripts, so RealLine is GPL-3.0 too. If you share the app, share
its source under the same license.
