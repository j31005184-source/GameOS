// GameOS entry: boots the display pipeline, applies preferences, builds the
// dock and launcher, and runs the shared clocks.
import { load, get, patch, subscribe, getBest, getMeta } from './core/store.js';
import { ticker } from './core/ticker.js';
import { wm } from './core/wm.js';
import { icon } from './core/icons.js';
import { unlockAudio, sfx } from './core/audio.js';
import { fmt } from './core/gamekit.js';

const APPS = [
  {
    id: 'arena', name: 'Neon Arena', tag: 'Twin-stick survival', icon: 'arena',
    color: '#22d3ee', kind: 'game', hint: 'Survive the swarm',
    load: () => import('./games/arena.js'),
  },
  {
    id: 'breaker', name: 'Hyper Breaker', tag: 'Brick smasher', icon: 'breaker',
    color: '#f472b6', kind: 'game', hint: 'Smash every brick',
    load: () => import('./games/breaker.js'),
  },
  {
    id: 'serpent', name: 'Neon Serpent', tag: 'Smooth snake', icon: 'serpent',
    color: '#a3e635', kind: 'game', hint: 'Glide, grow, survive',
    load: () => import('./games/serpent.js'),
  },
  {
    id: 'reflex', name: 'Reflex Range', tag: 'Aim trainer', icon: 'reflex',
    color: '#fbbf24', kind: 'game', hint: 'Hit fast, stay sharp',
    load: () => import('./games/reflex.js'),
  },
  {
    id: 'remote', name: 'Remote Desktop', tag: 'Stream a PC from GitHub Actions', icon: 'remote',
    color: '#38bdf8', kind: 'tool', hint: 'Stream a desktop',
    load: () => import('./apps/remote.js'),
  },
  {
    id: 'display', name: 'Display', tag: 'Hz · FPS · frame tuning', icon: 'display',
    color: '#818cf8', kind: 'tool',
    load: () => import('./apps/display.js'),
  },
  {
    id: 'settings', name: 'Settings', tag: 'Theme · motion · system', icon: 'settings',
    color: '#94a3b8', kind: 'tool',
    load: () => import('./apps/settings.js'),
  },
];

const $ = (id) => document.getElementById(id);
let launcherOpen = false;
let booted = false;

function applyAppearance() {
  const root = document.documentElement;
  root.dataset.accent = get('accent');
  root.dataset.wall = get('wallpaper');
  document.body.classList.toggle('perf', Boolean(get('perfMode')));
  document.body.classList.toggle('reduce-motion', Boolean(get('reduceMotion')));
  const fps = $('perf-fps');
  const sep = $('perf-sep');
  const show = Boolean(get('showFps'));
  if (fps) fps.hidden = !show;
  if (sep) sep.hidden = !show;
}

function notify(text, options = {}) {
  const host = $('toasts');
  if (!host) return;
  const toast = document.createElement('div');
  toast.className = `toast${options.tone ? ` ${options.tone}` : ''}`;
  toast.textContent = text;
  host.append(toast);
  while (host.children.length > 3) host.firstElementChild.remove();
  window.setTimeout(() => {
    toast.classList.add('out');
    window.setTimeout(() => toast.remove(), 260);
  }, 2400);
}

function tickClock() {
  const now = new Date();
  const clock = $('clock');
  const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (clock) clock.textContent = time;
  const big = $('launcher-time');
  if (big) big.textContent = time;
  const day = $('launcher-day');
  if (day) day.textContent = now.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
}

function updateEmptyHint() {
  const hint = $('empty-hint');
  if (!hint) return;
  hint.classList.toggle('hidden', wm.wins.size > 0 || launcherOpen);
}

function updateTitle() {
  const active = wm.activeApp();
  const title = $('topbar-title');
  if (title) title.textContent = active ? active.name : 'Home';
  document.title = active ? `${active.name} · GameOS` : 'GameOS — Desktop for Gaming';
}

function buildDock() {
  const dock = $('dock');
  const buttons = [
    `<button class="dock-btn dock-home" data-launcher="true" title="GameOS home" aria-label="Open GameOS home">${icon('home')}<span class="dock-label">Home</span></button>`,
    `<span class="dock-sep" aria-hidden="true"></span>`,
  ];
  for (const app of APPS.filter((a) => a.kind === 'game')) {
    buttons.push(`<button class="dock-btn" data-app="${app.id}" style="--app-color:${app.color}" title="${app.name} — ${app.tag}" aria-label="Open ${app.name}">${icon(app.icon)}<span class="dock-label">${app.name.split(' ')[0]}</span><span class="dock-dot" aria-hidden="true"></span></button>`);
  }
  buttons.push(`<span class="dock-sep" aria-hidden="true"></span>`);
  for (const app of APPS.filter((a) => a.kind === 'tool')) {
    buttons.push(`<button class="dock-btn" data-app="${app.id}" style="--app-color:${app.color}" title="${app.name} — ${app.tag}" aria-label="Open ${app.name}">${icon(app.icon)}<span class="dock-label">${app.name}</span><span class="dock-dot" aria-hidden="true"></span></button>`);
  }
  dock.innerHTML = buttons.join('');
}

