// Zero-asset sound effects synthesised with WebAudio. Nothing loads, nothing
// blocks, and every call is cheap enough to fire from a game loop.
import { get } from './store.js';

let ctx = null;

function context() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try { ctx = new AC(); } catch { ctx = null; }
  return ctx;
}

export function unlockAudio() {
  const c = context();
  if (c && c.state === 'suspended') c.resume().catch(() => {});
  const master = c ? c.destination : null;
  return master;
}

window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('keydown', unlockAudio);

function enabled() {
  return get('sound');
}

function tone({ f = 440, f2 = 0, t = 0.08, type = 'sine', v = 0.12, delay = 0 }) {
  if (!enabled()) return;
  const c = context();
  if (!c) return;
  if (c.state === 'suspended') c.resume().catch(() => {});
  const now = c.currentTime + delay;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, f), now);
  if (f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), now + t);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(v, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + t);
  osc.connect(gain).connect(c.destination);
  osc.start(now);
  osc.stop(now + t + 0.03);
}

function noise({ t = 0.2, v = 0.15, cutoff = 900 } = {}) {
  if (!enabled()) return;
  const c = context();
  if (!c) return;
  if (c.state === 'suspended') c.resume().catch(() => {});
  const length = Math.max(1, Math.floor(c.sampleRate * t));
  const buffer = c.createBuffer(1, length, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  }
  const src = c.createBufferSource();
  src.buffer = buffer;
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const gain = c.createGain();
  gain.gain.value = v;
  src.connect(filter).connect(gain).connect(c.destination);
  src.start();
}

export const sfx = {
  tap() { tone({ f: 620, f2: 760, t: 0.04, type: 'triangle', v: 0.06 }); },
  launch() { tone({ f: 392, f2: 784, t: 0.14, type: 'triangle', v: 0.09 }); tone({ f: 523, f2: 1046, t: 0.16, type: 'sine', v: 0.06, delay: 0.05 }); },
  shoot() { tone({ f: 880, f2: 440, t: 0.05, type: 'square', v: 0.035 }); },
  hit() { tone({ f: 240, f2: 160, t: 0.07, type: 'triangle', v: 0.08 }); },
  point() { tone({ f: 660, t: 0.06, type: 'sine', v: 0.07 }); tone({ f: 990, t: 0.09, type: 'sine', v: 0.05, delay: 0.05 }); },
  bounce() { tone({ f: 500, f2: 640, t: 0.03, type: 'triangle', v: 0.04 }); },
  power() { tone({ f: 523, t: 0.08, type: 'triangle', v: 0.07 }); tone({ f: 659, t: 0.08, type: 'triangle', v: 0.07, delay: 0.06 }); tone({ f: 784, t: 0.14, type: 'triangle', v: 0.08, delay: 0.12 }); },
  explode() { noise({ t: 0.28, v: 0.14, cutoff: 520 }); tone({ f: 140, f2: 50, t: 0.22, type: 'sawtooth', v: 0.06 }); },
  gameover() { tone({ f: 330, f2: 165, t: 0.3, type: 'sawtooth', v: 0.07 }); tone({ f: 247, f2: 123, t: 0.4, type: 'triangle', v: 0.06, delay: 0.14 }); },
  start() { tone({ f: 440, f2: 880, t: 0.16, type: 'triangle', v: 0.08 }); },
  deny() { tone({ f: 170, f2: 120, t: 0.12, type: 'square', v: 0.05 }); },
};
