// Modo Solo: ondas de drones ao redor do jogador (360°), chefe a cada 5 ondas.
import { WEAPONS } from '@shared/rules.js';
import { Orientation, dirFromAngles, project, offscreenAngle } from './orientation.js';
import { sfx, vibrate } from './fx.js';
import { profile } from './profile.js';

const DRONES = {
  batedor: { name: 'Batedor', hp: 30, speed: 0.9, size: 0.55, color: '#19e3b1', attack: 6, chargeMs: 900, coins: 5, pts: 100 },
  blindado: { name: 'Blindado', hp: 110, speed: 0.35, size: 0.9, color: '#f5a524', attack: 12, chargeMs: 1400, coins: 12, pts: 250 },
  atirador: { name: 'Atirador', hp: 50, speed: 0.55, size: 0.65, color: '#8b7bff', attack: 9, chargeMs: 1100, coins: 8, pts: 160, keepDist: 4 },
  colosso: { name: 'Colosso', hp: 900, speed: 0.25, size: 2.0, color: '#ff3d7f', attack: 18, chargeMs: 1600, coins: 120, pts: 2000, boss: true },
};

const ATTACK_DIST = 2.2;

export class SoloGame {
  constructor({ canvas, ui, onEnd }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ui = ui; // { hp, ammo, wave, score, banner, flashEl }
    this.onEnd = onEnd;
    this.ori = new Orientation(canvas);
    this.weapon = WEAPONS[profile.equipped] || WEAPONS.pistol;
    this.reset();
  }

  reset() {
    this.hp = 100;
    this.wave = 0;
    this.score = 0;
    this.coins = 0;
    this.drones = [];
    this.particles = [];
    this.ammo = this.weapon.magazine;
    this.reloadUntil = 0;
    this.lastShot = 0;
    this.running = false;
    this.nextWaveAt = 0;
    this.hurtT = 0;
    this.kills = 0;
  }

  start() {
    this.reset();
    this.ori.start();
    this.running = true;
    this.last = performance.now();
    this.nextWaveAt = this.last + 1500;
    this.banner('Prepare-se: gire o corpo, eles vêm de todos os lados');
    this._raf = requestAnimationFrame((t) => this.loop(t));
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
    this.ori.stop();
  }

  banner(text, ms = 2200) {
    this.ui.banner.textContent = text;
    this.ui.banner.classList.add('show');
    clearTimeout(this._bt);
    this._bt = setTimeout(() => this.ui.banner.classList.remove('show'), ms);
  }

  spawnWave() {
    this.wave++;
    const boss = this.wave % 5 === 0;
    const list = [];
    if (boss) {
      list.push('colosso');
      for (let i = 0; i < Math.floor(this.wave / 5); i++) list.push('batedor');
    } else {
      const n = 2 + this.wave;
      for (let i = 0; i < n; i++) {
        const r = Math.random();
        list.push(this.wave >= 3 && r < 0.2 ? 'blindado' : this.wave >= 2 && r < 0.45 ? 'atirador' : 'batedor');
      }
    }
    const baseAz = this.ori.heading();
    list.forEach((type, i) => {
      const def = DRONES[type];
      const hpScale = 1 + (this.wave - 1) * 0.08;
      this.drones.push({
        type, def,
        hp: def.hp * hpScale, maxHp: def.hp * hpScale,
        // primeiros aparecem à frente; o resto se espalha em 360°
        az: i === 0 ? baseAz + (Math.random() * 40 - 20) : baseAz + Math.random() * 360,
        el: 5 + Math.random() * 25,
        dist: 9 + Math.random() * 4,
        wobble: Math.random() * Math.PI * 2,
        chargeStart: 0,
        nextAttack: performance.now() + 2500 + Math.random() * 2500,
        hitT: 0,
      });
    });
    sfx.wave();
    this.banner(boss ? `ONDA ${this.wave}: CHEFE ${DRONES.colosso.name.toUpperCase()}` : `ONDA ${this.wave}`);
  }

  fire() {
    if (!this.running) return;
    const t = performance.now();
    const w = this.weapon;
    if (this.reloadUntil > t || t - this.lastShot < w.fireIntervalMs) return;
    if (this.ammo <= 0) { sfx.empty(); this.reload(); return; }
    this.ammo--;
    this.lastShot = t;
    sfx.shot(w.id);
    vibrate(15);
    this.muzzleT = t;
    const { width: sw, height: sh } = this.canvas;
    const R = this.ori.matrix();
    const tol = w.aimRadius * sw;
    let best = null, bestD = Infinity;
    for (const d of this.drones) {
      const p = project(R, this.dirOf(d), sw, sh, profile.settings.fov);
      if (!p) continue;
      const r = this.screenRadius(d, p);
      const dist = Math.hypot(p.x - sw / 2, p.y - sh / 2);
      if (dist <= r + tol && dist < bestD) { bestD = dist; best = d; }
    }
    if (best) {
      // escopeta perde dano com distância
      const falloff = w.id === 'shotgun' ? Math.max(0.35, 1 - (best.dist - 3) / 10) : 1;
      best.hp -= w.damage * falloff;
      best.hitT = t;
      sfx.hit();
      if (best.hp <= 0) this.kill(best);
    }
    if (this.ammo === 0) this.reload();
  }

