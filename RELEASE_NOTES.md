👉 **Keep RealLine open while you stream.** Your sources and overlay settings carry over when you update.

## What's new in this version

**v{{VERSION}}**

- **Log in to TikTok.** A new **Log in to TikTok** button opens TikTok's own login page and closes it when
  you're done. You do it once; RealLine remembers it and never sees your password. Log out any time.
- **Add YouTube by channel name.** Type a channel's name or @handle instead of pasting each stream's link.
  RealLine finds the live stream, or waits and connects by itself when the channel goes live.
- **Clearer TikTok warning.** TikTok lets logged-out viewers watch LIVE for about 15 minutes a day.
  When that runs out, RealLine now says so, instead of a vague "log in" message. Log in to keep
  reading, or it resets the next day.
- **No more false "log in" warning on TikTok.** A quiet live with no comments yet no longer
  says TikTok wants you to log in; RealLine now knows the live connection is working.
- **RealLine on your phone.** New Android app (APK) and iPhone app (IPA): add your chats and run the
  overlay link right on the phone. See the downloads below.
- **TikTok chat without logging in.** RealLine now reads TikTok LIVE chat and gifts straight from the
  live stream's data, so it works logged out. TikTok allows logged-out viewers about 15 minutes of LIVE a day;
  RealLine tells you when that runs out, and you can log in to keep going.
- **Chat pages stay out of sight.** RealLine reads each chat in the background and only asks you to
  open a chat page when a site really needs you (for example to log in). Open or close it any time
  from **⋯** on that source.
- **Keeps reading when minimized.** Windows no longer slows down hidden chat pages, and Macs don't
  put RealLine to sleep, so chat keeps coming while RealLine is in the background.
- **TikTok reconnects by itself** if its live connection goes quiet.
- **About RealLine** in **⋯** (top right): your version, the download page, and a place to report a problem.
- **New versions announce themselves.** When a new RealLine is out, a note at the top offers the download.
- Fits small windows, tablets and phones better.

