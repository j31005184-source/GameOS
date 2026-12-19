// Shared game toolkit: high-refresh Stage, frame-loop plumbing, keyboard and
// gamepad input, particles and the game-over card. Everything here works in CSS
// pixels while the canvas backing store follows devicePixelRatio × renderScale.
import { get, submitScore, setMeta } from './store.js';
import { ticker, Pacer } from './ticker.js';
import { sfx } from './audio.js';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
export const fmt = (n) => Math.round(n).toLocaleString();

export function recordScore(id, score) {
  const result = submitScore(id, Math.floor(score));
  if (result.isBest && result.best > 0) sfx.point();
  return result;
}

export function scoreLine(id, label, value, unit = '') {
  return `<span class="hud-label">${label}</span><span class="hud-value">${value}${unit}</span><span class="hud-best">${get(id) === undefined ? '' : ''}BEST ${fmt(0)}</span>`;
}

export class Stage {
  constructor(container, { id, hint = '' } = {}) {
    this.id = id;
    this.root = document.createElement('div');
    this.root.className = 'game-root';

    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });

    this.hud = document.createElement('div');
    this.hud.className = 'game-hud';

    this.hintEl = document.createElement('div');
    this.hintEl.className = 'game-hint';
    this.hintEl.textContent = hint;
    if (!hint) this.hintEl.hidden = true;

    this.overlay = document.createElement('div');
    this.overlay.className = 'game-over hidden';

    this.root.append(this.canvas, this.hud, this.hintEl, this.overlay);
    container.append(this.root);

    this.width = 1;
    this.height = 1;
    this.pr = 1;
    this.onResize = null;
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(this.root);
    this._onDisplay = () => this.resize();
    window.addEventListener('gameos:display', this._onDisplay);
    this.resize();
  }

  resize() {
    const rect = this.root.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const scale = clamp(Number(get('renderScale')) || 1, 0.5, 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pr = dpr * scale;
    const bw = Math.max(1, Math.round(w * pr));
    const bh = Math.max(1, Math.round(h * pr));
    if (this.canvas.width !== bw) this.canvas.width = bw;
    if (this.canvas.height !== bh) this.canvas.height = bh;
    const changed = w !== this.width || h !== this.height;
    this.width = w;
    this.height = h;
    this.pr = pr;
    if (changed && this.onResize) {
      try { this.onResize(w, h); } catch (error) { console.error(error); }
    }
  }

  // Call before drawing so the context works in CSS pixels.
  present() {
    this.ctx.setTransform(this.canvas.width / this.width, 0, 0, this.canvas.height / this.height, 0, 0);
  }

  setHud(html) {
    this.hud.innerHTML = html;
  }

  setHint(text) {
    this.hintEl.textContent = text || '';
    this.hintEl.hidden = !text;
  }

  showOverlay(markup, onAction) {
    this.overlay.innerHTML = markup;
    this.overlay.classList.remove('hidden');
    this.overlay.onclick = (event) => {
      const button = event.target.closest('[data-act]');
      if (button && button.closest('.game-over') === this.overlay && onAction) {
        onAction(button.dataset.act, button);
      }
    };
  }

  hideOverlay() {
    this.overlay.classList.add('hidden');
    this.overlay.innerHTML = '';
    this.overlay.onclick = null;
  }

  destroy() {
    this._ro.disconnect();
    window.removeEventListener('gameos:display', this._onDisplay);
    this.root.remove();
  }
}

// Game-over / pause / start card markup. All copy is supplied by our own games.
export function card({ eyebrow = '', title = '', stat = '', sub = '', buttons = [] }) {
  const actions = buttons
    .map((b) => `<button class="btn${b.primary ? ' primary' : ''}" data-act="${b.act}">${b.label}</button>`)
    .join('');
  return `<div class="over-card">
    ${eyebrow ? `<div class="over-eyebrow">${eyebrow}</div>` : ''}
    <h2>${title}</h2>
    ${stat ? `<div class="over-stat">${stat}</div>` : ''}
    ${sub ? `<p>${sub}</p>` : ''}
    <div class="over-actions">${actions}</div>
  </div>`;
}

// Fixed-schedule frame limiter for games: cap 0 follows the display; capping
// 120 to 60 on a 120 Hz screen holds every second frame, and 120 to 90
// averages 90 fps instead of bursting down to 60.
export class GameLoop {
  constructor(stage, api, { update, draw, pauseWhenBlurred = true }) {
    this.stage = stage;
    this.api = api;
    this.update = update;
    this.draw = draw;
    this.pauseWhenBlurred = pauseWhenBlurred;
    this.pacer = new Pacer();
    this.last = 0;
    this.samples = [];
    this.measuredAt = 0;
    this.fps = 0;
    this.paused = false;
    this.destroyed = false;
    this._unsub = null;
    this._unfocus = null;
    this._onDisplay = () => {
      this.pacer.reset();
      this.last = 0;
    };
  }

