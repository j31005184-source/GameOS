// Window manager: floating app windows, focus, focus mode, drag and lifecycle.
// Every app is loaded lazily; a mounted app gets an api bound to its window.
import * as store from './store.js';
import { ticker } from './ticker.js';
import { sfx } from './audio.js';
import { icon } from './icons.js';

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

const isPhone = () => window.matchMedia('(max-width: 760px)').matches;

class WindowManager {
  constructor() {
    this.workspaceEl = null;
    this.windowsEl = null;
    this.shellEl = null;
    this.apps = new Map();
    this.wins = new Map();
    this.order = [];
    this.activeId = null;
    this.focusModeId = null;
    this.z = 20;
    this.openCount = 0;
    this.changeSubs = new Set();
    this.notify = () => {};
  }

  init({ workspaceEl, windowsEl, shellEl, apps, notify }) {
    this.workspaceEl = workspaceEl;
    this.windowsEl = windowsEl;
    this.shellEl = shellEl;
    this.notify = notify || this.notify;
    for (const app of apps) this.apps.set(app.id, app);

    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.focusModeId) {
        event.preventDefault();
        this.setFocusMode(this.focusModeId, false);
      }
    });
    window.addEventListener('resize', () => this.clampAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.focusModeId) this.setFocusMode(this.focusModeId, false);
    });
  }

  onChange(fn) {
    this.changeSubs.add(fn);
    return () => this.changeSubs.delete(fn);
  }

  emit() {
    for (const fn of this.changeSubs) {
      try { fn(this); } catch (error) { console.error(error); }
    }
  }

  isOpen(appId) {
    return this.wins.has(appId);
  }

  isMinimized(appId) {
    const win = this.wins.get(appId);
    return Boolean(win && win.minimized);
  }

  activeApp() {
    return this.activeId ? this.wins.get(this.activeId)?.app || null : null;
  }

  activeFps() {
    if (!this.activeId) return 0;
    const win = this.wins.get(this.activeId);
    try { return Number(win?.instance?.getFps?.()) || 0; } catch { return 0; }
  }

  focus(id) {
    const win = this.wins.get(id);
    if (!win) return;
    if (win.minimized) {
      win.minimized = false;
      win.root.classList.remove('minimized');
      this.order.push(id);
    }
    if (this.activeId === id) {
      this.order = this.order.filter((x) => x !== id);
      this.order.push(id);
      return;
    }
    this.activeId = id;
    this.order = this.order.filter((x) => x !== id);
    this.order.push(id);
    this.z += 1;
    win.root.style.zIndex = String(this.z);
    // Drop focus from controls in the old window so Space/Enter do not replay buttons.
    const active = document.activeElement;
    if (active && active !== document.body && active.closest('.window')) active.blur?.();
    this.broadcastFocus();
    this.emit();
  }

  broadcastFocus() {
    for (const [id, win] of this.wins) {
      win.root.classList.toggle('active', id === this.activeId);
      for (const fn of win.focusFns) {
        try { fn(id === this.activeId); } catch (error) { console.error(error); }
      }
    }
  }

  async open(appId) {
    const app = this.apps.get(appId);
    if (!app) return;
    const existing = this.wins.get(appId);
    if (existing) {
      this.focus(appId);
      return;
    }

    const root = document.createElement('section');
    root.className = 'window opening';
    root.dataset.app = app.id;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', app.name);
    root.style.setProperty('--app-color', app.color || '#22d3ee');

    const { width, height, left, top } = this.spawnBox();
    root.style.width = `${width}px`;
    root.style.height = `${height}px`;
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
    root.style.zIndex = String(++this.z);

    root.innerHTML = `
      <header class="titlebar">
        <div class="title-left">
          <span class="app-glyph">${icon(app.icon)}</span>
          <span class="title">${escapeHtml(app.name)}</span>
        </div>
        <div class="win-actions">
          <button class="win-btn" data-act="min" title="Minimize" aria-label="Minimize ${escapeHtml(app.name)}">${icon('minimize')}</button>
          <button class="win-btn" data-act="max" title="Focus mode" aria-label="Focus mode for ${escapeHtml(app.name)}">${icon('expand')}</button>
          <button class="win-btn danger" data-act="close" title="Close" aria-label="Close ${escapeHtml(app.name)}">${icon('close')}</button>
        </div>
      </header>
      <div class="window-body">
        <div class="app-loading"><span class="loader"></span><span>Loading ${escapeHtml(app.name)}…</span></div>
      </div>
    `;

    const win = {
      id: app.id,
      app,
      root,
      body: root.querySelector('.window-body'),
      titlebar: root.querySelector('.titlebar'),
      titleEl: root.querySelector('.title'),
      instance: null,
      focusFns: new Set(),
      minimized: false,
      destroyed: false,
    };
    this.wins.set(appId, win);
    this.windowsEl.append(root);
    this.openCount += 1;
    root.style.zIndex = String(++this.z);

    root.addEventListener('pointerdown', () => this.focus(appId), { capture: true });
    root.querySelector('[data-act="min"]').addEventListener('click', (event) => {
      event.stopPropagation();
      this.minimize(appId);
    });
    root.querySelector('[data-act="max"]').addEventListener('click', (event) => {
      event.stopPropagation();
      this.setFocusMode(appId, this.focusModeId !== appId);
    });
    root.querySelector('[data-act="close"]').addEventListener('click', (event) => {
      event.stopPropagation();
      this.close(appId);
    });
    this.attachDrag(win);

    this.activeId = appId;
    this.order = this.order.filter((x) => x !== appId);
    this.order.push(appId);
    this.broadcastFocus();
    this.emit();
    sfx.launch();

    const api = {
      app,
      store,
      ticker,
      sfx,
      get: store.get,
      patch: store.patch,
      subscribe: store.subscribe,
      notify: (text, options) => this.notify(text, options),
      openApp: (id) => this.open(id),
      close: () => this.close(appId),
      focus: () => this.focus(appId),
      requestFocus: () => this.focus(appId),
      isFocused: () => this.activeId === appId,
      onFocus: (fn) => {
        win.focusFns.add(fn);
        return () => win.focusFns.delete(fn);
      },
      setTitle: (text) => { win.titleEl.textContent = text; },
      setGlyph: (name) => { root.querySelector('.app-glyph').innerHTML = icon(name); },
      toggleFocusMode: () => this.setFocusMode(appId, this.focusModeId !== appId),
      exitFocusMode: () => this.setFocusMode(appId, false),
    };

    try {
      const module = await app.load();
      if (win.destroyed) return;
      if (!module || typeof module.mount !== 'function') throw new Error('App has no mount()');
      win.instance = await module.mount(win.body, api);
      root.classList.remove('opening');
      root.classList.add('opened');
    } catch (error) {
      console.error(`Failed to open ${app.id}`, error);
      win.body.innerHTML = `<div class="app-error">
        <div class="app-error-glyph">${icon('info')}</div>
        <h2>${escapeHtml(app.name)} could not start</h2>
        <p>${escapeHtml(error && error.message ? error.message : String(error))}</p>
        <button class="btn primary" data-act="close-error">Close window</button>
      </div>`;
      win.body.querySelector('[data-act="close-error"]').addEventListener('click', () => this.close(appId));
      root.classList.remove('opening');
    }
  }

  spawnBox() {
    const ws = this.workspaceEl.getBoundingClientRect();
    const width = Math.round(Math.min(940, Math.max(320, ws.width * 0.92)));
    const height = Math.round(Math.min(660, Math.max(320, ws.height * 0.9)));
    const slackX = Math.max(0, ws.width - width);
    const slackY = Math.max(0, ws.height - height);
    const step = (this.openCount % 5) * 24;
    const left = Math.round(Math.min(slackX, 18 + step));
    const top = Math.round(Math.min(slackY, 12 + step * 0.85));
    return { width, height, left, top };
  }

  attachDrag(win) {
    const bar = win.titlebar;
    bar.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('button') || isPhone()) return;
      if (win.root.classList.contains('is-focus')) return;
      this.focus(win.id);
      const rect = win.root.getBoundingClientRect();
      const ws = this.workspaceEl.getBoundingClientRect();
      const origLeft = rect.left - ws.left;
      const origTop = rect.top - ws.top;
      const startX = event.clientX;
      const startY = event.clientY;
      bar.setPointerCapture(event.pointerId);

      const move = (ev) => {
        const left = Math.max(-(rect.width - 90), Math.min(ws.width - 90, origLeft + ev.clientX - startX));
        const top = Math.max(0, Math.min(ws.height - 42, origTop + ev.clientY - startY));
        win.root.style.left = `${left}px`;
        win.root.style.top = `${top}px`;
      };
      const up = (ev) => {
        bar.removeEventListener('pointermove', move);
        bar.removeEventListener('pointerup', up);
        bar.removeEventListener('pointercancel', up);
        try { bar.releasePointerCapture(ev.pointerId); } catch { /* already released */ }
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
      bar.addEventListener('pointercancel', up);
    });

    bar.addEventListener('dblclick', (event) => {
      if (event.target.closest('button') || isPhone()) return;
      this.setFocusMode(win.id, this.focusModeId !== win.id);
    });
  }

  clampAll() {
    if (isPhone()) return;
    const ws = this.workspaceEl.getBoundingClientRect();
    for (const win of this.wins.values()) {
      if (win.root.classList.contains('is-focus')) continue;
      const rect = win.root.getBoundingClientRect();
      const left = Math.max(-(rect.width - 90), Math.min(ws.width - 90, rect.left - ws.left));
      const top = Math.max(0, Math.min(ws.height - 42, rect.top - ws.top));
      win.root.style.left = `${left}px`;
      win.root.style.top = `${top}px`;
    }
  }

  minimize(id) {
    const win = this.wins.get(id);
    if (!win) return;
    if (this.focusModeId === id) this.setFocusMode(id, false);
    win.minimized = true;
    win.root.classList.add('minimized');
    if (this.activeId === id) {
      this.order = this.order.filter((x) => x !== id);
      const nextId = [...this.order].reverse().find((wid) => this.wins.get(wid) && !this.wins.get(wid).minimized);
      this.activeId = nextId || null;
      if (this.activeId) {
        this.z += 1;
        this.wins.get(this.activeId).root.style.zIndex = String(this.z);
      }
      this.broadcastFocus();
    }
    this.emit();
  }

  setFocusMode(id, on) {
    const win = this.wins.get(id);
    if (!win) return;
    const maxBtn = win.root.querySelector('[data-act="max"]');
    if (on) {
      if (this.focusModeId && this.focusModeId !== id) this.setFocusMode(this.focusModeId, false);
      this.focus(id);
      this.focusModeId = id;
      win.root.classList.add('is-focus');
      this.shellEl.classList.add('focus-mode');
      win.root.style.left = '';
      win.root.style.top = '';
      if (maxBtn) {
        maxBtn.innerHTML = icon('shrink');
        maxBtn.title = 'Leave focus mode';
        maxBtn.setAttribute('aria-label', 'Leave focus mode');
      }
    } else {
      if (this.focusModeId !== id) return;
      this.focusModeId = null;
      win.root.classList.remove('is-focus');
      this.shellEl.classList.remove('focus-mode');
      if (maxBtn) {
        maxBtn.innerHTML = icon('expand');
        maxBtn.title = 'Focus mode';
        maxBtn.setAttribute('aria-label', `Focus mode for ${win.app.name}`);
      }
      // Return the window to a sensible place inside the workspace.
      const ws = this.workspaceEl.getBoundingClientRect();
      const width = Math.min(940, ws.width * 0.92);
      const height = Math.min(660, ws.height * 0.9);
      const left = Math.max(0, Math.min(ws.width - width, ws.width * 0.5 - width / 2));
      const top = Math.max(0, Math.min(ws.height - height, ws.height * 0.5 - height / 2));
      win.root.style.width = `${width}px`;
      win.root.style.height = `${height}px`;
      win.root.style.left = `${Math.max(0, left)}px`;
      win.root.style.top = `${Math.max(0, top)}px`;
      this.focus(id);
    }
    this.emit();
  }

  close(id) {
    const win = this.wins.get(id);
    if (!win) return;
    if (this.focusModeId === id) this.setFocusMode(id, false);
    win.destroyed = true;
    try { win.instance?.destroy?.(); } catch (error) { console.error(error); }
    win.root.remove();
    this.wins.delete(id);
    this.order = this.order.filter((x) => x !== id);
    if (this.activeId === id) {
      const nextId = [...this.order].reverse().find((wid) => this.wins.has(wid));
      this.activeId = nextId || null;
      if (this.activeId) {
        const next = this.wins.get(this.activeId);
        if (next.minimized) {
          next.minimized = false;
          next.root.classList.remove('minimized');
        }
        this.z += 1;
        next.root.style.zIndex = String(this.z);
      }
      this.broadcastFocus();
    }
    this.emit();
  }

  closeAll() {
    for (const id of [...this.wins.keys()]) this.close(id);
  }
}

export const wm = new WindowManager();
