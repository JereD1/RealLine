👉 **Keep RealLine open while you stream.** Your sources and overlay settings carry over when you update.

## What's new in this version

**v{{VERSION}}**

- **Fixed: the top bar sometimes showed `http://127.0.0.1:8789/overlay`** instead of your online link.
  On some PCs RealLine's window opened before the app had finished starting, so **Copy link** copied
  that local link and the overlay editor showed default settings. The window now waits for the app,
  and the editor never saves over your style before it has loaded.
- **Uninstall from inside the app.** Click **⋯** (top right) → **Uninstall RealLine…**. It works for
  the installer, the portable exe and the Mac app, and can also delete your sources, overlay style and
  chat sign-ins. The installer also adds **Uninstall RealLine** to the Start menu.
- **Reload source works again.** It used to keep loading forever.
- **TikTok tells you what's wrong.** If TikTok wants you to log in, shows a security check, has comments
  turned off or the LIVE has ended, the source says so in plain words instead of "Listening" with no
  messages. For a log-in, click **Open window**, log in, then hide the window.
- **A chat that can't connect says so.** After 20 seconds it asks you to open its window instead of
  showing "Connecting…" forever.
- **Opening RealLine twice brings back the open window** instead of starting a second copy, which could
  mix up your sources and overlay link.
- Your overlay link works anywhere: **Copy link** gives `https://realline.netlify.app/?session=…`.
  No internet? `http://127.0.0.1:8789/overlay` still works in OBS on the same computer.

![1. Add your chat · 2. Style your overlay · 3. Copy link to OBS](https://raw.githubusercontent.com/{{REPO}}/{{TAG}}/docs/how-to.png)

### 💾 Downloads

| Platform | Downloads |
|:---:|:---:|
| Windows | [Installer](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline-setup-{{VERSION}}.exe) ([ZIP](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_win_v{{VERSION}}_installer.zip)) / [Portable](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline-portable.exe) ([ZIP](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_win_v{{VERSION}}_portable.zip)) |
| macOS (Apple Silicon) | [DMG](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_mac_v{{VERSION}}_arm64.dmg) / [ZIP](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_mac_v{{VERSION}}_arm64.zip) |
| macOS (Intel) | [DMG](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_mac_v{{VERSION}}_x64.dmg) / [ZIP](https://github.com/{{REPO}}/releases/download/{{TAG}}/realline_mac_v{{VERSION}}_x64.zip) |

Windows 10/11 and macOS 11 or newer. Not sure which Mac you have? Apple menu → **About This Mac**:
"Apple M…" is Apple Silicon, "Intel" is Intel.

**First launch on a Mac:** macOS blocks apps that aren't notarized by Apple yet. Open RealLine once, then go to
**System Settings → Privacy & Security** and click **Open Anyway**. You only do this once.

**Windows SmartScreen** may say it "protected your PC" because the app isn't code-signed yet. Click
**More info → Run anyway**.

**Chat says to log in or sign up?** That's the chat site, not RealLine. Click **Show window** on that
source, log in there (TikTok, Instagram, Facebook, X and Discord may ask), then **Hide window**. RealLine
remembers the sign-in.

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
