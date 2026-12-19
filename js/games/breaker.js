// Hyper Breaker — a brick smasher with sub-stepped physics so fast balls and
// high refresh rates never tunnel; touch, mouse, keyboard and gamepad controls.
import { getBest } from '../core/store.js';
import { sfx } from '../core/audio.js';
import {
  Stage, GameLoop, createKeys, connectedPad, padAxes, Particles, card,
  clamp, rand, TAU, fmt, recordScore,
} from '../core/gamekit.js';

const COLS = 8;
const ROWS = 5;
const GAP = 4;
const MARGIN = 14;
const TOP = 64;
const BALL_R = 7;

const ROW_COLORS = ['#f472b6', '#fb923c', '#fbbf24', '#a3e635', '#22d3ee'];
const DROP_COLOR = { multi: '#22d3ee', wide: '#a3e635', life: '#fb7185' };
const DROP_GLYPH = { multi: 'M', wide: 'W', life: '+' };

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function mount(container, api) {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const stage = new Stage(container, {
    id: 'breaker',
    hint: coarse ? 'Drag to move · tap to serve' : 'A / D or mouse moves · Space / click / gamepad A serves',
  });
  stage.setHud(`<div class="hud-left">
      <div class="pill"><span class="hud-label">Score</span><span class="hud-value" data-hud="score">0</span></div>
      <div class="pill"><span class="hud-label">Level</span><span class="hud-value" data-hud="level">1</span></div>
    </div>
    <div class="hud-right">
      <div class="pill"><span class="hud-label">Lives</span><span class="hud-value" data-hud="lives">3</span></div>
      <div class="pill"><span class="hud-label">Best</span><span class="hud-value" data-hud="best">0</span></div>
    </div>`);
  const hudScore = stage.hud.querySelector('[data-hud="score"]');
  const hudLevel = stage.hud.querySelector('[data-hud="level"]');
  const hudLives = stage.hud.querySelector('[data-hud="lives"]');
  const hudBest = stage.hud.querySelector('[data-hud="best"]');
  hudBest.textContent = fmt(getBest('breaker'));

  const ctx = stage.ctx;
  const canvas = stage.canvas;
  const keys = createKeys(api);
  const particles = new Particles(220);

  let w = stage.width;
  let h = stage.height;
  let bg = null;
  let state = 'playing';
  let time = 0;
  let score = 0;
  let level = 1;
  let lives = 3;
  let bricks = [];
  let balls = [];
  let drops = [];
  let shake = 0;
  let banner = { text: '', t: 0 };
  let prevSpace = false;
  let prevA = false;

  const paddle = { x: 0, y: 0, h: 12, wide: 0 };
  const cursor = { active: false, x: 0, touchId: null };

  function baseWidth() {
    return clamp(w * 0.16, 72, 140);
  }

  function paddleWidth() {
    return baseWidth() * (paddle.wide > 0 ? 1.55 : 1);
  }

  function setBanner(text, t = 1) {
    banner.text = text;
    banner.t = t;
  }

  function updateHud() {
    hudScore.textContent = fmt(score);
    hudLevel.textContent = String(level);
    hudLives.textContent = String(Math.max(0, lives));
    hudBest.textContent = fmt(getBest('breaker'));
  }

  function buildBackdrop() {
    const pr = stage.pr;
    bg = document.createElement('canvas');
    bg.width = Math.max(1, Math.round(w * pr));
    bg.height = Math.max(1, Math.round(h * pr));
    const b = bg.getContext('2d');
    b.setTransform(pr, 0, 0, pr, 0, 0);
    const grad = b.createRadialGradient(w * 0.5, h * 0.66, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.95);
    grad.addColorStop(0, '#151130');
    grad.addColorStop(0.55, '#090b1a');
    grad.addColorStop(1, '#03040a');
    b.fillStyle = grad;
    b.fillRect(0, 0, w, h);

    const step = 42;
    b.strokeStyle = 'rgba(170,140,255,.055)';
    b.lineWidth = 1;
    b.beginPath();
    for (let x = ((w / 2) % step + step) % step; x < w; x += step) {
      b.moveTo(Math.round(x) + 0.5, 0);
      b.lineTo(Math.round(x) + 0.5, h);
    }
    for (let y = 0; y < h; y += step) {
      b.moveTo(0, Math.round(y) + 0.5);
      b.lineTo(w, Math.round(y) + 0.5);
    }
    b.stroke();

    b.strokeStyle = 'rgba(244,114,182,.16)';
    b.strokeRect(6.5, 6.5, Math.max(0, w - 13), Math.max(0, h - 13));
  }

  function brickGeometry() {
    const bw = (w - MARGIN * 2 - GAP * (COLS - 1)) / COLS;
    const bh = clamp(bw * 0.42, 14, 22);
    return { bw, bh };
  }

  function layoutBricks() {
    const { bw, bh } = brickGeometry();
    for (const b of bricks) {
      b.w = bw;
      b.h = bh;
      b.x = MARGIN + b.col * (bw + GAP);
      b.y = TOP + b.row * (bh + GAP);
    }
  }

  function buildBricks() {
    bricks = [];
    const { bw, bh } = brickGeometry();
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        let hp = 1;
        if (level >= 4 && row < 2) hp = 3;
        else if (level >= 2 && row === 0) hp = 2;
        // Clear the two middle gaps on high levels for a change of shape.
        if (level >= 3 && row === 4 && (col === 3 || col === 4)) continue;
        bricks.push({
          col, row, hp, maxHp: hp, alive: true,
          x: MARGIN + col * (bw + GAP),
          y: TOP + row * (bh + GAP),
          w: bw, h: bh,
          color: ROW_COLORS[row % ROW_COLORS.length],
        });
      }
    }
  }

  function onResize() {
    w = stage.width;
    h = stage.height;
    buildBackdrop();
    layoutBricks();
    paddle.y = Math.max(140, h - 54);
    paddle.x = clamp(paddle.x || w / 2, paddleWidth() / 2 + 6, w - paddleWidth() / 2 - 6);
    for (const ball of balls) {
      if (!ball.stuck) {
        ball.x = clamp(ball.x, BALL_R + 7, w - BALL_R - 7);
        ball.y = clamp(ball.y, BALL_R + 7, h - BALL_R - 7);
      }
    }
  }
  stage.onResize = onResize;

  function attachBall() {
    balls = [{
      x: paddle.x,
      y: paddle.y - paddle.h / 2 - BALL_R - 2,
      vx: 0, vy: 0, r: BALL_R, stuck: true, trail: [],
    }];
    drops = [];
  }

  function serve() {
    if (state !== 'playing') return;
    const ball = balls.find((b) => b.stuck);
    if (!ball) return;
    if (cursor.active) {
      // A tap or click has moved the paddle to that point; launch from there.
      const pw = paddleWidth();
      paddle.x = clamp(cursor.x, pw / 2 + 6, w - pw / 2 - 6);
    }
    ball.stuck = false;
    ball.x = paddle.x;
    ball.y = paddle.y - paddle.h / 2 - ball.r - 2;
    const speed = Math.min(620, 330 + (level - 1) * 38);
    const angle = rand(-0.34, 0.34);
    ball.vx = Math.sin(angle) * speed;
    ball.vy = -Math.cos(angle) * speed;
    particles.burst(ball.x, ball.y, 7, { color: '#dffbff', speed: 150, life: 0.25, size: 2.2 });
    sfx.launch();
  }

  function loseLife() {
    lives -= 1;
    updateHud();
    if (lives <= 0) {
      lives = 0;
      updateHud();
      gameOver();
      return;
    }
    shake = Math.max(shake, 8);
    setBanner(`${lives} ${lives === 1 ? 'LIFE' : 'LIVES'} LEFT`, 1.1);
    sfx.deny();
    paddle.wide = 0;
    attachBall();
  }

  function gameOver() {
    if (state === 'over') return;
    state = 'over';
    drops = [];
    const result = recordScore('breaker', score);
    hudBest.textContent = fmt(result.best);
    const sub = result.isBest
      ? 'New personal best — every brick counted.'
      : `Best ${fmt(result.best)} points · level ${level}.`;
    stage.showOverlay(card({
      eyebrow: `LEVEL ${level} · ${fmt(score)} PTS`,
      title: 'Out of lives',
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
    shake = 12;
  }

  function levelUp() {
    const bonus = 100 + level * 50;
    score += bonus;
    const result = recordScore('breaker', score);
    hudBest.textContent = fmt(result.best);
    level += 1;
    buildBricks();
    paddle.wide = 0;
    attachBall();
    setBanner(`LEVEL ${level}  ·  +${bonus}`, 1.2);
    sfx.power();
    updateHud();
  }

  function restart() {
    stage.hideOverlay();
    state = 'playing';
    score = 0;
    level = 1;
    lives = 3;
    drops = [];
    particles.clear();
    shake = 0;
    banner = { text: '', t: 0 };
    paddle.wide = 0;
    paddle.x = w / 2;
    buildBricks();
    attachBall();
    prevSpace = false;
    prevA = false;
    setBanner('LEVEL 1', 0.9);
    updateHud();
  }

  function spawnDrop(x, y) {
    const roll = Math.random();
    let kind = 'multi';
    if (roll < 0.36) kind = 'wide';
    else if (roll > 0.88 && lives < 5) kind = 'life';
    drops.push({ x, y, r: 10, vy: 132, kind });
  }

  function applyDrop(drop) {
    score += 25;
    if (drop.kind === 'multi') {
      const source = balls.find((b) => !b.stuck) || balls[0];
      if (source && balls.length < 6) {
        const speed = Math.max(260, Math.hypot(source.vx, source.vy) || 360);
        const base = Math.atan2(source.vy, source.vx);
        for (const side of [-1, 1]) {
          const angle = base + side * 0.52 + rand(-0.1, 0.1);
          balls.push({
            x: source.x, y: source.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            r: BALL_R, stuck: false, trail: [],
          });
        }
      }
    } else if (drop.kind === 'wide') {
      paddle.wide = 12;
    } else if (drop.kind === 'life') {
      lives = Math.min(5, lives + 1);
    }
    particles.ring(drop.x, drop.y, 12, { color: DROP_COLOR[drop.kind], speed: 220, life: 0.4, size: 2.6 });
    sfx.power();
    updateHud();
  }

  function circleBrickHit(ball, b) {
    const cx = clamp(ball.x, b.x, b.x + b.w);
    const cy = clamp(ball.y, b.y, b.y + b.h);
    const dx = ball.x - cx;
    const dy = ball.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 > ball.r * ball.r) return null;
    if (d2 > 0.0001) {
      const d = Math.sqrt(d2);
      return { nx: dx / d, ny: dy / d, pen: ball.r - d };
    }
    const l = ball.x - b.x;
    const r = b.x + b.w - ball.x;
    const t = ball.y - b.y;
    const bo = b.y + b.h - ball.y;
    const m = Math.min(l, r, t, bo);
    if (m === l) return { nx: -1, ny: 0, pen: ball.r + l };
    if (m === r) return { nx: 1, ny: 0, pen: ball.r + r };
    if (m === t) return { nx: 0, ny: -1, pen: ball.r + t };
    return { nx: 0, ny: 1, pen: ball.r + bo };
  }

  function hitBrick(ball, b) {
    const hit = circleBrickHit(ball, b);
    if (!hit) return false;
    const dot = ball.vx * hit.nx + ball.vy * hit.ny;
    ball.x += hit.nx * (hit.pen + 0.2);
    ball.y += hit.ny * (hit.pen + 0.2);
    if (dot >= 0) return true;

    // Reflect along the collision normal.
    ball.vx -= 2 * dot * hit.nx;
    ball.vy -= 2 * dot * hit.ny;

    b.hp -= 1;
    score += 4 + level;
    if (b.hp <= 0) {
      b.alive = false;
      score += 10 + level * 3;
      particles.burst(ball.x, ball.y, 9, {
        color: b.color, speed: 230, life: 0.45, size: 3.2, spread: TAU, drag: 2.4,
      });
      if (Math.random() < 0.12) spawnDrop(b.x + b.w / 2, b.y + b.h / 2);
      sfx.hit();
      if (Math.random() < 0.35) sfx.explode();
      shake = Math.max(shake, 2.5);
    } else {
      particles.burst(ball.x, ball.y, 4, { color: b.color, speed: 150, life: 0.28, size: 2.2, spread: 1.6 });
      sfx.hit();
    }
    updateHud();
    return true;
  }

  function moveBall(ball, step) {
    // Horizontal travel + walls.
    ball.x += ball.vx * step;
    if (ball.x - ball.r < 7) {
      ball.x = 7 + ball.r;
      ball.vx = Math.abs(ball.vx);
      sfx.bounce();
    } else if (ball.x + ball.r > w - 7) {
      ball.x = w - 7 - ball.r;
      ball.vx = -Math.abs(ball.vx);
      sfx.bounce();
    }

    // Vertical travel + ceiling.
    ball.y += ball.vy * step;
    if (ball.y - ball.r < 7) {
      ball.y = 7 + ball.r;
      ball.vy = Math.abs(ball.vy);
      sfx.bounce();
    }

    // Paddle: only when the ball is falling into the paddle face.
    const pw = paddleWidth();
    const left = paddle.x - pw / 2;
    const right = paddle.x + pw / 2;
    const top = paddle.y - paddle.h / 2;
    const bottom = paddle.y + paddle.h / 2;
    if (
      ball.vy > 0 &&
      ball.y + ball.r >= top &&
      ball.y - ball.r <= bottom &&
      ball.x + ball.r >= left &&
      ball.x - ball.r <= right
    ) {
      ball.y = top - ball.r - 0.2;
      const speed = Math.max(260, Math.hypot(ball.vx, ball.vy));
      const off = clamp((ball.x - paddle.x) / (pw / 2), -1, 1);
      const angle = off * 1.0;
      ball.vx = Math.sin(angle) * speed;
      ball.vy = -Math.abs(Math.cos(angle) * speed);
      particles.burst(ball.x, top, 5, { color: '#a3e635', speed: 150, life: 0.22, size: 2, spread: 1.8, angle: -Math.PI / 2 });
      sfx.bounce();
    }

    // Bricks — one collision per sub-step so the normal never fights itself.
    for (const b of bricks) {
      if (!b.alive) continue;
      if (hitBrick(ball, b)) break;
    }

    // Out through the floor?
    return ball.y - ball.r <= h + 24;
  }

  function stepBalls(dt) {
    for (let i = balls.length - 1; i >= 0; i--) {
      const ball = balls[i];
      if (ball.stuck) {
        ball.x = paddle.x;
        ball.y = paddle.y - paddle.h / 2 - ball.r - 2;
        continue;
      }
      let remaining = dt;
      let guard = 0;
      while (remaining > 0 && guard < 18) {
        guard += 1;
        const speed = Math.max(1, Math.hypot(ball.vx, ball.vy));
        const step = Math.min(remaining, 5 / speed);
        remaining -= step;
        if (!moveBall(ball, step)) {
          particles.burst(ball.x, h - 10, 8, { color: '#fb7185', speed: 180, life: 0.4, size: 2.6, angle: -Math.PI / 2, spread: 1.6 });
          balls.splice(i, 1);
          break;
        }
      }
      if (!ball.stuck) {
        ball.trail.push({ x: ball.x, y: ball.y });
        if (ball.trail.length > 7) ball.trail.shift();
      }
    }
    if (balls.length === 0 && state === 'playing') loseLife();
  }

  function updatePaddle(dt) {
    const pw = paddleWidth();
    const minX = pw / 2 + 6;
    const maxX = w - pw / 2 - 6;

    let dir = 0;
    if (keys.any('KeyA', 'ArrowLeft')) dir -= 1;
    if (keys.any('KeyD', 'ArrowRight')) dir += 1;
    const pad = connectedPad();
    if (pad) {
      const axes = padAxes(pad);
      if (Math.abs(axes.x) > 0.16) dir += axes.x;
      else {
        if (pad.buttons[14]?.pressed) dir -= 1;
        if (pad.buttons[15]?.pressed) dir += 1;
      }
    }

    if (Math.abs(dir) > 0.001) {
      // Keys or a stick take over from the pointer until the pointer moves.
      cursor.active = false;
      const step = 640 * Math.min(1, Math.abs(dir)) * Math.sign(dir);
      paddle.x = clamp(paddle.x + step * dt, minX, maxX);
    } else if (cursor.active) {
      paddle.x = clamp(cursor.x, minX, maxX);
    }
    paddle.x = clamp(paddle.x, minX, maxX);
    paddle.y = Math.max(140, h - 54);
  }

  function update(dt) {
    time += dt;
    particles.update(dt);
    shake = Math.max(0, shake - 26 * dt);
    if (banner.t > 0) banner.t -= dt;

    if (state !== 'playing') {
      prevSpace = keys.down('Space');
      return;
    }

    if (paddle.wide > 0) paddle.wide = Math.max(0, paddle.wide - dt);

    updatePaddle(dt);

    const spaceDown = keys.down('Space');
    if (spaceDown && !prevSpace) serve();
    prevSpace = spaceDown;

    const pad = connectedPad();
    const aDown = Boolean(pad && pad.buttons[0]?.pressed);
    if (aDown && !prevA) serve();
    prevA = aDown;

    stepBalls(dt);
    if (state === 'over') return;

    if (bricks.length && bricks.every((b) => !b.alive)) {
      levelUp();
      return;
    }

    // Power-up drops fall toward the paddle.
    const pw = paddleWidth();
    const left = paddle.x - pw / 2;
    const right = paddle.x + pw / 2;
    const top = paddle.y - paddle.h / 2;
    const bottom = paddle.y + paddle.h / 2;
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.y += d.vy * dt;
      if (d.y - d.r > h + 10) {
        drops.splice(i, 1);
        continue;
      }
      if (d.y + d.r >= top && d.y - d.r <= bottom && d.x >= left - d.r && d.x <= right + d.r) {
        drops.splice(i, 1);
        applyDrop(d);
      }
    }
  }

  function draw() {
    if (!bg) return;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(bg, 0, 0, w, h);

    const shx = Math.sin(time * 71) * shake;
    const shy = Math.cos(time * 59) * shake;
    ctx.save();
    ctx.translate(shx, shy);

    // Bricks
    for (const b of bricks) {
      if (!b.alive) continue;
      const alpha = b.maxHp > 1 ? 0.2 + 0.12 * (b.hp / b.maxHp) : 0.22;
      roundRect(ctx, b.x, b.y, b.w, b.h, 5);
      ctx.fillStyle = b.color;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = b.maxHp > 1 ? 2 : 1.6;
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (b.maxHp > 1) {
        // A crack across damaged bricks.
        ctx.strokeStyle = 'rgba(255,255,255,.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(b.x + b.w * 0.28, b.y + b.h * 0.2);
        ctx.lineTo(b.x + b.w * 0.46, b.y + b.h * 0.55);
        ctx.lineTo(b.x + b.w * 0.38, b.y + b.h * 0.8);
        ctx.stroke();
        // Health pips on the top edge.
        const pip = 4;
        for (let i = 0; i < b.maxHp; i++) {
          ctx.fillStyle = i < b.hp ? '#ffffff' : 'rgba(255,255,255,.2)';
          ctx.fillRect(b.x + 4 + i * (pip + 3), b.y - 6, pip, 2);
        }
      }
    }

    // Drops
    for (const d of drops) {
      const col = DROP_COLOR[d.kind] || '#22d3ee';
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r + 7, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
      roundRect(ctx, d.x - 12, d.y - 9, 24, 18, 9);
      ctx.fillStyle = 'rgba(6,10,20,.85)';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = '800 11px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(DROP_GLYPH[d.kind] || '?', d.x, d.y + 0.5);
      ctx.restore();
    }

    // Ball trails + balls
    for (const ball of balls) {
      for (let i = 0; i < ball.trail.length; i++) {
        const p = ball.trail[i];
        const t = (i + 1) / ball.trail.length;
        ctx.globalAlpha = 0.08 + t * 0.16;
        ctx.fillStyle = '#22d3ee';
        ctx.beginPath();
        ctx.arc(p.x, p.y, ball.r * (0.3 + t * 0.55), 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r + 9, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
      const grad = ctx.createRadialGradient(ball.x - 2, ball.y - 2, 1, ball.x, ball.y, ball.r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.6, '#b9f7ff');
      grad.addColorStop(1, '#22d3ee');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r, 0, TAU);
      ctx.fill();
    }

    // Paddle
    const pw = paddleWidth();
    const px = paddle.x - pw / 2;
    const py = paddle.y - paddle.h / 2;
    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = paddle.wide > 0 ? '#a3e635' : '#f472b6';
    roundRect(ctx, px - 3, py - 3, pw + 6, paddle.h + 6, 9);
    ctx.fill();
    ctx.restore();
    roundRect(ctx, px, py, pw, paddle.h, 6);
    const pgrad = ctx.createLinearGradient(px, 0, px + pw, 0);
    pgrad.addColorStop(0, '#22d3ee');
    pgrad.addColorStop(0.5, '#ffffff');
    pgrad.addColorStop(1, paddle.wide > 0 ? '#a3e635' : '#f472b6');
    ctx.fillStyle = pgrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 1;
    ctx.stroke();

    particles.draw(ctx);
    ctx.restore();

    if (banner.t > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(banner.t / 0.35, 0, 1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.round(clamp(w * 0.06, 20, 38))}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = 'rgba(4,6,14,.68)';
      ctx.fillText(banner.text, w / 2 + 2, h * 0.33 + 2);
      ctx.fillStyle = '#f472b6';
      ctx.fillText(banner.text, w / 2, h * 0.33);
      ctx.restore();
    }
  }

  // --- Input -----------------------------------------------------------
  const localPoint = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event) => {
    if (state !== 'playing') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const p = localPoint(event);
    if (event.pointerType === 'touch') {
      if (cursor.touchId === null || cursor.touchId === event.pointerId) {
        cursor.touchId = event.pointerId;
        cursor.active = true;
        cursor.x = p.x;
        serve();
      }
    } else {
      cursor.active = true;
      cursor.x = p.x;
      serve();
    }
    try { canvas.setPointerCapture(event.pointerId); } catch { /* no capture */ }
  };

  const onPointerMove = (event) => {
    if (event.pointerType === 'touch') {
      if (cursor.touchId !== event.pointerId) return;
      const p = localPoint(event);
      cursor.active = true;
      cursor.x = p.x;
    } else {
      const p = localPoint(event);
      cursor.active = true;
      cursor.x = p.x;
    }
  };

  const onPointerUp = (event) => {
    if (event.pointerType === 'touch' && cursor.touchId === event.pointerId) {
      cursor.touchId = null;
      cursor.active = false;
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
      cursor.active = false;
      cursor.touchId = null;
    }
  });

  const onOverKey = (event) => {
    if (state !== 'over' || !api.isFocused() || event.repeat) return;
    if (event.code === 'Enter' || event.code === 'Space') {
      event.preventDefault();
      restart();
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
