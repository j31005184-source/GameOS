// One requestAnimationFrame clock for the whole OS. It measures the browser's
// real frame clock so the UI can show Hz, FPS and a frame-time graph, and it
// feeds every running game from the same rAF turn.
const CANON = [60, 90, 120, 144, 165, 240, 360];
const GRAPH_SIZE = 120;

function snapHz(hz) {
  for (const c of CANON) {
    if (Math.abs(hz - c) / c < 0.06) return c;
  }
  return Math.max(1, Math.round(hz));
}

function median(values) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

class Ticker {
  constructor() {
    this.subs = new Set();
    this.statsSubs = new Set();
    this.running = false;
    this.last = 0;
    this.raw = 0;
    this.now = 0;
    this.dt = 16.67;
    this.frames = 0;
    this.intervals = [];
    this.graph = new Float32Array(GRAPH_SIZE);
    this.graphIndex = 0;
    this.hz = 60;
    this.rawHz = 60;
    this.fps = 60;
    this.measuredAt = 0;
    this._loop = this._loop.bind(this);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.last = 0;
        this.raw = 0;
        this.intervals.length = 0;
      } else {
        this.last = 0;
        this.raw = 0;
      }
    });
  }

  start() {
    if (this.running) return;
    this.running = true;
    requestAnimationFrame(this._loop);
  }

  subscribe(fn) {
    this.subs.add(fn);
    this.start();
    return () => this.subs.delete(fn);
  }

  onStats(fn) {
    this.statsSubs.add(fn);
    this.start();
    return () => this.statsSubs.delete(fn);
  }

  _loop(now) {
    if (!this.running) return;
    requestAnimationFrame(this._loop);
    if (document.hidden) { this.last = 0; this.raw = 0; return; }

    const first = this.last === 0;
    let dt = first ? 16.67 : now - this.last;
    if (dt <= 0 || dt > 250) dt = 16.67;

    // Native display clock: only count consecutive, sane frames.
    if (!first && dt <= 60) {
      this.intervals.push(dt);
      if (this.intervals.length > 90) this.intervals.shift();
    }

    this.graph[this.graphIndex] = dt;
    this.graphIndex = (this.graphIndex + 1) % GRAPH_SIZE;
    this.now = now;
    this.dt = dt;
    this.last = now;
    this.frames++;

    if (now - this.measuredAt > 400 && this.intervals.length > 8) {
      this.measuredAt = now;
      const recent = this.intervals.slice(-45);
      const med = median(recent);
      if (med > 0) {
        this.rawHz = 1000 / med;
        this.fps = this.rawHz;
        this.hz = snapHz(this.rawHz);
      }
      for (const fn of this.statsSubs) {
        try { fn(this.snapshot()); } catch (error) { console.error(error); }
      }
    }

    for (const fn of this.subs) {
      try { fn(now, dt); } catch (error) { console.error('ticker subscriber', error); }
    }
  }

  snapshot() {
    return {
      hz: this.hz,
      rawHz: this.rawHz,
      fps: this.fps,
      graph: this.graph,
      graphIndex: this.graphIndex,
    };
  }

  // Read the frame-time ring oldest → newest.
  timeline() {
    const out = new Array(GRAPH_SIZE);
    for (let i = 0; i < GRAPH_SIZE; i++) {
      out[i] = this.graph[(this.graphIndex + i) % GRAPH_SIZE];
    }
    return out;
  }
}

// A frame pacer for capped game loops. Unlike "skip if the next vsync has not
// passed" it keeps a fixed schedule, so capping 120 to 60 on a 120 Hz screen
// holds 60 fps and capping to 90 averages 90 fps instead of drifting to native.
export class Pacer {
  constructor() { this.next = 0; }

  reset() { this.next = 0; }

  due(now, capHz) {
    if (!capHz) return true;
    const interval = 1000 / capHz;
    if (this.next === 0) {
      this.next = now;
    }
    if (now + 0.5 < this.next) return false;
    this.next += interval;
    // After a pause, jump the schedule forward instead of bursting frames.
    if (this.next < now - interval) this.next = now + interval;
    return true;
  }
}

export const ticker = new Ticker();
export { median, snapHz, CANON };
