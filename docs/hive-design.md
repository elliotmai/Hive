# Hive design

Hive is the household's home screen: a phone in a pocket, a laptop, a tablet
in the kitchen and a TV. Since 2026-12-31 it looks like **Rain City**: a rainy
painted city at night where every app is a place (Eli picked it: "Love the rain
city!!"). It is always night. The **Fridge Board is the exception**: it keeps
its own light and dark look, from `src/styles/board-tokens.css`.

Tokens live in `src/styles/tokens.css`. `rain.css` is Hive's own look (home,
menus, curtain, clock screen), `shell.css` the frame every built-in app
shares, `tv.css` the TV. Nothing else should pick its own color, size, radius
or timing.

## Principles

1. **A lamp is lit only where something is waiting.** App icons and chores are
   paper lanterns. A count lights the lamp; nothing waiting, it stays dark.
   Ticking a chore sends its lantern up over the rooftops (`lantern.js`).
2. **Read across the room.** The clock, tonight's dinner and counts are the
   largest things on any screen. Everything else steps down clearly.
3. **The painting stays behind.** Text sits on dark panels (`--panel`), never
   straight on a painting except the clock and icon names, which have a scrim.
4. **Materials, not cards.** Tabs are neon shop signs, main buttons are
   lanterns, Needs you is paper mail, the dock is a wooden shelf, an app opens
   through a noren curtain (`Launch.jsx`).
5. **Little moves on its own.** Only the rain on the glass (14 CSS drops, off
   in Wallpaper & home screen) and the TV. `prefers-reduced-motion` stops
   both and turns the curtain into a fade. Never canvas `shadowBlur`: it
   froze iPhones.
6. **Plain words, sentence case.** No all-caps labels. No gold or brass.

## Type

**Kaisei Decol** 700 (`--font-display`, `--font-clock`) for the clock, titles
and big numbers; **Zen Maru Gothic** 500, 700 and 900 (`--font`) for
everything else. Both are self-hosted Latin subsets in `public/rain/`. The
Fridge Board keeps Atkinson Hyperlegible and Barlow Semi Condensed.

| Token | Size | Use |
| --- | --- | --- |
| `--t-xs` | 12px | Captions under a row, freshness |
| `--t-sm` | 14px | Secondary lines, section labels |
| `--t-md` | 16px | Body, rows, inputs (16px stops iOS zoom) |
| `--t-lg` | 20px | Sheet and zone titles |
| `--t-xl` | 28px | Big numbers in widgets |
| `--t-2xl` | 40px | The largest numbers |
| `--t-clock` | clamp(44px, 7vw, 96px) | The clock |

## Color

| Token | Value | Role |
| --- | --- | --- |
| `--bg` | `#0f1f2b` | Behind everything |
| `--surface` / `--sunken` | `#162d3a` / `#0a1722` | Panels, rows, sheets / inputs, tracks |
| `--ink` / `--muted` | `#f1f7f3` / `#b4ccd0` | Text / secondary text |
| `--line` | `#2f4a57` | Hairlines |
| `--honey` | `#8ff3ec` aqua | Focus, selection (the old name is kept) |
| `--lantern` | `#ff9458` | Lit lamps, main buttons |
| `--neon` | `#ff62ad` | The chosen tab, notices |
| `--paper` | paper white-green | Mail |
| `--farm` `--kitchen` `--ahead` | green, pink, blue | Which app a line is from |
| `--late` `--warn` | rose, peach | Late or destructive, not updating |
| `--on` | `#0b1c26` | Text on any bright fill |

An app's own color comes from the catalog as `--app-base`; `--app` is a
lighter version of it that reads at night. Text on `var(--app)` is
`var(--on)`, never white. Whose move it is: pink for you, peach for Claude,
aqua for done (the TV and Brain).

Paintings: `src/hive/shell/places.js` says which one each app stands in.

## Space and shape

Spacing steps of 4: `--s1` 4, `--s2` 8, `--s3` 12, `--s4` 16, `--s5` 24,
`--s6` 32, `--s7` 48.

Radii follow hierarchy, smallest inside, largest outside: `--r-xs` 6 (checks,
tags), `--r-sm` 10 (buttons, inputs, rows), `--r-md` 16 (widgets, zones on
the fridge tablet, lists), `--r-lg` 24 (sheets, dock). App icons are
paper lanterns with dark caps.

Tap targets are 44px or more everywhere (40px only on the small Fire tablet
layout, where the whole board must fit one screen).

## Motion

| Token | Value | Use |
| --- | --- | --- |
| `--d-press` | 90ms | Press-in on any button |
| `--d-quick` | 160ms | Color and state changes, checks |
| `--d-move` | 240ms | Menus, folders, sheets in |
| `--ease-out` | cubic-bezier(.2, 0, 0, 1) | Things arriving |
| `--ease-in` | cubic-bezier(.4, 0, 1, 1) | Things leaving |

| `--d-settle` | 300ms | A tile sliding into its new place (FLIP), a dropped icon settling |

Pages and stacks don't use durations: pages ride a critically damped spring
(response 0.42s, `pager.js`) from wherever the finger let go, so a flick and a
slow drag both land naturally and can be caught mid-flight. Only `transform`
and `opacity` animate.

Press feedback is a 0.96 scale and a darker tone, never a bounce. Edit mode
shows a dashed outline around each tile and the remove buttons; icons hold
still.

## Focus

Every focusable element shows a 3px `--honey` outline, 2px out, on
`:focus-visible`. A focused app icon also lifts (grows 8% and floats), like a
focused poster on a TV.
