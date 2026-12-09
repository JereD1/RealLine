👉 **Keep RealLine open while you stream.** Your sources and overlay settings carry over when you update.

## What's new in this version

**v{{VERSION}}**

- **Windows installer.** Install RealLine with a Start menu shortcut, or keep using the portable exe.
- **Separate Mac downloads** for Apple Silicon (M1 and newer) and Intel Macs.
- **Overlay link fixed.** In 0.1.0, **Copy link** gave a web address that doesn't exist. It now gives
  `http://127.0.0.1:8789/overlay`, which works in OBS on the same computer.
- **Host the overlay online.** Upload the overlay page to a web host such as Netlify, then paste its
  address under OBS help (**?**) → **Overlay web address**. Your link then works in OBS on any computer.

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
- Add a Browser source with the overlay link (the **Copy link** button at the top).
  `http://127.0.0.1:8789/overlay` works in OBS on the same computer, with no internet needed.
- **Online overlay:** with the overlay page hosted on the web (for example on Netlify), paste
  its address under OBS help → **Overlay web address**. Your link then works in OBS on any
  computer and in other streaming apps that show web pages. Chat goes from RealLine to the
  page peer-to-peer over VDO.Ninja; no account needed.
- **Make a new link** replaces the online link if it was shared by mistake.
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