function cardMarkup(app) {
  const isGame = app.kind === 'game';
  return `<button class="app-card${isGame ? ' game' : ' tool'}" data-app="${app.id}" style="--app-color:${app.color}">
    <span class="card-glyph">${icon(app.icon)}</span>
    <span class="card-play" aria-hidden="true">${icon('chevron')}</span>
    <span class="card-name">${app.name}</span>
    <span class="card-tag">${app.tag}</span>
    ${isGame ? `<span class="card-best" data-best="${app.id}">Not played yet</span>` : `<span class="card-best card-system">System app</span>`}
  </button>`;
}

function buildLauncher() {
  $('launcher-games').innerHTML = APPS.filter((a) => a.kind === 'game').map(cardMarkup).join('');
  $('launcher-tools').innerHTML = APPS.filter((a) => a.kind === 'tool').map(cardMarkup).join('');
  $('launcher-system').textContent = `GAMEOS 1.0 · ${APPS.length} apps · runs locally on this display clock`;
  refreshBest();
}

function refreshBest() {
  for (const app of APPS) {
    if (app.kind !== 'game') continue;
    const el = document.querySelector(`.card-best[data-best="${app.id}"]`);
    if (!el) continue;
    const best = getBest(app.id);
    if (!best) {
      el.textContent = 'Not played yet';
      continue;
    }
    const meta = getMeta(app.id);
    if (app.id === 'reflex' && meta.avgMs) {
      el.textContent = `Best ${fmt(best)} hits · ${Math.round(meta.avgMs)} ms avg`;
    } else {
      el.textContent = `Best ${fmt(best)}`;
    }
  }
}

function openLauncher() {
  if (launcherOpen) return;
  launcherOpen = true;
  const launcher = $('launcher');
  launcher.classList.remove('hidden');
  launcher.setAttribute('aria-hidden', 'false');
  $('start-btn').setAttribute('aria-expanded', 'true');
  refreshBest();
  tickClock();
  updateHeroHz();
  updateEmptyHint();
  try { $('launcher-close').focus({ preventScroll: true }); } catch { /* no focus */ }
}

function closeLauncher(restore = true) {
  if (!launcherOpen) return;
  launcherOpen = false;
  const launcher = $('launcher');
  launcher.classList.add('hidden');
  launcher.setAttribute('aria-hidden', 'true');
  $('start-btn').setAttribute('aria-expanded', 'false');
  if (restore) $('start-btn').focus({ preventScroll: true });
  updateEmptyHint();
}

function updateHeroHz() {
  const el = $('hero-hz');
  if (!el) return;
  const stats = ticker.snapshot();
  el.textContent = stats.rawHz >= 100
    ? `Display clock ${stats.hz} Hz · high refresh`
    : `Display clock ${Math.round(stats.rawHz)} Hz detected`;
}

async function launch(appId) {
  closeLauncher(false);
  await wm.open(appId);
}

function openHome() {
  if (launcherOpen) closeLauncher();
  else openLauncher();
}

function updatePerf(stats) {
  const pill = $('perf-pill');
  const hzEl = $('perf-hz');
  const fpsEl = $('perf-fps');
  const dot = $('perf-dot');
  if (!pill || !hzEl || !fpsEl) return;
  hzEl.textContent = `${Math.round(stats.hz)} Hz`;
  const active = wm.activeApp();
  const activeFps = wm.activeFps();
  const fps = active && activeFps > 0 ? activeFps : stats.fps;
  fpsEl.textContent = `${Math.max(1, Math.round(fps || stats.fps || 0))} FPS`;
  fpsEl.hidden = !get('showFps');
  $('perf-sep').hidden = !get('showFps');
  dot.classList.toggle('high', stats.rawHz >= 100);
  pill.title = `Browser frame clock: ${stats.rawHz.toFixed(1)} Hz (snapped ${stats.hz} Hz)${active ? ` · ${active.name}: ${Math.round(activeFps || 0)} FPS` : ''}. Tap to ${get('showFps') ? 'hide' : 'show'} the FPS readout.`;
  updateHeroHz();
}

