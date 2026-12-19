// Tiny persistent state for GameOS: settings, scores and per-game stats.
const KEY = 'gameos.v1';
const SCORES = 'gameos.scores.v1';
const STATS = 'gameos.stats.v1';

const DEFAULTS = {
  accent: 'cyan',
  wallpaper: 'aurora',
  sound: true,
  perfMode: true,
  reduceMotion: false,
  showFps: true,
  frameCap: 0,        // 0 = follow the display, else 60 / 90 / 120 / 144 / 165 / 240
  renderScale: 1,     // 0.5 – 1.0, lower = fewer pixels = more frames
  bootSeen: false,
  remoteUrl: '',      // last Remote Desktop session link
};

const ACCENTS = ['cyan', 'magenta', 'lime', 'amber', 'violet'];
const WALLS = ['aurora', 'grid', 'plain'];
const CAPS = [0, 60, 90, 120, 144, 165, 240];
const SCALES = [0.5, 0.6, 0.75, 0.85, 1];

let state = { ...DEFAULTS };
let scores = {};
let stats = {};
const listeners = new Set();

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

export function load() {
  state = { ...DEFAULTS, ...readJSON(KEY, {}) };
  if (!ACCENTS.includes(state.accent)) state.accent = DEFAULTS.accent;
  if (!WALLS.includes(state.wallpaper)) state.wallpaper = DEFAULTS.wallpaper;
  if (!CAPS.includes(state.frameCap)) state.frameCap = 0;
  if (!SCALES.includes(state.renderScale)) state.renderScale = 1;
  scores = readJSON(SCORES, {});
  stats = readJSON(STATS, {});
  return state;
}

export function get(key) {
  return state[key];
}

export function getAll() {
  return { ...state };
}

export function patch(changes) {
  const next = { ...state, ...changes };
  if (!ACCENTS.includes(next.accent)) next.accent = DEFAULTS.accent;
  if (!WALLS.includes(next.wallpaper)) next.wallpaper = DEFAULTS.wallpaper;
  if (!CAPS.includes(next.frameCap)) next.frameCap = 0;
  if (!SCALES.includes(next.renderScale)) next.renderScale = 1;
  state = next;
  writeJSON(KEY, state);
  for (const fn of listeners) fn(state);
  return state;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetSettings() {
  state = { ...DEFAULTS, bootSeen: state.bootSeen };
  writeJSON(KEY, state);
  for (const fn of listeners) fn(state);
  return state;
}

export function resetScores() {
  scores = {};
  stats = {};
  writeJSON(SCORES, scores);
  writeJSON(STATS, stats);
}

export function getBest(id) {
  return Number(scores[id]) || 0;
}

export function submitScore(id, value) {
  const previous = getBest(id);
  const isBest = value > previous;
  if (isBest) {
    scores[id] = value;
    writeJSON(SCORES, scores);
  }
  return { best: Math.max(previous, value), isBest };
}

export function setMeta(id, meta) {
  stats[id] = { ...(stats[id] || {}), ...meta };
  writeJSON(STATS, stats);
}

export function getMeta(id) {
  return { ...(stats[id] || {}) };
}

export const OPTIONS = {
  ACCENTS, WALLS, CAPS, SCALES,
  ACCENT_LABELS: { cyan: 'Cyan Pulse', magenta: 'Magenta Heat', lime: 'Lime Surge', amber: 'Amber Core', violet: 'Violet Void' },
  WALL_LABELS: { aurora: 'Aurora', grid: 'Grid', plain: 'Plain' },
};