  reload() {
    const t = performance.now();
    if (this.reloadUntil > t || this.ammo === this.weapon.magazine) return;
    this.reloadUntil = t + this.weapon.reloadMs;
    sfx.reload();
  }

  kill(d) {
    this.drones = this.drones.filter((x) => x !== d);
    this.score += d.def.pts * this.wave;
    this.coins += d.def.coins;
    this.kills++;
    sfx.boom();
    vibrate([20, 30, 20]);
    for (let i = 0; i < 18; i++) {
      this.particles.push({ az: d.az, el: d.el + Math.sin(d.wobble) * 3, dist: d.dist, vx: Math.random() * 2 - 1, vy: Math.random() * 2 - 1, life: 1, color: d.def.color });
    }
  }

  dirOf(d) { return dirFromAngles(d.az, d.el + Math.sin(d.wobble) * 3); }

  screenRadius(d, p) { return (d.def.size / d.dist) * p.f * 0.5; }

  update(dt, t) {
    if (t >= this.reloadUntil && this.reloadUntil) { this.ammo = this.weapon.magazine; this.reloadUntil = 0; }
    if (this.drones.length === 0 && t >= this.nextWaveAt) this.spawnWave();
    if (this.drones.length === 0 && this.nextWaveAt < t) this.nextWaveAt = t + 2500;

    for (const d of this.drones) {
      d.wobble += dt * 2;
      d.az += Math.sin(d.wobble * 0.5) * dt * 8 * d.def.speed;
      const minDist = d.def.keepDist ?? ATTACK_DIST;
      if (d.dist > minDist) d.dist -= d.def.speed * dt;
      if (d.dist <= Math.max(minDist, ATTACK_DIST) + 0.1 && t >= d.nextAttack && !d.chargeStart) d.chargeStart = t;
      if (d.chargeStart && t - d.chargeStart >= d.def.chargeMs) {
        d.chargeStart = 0;
        d.nextAttack = t + 2000 + Math.random() * 2000;
        this.hp -= d.def.attack;
        this.hurtT = t;
        sfx.hurt();
        vibrate(60);
      }
    }
    // regeneração lenta se ninguém atacou há 4 s
    if (t - this.hurtT > 4000) this.hp = Math.min(100, this.hp + dt * 3);
    for (const p of this.particles) { p.az += p.vx * dt * 20; p.el += p.vy * dt * 20; p.life -= dt * 1.5; }
    this.particles = this.particles.filter((p) => p.life > 0);

    if (this.hp <= 0) this.finish();
  }

  finish() {
    this.stop();
    profile.stats.soloBestWave = Math.max(profile.stats.soloBestWave, this.wave);
    this.onEnd({ wave: this.wave, score: Math.round(this.score), coins: this.coins + this.wave * 5, kills: this.kills });
  }

  loop(t) {
    if (!this.running) return;
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    this.update(dt, t);
    if (this.running) this.draw(t);
    this._raf = requestAnimationFrame((tt) => this.loop(tt));
  }

