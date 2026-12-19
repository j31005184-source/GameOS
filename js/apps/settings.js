// Settings: accent, wallpaper, sound, resets and device details.
import { get, patch, subscribe, OPTIONS, resetSettings, resetScores } from '../core/store.js';
import { ticker } from '../core/ticker.js';
import { sfx } from '../core/audio.js';

const SWATCH = {
  cyan: ['#22d3ee', '#6366f1'],
  magenta: ['#f472b6', '#fb923c'],
  lime: ['#a3e635', '#22d3ee'],
  amber: ['#fbbf24', '#f472b6'],
  violet: ['#a78bfa', '#6366f1'],
};

export function mount(container, api) {
  container.innerHTML = `<div class="app app-settings">
    <div class="app-scroll">
      <section class="panel">
        <div class="panel-head"><span>Appearance</span><span class="panel-meta">Live</span></div>
        <div class="field-label">Accent</div>
        <div class="swatches" id="s-accents" role="group" aria-label="Accent colour">
          ${OPTIONS.ACCENTS.map((name) => {
            const [a, b] = SWATCH[name] || SWATCH.cyan;
            return `<button type="button" class="swatch" data-accent="${name}" style="--sw-a:${a};--sw-b:${b}" title="${OPTIONS.ACCENT_LABELS[name]}" aria-label="${OPTIONS.ACCENT_LABELS[name]}" aria-pressed="false"><span></span></button>`;
          }).join('')}
        </div>
        <div class="field-label">Wallpaper</div>
        <div class="seg" id="s-wall" role="group" aria-label="Wallpaper">
          ${OPTIONS.WALLS.map((name) => `<button type="button" data-wall="${name}">${OPTIONS.WALL_LABELS[name]}</button>`).join('')}
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Sound</span><span class="panel-meta">Synth · no assets</span></div>
        <div class="row">
          <div class="row-copy"><div class="row-title">Interface &amp; game sound</div><div class="row-sub">Short synthesised ticks, hits and power-ups. Nothing to download.</div></div>
          <button class="switch" id="s-sound" role="switch" aria-checked="true" aria-label="Sound"><span></span></button>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Session</span><span class="panel-meta">Stored on this device</span></div>
        <div class="row">
          <div class="row-copy"><div class="row-title">Reset scores</div><div class="row-sub">Clears every best score and the Reflex Range average.</div></div>
          <button class="btn" id="s-reset-scores">Reset scores</button>
        </div>
        <div class="row">
          <div class="row-copy"><div class="row-title">Restore settings</div><div class="row-sub">Returns accent, wallpaper, motion and tuning to defaults.</div></div>
          <button class="btn" id="s-reset-settings">Restore defaults</button>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><span>Shortcuts</span><span class="panel-meta">Keyboard + controller</span></div>
        <div class="shortcut-list">
          <div><kbd>Esc</kbd><span>Leave focus mode</span></div>
          <div><kbd>Double-click</kbd><span>title bar toggles focus mode</span></div>
          <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>move · <kbd>Space</kbd> / click fire</span></div>
          <div><kbd>Gamepad</kbd><span>sticks move &amp; aim · trigger fires</span></div>
          <div><kbd>Touch</kbd><span>left half moves · right half aims and fires</span></div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><span>About GameOS</span><span class="panel-meta">v1.0</span></div>
        <div class="about-grid">
          <div><span>Display clock</span><strong id="s-hz">— Hz</strong></div>
          <div><span>Pixel ratio</span><strong id="s-dpr">—</strong></div>
          <div><span>Viewport</span><strong id="s-viewport">—</strong></div>
          <div><span>Input</span><strong id="s-input">—</strong></div>
        </div>
        <p class="field-help">A local-first gaming desktop. No installs and no network requests: the shell, games and sound all run from this tab. The display pipeline is built on requestAnimationFrame at your screen's own pace.</p>
      </section>
    </div>
  </div>`;

  const $ = (sel) => container.querySelector(sel);
  const accentBtns = [...container.querySelectorAll('#s-accents .swatch')];
  const wallBtns = [...container.querySelectorAll('#s-wall button')];
  const soundSwitch = $('#s-sound');
  const hzEl = $('#s-hz');
  const dprEl = $('#s-dpr');
  const viewEl = $('#s-viewport');
  const inputEl = $('#s-input');

  function sync() {
    for (const btn of accentBtns) {
      const on = btn.dataset.accent === get('accent');
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    for (const btn of wallBtns) {
      const on = btn.dataset.wall === get('wallpaper');
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    soundSwitch.setAttribute('aria-checked', String(Boolean(get('sound'))));
  }

  function twoStep(button, label, action) {
    let armedAt = 0;
    let timer = 0;
    const disarm = () => {
      armedAt = 0;
      button.classList.remove('armed');
      button.textContent = label;
    };
    button.addEventListener('click', () => {
      const now = performance.now();
      if (armedAt && now - armedAt < 3200) {
        window.clearTimeout(timer);
        disarm();
        action();
      } else {
        armedAt = now;
        button.classList.add('armed');
        button.textContent = 'Tap again to confirm';
        sfx.tap();
        timer = window.setTimeout(() => { if (armedAt) disarm(); }, 3200);
      }
    });
    return () => window.clearTimeout(timer);
  }

  const onClick = (event) => {
    const accent = event.target.closest('#s-accents .swatch');
    if (accent) {
      patch({ accent: accent.dataset.accent });
      sfx.tap();
      return;
    }
    const wall = event.target.closest('#s-wall button');
    if (wall) {
      patch({ wallpaper: wall.dataset.wall });
      sfx.tap();
      return;
    }
    if (event.target.closest('#s-sound')) {
      patch({ sound: !get('sound') });
      if (get('sound')) sfx.point();
    }
  };
  container.addEventListener('click', onClick);

  const cancelScores = twoStep($('#s-reset-scores'), 'Reset scores', () => {
    resetScores();
    api.notify('All scores cleared.');
    sfx.start();
  });
  const cancelSettings = twoStep($('#s-reset-settings'), 'Restore defaults', () => {
    resetSettings();
    api.notify('Settings restored to defaults.');
    sfx.start();
  });

  function updateDevice() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    viewEl.textContent = `${w} × ${h}`;
    dprEl.textContent = `${(window.devicePixelRatio || 1).toFixed(2)}×`;
    inputEl.textContent = window.matchMedia('(pointer: coarse)').matches ? 'Touch + gamepad' : 'Mouse + keyboard + gamepad';
  }
  const onResize = () => updateDevice();
  window.addEventListener('resize', onResize);

  const unsubStore = subscribe(sync);
  const unsubStats = ticker.onStats((stats) => {
    hzEl.textContent = `${stats.rawHz.toFixed(1)} Hz`;
  });

  sync();
  updateDevice();
  hzEl.textContent = `${ticker.snapshot().rawHz.toFixed(1)} Hz`;

  return {
    destroy() {
      cancelScores();
      cancelSettings();
      container.removeEventListener('click', onClick);
      window.removeEventListener('resize', onResize);
      unsubStore();
      unsubStats();
    },
  };
}
