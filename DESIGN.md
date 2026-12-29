# RealLine design

How RealLine looks and behaves, and why. Read this before changing the UI.

## Direction

**"Dark classic": the calm, dark look of big apps people already know, like Twitch and YouTube.**
A list on the left, the work in the middle, chat or settings on the right. Nothing themed, no
unusual controls, one accent color. (Chosen by the owner on 2026-12-29. A metro map and a mixing
desk were turned down as too themed, and so was a light version.)

- Three steps of dark grey tell parts of the window apart, not boxes and lines.
- The only colors are the indigo accent, the platform logos, chatters' names and status.
- One accent button per screen: **Copy OBS link**. Everything else is grey.
- The overlay itself is always in view, on a picture of a stream, as it looks in OBS.
- The advanced overlay editor is what opens first. Freedom over simplicity: every setting is
  there, **Simple** is one click away.

## Who it's for

Streamers of any skill level. They come to do one job, usually minutes before going live:

1. **Add their chats** (Twitch, YouTube, TikTok…)
2. **Make the chat look good** on stream
3. **Put it in OBS**, and trust that it works

## Layout

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ [RT] RealLine      ( ⌕ Add a chat: type a channel name… )   ● OBS connected (Copy OBS link) │
├──────────────┬──────────────────────────────────────────────┬────────────────┤
│ Chats        │  ┌ the overlay, as it is on stream ───────┐  │ Live chat      │
│ Overlay      │  │                                        │  │ marco: hi      │
│              │  └────────────────────────────────────────┘  │ aurora: gg     │
│ Your chats   │  Your overlay        (Test message) (Edit)   │                │
│  novaplays ●312  what needs a look, if anything            │                │
│  Nova Plays ●148 Looks: ▣ ▣ ▣ ▣                            │ [test message] │
│ Set up OBS   │                                              │                │
│ Help         │  On Overlay: background, width, demo chat;   │ On Overlay:    │
│              │  all looks                                   │ every setting  │
└──────────────┴──────────────────────────────────────────────┴────────────────┘
```

- **One box adds every chat.** A name is looked for on YouTube, Twitch, Kick, TikTok and Instagram at
  once; a link goes to its own platform. Whoever would rather be asked picks the platform first.
- **A chat's row is a button.** It opens a menu with what the chat is doing in a sentence, the switch
  to turn it off, and everything else. If something helps (a log-in, a look at the page), that comes first.
- **What needs a look** also shows under the overlay on Chats, with its button.
- The middle column scrolls; the sides stay.

| Width | What changes |
|---|---|
| 900 px and up | Three columns |
| 700 to 899 px (tablets held upright) | The right side goes below the middle |
| Under 700 px, or a phone on its side | One page at a time: Chats, Live chat, Overlay, with buttons at the bottom (at the left edge on its side). All settings is a page on top of Overlay; the phone's back button leaves it. Menus come up from the bottom. |

## Tokens

All colors are CSS variables in `app/ui/style.css`. Contrast is measured on the surfaces they're used on.

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--ground` | `#0f0f11` | Middle column, insides of fields | |
| `--panel` | `#17171a` | Top bar, left list, right side | |
| `--raised` | `#222226` | Notices, dialogs, the list under the search box | |
| `--btn` / `--btn-hover` | `#2b2b31` / `#3a3a41` | Grey buttons, menus, the page you're on | |
| `--hover` | `#26262b` | A row under the mouse | |
| `--line` | `#2b2b31` | The few dividers there are | |
| `--edge` | `#686873` | Borders of fields | 3:1 or more |
| `--text` / `--text-2` / `--text-3` | `#f1f1f3` / `#a9a9b2` / `#8e8e98` | Text / secondary / placeholders | 13:1 / 6:1 / 5:1 or more |
| `--accent` / `--accent-hover` | `#5b54f0` / `#655eff` | The main button, switches that are on (white on it) | 5.3:1 / 4.6:1 |
| `--accent-text` | `#a5a1ff` | Links, focus rings, the look in use | 7:1 or more |
| `--slider` | `#7b75ff` | Sliders, ticked boxes | |
| `--ok` / `--live` / `--warn` / `--danger` | `#3ecf7a` / `#f04747` / `#ffc94d` / `#ff9a94` | OBS connected / a chat being read / needs a look / went wrong | Never color alone: words say it too |

