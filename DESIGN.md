# RealLine design

How RealLine looks and behaves, and why. Read this before changing the UI.

## Direction

**The original two-tab layout, in a clean, neutral dark style.** A sidebar layout with a
Home checklist was tried on 2026-12-08 and rejected: it felt generic and added a page
nobody needed. What people liked was having everything for sources on one screen and the
overlay editor one click away.

- Neutral greys, no tinted navy or glows. The only colors are the indigo accent (from the
  RT logo), status colors and the platform logos.
- Flat surfaces separated by 1 px hairlines, not boxes inside boxes.
- One accent button per screen; everything else is quiet.

## Who it's for

Streamers of any skill level. They come to do one job, usually minutes before going live:

1. **Add their chats** (Twitch, YouTube, TikTok…)
2. **Make the chat look good** on stream
3. **Put it in OBS**, and trust that it works

## Layout

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ [RT] RealLine   Sources ② ─ Chat Overlay Editor     ● OBS connected  [link] [Copy link] (?) │
├───────────────────────────────────────────────────────┬───────────────────────┤
│ Add a source                                          │ Live chat             │
│ [Twitch] [YouTube] [Kick] [TikTok] [Facebook] …       │ [Test message] Clear  │
│                                                       │ Jess: hi              │
│ Your sources                                          │ Nova: gg              │
│  tarik · Twitch  ● Listening · 12 messages  [Hide window] ⋯                  │
└───────────────────────────────────────────────────────┴───────────────────────┘

Chat Overlay Editor:  [Simple | All settings] ↶ ↷ ⋯  │  Background ▾  Width ▾   Demo chat ●
                      Looks (preview cards)           │
                      Settings                        │        live preview
                                                      │  note ·············· [Test in OBS]
```

- The OBS link, a Copy button, a live **OBS connected / not connected** status and a
  "How to add to OBS" guide (?) are always in the top bar.
- Platform tiles are always on the Sources page; clicking one opens a short form.
- Rarely used actions (reload, copy chat link, remove, copy/paste settings, reset) live in ⋯ menus.

## Research behind the details

| Finding | Source | What we do |
|---|---|---|
| Defer advanced or rarely used options to a secondary view. | [NN/g: Progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/) | The editor has **Simple** (looks + 8 key settings) and **All settings**. |
| Empty states should give a direct path to the key task. | [NN/g: Empty states](https://www.nngroup.com/articles/empty-state-interface-design/) | "No sources yet. Pick a platform above to start reading chat." |
| Streamlabs' chat box leads with pre-built styles, then simple controls, then code. | [Streamlabs Chat Box](https://streamlabs.com/obs-widgets/chat-box) | Looks first, settings second, custom CSS last. |
| With Social Stream, platform-specific setup is where people get stuck. | [SSN Platform Setup Picker](https://socialstream.ninja/docs/platform-setup-picker.html) | Each platform's form says exactly what to type, gives an example, checks it as you type and shows the page it will open. |
| Text needs 4.5:1 contrast, component boundaries 3:1, targets at least 24×24 px. | WCAG 2.2 AA (1.4.3, 1.4.11, 2.5.8) | Tokens below are checked against these. |

## Tokens

All colors are CSS variables in `app/ui/style.css`. Contrast is measured on every surface.

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--bg` | `#0b0b0d` | Window background | — |
| `--surface-1` | `#111114` | Top bar, side panels, lists | — |
| `--surface-2` | `#16161a` | Tiles, inputs, dialogs | — |
| `--surface-3` | `#1d1d22` | Hover, secondary buttons | — |
| `--line` | `#232328` | Dividers (decorative) | — |
| `--line-strong` | `#686873` | Input and control borders | ≥3:1 |
| `--text` | `#ededf0` | Main text | ≥14:1 |
| `--text-2` | `#a1a1aa` | Secondary text | ≥6.5:1 |
| `--text-3` | `#8a8a94` | Hints, captions | ≥4.9:1 |
| `--accent` | `#4f46e5` | The one primary button per screen (white text) | 6.3:1 |
| `--accent-hover` | `#4338ca` | Primary hover (darker) | 7.9:1 |
| `--accent-text` | `#a5b4fc` | Active tab line, selected look, focus ring, links | ≥8:1 |
| `--ok` / `--warn` / `--danger` | `#4ade80` / `#facc15` / `#f87171` | Status text | ≥6:1 |
| `--danger-fill` | `#dc2626` | Destructive confirm buttons (white text) | 4.8:1 |

- **Type:** system font (Segoe UI Variable on Windows, SF Pro on macOS). Body 14/20,
  secondary 13/18, captions 12/16 minimum, section headings 15 semibold, dialog titles 18.
- **Shape:** 8 px controls, 10 px tiles and lists, 14 px dialogs.
- **Depth:** flat; only dialogs, menus and toasts get a shadow.
- **Motion:** 120 ms hover, 180 ms dialogs; off when the system asks for reduced motion.
- **Targets:** buttons 34 px (30 px small), switches 40×24, nothing under 24 px.

## Components

| Component | Notes |
|---|---|
| **Tab** | Text with a 2 px accent underline when active; `aria-current="page"`. Sources shows a count. |
| **Button** | primary, secondary, ghost, danger; icon-only buttons have a tooltip and `aria-label`. |
| **Platform tile** | Logo, name, and what you'll be asked for ("Channel name", "Live stream link"). |
| **Source row** | Logo, name, platform, status in words ("● Listening · 12 messages"), Show/Hide window, ⋯ menu. A colored edge marks rows that need attention. |
| **Input** | Label above, hint below, error replaces hint (`role="alert"`). |
| **Switch / segmented control** | `role="switch"` / `role="radiogroup"`; arrow keys move between options. |
| **Look card** | Mini preview of the look; the selected one has an accent border and a check. |
| **Dialog, menu, toast** | Esc closes; menus open on click; toasts are polite live regions. |

## Copy rules

- Sentence case ("Add source", not "Add Source").
- Buttons say what happens: "Add source", "Copy link", "Remove source".
- Errors say what's wrong and how to fix it, in one or two short sentences.
- Explain a term the first time it appears: "Add a **Browser** source in OBS (Sources → + → Browser)".

## Accessibility check (WCAG 2.1 AA), 2026-12-08

Automated scan of both tabs: no text under 4.5:1 (look thumbnails are pictures and exempt),
every control has a name, no target under 24×24 px. Keyboard: tab order top bar → page,
Esc closes dialogs and menus, arrows work in menus and segmented controls. At 200% zoom the
side panels stack under the main content. Not yet tested with NVDA or VoiceOver.

## The website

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
