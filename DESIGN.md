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

- **Type:** Inter, in the app itself (`app/ui/fonts/`, SIL Open Font License) so it looks the same offline.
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

*This is the website as it is now. It gets the look above together with the new app; the design for it is
approved.*

The app is quiet on purpose. The website (`app/site/`) has the opposite job: be remembered. It has
its own look, and these rules keep it in one piece.

**The idea: a metro map.** Every platform is a colored line. They all join RealLine's one indigo
line, which leaves the badge, runs down the page through three stops, opens into the indigo phone
block, and splits again into one line per device. The line always means something: it is the path
your chat takes. Don't use it as decoration.

| Token | Value | Use |
|---|---|---|
| `--ground` | `#0b0b0d` | Page, the same near-black as the app |
| `--ink` / `--ink-2` | `#f4f4f7` / `#aeaeb9` | Text / secondary text (8:1 or more on the ground) |
| `--line` | `#5b54f0` | RealLine's line, the main button, the phone block. The app's indigo made a little brighter: 3.7:1 on the page, and white text on it is 5.3:1 |
| `--bed` | `#2b2b3a` | The part of the line you haven't reached yet |
| `--surface` / `--rule` | `#1d1d22` / `#2a2a31` | Download buttons / hairlines between rows |
| `--night` | `#060a26` | The looks section |

A light version was tried on 2026-12-24 and turned down: the website is dark, like the app.

Platform line colors are in `COLORS` in `site.js`; they are used for the lines only.

- **Type:** Radio Canada Big (drawn for a broadcaster, SIL Open Font License), served from
  `app/site/fonts/`. Headings 640, tight (-0.035em), up to 124 px. No small labels above headings.
- **Shape:** round line ends, so buttons and tags are full pills; pictures 18 px.
- **Depth:** no shadows and no glows. App pictures are dark like the page, so they sit on the dusk
  artwork to stand out.
- **Stops:** white circles with an indigo ring. Numbers only for the three steps, which are in order.
- **Motion:** the lines draw in once; each sample message then rides its line through the badge and
  lands on the stream; the page line grows as you scroll. Everything stops off screen, with Pause,
  and when the system asks for reduced motion.
- **Pictures:** the stream is the real overlay page over our own 3D loops (`dusk.mp4`, `night.mp4`,
  `cat.mp4`, made in Blender for this site). App pictures are real screens with sample data; phones
  get phone-size ones (`*-phone.webp`).
- **Small screens (under 1080 px):** the map turns to run downwards and the line moves to the left edge.
- **Overlay links must stay light:** nothing from the website may load when the address has a session
  code. Videos start from `data-src`, pictures are lazy.

## Not yet

- Light theme following the system setting.
- Translations.
