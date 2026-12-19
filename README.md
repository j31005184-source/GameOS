# GameOS

A desktop in a browser tab, in two modes:

- **Local GameOS (default):** a local-first gaming desktop — shell, four real canvas games, display Hz/FPS tuning, touch and gamepad controls. No runner, tunnel or video encoder; it runs from the page.
- **Remote Desktop (optional, RDP-like):** a GitHub Actions runner boots a real Windows, Linux or macOS desktop, captures its screen and streams it to your browser over WebRTC. Mouse, keyboard and gamepad come back on data channels, and the picture is tuned for frame rate and low delay. Based on the same architecture as [kingdudely/os-in-browser](https://github.com/kingdudely/os-in-browser) and its rewrite [os-in-browser-pro](https://github.com/j31005184-source/os-in-browser-pro); that stack lives in `remote/`.

The local games stay the default: nothing streams unless you open the Remote Desktop app and a session link.

## Remote Desktop on GitHub Actions

### Start a session

1. Put this repository on GitHub (public repositories have no Actions spending limit; private ones use your minutes).
2. Open **Actions → GameOS Remote Desktop → Run workflow**.
3. Pick an OS (`windows-latest`, `ubuntu-latest` or `macos-latest`), a picture preset (default `gaming`), a username and a password. Optionally pick a GPU larger runner label, a frame-rate lift, a codec, TURN settings or your own tunnel command.
4. Wait for the run to start. The session link appears as the **deployment link on the run page**, in the run summary, and as `YOUR URL IS` in the job log. A Cloudflare quick tunnel takes a few seconds to a minute; if Cloudflare rate limits it (429), the workflow retries with backoff.
5. Open the link in a browser, sign in with the username and password from step 3, and click **Click to start**. The picture appears before that click; the click turns sound on, grabs the mouse and goes fullscreen.
6. Close the tab or stop the run when you are done. GitHub caps a job at six hours; closing the tab does not stop the job.

In GameOS, open the **Remote Desktop** app (dock, or launcher → System), paste the session link and open it in a new tab. The app remembers the last link. It opens in its own tab so pointer lock, fullscreen and the on-screen Keys bar work as designed. The Actions link in that app points at `j31005184-source/GameOS`; if you fork, change `REPO` in `js/apps/remote.js`.

### Presets and latency

| Preset | Picture | Bitrate cap | Notes |
| --- | --- | --- | --- |
| `gaming` (default) | 960×540 @ 60 fps | 8 Mb/s | steadiest picture on a runner with no GPU |
| `high-refresh` | 640×360 @ 120 fps | 6 Mb/s | same pixels a second as gaming |
| `ultra-refresh` | 480×270 @ 240 fps | 4 Mb/s | same pixels a second as gaming; needs a display that goes above 60 |
| `low-latency` | 1280×720 @ 60 fps | 12 Mb/s | sharper, heavier for a software encoder |
| `balanced` | 1600×900 @ 60 fps | 18 Mb/s | heavier again |
| `sharp` | 1920×1080 @ 30 fps | 20 Mb/s | stills and desktop work |

- The workflow's `fps` input (`preset`, `60`, `90`, `120`, `144`, `165`, `240`) lifts the frame rate cap above the preset.
- Hosted runners have no GPU, so the encoder is software. Hosted **Windows** and **macOS** runners have a 60 Hz virtual display, so 120/240 fps pay off mainly on **ubuntu-latest** (its Xvfb desktop has no vblank, and the workflow turns Mesa's vsync off) or on a self-hosted PC with a fast display. The live strip reports the frames actually received.
- Frame pacing is pinned for games: screen capture is hinted `motion`, the sender uses `maintain-framerate` with a bitrate cap and high priority, receiver playout-delay / jitter-buffer targets are zero, and VP8 is preferred first for the frame-rate presets. If the encoder falls behind, the capture rate is halved after a few limited seconds instead of queueing frames into latency. The job log's `[encoder]` line prints fps, frames, MB sent and what is limiting it.
- Chromium chooses codecs except where a codec is named in the workflow; `auto` with the frame-rate presets prefers VP8 first because a runner has no hardware encoder.
- **The strip on the picture** shows fps, bitrate, round-trip milliseconds, packet loss and resolution. **Refresh picture** asks for a fresh keyframe when loss smears the image. The session's **Settings** changes the preset live, mouse sensitivity and sharp pixels for pixel art.
- For two networks that cannot reach each other directly, pass `turn_url`, `turn_username` and `turn_credential` (any TURN relay works).
- If Cloudflare refuses its quick tunnel, pass `tunnel_command`: it runs with `PORT` set, and the first `https` address it prints becomes the session link (for example `ssh -R 80:localhost:$PORT nokey@localhost.run`).

### Input and gamepad

- The mouse moves the remote cursor the moment a pointer event arrives while the channel has room (raw pointer updates); clicks carry their own position so a click cannot land on a stale cursor. Scroll and pointer moves fold into one message per frame only when the channel backs up.
- The keyboard forwards every key with repeats; the **Keys** bar on a phone supplies Esc, Tab, Enter, Space, Backspace, arrows, home/end/page keys, F1–F12 and latching Ctrl/Alt/Shift/Win; the typing field summons the software keyboard. Paste goes to the runner's clipboard.
- **Gamepad forwarding** (on by default, in the session's Settings): the runner has no virtual gamepad driver, so the controller is translated into the keyboard and mouse a game already understands — left stick / d-pad = `W A S D`, right stick = relative mouse movement, RT = left click, LT = right click, A = Space, B = Ctrl, X = R, Y = E, LB = Q, RB = F, Back/View = Tab, Start = Esc, L3 = Shift, R3 = C. It is polled once per animation frame, so it follows the display clock; gamepad and physical keys are counted together, so releasing one never lifts a key the other still holds.
- The session works on one viewer at a time: the newest tab wins and the older tab is told why it stopped. Leaving the tab or losing focus releases every held button and key.

### Run it on your own PC (self-hosted)

```bash
cd remote
npm install
npm start
```

Open `http://localhost:8080` and sign in with `admin` / `admin` (`REMOTE_USER` and `REMOTE_PASS` change that). It captures your own screen and serves the same remote page.

- **Windows:** start it from the desktop session you are logged into, not as a Windows service (session 0 has no desktop to capture).
- **Linux:** use an X11 session — Xorg with XTEST and XFIXES, or Xvfb. Wayland's portal may not provide a desktop capture or input.
- **macOS:** allow Screen Recording (so the app can see the desktop) and Accessibility (so it can move the mouse and type into it); a runner has nobody to click Allow, which is why the workflow writes those grants into the TCC database.
- Put any tunnel in front of port 8080 if you want to reach it from elsewhere; the remote page's WebSocket signaling uses the same origin.

### Troubleshooting

| Symptom | Where to look |
| --- | --- |
| No link on the run page | The `Start tunnel` step and the run summary. `429` is Cloudflare's quick-tunnel rate limit: cancel other runs, wait a couple of minutes, or pass `tunnel_command`. |
| Page loads, picture stays black | The `Display capture` row on the runner's own window, and `[capture]` in the job log: usually no desktop session or the display slept. |
| Connected, “No video track has arrived” | The display capture has not succeeded; the page and the log say why. |
| Connected with a track, 0 frames | The encoder never started; `[encoder]` prints frames and the limitation. Press **Refresh picture**. |
| Picture works, nothing moves | `native-apis loaded for <platform>/<arch>` is missing from the log; that platform has no prebuilt addon. On macOS also check Accessibility. |
| Picture is delayed rather than choppy | `limited by cpu` in `[encoder]` means the encoder is behind: choose a lower preset. `limited by bandwidth` means the link: a lower preset or TURN. |
| Drops for a moment | The tunnel or network; the session reconnects with backoff and keeps the last frame. Six hours is the only hard stop. |
| Sound never arrives | No loopback device; the runner window says `without audio`. The desktop still works. |
| macOS refuses screen recording | Some images make the TCC database read-only. Use `windows-latest` or `ubuntu-latest`. |

Everything is behind basic auth over TLS, but the tunnel address is public while the run lasts: treat the password like a door key. Do not use this to get around a service's terms, to mine, or to run jobs unrelated to the desktop; accounts that abuse Actions get suspended.

## Local GameOS (default)

- **Desktop shell:** top bar, dock, launcher, draggable windows, minimise, close, focus mode (title-bar expand button or double-click; Esc leaves it), touch layouts with safe-area insets.
- **Four real games:** Neon Arena (twin-stick wave survival), Hyper Breaker (sub-stepped physics, multi-ball and paddle power-ups), Neon Serpent (smooth continuous snake with spine-based self collision) and Reflex Range (30-second aim trainer with reaction timing, mouse, touch and gamepad crosshair).
- **Display app:** measures the browser's actual refresh clock and snapped Hz, raw rAF rate, live FPS, frame-time graph, frame cap for games (Auto/60/90/120/144/165/240), render scale (50–100%), performance mode (on by default), FPS readout, refresh glide test.
- **Settings:** accent, wallpapers, synthesised sound, score reset, settings restore, shortcuts and device details.
- **High-refresh plumbing:** one shared `requestAnimationFrame` ticker measures the real display clock and drives every game; a fixed-schedule pacer makes a cap hold its average instead of drifting to native; physics is delta-timed and swept/sub-stepped so 60 Hz and 240 Hz behave the same.
- **Gaming inputs:** Gamepad API in each game, pointer aim, touch twin-sticks, no blocking dialogs.
- **Local-first:** no build step, no dependencies, no network requests for the local shell. Best scores and settings are in `localStorage`.

Open `index.html` (the Run button in FreeMilk opens the preview) or serve the folder with any static server:

```bash
python3 -m http.server 8080
```

It also deploys as-is to GitHub Pages, Netlify, Cloudflare Pages or any static host.

- Desktop: mouse or **WASD** / arrows move; **Space** or click fires; **Esc** leaves focus mode.
- Phone: built-in touch controls — left half moves, right half aims and fires; drag steers the serpent; tap targets in Reflex Range.
- Gamepad: left stick moves, right stick aims, A/trigger fires; in Reflex Range A starts a run and fires the crosshair.

The **perf pill** in the top bar shows the measured display clock and live FPS; tap it to hide or show FPS. If the browser caps the tab at 60 Hz, it says so — keep the tab in front and avoid Low Power Mode. The Hz displayed by the local Display app is measured from `requestAnimationFrame` and snapped to common clocks; it is not a claim about the panel's specification.

## Files

```
index.html                     local shell, boot screen, launcher, dock
styles.css                     local theme, windows, games, Remote app
js/main.js                     boot, launcher, dock, app registry
js/core/ticker.js              shared rAF clock, Hz measurement, frame pacer
js/core/gamekit.js             Stage, GameLoop, keys, gamepad, particles, overlays
js/core/wm.js                  window manager, focus, focus mode, drag, lifecycle
js/core/store.js               settings, scores, stats and defaults
js/core/audio.js               synthesised WebAudio sound effects
js/core/icons.js               inline line icons
js/apps/remote.js              Remote Desktop launcher app (session link)
js/apps/display.js             Hz, FPS graph, cap, render scale, performance
js/apps/settings.js            appearance, sound, resets, device info
js/games/arena.js              Neon Arena
js/games/breaker.js            Hyper Breaker
js/games/serpent.js            Neon Serpent
js/games/reflex.js             Reflex Range
remote/package.json            remote app dependencies (Electron, Express, ws, native-apis)
remote/server.js               signaling server + basic auth + static remote page
remote/app/main.js             Electron capture process, publishes the run link
remote/app/capture.js          display capture, retries, presets
remote/app/ServerPeer.js       WebRTC sender, input injection, encoder adaption
remote/app/public/             remote viewer: WebRTC, input, gamepad, keyboard, HUD
.github/workflows/remote-desktop.yml   GitHub Actions remote desktop workflow
```

## Notes

- A GitHub Actions job is capped at six hours by GitHub; public repositories are free, private ones use Actions minutes and the account shares the allowance.
- Hosted runners have no GPU. The desktop draws with WARP on Windows or Mesa on Linux, and the encoder is software — frame rate matters more than bitrate, which is why `gaming` is the default.
- The remote screen is a runner's VM screen, not a gaming PC with a GPU; a game that needs DirectX will run on a software rasteriser or not at all on a hosted runner. A self-hosted runner with a GPU solves both.
- The Remote Desktop app only stores a link and opens it in a tab; the stream is between your browser tab and the runner. Closing the tab ends the viewer, not the workflow.
- Nothing in the local shell streams or contacts GitHub; only the Remote app's links do, and only when you click them.
