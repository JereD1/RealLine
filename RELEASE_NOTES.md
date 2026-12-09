# RealLine 0.1.1

## What's new in 0.1.1
- **Overlay link fixed.** In 0.1.0, **Copy link** gave a web address that doesn't exist yet.
  It now gives `http://127.0.0.1:8789/overlay`, which works in OBS on the same computer.
- **Host the overlay yourself.** Upload the overlay page to a web host such as Netlify, then
  paste its address under OBS help (**?**) → **Overlay web address**. Your link then works in
  OBS on any computer. RealLine checks the address and explains what's wrong if it can't use it.

RealLine is a lightweight chat capture and overlay app for live
streamers, built on Social Stream Ninja's chat capture scripts and rebuilt in Rust
(Tauri) to stay small and fast.

## Downloads

| System | File | Notes |
|---|---|---|
| Windows 10/11 | `RealLine-Windows.exe` | Portable: no installer, just run it. About 7.7 MB. |
| macOS 11+ (Apple Silicon and Intel) | `RealLine-macOS.dmg` or `RealLine-macOS.zip` | Not notarized yet; see "First launch on a Mac" below. |

## What's in it

### Clean and simple
- Two tabs, **Sources** and **Chat Overlay Editor**, in a clean dark design.
- The OBS link, a **Copy link** button and a live **OBS connected / not connected** status
  are always at the top, with step-by-step help for adding RealLine to OBS.
- Plain-language status and error messages, keyboard support throughout, and a layout
  that still works on small windows or at 200% zoom.

### Sources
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

### Chat Overlay Editor (new)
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

### OBS overlay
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

## Removed (compared with Social Stream)
Status & Logs, Event Flow Editor, Remote Camera Feed, Stream Deck setup and Sessions.

## First launch on a Mac
macOS blocks apps that aren't notarized by Apple. Open RealLine once, then go to
**System Settings → Privacy & Security** and click **Open Anyway**. You only do this once.

## Known limitations
- Tested with live Twitch, YouTube and TikTok chat. The other platforms use the same Social Stream
  capture scripts but haven't been tested in RealLine yet.
- BTTV, FFZ and 7TV emotes don't show yet.
- On macOS before version 14, hidden chat windows pause after about 5 minutes. Leave them
  open behind other windows instead.
- RealLine has to be running for the online overlay to show chat.

## License
GPL-3.0, like Social Stream Ninja, whose capture scripts RealLine includes.
