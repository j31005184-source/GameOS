// Display: the tuning desk for the whole OS. Live refresh clock, frame-time
// graph, frame cap, render scale and performance switches, all applied live.
import { get, patch, subscribe } from '../core/store.js';
import { ticker, Pacer } from '../core/ticker.js';
import { sfx } from '../core/audio.js';
import { clamp } from '../core/gamekit.js';

const CAPS = [0, 60, 90, 120, 144, 165, 240];
const SCALES = [0.5, 0.6, 0.75, 0.85, 1];
const pct = (v) => `${Math.round(v * 100)}%`;

function clockNote(raw, hz) {
  if (raw < 50) return 'This tab is reporting under 50 Hz right now — the browser may be throttling it or the display is asleep.';
  if (raw >= 100) return `The browser is delivering ${raw.toFixed(1)} frames a second. The clock is snapped to ${hz} Hz for clean labels.`;
  if (raw < 58) return 'This tab reports about 60 Hz. Background tabs are usually capped at 60; some in-app browsers are too. Keep GameOS in front for the fastest clock.';
  return `Measured ${raw.toFixed(1)} Hz from the browser's frame clock and snapped to ${hz} Hz.`;
}

export function mount(container, api) {
  container.innerHTML = `<div class="app app-display">
    <div class="app-scroll">
      <section class="display-hero">
        <div class="eyebrow">DISPLAY CLOCK</div>
        <div class="hz-big"><span id="d-hz">—</span><span class="hz-unit">Hz</span></div>
        <p class="display-note" id="d-note">Reading the browser's frame clock…</p>
        <div class="stat-row">
          <div class="stat"><span class="stat-k">Raw rAF</span><span class="stat-v" id="d-raw">—</span></div>
          <div class="stat"><span class="stat-k">Frame time</span><span class="stat-v" id="d-frame">—</span></div>
          <div class="stat"><span class="stat-k">Device ratio</span><span class="stat-v" id="d-dpr">—</span></div>
          <div class="stat"><span class="stat-k">Frame cap</span><span class="stat-v" id="d-cap-stat">Auto</span></div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Frame cap for games</span><span class="panel-meta" id="d-cap-label">Auto</span></div>
        <div class="seg" id="d-cap" role="group" aria-label="Frame cap">
          ${CAPS.map((c) => `<button type="button" data-cap="${c}">${c === 0 ? 'Auto' : c}</button>`).join('')}
        </div>
        <p class="field-help">Auto follows your display. A cap keeps motion steady and saves battery — 60 on a 120 Hz screen paints every second frame. This limits games and the refresh test, not the desktop shell.</p>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Render scale</span><span class="panel-meta" id="d-scale-label">100%</span></div>
        <div class="seg" id="d-scale" role="group" aria-label="Render scale">
          ${SCALES.map((s) => `<button type="button" data-scale="${s}">${pct(s)}</button>`).join('')}
        </div>
        <p class="field-help">Fewer pixels per frame is the fastest way to hold a high frame rate. Canvases are upscaled to fit and stay crisp enough to play on.</p>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Performance</span><span class="panel-meta">Live</span></div>
        <div class="row">
          <div class="row-copy"><div class="row-title">Performance mode</div><div class="row-sub">Drops blur, glow and transitions so frames go to the game.</div></div>
          <button class="switch" id="d-perf" role="switch" aria-checked="false" aria-label="Performance mode"><span></span></button>
        </div>
        <div class="row">
          <div class="row-copy"><div class="row-title">Show FPS readout</div><div class="row-sub">Adds live frame rate next to the display clock in the top bar.</div></div>
          <button class="switch" id="d-fps" role="switch" aria-checked="false" aria-label="Show FPS readout"><span></span></button>
        </div>
        <div class="row">
          <div class="row-copy"><div class="row-title">Reduce motion</div><div class="row-sub">Quiets the wallpaper, the refresh test and UI transitions.</div></div>
          <button class="switch" id="d-motion" role="switch" aria-checked="false" aria-label="Reduce motion"><span></span></button>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Frame time</span><span class="panel-meta">Last 120 frames · ms</span></div>
        <div class="graph-wrap"><canvas id="d-graph" aria-label="Frame time over the last 120 frames"></canvas></div>
        <p class="field-help">Lower is faster. The guides mark 60 fps (16.7 ms) and 120 fps (8.3 ms). A spike is a missed frame; a flat line near the bottom is a clean run.</p>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Refresh test</span><span class="panel-meta">Watch the glide</span></div>
        <div class="test-lane" aria-hidden="true"><span class="comet c1"></span><span class="comet c2"></span></div>
        <p class="field-help">The comet moves on the display clock. If it stutters, the browser is throttling this tab — keep it in front. The test respects Reduce motion and the frame cap.</p>
      </section>
    </div>
  </div>`;

  const $ = (sel) => container.querySelector(sel);
  const hzEl = $('#d-hz');
  const noteEl = $('#d-note');
  const rawEl = $('#d-raw');
  const frameEl = $('#d-frame');
  const dprEl = $('#d-dpr');
  const capStat = $('#d-cap-stat');
  const capLabel = $('#d-cap-label');
  const scaleLabel = $('#d-scale-label');
  const graph = $('#d-graph');
  const gctx = graph.getContext('2d');
  const capBtns = [...container.querySelectorAll('#d-cap button')];
  const scaleBtns = [...container.querySelectorAll('#d-scale button')];
  const perfSwitch = $('#d-perf');
  const fpsSwitch = $('#d-fps');
  const motionSwitch = $('#d-motion');
  const comet1 = $('.comet.c1');
  const comet2 = $('.comet.c2');
  const lane = comet1 ? comet1.parentElement : null;

  let accent = '#22d3ee';
  let gw = 1;
  let gh = 1;
  let gdpr = 1;
  let lastGraphAt = 0;
  let laneW = 0;
  const pacer = new Pacer();

  function placeComets(force = false) {
    if (!comet1 || laneW < 1) return;
    if (get('reduceMotion')) {
      const mid = Math.max(0, (laneW - 16) / 2);
      comet1.style.transform = `translate3d(${mid}px, 0, 0)`;
      if (comet2) comet2.style.transform = `translate3d(${mid}px, 0, 0)`;
      pacer.reset();
      return;
    }
    if (!force && !pacer.due(performance.now(), get('frameCap'))) return;
    const phase = ((performance.now() / 1000) * 0.85) % 2;
    const tri = phase < 1 ? phase : 2 - phase;
    const span = Math.max(0, laneW - 16);
    comet1.style.transform = `translate3d(${tri * span}px, 0, 0)`;
    if (comet2) comet2.style.transform = `translate3d(${(1 - tri) * span}px, 0, 0)`;
  }

  function measureLane() {
    laneW = lane ? Math.max(0, lane.clientWidth) : 0;
    placeComets(true);
  }
  const laneRo = new ResizeObserver(() => measureLane());
  if (lane) laneRo.observe(lane);

  function readAccent() {
    const value = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    accent = value || '#22d3ee';
  }

  function drawGraph() {
    if (gw < 2 || gh < 2) return;
    gctx.setTransform(gdpr, 0, 0, gdpr, 0, 0);
    const w = gw;
    const h = gh;
    const maxMs = 34;
    const padB = 14;
    const padT = 6;
    gctx.clearRect(0, 0, w, h);

    const guide = (ms, label) => {
      const y = Math.round(padB + (1 - clamp(ms / maxMs, 0, 1)) * (h - padT - padB)) + 0.5;
      gctx.strokeStyle = 'rgba(255,255,255,.09)';
      gctx.setLineDash([3, 4]);
      gctx.beginPath();
      gctx.moveTo(0, y);
      gctx.lineTo(w, y);
      gctx.stroke();
      gctx.setLineDash([]);
      gctx.fillStyle = 'rgba(255,255,255,.34)';
      gctx.font = '9px ui-monospace, Menlo, monospace';
      gctx.textBaseline = 'bottom';
      gctx.fillText(label, 6, y - 2);
    };

    gctx.fillStyle = 'rgba(255,255,255,.025)';
    gctx.fillRect(0, 0, w, h);
    guide(16.7, '16.7 ms · 60 fps');
    guide(8.3, '8.3 ms · 120 fps');

    const data = ticker.timeline();
    const xOf = (i) => (i / (data.length - 1)) * w;
    const yOf = (ms) => padB + (1 - clamp(ms / maxMs, 0, 1)) * (h - padT - padB);

    gctx.beginPath();
    for (let i = 0; i < data.length; i++) {
      if (i === 0) gctx.moveTo(xOf(i), yOf(data[i]));
      else gctx.lineTo(xOf(i), yOf(data[i]));
    }
    gctx.lineTo(w, h - padB);
    gctx.lineTo(0, h - padB);
    gctx.closePath();
    gctx.save();
    gctx.globalAlpha = 0.16;
    gctx.fillStyle = accent;
    gctx.fill();
    gctx.restore();

    gctx.beginPath();
    for (let i = 0; i < data.length; i++) {
      if (i === 0) gctx.moveTo(xOf(i), yOf(data[i]));
      else gctx.lineTo(xOf(i), yOf(data[i]));
    }
    gctx.strokeStyle = accent;
    gctx.lineWidth = 1.6;
    gctx.lineJoin = 'round';
    gctx.lineCap = 'round';
    gctx.stroke();

    gctx.fillStyle = 'rgba(255,255,255,.28)';
    gctx.font = '9px ui-monospace, Menlo, monospace';
    gctx.textBaseline = 'bottom';
    gctx.fillText('now', w - 30, h - 2);
  }

  function fitGraph() {
    const rect = graph.getBoundingClientRect();
    gw = Math.max(1, rect.width);
    gh = Math.max(1, rect.height);
    gdpr = Math.min(window.devicePixelRatio || 1, 2);
    graph.width = Math.max(1, Math.round(gw * gdpr));
    graph.height = Math.max(1, Math.round(gh * gdpr));
    lastGraphAt = 0;
    drawGraph();
  }

  const ro = new ResizeObserver(() => fitGraph());
  ro.observe(graph);

  function sync() {
    const cap = get('frameCap');
    const scale = get('renderScale');
    for (const btn of capBtns) {
      const on = Number(btn.dataset.cap) === cap;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    for (const btn of scaleBtns) {
      const on = Math.abs(Number(btn.dataset.scale) - scale) < 0.001;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    const capText = cap === 0 ? 'Auto' : `${cap} fps`;
    capLabel.textContent = capText;
    capStat.textContent = capText;
    scaleLabel.textContent = pct(scale);
    perfSwitch.setAttribute('aria-checked', String(Boolean(get('perfMode'))));
    fpsSwitch.setAttribute('aria-checked', String(Boolean(get('showFps'))));
    motionSwitch.setAttribute('aria-checked', String(Boolean(get('reduceMotion'))));
    readAccent();
    pacer.reset();
    measureLane();
  }

  const onClick = (event) => {
    const capBtn = event.target.closest('#d-cap button');
    if (capBtn) {
      patch({ frameCap: Number(capBtn.dataset.cap) });
      sfx.tap();
      return;
    }
    const scaleBtn = event.target.closest('#d-scale button');
    if (scaleBtn) {
      patch({ renderScale: Number(scaleBtn.dataset.scale) });
      sfx.tap();
      return;
    }
    if (event.target.closest('#d-perf')) {
      patch({ perfMode: !get('perfMode') });
      sfx.tap();
      return;
    }
    if (event.target.closest('#d-fps')) {
      patch({ showFps: !get('showFps') });
      sfx.tap();
      return;
    }
    if (event.target.closest('#d-motion')) {
      patch({ reduceMotion: !get('reduceMotion') });
      sfx.tap();
    }
  };
  container.addEventListener('click', onClick);

  const unsubStore = subscribe(sync);
  const unsubStats = ticker.onStats((stats) => {
    hzEl.textContent = Math.round(stats.hz);
    rawEl.textContent = `${stats.rawHz.toFixed(1)} Hz`;
    frameEl.textContent = `${(1000 / Math.max(1, stats.rawHz)).toFixed(1)} ms`;
    dprEl.textContent = `${(window.devicePixelRatio || 1).toFixed(2)}×`;
    noteEl.textContent = clockNote(stats.rawHz, stats.hz);
  });
  const unsubTick = ticker.subscribe((now) => {
    if (now - lastGraphAt >= 50) {
      lastGraphAt = now;
      drawGraph();
    }
    if (get('reduceMotion')) {
      placeComets(true);
      return;
    }
    if (!pacer.due(now, get('frameCap'))) return;
    const phase = ((now / 1000) * 0.85) % 2;
    const tri = phase < 1 ? phase : 2 - phase;
    const span = Math.max(0, laneW - 16);
    if (comet1) comet1.style.transform = `translate3d(${tri * span}px, 0, 0)`;
    if (comet2) comet2.style.transform = `translate3d(${(1 - tri) * span}px, 0, 0)`;
  });

  sync();
  fitGraph();
  measureLane();
  const stats = ticker.snapshot();
  hzEl.textContent = Math.round(stats.hz);
  noteEl.textContent = clockNote(stats.rawHz, stats.hz);

  return {
    destroy() {
      container.removeEventListener('click', onClick);
      ro.disconnect();
      laneRo.disconnect();
      unsubStore();
      unsubStats();
      unsubTick();
    },
  };
}
