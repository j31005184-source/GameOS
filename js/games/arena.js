// Neon Arena — twin-stick survival built for high refresh: swept bullet
// collisions, real-time waves, touch sticks, mouse aim and gamepad support.
import { getBest } from '../core/store.js';
import { sfx } from '../core/audio.js';
import {
  Stage, GameLoop, createKeys, connectedPad, padAxes, Particles, card,
  clamp, rand, randInt, TAU, dist, fmt, recordScore,
} from '../core/gamekit.js';

const COLORS = {
  player: '#22d3ee',
  bullet: '#dffbff',
  chaser: '#f472b6',
  brute: '#fbbf24',
  hp: '#a3e635',
  low: '#fb7185',
};

const PAD = 18;

function segCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((cx - x1) * dx + (cy - y1) * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  const px = x1 + dx * t;
  const py = y1 + dy * t;
  const ox = cx - px;
  const oy = cy - py;
  return ox * ox + oy * oy <= r * r;
}

export function mount(container, api) {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const stage = new Stage(container, {
    id: 'arena',
    hint: coarse ? 'Left half: move · Right half: aim & fire' : 'WASD / arrows move · Mouse aim · Click or Space fire · Gamepad ready',
  });
  stage.setHud(`<div class="hud-left">
      <div class="pill"><span class="hud-label">Score</span><span class="hud-value" data-hud="score">0</span></div>
      <div class="pill"><span class="hud-label">Wave</span><span class="hud-value" data-hud="wave">1</span></div>
    </div>
    <div class="hud-right">
      <div class="pill"><span class="hud-label">Best</span><span class="hud-value" data-hud="best">0</span></div>
    </div>`);
  const hudScore = stage.hud.querySelector('[data-hud="score"]');
  const hudWave = stage.hud.querySelector('[data-hud="wave"]');
  const hudBest = stage.hud.querySelector('[data-hud="best"]');
  hudBest.textContent = fmt(getBest('arena'));

  const ctx = stage.ctx;
  const keys = createKeys(api);
  const particles = new Particles(240);
  const canvas = stage.canvas;

  let w = stage.width;
  let h = stage.height;
  let bg = null;
  let state = 'playing';
  let time = 0;
  let score = 0;
  let wave = 1;
  let spawnRemaining = 0;
  let spawnTimer = 0;
  let clearing = false;
  let clearTimer = 0;
  let clearBonus = 0;
  let shake = 0;
  let fireTimer = 0;
  let shootSoundAt = 0;
  let lastAim = { x: 0, y: -1 };
  let banner = { text: '', t: 0 };
  let player = null;
  let bullets = [];
  let enemies = [];

  // Mouse/pen aim state.
  const mouse = { active: false, x: 0, y: 0, down: false };
  let moveStick = null;
  let aimStick = null;

  function localPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function setBanner(text, t = 1) {
    banner.text = text;
    banner.t = t;
  }

  function buildBackdrop() {
    const pr = stage.pr;
    bg = document.createElement('canvas');
    bg.width = Math.max(1, Math.round(w * pr));
    bg.height = Math.max(1, Math.round(h * pr));
    const b = bg.getContext('2d');
    b.setTransform(pr, 0, 0, pr, 0, 0);
    const grad = b.createRadialGradient(w * 0.5, h * 0.46, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.82);
    grad.addColorStop(0, '#0c1a33');
    grad.addColorStop(0.55, '#070d1b');
    grad.addColorStop(1, '#03050b');
    b.fillStyle = grad;
    b.fillRect(0, 0, w, h);

    const step = 46;
    b.strokeStyle = 'rgba(125,185,255,.06)';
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
    b.strokeStyle = 'rgba(34,211,238,.14)';
    b.strokeRect(10.5, 10.5, Math.max(0, w - 21), Math.max(0, h - 21));
  }

  function onResize() {
    w = stage.width;
    h = stage.height;
    buildBackdrop();
    if (player) {
      player.x = clamp(player.x, PAD + 12, w - PAD - 12);
      player.y = clamp(player.y, PAD + 12, h - PAD - 12);
    }
  }
  stage.onResize = onResize;

  function readStick(stick) {
    const dx = stick.x - stick.sx;
    const dy = stick.y - stick.sy;
    const d = Math.hypot(dx, dy);
    const max = 46;
    if (d < 6) return { x: 0, y: 0, mag: 0 };
    const clamped = Math.min(d, max);
    const k = clamped / d;
    // Deadzone just above the centre.
    const mag = d < 10 ? 0 : clamped / max;
    if (mag === 0) return { x: 0, y: 0, mag: 0 };
    return { x: (dx * k) / max, y: (dy * k) / max, mag };
  }

  function nearestEnemy() {
    let best = null;
    let bestD = Infinity;
    for (const e of enemies) {
      const d = dist(player.x, player.y, e.x, e.y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  function computeAim() {
    let ax = 0;
    let ay = 0;
    let has = false;
    const pad = connectedPad();
    const axes = padAxes(pad);

    if (aimStick) {
      const v = readStick(aimStick);
      if (v.mag > 0.14) {
        ax = v.x;
        ay = v.y;
        has = true;
      }
    }
    if (!has && Math.hypot(axes.aimX, axes.aimY) > 0.22) {
      ax = axes.aimX;
      ay = axes.aimY;
      has = true;
    }
    if (!has && mouse.active) {
      const dx = mouse.x - player.x;
      const dy = mouse.y - player.y;
      if (dx * dx + dy * dy > 16) {
        ax = dx;
        ay = dy;
        has = true;
      }
    }
    if (!has) {
      const target = nearestEnemy();
      if (target) {
        ax = target.x - player.x;
        ay = target.y - player.y;
        has = Math.hypot(ax, ay) > 0.001;
      }
    }
    if (!has && lastAim) {
      ax = lastAim.x;
      ay = lastAim.y;
      has = Math.abs(ax) + Math.abs(ay) > 0.001;
    }
    if (has) {
      const len = Math.hypot(ax, ay) || 1;
      lastAim = { x: ax / len, y: ay / len };
    }
    return lastAim;
  }

  function waveSize() {
    return 4 + wave * 2;
  }

  function startWave() {
    spawnRemaining = waveSize();
    spawnTimer = 0.5;
    clearing = false;
    clearTimer = 0;
    setBanner(`WAVE ${wave}`, 1);
    updateHud();
  }

  function spawnEnemy() {
    const side = randInt(0, 3);
    const margin = 34;
    let x;
    let y;
    if (side === 0) { x = -margin; y = rand(0, h); }
    else if (side === 1) { x = w + margin; y = rand(0, h); }
    else if (side === 2) { x = rand(0, w); y = -margin; }
    else { x = rand(0, w); y = h + margin; }

    const bruteChance = wave >= 2 ? Math.min(0.38, 0.08 + wave * 0.028) : 0;
    const brute = Math.random() < bruteChance;
    if (brute) {
      enemies.push({
        type: 'brute', x, y,
        r: rand(17, 21),
        hp: 3 + Math.floor(wave / 3),
        maxHp: 3 + Math.floor(wave / 3),
        speed: Math.min(118, 58 + wave * 4.5),
        angle: rand(0, TAU),
        spin: rand(0.3, 0.8) * (Math.random() < 0.5 ? -1 : 1),
        flash: 0,
      });
    } else {
      enemies.push({
        type: 'chaser', x, y,
        r: rand(10, 13),
        hp: 1,
        maxHp: 1,
        speed: Math.min(190, 78 + wave * 5.5),
        angle: 0,
        spin: 0,
        flash: 0,
      });
    }
  }

  function updateHud() {
    hudScore.textContent = fmt(score);
    hudWave.textContent = String(wave);
    hudBest.textContent = fmt(getBest('arena'));
  }

  function killEnemy(index, enemy) {
    enemies.splice(index, 1);
    const isBrute = enemy.type === 'brute';
    score += isBrute ? 25 + wave * 3 : 10 + wave;
    particles.burst(enemy.x, enemy.y, isBrute ? 22 : 11, {
      color: isBrute ? COLORS.brute : COLORS.chaser,
      speed: isBrute ? 300 : 220,
      life: 0.55,
      size: isBrute ? 4.2 : 3,
      drag: 2.2,
    });
    particles.ring(enemy.x, enemy.y, isBrute ? 14 : 8, {
      color: COLORS.player, speed: isBrute ? 260 : 190, life: 0.35, size: 2.2,
    });
    shake = Math.min(11, shake + (isBrute ? 7 : 3));
    if (isBrute) sfx.explode(); else sfx.hit();
    updateHud();
  }

  function shoot() {
    const ox = player.x + lastAim.x * (player.r + 4);
    const oy = player.y + lastAim.y * (player.r + 4);
    const spread = rand(-0.022, 0.022);
    const cos = Math.cos(spread);
    const sin = Math.sin(spread);
    const vx = (lastAim.x * cos - lastAim.y * sin) * 720;
    const vy = (lastAim.x * sin + lastAim.y * cos) * 720;
    bullets.push({ x: ox, y: oy, px: ox, py: oy, vx, vy, life: 1.25, r: 3.4 });
    particles.burst(ox, oy, 2, { color: COLORS.bullet, speed: 90, life: 0.14, size: 2, spread: 1.4, angle: Math.atan2(lastAim.y, lastAim.x) });
    if (time - shootSoundAt > 0.085) {
      shootSoundAt = time;
      sfx.shoot();
    }
  }

  function gameOver() {
    if (state === 'over') return;
    state = 'over';
    const result = recordScore('arena', score);
    hudBest.textContent = fmt(result.best);
    const sub = result.isBest
      ? 'New personal best — the swarm will remember.'
      : `Best ${fmt(result.best)} points · you reached wave ${wave}.`;
    stage.showOverlay(card({
      eyebrow: `WAVE ${wave} · ${fmt(score)} PTS`,
      title: 'The swarm got through',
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
    shake = 14;
  }

  function restart() {
    stage.hideOverlay();
    state = 'playing';
    score = 0;
    wave = 1;
    bullets = [];
    enemies = [];
    particles.clear();
    player = {
      x: w / 2, y: h / 2, r: 11, speed: 266,
      hp: 100, maxHp: 100, hitCd: 0,
    };
    clearing = false;
    clearTimer = 0;
    clearBonus = 0;
    spawnRemaining = 0;
    spawnTimer = 0;
    shake = 0;
    fireTimer = 0;
    banner = { text: '', t: 0 };
    moveStick = null;
    aimStick = null;
    mouse.down = false;
    lastAim = { x: 0, y: -1 };
    startWave();
    updateHud();
  }

  function moveInput() {
    let mx = 0;
    let my = 0;
    if (keys.any('KeyA', 'ArrowLeft')) mx -= 1;
    if (keys.any('KeyD', 'ArrowRight')) mx += 1;
    if (keys.any('KeyW', 'ArrowUp')) my -= 1;
    if (keys.any('KeyS', 'ArrowDown')) my += 1;

    const pad = connectedPad();
    if (pad) {
      const axes = padAxes(pad);
      mx += axes.x;
      my += axes.y;
    }
    if (moveStick) {
      const v = readStick(moveStick);
      mx += v.x;
      my += v.y;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    return { x: mx, y: my };
  }

  function firingNow() {
    if (keys.any('Space')) return true;
    if (mouse.down) return true;
    const pad = connectedPad();
    if (pad) {
      const rt = pad.buttons[7]?.value || 0;
      if (rt > 0.2 || pad.buttons[0]?.pressed) return true;
      const axes = padAxes(pad);
      if (Math.hypot(axes.aimX, axes.aimY) > 0.35) return true;
    }
    if (aimStick && readStick(aimStick).mag > 0.3) return true;
    return false;
  }

  function update(dt) {
    time += dt;
    particles.update(dt);
    shake = Math.max(0, shake - 26 * dt);
    if (banner.t > 0) banner.t -= dt;

    if (state === 'over') return;
    if (!player) return;

    if (player.hitCd > 0) player.hitCd -= dt;

    // --- Input & player movement -------------------------------------
    const move = moveInput();
    player.x = clamp(player.x + move.x * player.speed * dt, PAD + player.r + 2, w - PAD - player.r - 2);
    player.y = clamp(player.y + move.y * player.speed * dt, PAD + player.r + 2, h - PAD - player.r - 2);
    computeAim();

    fireTimer -= dt;
    if (firingNow()) {
      let guard = 0;
      while (fireTimer <= 0 && guard < 3) {
        fireTimer += 1 / 7.5;
        shoot();
        guard += 1;
      }
    } else {
      fireTimer = Math.min(fireTimer, 0);
    }

    // --- Waves --------------------------------------------------------
    if (clearing) {
      clearTimer -= dt;
      if (clearTimer <= 0) {
        clearing = false;
        wave += 1;
        player.hp = Math.min(player.maxHp, player.hp + 16);
        startWave();
      }
    } else if (spawnRemaining <= 0 && enemies.length === 0) {
      clearing = true;
      clearTimer = 1.15;
      clearBonus = 50 + wave * 12;
      score += clearBonus;
      setBanner(`WAVE CLEAR  +${clearBonus}`, 1.15);
      sfx.power();
      updateHud();
    } else if (spawnRemaining > 0 && enemies.length < 64) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        const count = Math.min(spawnRemaining, enemies.length > 46 ? 1 : 2);
        for (let i = 0; i < count && spawnRemaining > 0; i++) {
          spawnEnemy();
          spawnRemaining -= 1;
        }
        spawnTimer = Math.max(0.17, 0.72 - wave * 0.03) * rand(0.75, 1.25);
      }
    }

    // --- Enemy movement ----------------------------------------------
    for (const e of enemies) {
      if (e.flash > 0) e.flash -= dt;
      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      e.x += (dx / d) * e.speed * dt;
      e.y += (dy / d) * e.speed * dt;
      if (e.type === 'brute') e.angle += e.spin * dt;
      else e.angle = Math.atan2(dy, dx) + Math.PI / 2;
    }

    // Light separation so the swarm reads as individual bodies.
    for (let i = 0; i < enemies.length; i++) {
      const a = enemies[i];
      for (let j = i + 1; j < enemies.length; j++) {
        const b = enemies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.0001 && d2 < min * min) {
          const d = Math.sqrt(d2);
          const push = ((min - d) / d) * 0.28;
          a.x -= dx * push;
          a.y -= dy * push;
          b.x += dx * push;
          b.y += dy * push;
        }
      }
    }

    // --- Bullets (swept so 240 Hz and 60 Hz hit the same) --------------
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.px = b.x;
      b.py = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -60 || b.x > w + 60 || b.y < -60 || b.y > h + 60) {
        bullets.splice(i, 1);
        continue;
      }
      let hit = false;
      for (let j = enemies.length - 1; j >= 0; j--) {
        const e = enemies[j];
        if (segCircle(b.px, b.py, b.x, b.y, e.x, e.y, e.r + b.r)) {
          hit = true;
          e.hp -= 1;
          e.flash = 0.1;
          particles.burst(b.x, b.y, 4, { color: COLORS.player, speed: 180, life: 0.25, size: 2.4, drag: 2.5 });
          if (e.hp <= 0) killEnemy(j, e);
          else sfx.hit();
          break;
        }
      }
      if (hit) bullets.splice(i, 1);
    }

    // --- Contact damage ------------------------------------------------
    for (const e of enemies) {
      const d = dist(player.x, player.y, e.x, e.y);
      if (d < e.r + player.r) {
        if (player.hitCd <= 0) {
          player.hitCd = 0.55;
          player.hp -= e.type === 'brute' ? 16 : 11;
          shake = Math.max(shake, e.type === 'brute' ? 10 : 6);
          particles.burst(player.x, player.y, 12, { color: COLORS.low, speed: 220, life: 0.4, size: 3, drag: 2.4 });
          sfx.hit();
          // Push the enemy back so it does not sit inside the player.
          const dx = e.x - player.x;
          const dy = e.y - player.y;
          const dd = Math.hypot(dx, dy) || 1;
          e.x += (dx / dd) * 26;
          e.y += (dy / dd) * 26;
        }
        if (player.hp <= 0) {
          player.hp = 0;
          gameOver();
          return;
        }
      }
    }
  }

  function drawSticks() {
    const drawOne = (stick, color) => {
      if (!stick) return;
      const max = 46;
      const dx = stick.x - stick.sx;
      const dy = stick.y - stick.sy;
      const d = Math.hypot(dx, dy);
      const k = d > max ? max / d : 1;
      const kx = stick.sx + dx * k;
      const ky = stick.sy + dy * k;
      ctx.save();
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(stick.sx, stick.sy, max, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(kx, ky, 17, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(kx, ky, 5, 0, TAU);
      ctx.fill();
      ctx.restore();
    };
    drawOne(moveStick, COLORS.player);
    drawOne(aimStick, COLORS.chaser);
  }

  function draw() {
    if (!bg) return;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(bg, 0, 0, w, h);

    const shx = Math.sin(time * 77) * shake;
    const shy = Math.cos(time * 63) * shake;
    ctx.save();
    ctx.translate(shx, shy);

    // bullets: a bright core with a soft additive streak
    for (const b of bullets) {
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const nx = b.vx / sp;
      const ny = b.vy / sp;
      ctx.strokeStyle = 'rgba(34,211,238,.22)';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x - nx * 14, b.y - ny * 14);
      ctx.lineTo(b.x + nx * 5, b.y + ny * 5);
      ctx.stroke();
      ctx.strokeStyle = COLORS.bullet;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(b.x - nx * 10, b.y - ny * 10);
      ctx.lineTo(b.x + nx * 4, b.y + ny * 4);
      ctx.stroke();
    }

    particles.draw(ctx);

    for (const e of enemies) {
      const col = e.type === 'brute' ? COLORS.brute : COLORS.chaser;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.globalAlpha = 0.13;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(0, 0, e.r + 11, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.rotate(e.angle);
      const sides = e.type === 'brute' ? 6 : 4;
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * TAU;
        const px = Math.cos(a) * e.r;
        const py = Math.sin(a) * e.r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = e.type === 'brute' ? 'rgba(251,191,36,.12)' : 'rgba(244,114,182,.12)';
      ctx.fill();
      ctx.strokeStyle = e.flash > 0 ? '#ffffff' : col;
      ctx.lineWidth = e.type === 'brute' ? 2.6 : 2.2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(0, 0, e.type === 'brute' ? 3.2 : 2.2, 0, TAU);
      ctx.fill();
      ctx.restore();

      if (e.type === 'brute' && e.hp > 1) {
        const barW = e.r * 1.9;
        ctx.fillStyle = 'rgba(0,0,0,.45)';
        ctx.fillRect(e.x - barW / 2, e.y - e.r - 11, barW, 3);
        ctx.fillStyle = COLORS.brute;
        ctx.fillRect(e.x - barW / 2, e.y - e.r - 11, barW * clamp(e.hp / e.maxHp, 0, 1), 3);
      }
    }

    if (player) {
      const p = player;
      const blink = p.hitCd > 0 && Math.floor(time * 24) % 2 === 0;
      ctx.save();
      const halo = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 48);
      halo.addColorStop(0, 'rgba(34,211,238,.32)');
      halo.addColorStop(1, 'rgba(34,211,238,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 48, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = blink ? '#ffffff' : COLORS.player;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 3 + Math.sin(time * 4) * 0.8, 0, TAU);
      ctx.stroke();

      ctx.fillStyle = blink ? '#ffffff' : '#e6fbff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r - 4, 0, TAU);
      ctx.fill();

      const aim = lastAim || { x: 0, y: -1 };
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x + aim.x * (p.r + 2), p.y + aim.y * (p.r + 2));
      ctx.lineTo(p.x + aim.x * (p.r + 12), p.y + aim.y * (p.r + 12));
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Health bar (drawn outside the shake).
    if (player) {
      const ratio = clamp(player.hp / player.maxHp, 0, 1);
      const barW = Math.min(190, w * 0.42);
      const bx = (w - barW) / 2;
      const by = 16;
      ctx.fillStyle = 'rgba(3,6,12,.6)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, 10);
      ctx.fillStyle = ratio > 0.5 ? COLORS.hp : ratio > 0.25 ? COLORS.brute : COLORS.low;
      ctx.fillRect(bx, by, barW * ratio, 8);
    }

    drawSticks();

    if (banner.t > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(banner.t / 0.35, 0, 1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.round(clamp(w * 0.075, 24, 44))}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = 'rgba(4,8,16,.65)';
      ctx.fillText(banner.text, w / 2 + 2, h * 0.37 + 2);
      ctx.fillStyle = COLORS.player;
      ctx.fillText(banner.text, w / 2, h * 0.37);
      ctx.restore();
    }
  }

  // --- Pointer & touch handling ---------------------------------------
  const onPointerDown = (event) => {
    if (state !== 'playing') return;
    const p = localPoint(event);
    if (event.pointerType === 'touch') {
      if (p.x < w * 0.5) {
        if (!moveStick) moveStick = { id: event.pointerId, sx: p.x, sy: p.y, x: p.x, y: p.y };
      } else if (!aimStick) {
        aimStick = { id: event.pointerId, sx: p.x, sy: p.y, x: p.x, y: p.y };
      }
    } else {
      mouse.active = true;
      mouse.x = p.x;
      mouse.y = p.y;
      mouse.down = true;
    }
    try { canvas.setPointerCapture(event.pointerId); } catch { /* not capturable */ }
  };

  const onPointerMove = (event) => {
    const p = localPoint(event);
    if (event.pointerType === 'touch') {
      if (moveStick && moveStick.id === event.pointerId) {
        moveStick.x = p.x;
        moveStick.y = p.y;
      } else if (aimStick && aimStick.id === event.pointerId) {
        aimStick.x = p.x;
        aimStick.y = p.y;
      }
    } else {
      mouse.active = true;
      mouse.x = p.x;
      mouse.y = p.y;
    }
  };

  const releasePointer = (event) => {
    if (event.pointerType === 'touch') {
      if (moveStick && moveStick.id === event.pointerId) moveStick = null;
      if (aimStick && aimStick.id === event.pointerId) aimStick = null;
    } else {
      mouse.down = false;
    }
  };

  const onContextMenu = (event) => event.preventDefault();
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('contextmenu', onContextMenu);

  const unfocus = api.onFocus((focused) => {
    if (!focused) {
      mouse.down = false;
      moveStick = null;
      aimStick = null;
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
      canvas.removeEventListener('pointerup', releasePointer);
      canvas.removeEventListener('pointercancel', releasePointer);
      canvas.removeEventListener('contextmenu', onContextMenu);
      stage.destroy();
    },
  };
}
