# GameOS

A gaming desktop that runs in a browser tab — built for high refresh rates.

Inspired by [kingdudely/os-in-browser](https://github.com/kingdudely/os-in-browser) and its rewrite [os-in-browser-pro](https://github.com/j31005184-source/os-in-browser-pro), which stream a whole desktop from a GitHub Actions runner over WebRTC. GameOS keeps the idea of a desktop in a tab but makes it local-first and gaming-first: there is no runner, no tunnel and no video encoding in the way. The shell, the games and the display pipeline all run from this page, and every game schedules itself on the browser's frame clock.

That means the frame rate you see is the refresh rate your display and browser actually give the tab — including 120 Hz on a ProMotion screen — with no stream latency or compression in between. If you want the runner-streamed desktop for installed PC games, that is the natural next mode to add (see the roadmap in the app).

## What is here

- **A desktop shell** with a top bar, dock, draggable windows, minimise, close, and a focus mode that gives one window the whole screen. On phones windows become full-screen cards automatically.
- **Four real games**, not demos:
  - **Neon Arena** — twin-stick wave survival. Keyboard/mouse, gamepad, or two on-screen thumb sticks.
  - **Hyper Breaker** — brick breaker with sub-stepped ball physics, multi-ball and paddle power-ups.
  - **Neon Serpent** — a smooth continuous snake that turns instead of hopping cells, with spine-based self collision.
  - **Reflex Range** — a 30 second aim trainer that measures reaction time from the frame a target appears to the frame it is hit. Supports mouse, touch and a gamepad crosshair (right stick aims, A fires).
- **Display** — the tuning desk: live refresh clock, raw rAF rate, frame-time graph, frame cap for games (Auto / 60 / 90 / 120 / 144 / 165 / 240), render scale (50–100%), performance mode, FPS readout and a refresh glide test.
- **Settings** — accent colours, three wallpapers, sound toggle, score reset, settings restore, shortcuts and device details.
- **High-refresh plumbing** — one shared `requestAnimationFrame` ticker measures the real display clock and drives every game; a fixed-schedule `Pacer` makes a cap hold its average instead of drifting to native; physics is delta-timed and sampled so 60 Hz and 240 Hz behave the same.
- **Gaming inputs** — Gamepad API support across the games, pointer lock-free pointer aim, custom crosshair, touch twin-sticks, safe-area insets, and no blocking dialogs.
- **Local-first** — no build step, no dependencies, no network requests. Best scores and settings live in `localStorage`.

## Using it

Open `index.html` (the Run button in FreeMilk opens the preview), or serve the folder with any static server:

```bash
python3 -m http.server 8080
```

It also deploys as-is to GitHub Pages, Netlify, Cloudflare Pages or any static host.

- On desktop: click the targets / hold fire with **Space** or the mouse; **WASD** or arrows move; double-click a title bar (or use its expand button) for focus mode; **Esc** leaves it.
- On a phone: touch controls are built in — left half moves, right half aims and fires; touch-drag steers the serpent; tap targets in Reflex Range.
- Gamepads: left stick moves, right stick aims, A/trigger fires. In Reflex Range, A starts a run and fires the crosshair.

The **perf pill** in the top bar shows the measured display clock and live FPS. Tap it to hide or show the FPS readout. If the browser caps the tab at 60 Hz, the pill says so — keep the tab in front and avoid Low Power Mode. Background tabs and some in-app browsers cap `requestAnimationFrame` regardless of the panel's refresh rate.

## Files

```
index.html            shell markup, boot screen, launcher, dock, toasts
styles.css            themeable desktop, games, windows, graph and safe areas
js/main.js            boot sequence, launcher, dock, coarser stats, app registry
js/core/ticker.js     shared rAF clock, Hz measurement, frame pacer
js/core/gamekit.js    Stage, GameLoop, keys, gamepad, particles, overlays
js/core/wm.js         window manager, focus, focus mode, drag, app lifecycle
js/core/store.js      settings, scores, stats and defaults
js/core/audio.js      synthesised WebAudio sound effects
js/core/icons.js      inline line icons
js/apps/display.js    Hz, FPS graph, cap, render scale, performance controls
js/apps/settings.js   appearance, sound, resets, device info
js/games/arena.js     Neon Arena
js/games/breaker.js   Hyper Breaker
js/games/serpent.js   Neon Serpent
js/games/reflex.js    Reflex Range
```

## Notes on "display speed Hz"

The Hz shown in GameOS is measured from the timestamps of `requestAnimationFrame` callbacks and snapped to common clocks (60, 90, 120, 144, 165, 240). It is the rate the browser is actually delivering frames to this tab — not a claim about the panel's specification. On a 120 Hz iPhone with ProMotion, Safari can deliver 120 Hz to a foreground tab; in-app browsers, Low Power Mode and background tabs may report 60. The Display app shows both the snapped clock and the raw measured rate so you can tell the difference.

For games, performance mode is on by default: it removes backdrop blur, glow shadows and UI animation so frames go to the game. If you want the glass look, turn it off in Display. The frame cap is a ceiling for game rendering only; the desktop shell still animates at the display's pace.
