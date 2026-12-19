// Reflex Range — a 30-second aim trainer. Targets shrink and fade on a timer;
// reaction time is measured from the frame the target appears to the frame it
// is hit, so a 120 Hz display really does show finer timing. Mouse, touch and
// gamepad (right stick + A / trigger) all drive the crosshair.
import { getBest, getMeta } from '../core/store.js';
import { sfx } from '../core/audio.js';
import {
  Stage, GameLoop, connectedPad, padAxes, Particles, card,
  clamp, rand, TAU, dist, fmt, saveReflexBest,
} from '../core/gamekit.js';

const RUN_TIME = 30;
const TARGET_LIFE = 1.65;

export function mount(container, api) {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const stage = new Stage(container, {
    id: 'reflex',
    hint: coarse ? 'Tap the targets before they fade' : 'Click the targets before they fade · gamepad: right stick aims, A fires',
  });
  stage.setHud(`<div class="hud-left">
      <div class="pill"><span class="hud-label">Time</span><span class="hud-value" data-hud="time">30s</span></div>
      <div class="pill"><span class="hud-label">Hits</span><span class="hud-value" data-hud="hits">0</span></div>
    </div>
    <div class="hud-right">
      <div class="pill"><span class="hud-label">Avg</span><span class="hud-value" data-hud="avg">—</span></div>
      <div class="pill"><span class="hud-label">Best</span><span class="hud-value" data-hud="best">0</span></div>
    </div>`);
  const hudTime = stage.hud.querySelector('[data-hud="time"]');
  const hudHits = stage.hud.querySelector('[data-hud="hits"]');
  const hudAvg = stage.hud.querySelector('[data-hud="avg"]');
  const hudBest = stage.hud.querySelector('[data-hud="best"]');
  hudBest.textContent = fmt(getBest('reflex'));

  const ctx = stage.ctx;
  const canvas = stage.canvas;
  canvas.style.cursor = 'none';
  const particles = new Particles(180);

  let w = stage.width;
  let h = stage.height;
  let bg = null;
  let state = 'ready';
  let time = 0;
  let timeLeft = RUN_TIME;
  let hits = 0;
  let misses = 0;
  let reactionSum = 0;
  let target = null;
  let spawnTimer = 0;
  let lastTargetX = -9999;
  let lastTargetY = -9999;
  let shake = 0;
  let prevPadFire = false;
  let lastShownTime = -1;
  const ripples = [];
  const floaters = [];
  const aimCursor = { x: 0, y: 0, active: false };

  function updateHud() {
    hudHits.textContent = fmt(hits);
    hudAvg.textContent = hits ? `${Math.round(reactionSum / hits)} ms` : '—';
    hudBest.textContent = fmt(getBest('reflex'));
  }

  function currentAvg() {
    return hits ? reactionSum / hits : 0;
  }

  function buildBackdrop() {
    const pr = stage.pr;
    bg = document.createElement('canvas');
    bg.width = Math.max(1, Math.round(w * pr));
    bg.height = Math.max(1, Math.round(h * pr));
    const b = bg.getContext('2d');
    b.setTransform(pr, 0, 0, pr, 0, 0);
    const grad = b.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    grad.addColorStop(0, '#1c160a');
    grad.addColorStop(0.55, '#0d0b06');
    grad.addColorStop(1, '#050402');
    b.fillStyle = grad;
    b.fillRect(0, 0, w, h);

    b.strokeStyle = 'rgba(255,210,110,.05)';
    b.lineWidth = 1;
    const step = 46;
    b.beginPath();
    for (let x = ((w / 2) % step + step) % step; x < w; x += step) {
      b.moveTo(Math.round(x) + 0.5, 0);
      b.lineTo(Math.round(x) + 0.5, h);
    }
    for (let y = ((h / 2) % step + step) % step; y < h; y += step) {
      b.moveTo(0, Math.round(y) + 0.5);
      b.lineTo(w, Math.round(y) + 0.5);
    }
    b.stroke();

    // Range rings from the centre.
    b.strokeStyle = 'rgba(251,191,36,.07)';
    for (let r = 80; r < Math.max(w, h); r += 80) {
      b.beginPath();
      b.arc(w / 2, h / 2, r, 0, TAU);
      b.stroke();
    }
  }

  function targetRadius() {
    const base = clamp(Math.min(w, h) * 0.058, 21, 32);
    return base * rand(0.94, 1.12);
  }

  function spawnTarget() {
    const r = targetRadius();
    const left = r + 16;
    const right = w - r - 16;
    const top = 66;
    const bottom = h - r - 34;
    const cx = aimCursor.active ? aimCursor.x : w / 2;
    const cy = aimCursor.active ? aimCursor.y : h / 2;
    let x = (left + right) / 2;
    let y = (top + Math.max(top, bottom)) / 2;

    for (let attempt = 0; attempt < 28; attempt++) {
      x = rand(left, Math.max(left, right));
      y = rand(top, Math.max(top, bottom));
      const farFromLast = lastTargetX < -999 || dist(x, y, lastTargetX, lastTargetY) > Math.min(w, h) * 0.26;
      const farFromAim = !aimCursor.active || dist(x, y, cx, cy) > 72;
      if (farFromLast && farFromAim) break;
    }
    lastTargetX = x;
    lastTargetY = y;
    target = {
      x, y,
      baseR: r,
      r,
      t: TARGET_LIFE,
      life: TARGET_LIFE,
      bornAt: time,
    };
  }

  function moveCursorTo(x, y) {
    aimCursor.x = clamp(x, 8, w - 8);
    aimCursor.y = clamp(y, 8, h - 8);
    aimCursor.active = true;
  }

  function addRipple(x, y, hit) {
    ripples.push({ x, y, t: 0.34, life: 0.34, hit });
    if (ripples.length > 10) ripples.shift();
  }

  function addFloater(x, y, text, color) {
    floaters.push({ x, y, text, color, t: 0.62, life: 0.62 });
    if (floaters.length > 6) floaters.shift();
  }

  function shootAt(x, y, touch) {
    if (state !== 'playing') return;
    addRipple(x, y, target ? dist(x, y, target.x, target.y) <= target.r + (touch ? 6 : 2) : false);
    if (target && dist(x, y, target.x, target.y) <= target.r + (touch ? 6 : 2)) {
      const reaction = Math.max(0, (time - target.bornAt) * 1000);
      hits += 1;
      reactionSum += reaction;
      particles.burst(target.x, target.y, 12, {
        color: '#fbbf24', speed: 240, life: 0.36, size: 3, spread: TAU, drag: 2.4,
      });
      particles.ring(target.x, target.y, 10, { color: '#22d3ee', speed: 210, life: 0.32, size: 2.2 });
      addFloater(target.x, target.y - target.r - 6, `${Math.round(reaction)} ms`, '#fbbf24');
      sfx.point();
      shake = Math.max(shake, 1.8);
      target = null;
      spawnTimer = 0.07;
      updateHud();
    } else {
      misses += 1;
      addFloater(x, y - 10, 'MISS', '#fb7185');
      sfx.deny();
    }
  }

  function readyBestText() {
    const best = getBest('reflex');
    if (!best) return 'Hit each target before it fades. Targets shrink as their time runs out.';
    const meta = getMeta('reflex');
    return meta && meta.avgMs
      ? `Best ${fmt(best)} hits · ${Math.round(meta.avgMs)} ms average`
      : `Best ${fmt(best)} hits — beat it.`;
  }

  function showReadyOverlay() {
    stage.showOverlay(card({
      eyebrow: 'AIM TRAINER · 30 SECONDS',
      title: 'Reflex Range',
      stat: '30s',
      sub: readyBestText(),
      buttons: [
        { label: 'Start run', act: 'start', primary: true },
        { label: 'Close', act: 'close' },
      ],
    }), (act) => {
      if (act === 'start') startRun();
      else if (act === 'close') api.close();
    });
  }

  function startRun() {
    stage.hideOverlay();
    state = 'playing';
    timeLeft = RUN_TIME;
    hits = 0;
    misses = 0;
    reactionSum = 0;
    target = null;
    spawnTimer = 0;
    lastTargetX = -9999;
    lastTargetY = -9999;
    lastShownTime = -1;
    shake = 0;
    ripples.length = 0;
    floaters.length = 0;
    particles.clear();
    if (!aimCursor.active) {
      aimCursor.x = w / 2;
      aimCursor.y = h / 2;
    }
    spawnTarget();
    updateHud();
    hudTime.textContent = `${RUN_TIME}s`;
    sfx.start();
  }

  function endRun() {
    state = 'over';
    target = null;
    const avg = currentAvg();
    const shots = hits + misses;
    const accuracy = shots ? Math.round((hits / shots) * 100) : 0;
    const result = saveReflexBest(hits, avg);
    hudBest.textContent = fmt(result.best);
    const avgText = hits ? `${Math.round(avg)} ms average` : 'no hits';
    const sub = `${avgText} · ${accuracy}% accuracy · ${result.isBest ? 'new personal best' : `best ${fmt(result.best)} hits`}.`;
    stage.showOverlay(card({
      eyebrow: 'RUN COMPLETE · 30 SECONDS',
      title: result.isBest ? 'New best run' : 'Time!',
      stat: `${fmt(hits)} ${hits === 1 ? 'hit' : 'hits'}`,
      sub,
      buttons: [
        { label: 'Run again', act: 'again', primary: true },
        { label: 'Close', act: 'close' },
      ],
    }), (act) => {
      if (act === 'again') startRun();
      else if (act === 'close') api.close();
    });
    sfx.power();
  }

  function onResize() {
    w = stage.width;
    h = stage.height;
    buildBackdrop();
    if (target) {
      target.x = clamp(target.x, target.r + 16, w - target.r - 16);
      target.y = clamp(target.y, 66, Math.max(66, h - target.r - 34));
    }
    aimCursor.x = clamp(aimCursor.x, 8, w - 8);
    aimCursor.y = clamp(aimCursor.y, 8, h - 8);
    lastTargetX = -9999;
    lastTargetY = -9999;
  }
  stage.onResize = onResize;

  function update(dt) {
    time += dt;
    particles.update(dt);
    shake = Math.max(0, shake - 20 * dt);

    for (let i = ripples.length - 1; i >= 0; i--) {
      ripples[i].t -= dt;
      if (ripples[i].t <= 0) ripples.splice(i, 1);
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      floaters[i].t -= dt;
      floaters[i].y -= 26 * dt;
      if (floaters[i].t <= 0) floaters.splice(i, 1);
    }

    const pad = connectedPad();
    const padFire = Boolean(pad && (pad.buttons[0]?.pressed || (pad.buttons[7]?.value || 0) > 0.2));

    if (state !== 'playing') {
      if (padFire && !prevPadFire) {
        prevPadFire = true;
        startRun();
      } else {
        prevPadFire = padFire;
      }
      return;
    }

    timeLeft -= dt;
    const shown = Math.max(0, Math.ceil(timeLeft));
    if (shown !== lastShownTime) {
      lastShownTime = shown;
      hudTime.textContent = `${shown}s`;
    }
    if (timeLeft <= 0) {
      timeLeft = 0;
      hudTime.textContent = '0s';
      endRun();
      return;
    }

    if (target) {
      target.t -= dt;
      target.r = target.baseR * (0.7 + 0.3 * clamp(target.t / target.life, 0, 1));
      if (target.t <= 0) {
        misses += 1;
        addFloater(target.x, target.y - target.r - 6, 'MISS', '#fb7185');
        addRipple(target.x, target.y, false);
        sfx.deny();
        target = null;
        spawnTimer = 0.12;
      }
    } else if (spawnTimer > 0) {
      spawnTimer -= dt;
    }
    if (!target && spawnTimer <= 0) spawnTarget();

    if (pad) {
      const axes = padAxes(pad);
      if (Math.hypot(axes.aimX, axes.aimY) > 0.2) {
        moveCursorTo(aimCursor.x + axes.aimX * 760 * dt, aimCursor.y + axes.aimY * 760 * dt);
      }
      const fire = Boolean(pad.buttons[0]?.pressed || (pad.buttons[7]?.value || 0) > 0.2);
      if (fire && !prevPadFire) shootAt(aimCursor.x, aimCursor.y, false);
      prevPadFire = fire;
    }
  }

  function drawTarget() {
    if (!target) return;
    const { x, y, r } = target;
    const remain = clamp(target.t / target.life, 0, 1);
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(x, y, r + 14, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.fillStyle = 'rgba(251,191,36,.18)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.42, 0, TAU);
    ctx.stroke();

    ctx.fillStyle = '#fff7d6';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(2.4, r * 0.12), 0, TAU);
    ctx.fill();

    // Time remaining arc around the target.
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, r + 7, -Math.PI / 2, -Math.PI / 2 + TAU * remain);
    ctx.stroke();
    ctx.restore();
  }

  function drawCrosshair() {
    if (!aimCursor.active) return;
    const { x, y } = aimCursor;
    ctx.save();
    ctx.strokeStyle = 'rgba(34,211,238,.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 10 + Math.sin(time * 6) * 0.5, 0, TAU);
    ctx.moveTo(x - 16, y);
    ctx.lineTo(x - 5, y);
    ctx.moveTo(x + 5, y);
    ctx.lineTo(x + 16, y);
    ctx.moveTo(x, y - 16);
    ctx.lineTo(x, y - 5);
    ctx.moveTo(x, y + 5);
    ctx.lineTo(x, y + 16);
    ctx.stroke();
    ctx.fillStyle = '#e6fbff';
    ctx.beginPath();
    ctx.arc(x, y, 1.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    if (!bg) return;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(bg, 0, 0, w, h);

    const shx = Math.sin(time * 73) * shake;
    const shy = Math.cos(time * 61) * shake;
    ctx.save();
    ctx.translate(shx, shy);

    drawTarget();
    particles.draw(ctx);

    for (const r of ripples) {
      const t = clamp(r.t / r.life, 0, 1);
      ctx.save();
      ctx.globalAlpha = t * 0.85;
      ctx.strokeStyle = r.hit ? '#22d3ee' : '#fb7185';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 10 + (1 - t) * 34, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 13px ui-monospace, Menlo, monospace';
    for (const f of floaters) {
      ctx.globalAlpha = clamp(f.t / f.life, 0, 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();

    drawCrosshair();
    ctx.restore();
  }

  // --- Input ------------------------------------------------------------
  const localPoint = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event) => {
    if (state !== 'playing') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const p = localPoint(event);
    const touch = event.pointerType === 'touch';
    if (!touch) moveCursorTo(p.x, p.y);
    shootAt(p.x, p.y, touch);
    try { canvas.setPointerCapture(event.pointerId); } catch { /* no capture */ }
  };

  const onPointerMove = (event) => {
    if (event.pointerType === 'touch') return;
    const p = localPoint(event);
    moveCursorTo(p.x, p.y);
  };

  const onContextMenu = (event) => event.preventDefault();
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('contextmenu', onContextMenu);

  const onOverKey = (event) => {
    if (state === 'playing' || !api.isFocused() || event.repeat) return;
    if (event.code === 'Enter' || event.code === 'Space') {
      event.preventDefault();
      startRun();
    }
  };
  window.addEventListener('keydown', onOverKey);

  onResize();
  aimCursor.x = w / 2;
  aimCursor.y = h / 2;
  updateHud();
  showReadyOverlay();

  const loop = new GameLoop(stage, api, { update, draw }).start();

  return {
    getFps: () => loop.fps,
    destroy() {
      loop.destroy();
      window.removeEventListener('keydown', onOverKey);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.style.cursor = '';
      stage.destroy();
    },
  };
}