  draw(t) {
    const c = this.canvas, g = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const sw = c.clientWidth * dpr, sh = c.clientHeight * dpr;
    if (c.width !== sw || c.height !== sh) { c.width = sw; c.height = sh; }
    g.clearRect(0, 0, sw, sh);
    const R = this.ori.matrix();
    const fov = profile.settings.fov;

    // drones do mais longe para o mais perto
    const sorted = [...this.drones].sort((a, b) => b.dist - a.dist);
    for (const d of sorted) {
      const p = project(R, this.dirOf(d), sw, sh, fov);
      if (!p) { this.drawArrow(g, R, d, sw, sh); continue; }
      if (p.x < -50 || p.x > sw + 50 || p.y < -50 || p.y > sh + 50) this.drawArrow(g, R, d, sw, sh);
      drawDrone(g, p.x, p.y, this.screenRadius(d, p), d, t);
    }
    for (const pt of this.particles) {
      const p = project(R, dirFromAngles(pt.az, pt.el), sw, sh, fov);
      if (!p) continue;
      g.globalAlpha = Math.max(0, pt.life);
      g.fillStyle = pt.color;
      g.beginPath();
      g.arc(p.x, p.y, (6 * dpr) * pt.life + 2, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
    drawCrosshair(g, sw, sh, this.weapon, dpr, t - (this.muzzleT || 0) < 60);

    // dano recebido
    const hurtA = Math.max(0, 1 - (t - this.hurtT) / 400);
    if (hurtA > 0) {
      const grd = g.createRadialGradient(sw / 2, sh / 2, sh * 0.25, sw / 2, sh / 2, sh * 0.7);
      grd.addColorStop(0, 'rgba(255,0,60,0)');
      grd.addColorStop(1, `rgba(255,0,60,${(profile.settings.reduceFlashes ? 0.25 : 0.55) * hurtA})`);
      g.fillStyle = grd;
      g.fillRect(0, 0, sw, sh);
    }

    this.ui.hp.style.width = `${Math.max(0, this.hp)}%`;
    this.ui.ammo.textContent = this.reloadUntil > t ? 'RECARREGANDO' : `${this.ammo}/${this.weapon.magazine}`;
    this.ui.info.textContent = `Onda ${this.wave} · ${Math.round(this.score)} pts · ${this.drones.length} drones${this.ori.hasSensor ? '' : ' · arraste para olhar'}`;
  }

  drawArrow(g, R, d, sw, sh) {
    const a = offscreenAngle(R, this.dirOf(d));
    const r = Math.min(sw, sh) * 0.42;
    const x = sw / 2 + Math.cos(a) * r, y = sh / 2 + Math.sin(a) * r;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = d.chargeStart ? '#ff3d7f' : d.def.color;
    g.globalAlpha = 0.85;
    g.beginPath();
    const s = Math.min(sw, sh) * 0.035;
    g.moveTo(s, 0); g.lineTo(-s * 0.6, s * 0.7); g.lineTo(-s * 0.6, -s * 0.7);
    g.closePath();
    g.fill();
    g.restore();
  }
}

// Desenho procedural original: casco hexagonal, 4 rotores e "olho" central.
function drawDrone(g, x, y, r, d, t) {
  r = Math.max(6, r);
  const col = d.def.color;
  g.save();
  g.translate(x, y);
  // rotores
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    const rx = Math.cos(a) * r * 1.15, ry = Math.sin(a) * r * 0.75;
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = Math.max(1, r * 0.06);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(rx, ry); g.stroke();
    g.fillStyle = 'rgba(200,220,255,0.25)';
    g.beginPath(); g.ellipse(rx, ry, r * 0.45, r * 0.12, (t / 40) % Math.PI, 0, Math.PI * 2); g.fill();
  }
  // casco
  g.fillStyle = '#121826';
  g.strokeStyle = d.hitT && t - d.hitT < 100 ? '#ffffff' : col;
  g.lineWidth = Math.max(2, r * 0.1);
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + Math.PI / 6;
    g.lineTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.55);
  }
  g.closePath(); g.fill(); g.stroke();
  // olho / carga de ataque
  const charging = d.chargeStart ? Math.min(1, (t - d.chargeStart) / d.def.chargeMs) : 0;
  g.fillStyle = charging ? `rgb(255,${Math.round(200 - 200 * charging)},80)` : col;
  g.shadowColor = g.fillStyle;
  g.shadowBlur = r * (0.4 + charging);
  g.beginPath(); g.arc(0, 0, r * (0.2 + 0.1 * charging), 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0;
  if (charging) {
    g.strokeStyle = 'rgba(255,61,127,0.9)';
    g.lineWidth = Math.max(2, r * 0.08);
    g.beginPath(); g.arc(0, 0, r * 1.25, -Math.PI / 2, -Math.PI / 2 + charging * Math.PI * 2); g.stroke();
  }
  // barra de vida
  if (d.hp < d.maxHp || d.def.boss) {
    const w = r * 1.6;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(-w / 2, -r * 1.05, w, Math.max(3, r * 0.1));
    g.fillStyle = col;
    g.fillRect(-w / 2, -r * 1.05, w * Math.max(0, d.hp / d.maxHp), Math.max(3, r * 0.1));
  }
  g.restore();
}

export function drawCrosshair(g, sw, sh, weapon, dpr, firing, lockColor = null) {
  const cx = sw / 2, cy = sh / 2;
  const r = Math.max(14 * dpr, weapon.aimRadius * sw);
  g.save();
  g.strokeStyle = lockColor || (firing ? '#ffffff' : 'rgba(25,227,177,0.95)');
  g.lineWidth = 2 * dpr;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  const len = r * 0.6;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    g.beginPath();
    g.moveTo(cx + dx * (r - len * 0.3), cy + dy * (r - len * 0.3));
    g.lineTo(cx + dx * (r + len * 0.5), cy + dy * (r + len * 0.5));
    g.stroke();
  }
  g.fillStyle = g.strokeStyle;
  g.beginPath(); g.arc(cx, cy, 2.5 * dpr, 0, Math.PI * 2); g.fill();
  g.restore();
}
