// Neon Serpent — a continuous, curved snake that turns instead of hopping
// grid cells. Steering follows keys, mouse, touch or stick, and collision uses
// a spaced spine so it behaves the same at 60 Hz and 240 Hz.
import { getBest } from '../core/store.js';
import { sfx } from '../core/audio.js';
import {
  Stage, GameLoop, createKeys, connectedPad, padAxes, Particles, card,
  clamp, rand, TAU, dist, fmt, recordScore,
} from '../core/gamekit.js';

const PAD = 14;
const RADIUS = 9.5;
const SPINE_STEP = 11;
const START_LENGTH = 150;
const START_SPEED = 168;
const MAX_SPEED = 296;
const TURN_RATE = 3.35;
const ORB_R = 8;

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function mount(container, api) {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const stage = new Stage(container, {
    id: 'serpent',
    hint: coarse ? 'Touch and drag to steer · avoid your tail and the walls' : 'WASD / arrows, mouse or stick steers · avoid your tail and the walls',
  });
  stage.setHud(`<div class="hud-left">
      <div class="pill"><span class="hud-label">Score</span><span class="hud-value" data-hud="score">0</span></div>
      <div class="pill"><span class="hud-label">Speed</span><span class="hud-value" data-hud="speed">0</span></div>
    </div>
    <div class="hud-right">
      <div class="pill"><span class="hud-label">Best</span><span class="hud-value" data-hud="best">0</span></div>
    </div>`);
  const hudScore = stage.hud.querySelector('[data-hud="score"]');
  const hudSpeed = stage.hud.querySelector('[data-hud="speed"]');
  const hudBest = stage.hud.querySelector('[data-hud="best"]');
  hudBest.textContent = fmt(getBest('serpent'));

  const ctx = stage.ctx;
  const canvas = stage.canvas;
  const keys = createKeys(api);
  const particles = new Particles(200);

  let w = stage.width;
  let h = stage.height;
  let bg = null;
  let state = 'ready';
  let time = 0;
  let score = 0;
  let speed = START_SPEED;
  let targetLength = START_LENGTH;
  let heading = 0;
  let head = { x: w / 2, y: h / 2 };
  let path = [];        // oldest (tail) → newest (near head)
  let pathLength = 0;
  let spine = [];
  let orb = { x: 0, y: 0, r: ORB_R, phase: 0 };
  let shake = 0;
  let lastOrbAt = 0;

  const pointer = { active: false, x: 0, y: 0, touchId: null };

  function updateHud() {
    hudScore.textContent = fmt(score);
    hudSpeed.textContent = String(Math.round(speed));
    hudBest.textContent = fmt(getBest('serpent'));
  }

  function buildBackdrop() {
    const pr = stage.pr;
    bg = document.createElement('canvas');
    bg.width = Math.max(1, Math.round(w * pr));
    bg.height = Math.max(1, Math.round(h * pr));
    const b = bg.getContext('2d');
    b.setTransform(pr, 0, 0, pr, 0, 0);
    const grad = b.createRadialGradient(w * 0.5, h * 0.48, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.82);
    grad.addColorStop(0, '#0a1b16');
    grad.addColorStop(0.55, '#06100e');
    grad.addColorStop(1, '#020706');
    b.fillStyle = grad;
    b.fillRect(0, 0, w, h);

    const step = 44;
    b.strokeStyle = 'rgba(120,255,190,.05)';
    b.lineWidth = 1;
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

    b.strokeStyle = 'rgba(163,230,53,.2)';
    b.lineWidth = 1.4;
    b.strokeRect(PAD + 0.5, PAD + 0.5, Math.max(0, w - PAD * 2 - 1), Math.max(0, h - PAD * 2 - 1));
  }

  function onResize() {
    const prevW = w;
    const prevH = h;
    const nextW = stage.width;
    const nextH = stage.height;
    if (prevW > 1 && prevH > 1 && (nextW !== prevW || nextH !== prevH)) {
      const sx = nextW / prevW;
      const sy = nextH / prevH;
      head.x *= sx;
      head.y *= sy;
      for (const p of path) { p.x *= sx; p.y *= sy; }
      for (const p of spine) { p.x *= sx; p.y *= sy; }
      orb.x *= sx;
      orb.y *= sy;
      if (state === 'playing') {
        head.x = clamp(head.x, PAD + RADIUS, nextW - PAD - RADIUS);
        head.y = clamp(head.y, PAD + RADIUS, nextH - PAD - RADIUS);
        if (path.length) {
          path[path.length - 1] = { x: head.x, y: head.y };
        }
      }
    }
    w = nextW;
    h = nextH;
    buildBackdrop();
  }
  stage.onResize = onResize;

  function spawnOrb() {
    const minX = PAD + ORB_R + 6;
    const maxX = w - PAD - ORB_R - 6;
    const minY = PAD + ORB_R + 6;
    const maxY = h - PAD - ORB_R - 6;
    let bestX = (minX + maxX) / 2;
    let bestY = (minY + maxY) / 2;
    for (let attempt = 0; attempt < 30; attempt++) {
      const x = rand(minX, maxX);
      const y = rand(minY, maxY);
      bestX = x;
      bestY = y;
      if (dist(head.x, head.y, x, y) < 64) continue;
      let clear = true;
      for (let i = 0; i < spine.length; i += 2) {
        if (dist(spine[i].x, spine[i].y, x, y) < RADIUS + ORB_R + 14) {
          clear = false;
          break;
        }
      }
      if (clear) break;
    }
    orb = { x: bestX, y: bestY, r: ORB_R, phase: rand(0, TAU) };
  }

  function resetBody() {
    targetLength = START_LENGTH;
    pathLength = 0;
    path = [];
    const startX = clamp(w * 0.5, PAD + targetLength + 14, w - PAD - 24);
    // A straight body reaching back toward the left from a forward-facing head.
    const tailX = startX - targetLength;
    const tailY = h / 2;
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      path.push({ x: tailX + (startX - tailX) * t, y: tailY });
    }
    pathLength = targetLength;
    spine = [];
    const spineCount = Math.floor(targetLength / SPINE_STEP);
    for (let i = 0; i <= spineCount; i++) {
      spine.push({ x: tailX + (startX - tailX) * (i / spineCount), y: tailY });
    }
    head = { x: startX, y: tailY };
    heading = 0;
  }

  function restart() {
    stage.hideOverlay();
    state = 'ready';
    score = 0;
    speed = START_SPEED;
    shake = 0;
    particles.clear();
    resetBody();
    spawnOrb();
    lastOrbAt = time;
    pointer.active = false;
    pointer.touchId = null;
    updateHud();
  }

  function gameOver() {
    if (state === 'over') return;
    state = 'over';
    shake = 12;
    particles.burst(head.x, head.y, 26, {
      color: '#a3e635', speed: 320, life: 0.6, size: 3.6, spread: TAU, drag: 2.2,
    });
    particles.ring(head.x, head.y, 16, { color: '#22d3ee', speed: 280, life: 0.45, size: 2.6 });
    const result = recordScore('serpent', score);
    hudBest.textContent = fmt(result.best);
    const sub = result.isBest
      ? 'New personal best — smooth and long.'
      : `Best ${fmt(result.best)} points · length ${Math.round(targetLength)} px.`;
    stage.showOverlay(card({
      eyebrow: `LENGTH ${Math.round(targetLength)} · TOP SPEED ${Math.round(speed)}`,
      title: 'The serpent folded',
      stat: fmt(score),
      sub,
      buttons: [
        { label: 'Play again', act: 'again', primary: true },
        { label: 'Close', act: 'close' },
      ],
    }), (act) => {
      if (act === 'again') restart();
      else if (act === 'close') api.close();
    });
    sfx.gameover();
  }

  function trimPath() {
    while (path.length > 2 && pathLength > targetLength) {
      const a = path[0];
      const b = path[1];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      const excess = pathLength - targetLength;
      if (seg <= excess) {
        path.shift();
        pathLength -= seg;
      } else {
        const t = excess / seg;
        path[0] = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        pathLength -= excess;
      }
    }
    const maxSpine = Math.max(2, Math.floor(targetLength / SPINE_STEP) + 1);
    while (spine.length > maxSpine) spine.shift();
  }

  function pushTrail() {
    const last = path[path.length - 1];
    const d = dist(last.x, last.y, head.x, head.y);
    if (d > 0.8) {
      path.push({ x: head.x, y: head.y });
      pathLength += d;
    } else {
      path[path.length - 1] = { x: head.x, y: head.y };
    }

    const lastSpine = spine[spine.length - 1];
    if (!lastSpine || dist(lastSpine.x, lastSpine.y, head.x, head.y) >= SPINE_STEP) {
      spine.push({ x: head.x, y: head.y });
    }
    trimPath();
  }

  function steerTarget() {
    // Keyboard direction wins when pressed, then gamepad, touch and mouse.
    let kx = 0;
    let ky = 0;
    if (keys.any('KeyA', 'ArrowLeft')) kx -= 1;
    if (keys.any('KeyD', 'ArrowRight')) kx += 1;
    if (keys.any('KeyW', 'ArrowUp')) ky -= 1;
    if (keys.any('KeyS', 'ArrowDown')) ky += 1;
    if (kx !== 0 || ky !== 0) return Math.atan2(ky, kx);

    const pad = connectedPad();
    if (pad) {
      const axes = padAxes(pad);
      if (Math.hypot(axes.x, axes.y) > 0.22) return Math.atan2(axes.y, axes.x);
    }
    if (pointer.active) {
      const dx = pointer.x - head.x;
      const dy = pointer.y - head.y;
      if (dx * dx + dy * dy > 14 * 14) return Math.atan2(dy, dx);
    }
    return null;
  }

  function eatOrb() {
    score += 10;
    targetLength += 26;
    speed = Math.min(MAX_SPEED, speed + 2.4);
    shake = Math.max(shake, 2.2);
    particles.burst(orb.x, orb.y, 12, {
      color: '#a3e635', speed: 220, life: 0.4, size: 3, spread: TAU, drag: 2.4,
    });
    particles.ring(orb.x, orb.y, 10, { color: '#22d3ee', speed: 200, life: 0.35, size: 2.2 });
    sfx.point();
    spawnOrb();
    lastOrbAt = time;
    updateHud();
  }

  function update(dt) {
    time += dt;
    particles.update(dt);
    shake = Math.max(0, shake - 24 * dt);
    orb.phase += dt * 2.6;

    if (state === 'over') return;

    const target = steerTarget();
    if (state === 'ready') {
      if (target === null) return;
      state = 'playing';
      sfx.start();
    }
    if (target !== null) {
      const diff = wrapAngle(target - heading);
      const maxTurn = TURN_RATE * dt;
      heading += clamp(diff, -maxTurn, maxTurn);
    }

    // Subtle body drag as the snake gets longer: still the same top speed.
    const move = speed * dt;
    head.x += Math.cos(heading) * move;
    head.y += Math.sin(heading) * move;
    pushTrail();

    // Walls
    const wallL = PAD + RADIUS;
    const wallR = w - PAD - RADIUS;
    const wallT = PAD + RADIUS;
    const wallB = h - PAD - RADIUS;
    if (head.x < wallL || head.x > wallR || head.y < wallT || head.y > wallB) {
      head.x = clamp(head.x, wallL, wallR);
      head.y = clamp(head.y, wallT, wallB);
      gameOver();
      return;
    }

    // Self collision against everything but the newest few spine samples.
    const skipRecent = 5;
    const limit = spine.length - skipRecent;
    const selfDist = RADIUS * 1.62;
    const selfDist2 = selfDist * selfDist;
    for (let i = 0; i < limit; i++) {
      const p = spine[i];
      const dx = head.x - p.x;
      const dy = head.y - p.y;
      if (dx * dx + dy * dy < selfDist2) {
        gameOver();
        return;
      }
    }

    // Orb catch — generous on touch and exact on desktop.
    if (dist(head.x, head.y, orb.x, orb.y) < RADIUS + ORB_R + 2) {
      eatOrb();
    }

    // Safety: if the orb ever ends up behind a wall after a resize, move it.
    if (orb.x < PAD + ORB_R || orb.x > w - PAD - ORB_R || orb.y < PAD + ORB_R || orb.y > h - PAD - ORB_R) {
      spawnOrb();
    }
  }

  function drawSnake() {
    if (path.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Soft glow under the body.
    ctx.beginPath();
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.lineTo(head.x, head.y);
    ctx.strokeStyle = 'rgba(163,230,53,.16)';
    ctx.lineWidth = RADIUS * 2 + 12;
    ctx.stroke();

    // Body — a bright gradient stroke with a darker inner core.
    const grad = ctx.createLinearGradient(path[0].x, path[0].y, head.x, head.y);
    grad.addColorStop(0, '#22d3ee');
    grad.addColorStop(0.55, '#a3e635');
    grad.addColorStop(1, '#eaff9a');
    ctx.strokeStyle = grad;
    ctx.lineWidth = RADIUS * 2;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.lineTo(head.x, head.y);
    ctx.strokeStyle = 'rgba(5,12,8,.35)';
    ctx.lineWidth = RADIUS * 0.9;
    ctx.stroke();

    // Head.
    const halo = ctx.createRadialGradient(head.x, head.y, 1, head.x, head.y, RADIUS + 18);
    halo.addColorStop(0, 'rgba(234,255,154,.35)');
    halo.addColorStop(1, 'rgba(163,230,53,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(head.x, head.y, RADIUS + 18, 0, TAU);
    ctx.fill();

    ctx.fillStyle = '#eaff9a';
    ctx.beginPath();
    ctx.arc(head.x, head.y, RADIUS + 0.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#0b1a10';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Eyes look where the head is heading.
    const px = Math.cos(heading + Math.PI / 2);
    const py = Math.sin(heading + Math.PI / 2);
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    for (const side of [-1, 1]) {
      const ex = head.x + px * side * 4 + fx * 3;
      const ey = head.y + py * side * 4 + fy * 3;
      ctx.fillStyle = '#08130c';
      ctx.beginPath();
      ctx.arc(ex, ey, 1.8, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw() {
    if (!bg) return;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(bg, 0, 0, w, h);

    const shx = Math.sin(time * 69) * shake;
    const shy = Math.cos(time * 57) * shake;
    ctx.save();
    ctx.translate(shx, shy);

    // Orb
    const pulse = 1 + Math.sin(orb.phase) * 0.14;
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#a3e635';
    ctx.beginPath();
    ctx.arc(orb.x, orb.y, ORB_R * pulse + 12, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    const ograd = ctx.createRadialGradient(orb.x - 2, orb.y - 2, 1, orb.x, orb.y, ORB_R * pulse + 2);
    ograd.addColorStop(0, '#ffffff');
    ograd.addColorStop(0.5, '#d9ff9e');
    ograd.addColorStop(1, '#a3e635');
    ctx.fillStyle = ograd;
    ctx.beginPath();
    ctx.arc(orb.x, orb.y, ORB_R * pulse, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    drawSnake();
    particles.draw(ctx);
    ctx.restore();

    if (state === 'ready') {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(234,255,154,.92)';
      ctx.font = `800 ${Math.round(clamp(w * 0.06, 22, 40))}px system-ui, -apple-system, sans-serif`;
      ctx.fillText('STEER TO BEGIN', w / 2, h * 0.3);
      ctx.fillStyle = 'rgba(152,166,192,.92)';
      ctx.font = '500 11px ui-monospace, Menlo, monospace';
      ctx.fillText(coarse ? 'Touch and drag to steer' : 'Move, aim or press Space', w / 2, h * 0.3 + 30);
      ctx.restore();
    }
  }

  // --- Input ------------------------------------------------------------
  const localPoint = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event) => {
    if (state === 'over') return;
    const p = localPoint(event);
    if (event.pointerType === 'touch') {
      if (pointer.touchId === null || pointer.touchId === event.pointerId) {
        pointer.touchId = event.pointerId;
        pointer.active = true;
        pointer.x = p.x;
        pointer.y = p.y;
      }
    } else {
      pointer.active = true;
      pointer.x = p.x;
      pointer.y = p.y;
    }
    try { canvas.setPointerCapture(event.pointerId); } catch { /* no capture */ }
  };

  const onPointerMove = (event) => {
    const p = localPoint(event);
    if (event.pointerType === 'touch') {
      if (pointer.touchId !== event.pointerId) return;
      pointer.active = true;
      pointer.x = p.x;
      pointer.y = p.y;
    } else {
      pointer.active = true;
      pointer.x = p.x;
      pointer.y = p.y;
    }
  };

  const onPointerUp = (event) => {
    if (event.pointerType === 'touch' && pointer.touchId === event.pointerId) {
      pointer.touchId = null;
      pointer.active = false;
    }
  };

  const onContextMenu = (event) => event.preventDefault();
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('contextmenu', onContextMenu);

  const unfocus = api.onFocus((focused) => {
    if (!focused) {
      pointer.active = false;
      pointer.touchId = null;
    }
  });

  const onOverKey = (event) => {
    if (state === 'playing' || !api.isFocused() || event.repeat) return;
    if (event.code === 'Enter' || event.code === 'Space') {
      event.preventDefault();
      if (state === 'over') restart();
      else if (state === 'ready') {
        state = 'playing';
        sfx.start();
      }
    }
  };
  window.addEventListener('keydown', onOverKey);

  onResize();
  restart();

  const loop = new GameLoop(stage, api, { update, draw }).start();

  return {
    getFps: () => loop.fps,
    destroy() {
      loop.destroy();
      keys.destroy();
      unfocus();
      window.removeEventListener('keydown', onOverKey);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      stage.destroy();
    },
  };
}