function startBoot() {
  const boot = $('boot');
  const bar = $('boot-bar');
  const linesEl = $('boot-lines');
  const firstRun = !get('bootSeen');
  const timers = [];
  let done = false;

  const lines = [];
  const addLine = (text, hot = false) => {
    lines.push({ text, hot });
    linesEl.innerHTML = lines.slice(-3).map((l) => `<div class="boot-line${l.hot ? ' hot' : ''}">${l.text}</div>`).join('');
  };

  const finish = () => {
    if (done) return;
    done = true;
    for (const t of timers) window.clearTimeout(t);
    window.removeEventListener('keydown', onKey);
    boot.removeEventListener('pointerdown', finish);
    if (bar) bar.style.width = '100%';
    boot.classList.add('done');
    patch({ bootSeen: true });
    booted = true;
    window.setTimeout(() => {
      boot.remove();
      openLauncher();
    }, firstRun ? 420 : 260);
  };

  const onKey = (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    finish();
  };

  const at = (ms, fn) => {
    const id = window.setTimeout(() => { if (!done) fn(); }, ms);
    timers.push(id);
    return id;
  };

  const start = () => {
    window.addEventListener('keydown', onKey);
    boot.addEventListener('pointerdown', finish);
    if (bar) bar.style.width = '8%';
    linesEl.innerHTML = '';
    if (firstRun) {
      addLine('Waking the display pipeline…');
      at(120, () => { if (bar) bar.style.width = '30%'; });
      at(260, () => {
        addLine('Reading the browser frame clock…');
        if (bar) bar.style.width = '52%';
      });
      at(560, () => {
        const stats = ticker.snapshot();
        addLine(`Display ${stats.hz} Hz · ${stats.rawHz.toFixed(0)} Hz raw`, true);
        if (bar) bar.style.width = '72%';
      });
      at(820, () => {
        addLine('Starting game runtime and sound…');
        if (bar) bar.style.width = '88%';
      });
      at(1060, () => {
        addLine('GameOS ready.', true);
        if (bar) bar.style.width = '100%';
      });
      at(1320, finish);
    } else {
      addLine('Warming this session…');
      at(90, () => { if (bar) bar.style.width = '55%'; });
      at(220, () => {
        const stats = ticker.snapshot();
        addLine(`Display clock ${stats.hz} Hz`, true);
        if (bar) bar.style.width = '85%';
      });
      at(360, () => {
        addLine('GameOS ready.', true);
        if (bar) bar.style.width = '100%';
      });
      at(500, finish);
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();

  const skip = () => finish();
  boot.addEventListener('click', skip);
}

function wireShell() {
  $('start-btn').addEventListener('click', () => {
    sfx.tap();
    openHome();
  });
  $('launcher-close').addEventListener('click', () => closeLauncher());
  $('launcher').addEventListener('pointerdown', (event) => {
    if (event.target === $('launcher')) closeLauncher();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && launcherOpen) {
      closeLauncher();
    }
  });

  $('dock').addEventListener('click', (event) => {
    const launchBtn = event.target.closest('[data-launcher]');
    if (launchBtn) {
      sfx.tap();
      openLauncher();
      return;
    }
    const appBtn = event.target.closest('[data-app]');
    if (appBtn) {
      sfx.tap();
      launch(appBtn.dataset.app);
    }
  });

  $('launcher').addEventListener('click', (event) => {
    const card = event.target.closest('.app-card');
    if (card) {
      sfx.launch();
      launch(card.dataset.app);
    }
  });

  $('perf-pill').addEventListener('click', () => {
    patch({ showFps: !get('showFps') });
    sfx.tap();
  });

  window.addEventListener('pointerdown', () => unlockAudio(), { once: true });

  window.addEventListener('error', (event) => {
    console.error(event.error || event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    console.error(event.reason);
  });
}

function boot() {
  load();
  buildDock();
  buildLauncher();
  wireShell();

  const shell = $('shell');
  const workspace = $('workspace');
  const windowsEl = $('windows');
  wm.init({ workspaceEl: workspace, windowsEl, shellEl: shell, apps: APPS, notify });

  applyAppearance();
  let prevScale = get('renderScale');
  let prevCap = get('frameCap');
  subscribe((next) => {
    applyAppearance();
    if (next.renderScale !== prevScale || next.frameCap !== prevCap) {
      window.dispatchEvent(new CustomEvent('gameos:display'));
    }
    prevScale = next.renderScale;
    prevCap = next.frameCap;
    updateEmptyHint();
  });

  wm.onChange(() => {
    updateTitle();
    updateEmptyHint();
    for (const btn of document.querySelectorAll('#dock [data-app]')) {
      const id = btn.dataset.app;
      btn.classList.toggle('open', wm.isOpen(id));
      btn.classList.toggle('active', wm.activeApp()?.id === id);
      btn.classList.toggle('minimized', wm.isMinimized(id));
    }
  });

  ticker.onStats(updatePerf);
  ticker.start();

  tickClock();
  window.setInterval(tickClock, 1000);

  updateTitle();
  updateEmptyHint();
  $('start-btn').setAttribute('aria-expanded', 'false');
  $('launcher').setAttribute('aria-hidden', 'true');

  const initial = ticker.snapshot();
  updatePerf(initial);

  startBoot();
}

boot();