  start() {
    window.addEventListener('gameos:display', this._onDisplay);
    this._unfocus = this.api.onFocus((focused) => {
      if (!focused) {
        // Drop held keys and skip the jump in time while blurred.
        this.last = 0;
        this.samples.length = 0;
        this.pacer.reset();
      }
    });
    this._unsub = ticker.subscribe((now) => this.frame(now));
    return this;
  }

  setPaused(paused) {
    this.paused = paused;
    this.last = 0;
    this.pacer.reset();
  }

  frame(now) {
    if (this.destroyed || this.paused) return;
    if (this.pauseWhenBlurred && !this.api.isFocused()) return;
    if (!this.pacer.due(now, get('frameCap'))) return;

    const dt = this.last ? Math.min((now - this.last) / 1000, 0.05) : 1 / 60;
    if (this.last) {
      this.samples.push(now - this.last);
      if (this.samples.length > 30) this.samples.shift();
      if (now - this.measuredAt > 300 && this.samples.length > 8) {
        this.measuredAt = now;
        const sorted = this.samples.slice().sort((a, b) => a - b);
        const med = sorted[sorted.length >> 1];
        this.fps = med > 0 ? 1000 / med : 0;
      }
    }
    this.last = now;

    this.update(dt, now / 1000);
    this.stage.present();
    this.draw(now / 1000);
  }

  destroy() {
    this.destroyed = true;
    this._unsub?.();
    this._unfocus?.();
    window.removeEventListener('gameos:display', this._onDisplay);
  }
}

const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);

export function createKeys(api) {
  const down = new Set();
  const isTyping = (target) => {
    if (!target) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  };
  const onDown = (event) => {
    if (!api.isFocused() || isTyping(event.target)) return;
    if (GAME_KEYS.has(event.code)) event.preventDefault();
    down.add(event.code);
  };
  const onUp = (event) => {
    if (GAME_KEYS.has(event.code) && !isTyping(event.target)) event.preventDefault();
    down.delete(event.code);
  };
  const clear = () => down.clear();
  const onBlur = () => clear();
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', onBlur);
  const unfocus = api.onFocus((focused) => { if (!focused) clear(); });

  return {
    down: (code) => down.has(code),
    any: (...codes) => codes.some((code) => down.has(code)),
    clear,
    destroy() {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      unfocus();
    },
  };
}

export function connectedPad() {
  if (!navigator.getGamepads) return null;
  for (const pad of navigator.getGamepads()) {
    if (pad && pad.connected) return pad;
  }
  return null;
}

export function padAxes(pad) {
  if (!pad) return { x: 0, y: 0, aimX: 0, aimY: 0 };
  const dead = (v) => (Math.abs(v) < 0.18 ? 0 : v);
  return {
    x: dead(pad.axes[0] || 0),
    y: dead(pad.axes[1] || 0),
    aimX: dead(pad.axes[2] || 0),
    aimY: dead(pad.axes[3] || 0),
  };
}

export class Particles {
  constructor(max = 240) {
    this.max = max;
    this.items = [];
  }

  burst(x, y, count, { color = '#22d3ee', speed = 160, spread = TAU, angle = 0, life = 0.6, size = 3, gravity = 0, drag = 1.5 } = {}) {
    const room = Math.max(0, this.max - this.items.length);
    const n = Math.min(count, room);
    for (let i = 0; i < n; i++) {
      const a = angle + rand(-spread / 2, spread / 2);
      const v = rand(speed * 0.25, speed);
      const l = rand(life * 0.5, life);
      this.items.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: l, max: l,
        size: rand(size * 0.5, size),
        color, gravity, drag,
      });
    }
  }

  ring(x, y, count, { color = '#a3e635', speed = 220, life = 0.45, size = 2.5, drag = 2 } = {}) {
    const room = Math.max(0, this.max - this.items.length);
    const n = Math.min(count, room);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const l = rand(life * 0.6, life);
      this.items.push({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: l, max: l,
        size, color, gravity: 0, drag,
      });
    }
  }

  update(dt) {
    const items = this.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i];
      p.life -= dt;
      if (p.life <= 0) {
        items[i] = items[items.length - 1];
        items.pop();
        continue;
      }
      p.vx -= p.vx * p.drag * dt;
      p.vy -= p.vy * p.drag * dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  draw(ctx) {
    const items = this.items;
    if (!items.length) return;
    const prevOp = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    for (const p of items) {
      const t = Math.max(0, p.life / p.max);
      ctx.globalAlpha = t;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.5, p.size * t), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = prevOp;
  }

  clear() {
    this.items.length = 0;
  }
}

export function saveReflexBest(hits, avgMs) {
  const result = recordScore('reflex', hits);
  if (result.isBest) setMeta('reflex', { avgMs: Math.round(avgMs) });
  return result;
}