- **Type:** Inter 4, in the app itself (`app/ui/fonts/`, SIL Open Font License) so it looks the same offline.
  The file comes from Blender, whose copy uses number-column digits, a wide hyphen and a barred I by default;
  ours points those characters back at Inter's normal ones. The website has a copy with Latin letters only.
  14/20 for text, 13 for details, 16/600 for headings, 20/650 for page titles. Phones: 15 to 16.
- **Shape:** buttons are pills (36 px high, 44 or more for fingers), fields and rows 8 px, pictures and
  menus 12 px, dialogs 16 px.
- **Depth:** flat. Only what floats (dialogs, menus, messages) has a shadow.
- **Motion:** 120 ms on hover, 160 ms for dialogs, nothing when the system asks for reduced motion.
- **Picture:** `lake.webp`, our own Blender scene, stands in for a stream. Kept small on purpose.

## Memory

RealLine runs next to a game and OBS, so every page and picture has to earn its place.

- The preview is the overlay page inside the app's own page (`srcdoc`), not a page from the overlay
  server. That saves about 40 MB. It gets chat by `postMessage`.
- While RealLine is minimized, or on another page on a phone, the preview is let go and new chat lines
  wait undrawn.
- The live chat keeps 150 messages. Measure before and after when something is added here.

## Copy rules

- Sentence case ("Add a chat", not "Add Chat").
- Buttons say what happens: "Copy OBS link", "Rename", "Turn on again".
- Errors say what's wrong and how to fix it, in one or two short sentences.
- "Chat" is the word for what people add. ("Source" is OBS's word, and only used for OBS.)
- Explain a term the first time it appears: "In OBS, find the **Sources** box, click **+** and choose **Browser**."

## Accessibility check (WCAG 2.1 AA), 2026-12-29

Automated check of every page, menu and dialog: no text under 4.5:1, every control has a name, nothing
under 24×24 px (40 px on touch screens, not counting switches, whose whole row can be tapped). Keyboard:
the box to add chats comes first (also with `/`), then the left list, the middle and the right side; Esc
closes menus, dialogs and the box; arrows move in menus, radio groups and the box's list. Not yet tested
with NVDA or VoiceOver.

## The website

The website (`app/site/`) looks like the app: the same greys, one accent, the same type. It has one job:
say what RealLine is, show it, and hand over the right file. (Chosen by the owner together with the app's
design. The metro-map website from 2026-12-24 is in the history.)

- **One idea per section:** a heading of a few words, a sentence or two, one picture. No small labels
  above headings, no rows of feature cards.
- **Order:** what it is and the button for your device, the app, the platforms, add a chat, looks, every
  setting, the link in OBS, phones, downloads, questions.
- **Colors:** the app's tokens. Running text is a little lighter than in the app (`#b4b4bd`), because
  there is more of it to read. The accent is for the download button and links.
- **Type:** Inter. The title is 40 to 68 px, headings 28 to 40, text 17/27, small text 15/22.
- **Space:** 1120 px wide, 76 to 120 px between sections. Pictures have 14 px corners, buttons are pills.
- **Pictures** are real screens with sample chats, taken at twice their size from the app's pages in a
  browser (`app/tools/ui_dev.py`). Phones get the app's phone screens. Take them again when the app's look
  changes. `social.png` is what shows when someone shares the link.
- **Motion:** only the looks demo moves. It's the real overlay page over our own lake (`lake.mp4`, made in
  Blender). It runs while it's on screen, has a Pause button, and stands still when the system asks for
  reduced motion.
- **Downloads** point at the files in the newest GitHub release, with the visitor's own device first. If
  GitHub doesn't answer, the buttons open the release page.
- **Overlay links must stay light:** nothing from the website may load when the address has a session
  code. Pictures are lazy, the video starts from `data-src`, the font is only fetched by the script in
  `head.html` and has its own name (`RealLine Inter`), so an overlay that uses Inter doesn't load it.

Checked on 2026-12-29 at 21 sizes from 320 to 2560 px: nothing past the edges, no text under 5:1, every
control named and reachable with the keyboard, works without JavaScript. About 0.3 MB before scrolling;
on a mid-range phone with 4G the first picture is there after about a second, and nothing moves while loading.

## Not yet

- Light theme following the system setting.
- Translations.