![1. Add your chat · 2. Style your overlay · 3. Copy link to OBS](https://raw.githubusercontent.com/{{REPO}}/{{TAG}}/docs/how-to.png)

### 💾 Downloads

| Platform | Downloads |
|:---:|:---:|
| Windows | [Installer](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline-setup-{{VERSION}}.exe) ([ZIP](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_win_v{{VERSION}}_installer.zip)) / [Portable](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline-portable.exe) ([ZIP](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_win_v{{VERSION}}_portable.zip)) |
| macOS (Apple Silicon) | [DMG](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_mac_v{{VERSION}}_arm64.dmg) / [ZIP](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_mac_v{{VERSION}}_arm64.zip) |
| macOS (Intel) | [DMG](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_mac_v{{VERSION}}_x64.dmg) / [ZIP](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_mac_v{{VERSION}}_x64.zip) |
| Android | [APK](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_android_v{{VERSION}}_arm64.apk) |
| iPhone | [IPA](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_ios_v{{VERSION}}.ipa) (install with Sideloadly or AltStore) |

Windows 10/11, macOS 11 or newer, and Android 7 or newer. Everything is also on **[realline.netlify.app](https://realline.netlify.app)**. Not sure which Mac you have? Apple menu → **About This Mac**:
"Apple M…" is Apple Silicon, "Intel" is Intel.

**First launch on a Mac:** macOS blocks apps that aren't notarized by Apple yet. Open RealLine once, then go to
**System Settings → Privacy & Security** and click **Open Anyway**. You only do this once.

**Android:** open the APK on your phone and allow installing apps from your browser if it asks. Then tap
**Allow background use** in RealLine so chat keeps coming while your screen is locked.

**iPhone:** the IPA isn't from the App Store, so install it with [Sideloadly](https://sideloadly.io) or
[AltStore](https://altstore.io) on a computer, signing in with your own Apple ID. With a free Apple ID it
runs for 7 days, then install it again. iPhone pauses apps you're not looking at, so keep RealLine open
on screen while you stream: chat stops when you switch apps or lock the phone, and comes back when you return.

**Windows SmartScreen** may say it "protected your PC" because the app isn't code-signed yet. Click
**More info → Run anyway**.

**Chat says to log in or sign up?** That's the chat site, not RealLine. Click **Open chat page** on that
source, log in there (Instagram, Facebook, X and Discord may ask), then close the chat page. For TikTok, click
**Log in to TikTok**. RealLine remembers the sign-in.

**Uninstalling:** in RealLine click **⋯** → **Uninstall RealLine…**. With the installer you can also use
**Start → Uninstall RealLine** or **Settings → Apps → Installed apps → RealLine → Uninstall**, and tick
**Delete the application data** to remove your settings and sign-ins too. On a Mac you can also drag
RealLine from Applications to the Trash.

<details>
<summary><b>Everything RealLine does</b></summary>

#### Clean and simple
- Two tabs, **Sources** and **Chat Overlay Editor**, in a clean dark design.
- The OBS link, a **Copy link** button and a live **OBS connected / not connected** status
  are always at the top, with step-by-step help for adding RealLine to OBS.
- Plain-language status and error messages, keyboard support throughout, and a layout
  that still works on small windows or at 200% zoom.

#### Sources
- Add chat from **Twitch, YouTube, Kick, TikTok, Facebook, Instagram Live, Rumble,
  X (Twitter) and Discord**, or paste a chat link from any of the 150+ other sites
  Social Stream supports.
- Type a channel name or paste a link; RealLine checks it as you type, says what's wrong
  if it can't use it, and shows the chat page it will open.
- Each source runs in its own small window where you can sign in. **Hide** it and capture
  keeps going. These windows are muted, so a live stream (for example on TikTok) never
  plays sound.
- Every source shows whether it's listening, how many messages it has read, and what to do
  if something is wrong.
- A live chat feed shows every incoming message in one place, with emotes and emoji.
- Everything the chat shows comes through: emote-only and emoji-only messages, gifts,
  follows, subs, raids and watch streaks. When a moderator removes someone's messages,
  they disappear from the feed and the overlay too.

#### Chat Overlay Editor (new)
- **8 ready-made looks**, each shown as a small preview: Purple bubble, Frosted glass,
  Clean minimal, Neon arcade, Paper card, Side stripe, Big & bold, Terminal. Save your own
  looks too.
- **Simple** mode shows the 8 settings most people need. **All settings** shows about 50,
  in groups (layout, message box, text, name & avatar, animation, highlights, filters,
  custom CSS), with a search box.
- **Live preview** with demo chat, switchable backgrounds (checker, gameplay, dark,
  light, green screen) and preview widths that match your OBS source.
- **Undo / redo**, reset any single setting, copy and paste settings to share them.
- Changes save automatically and update OBS instantly.
- Highlights for donations, members and chosen keywords; filters for `!commands`,
  bots, platforms, events and long messages.

#### OBS overlay
- Add a Browser source with the overlay link (the **Copy link** button at the top). It works in OBS
  on any computer and in other streaming apps that show web pages. Chat goes from RealLine to the
  page peer-to-peer over VDO.Ninja; no account needed.
- **Make a new link** replaces your link if it was shared by mistake.
- Without internet, `http://127.0.0.1:8789/overlay` works in OBS on the same computer.
- Shows platform icons, badges, avatars, memberships, replies and donation amounts.
- Follows, subs and other chat events show by default; joins and likes can be turned on
  under **All settings**.

#### Removed (compared with Social Stream)
Status & Logs, Event Flow Editor, Remote Camera Feed, Stream Deck setup and Sessions.

</details>

### Known limitations
- Tested with live Twitch, YouTube and TikTok chat. The other platforms use the same Social Stream
  capture scripts but haven't been tested in RealLine yet.
- BTTV, FFZ and 7TV emotes don't show yet.
- On macOS before version 14, hidden chat windows pause after about 5 minutes. Leave them
  open behind other windows instead.
- RealLine has to be running for the online overlay to show chat.

RealLine is GPL-3.0, like Social Stream Ninja, whose chat capture scripts it includes.
