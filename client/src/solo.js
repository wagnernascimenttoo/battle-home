// Modos solo: ondas de drones ou de zumbis ao redor do jogador (360°), chefe a cada 5 ondas.
import * as THREE from 'three';
import { WEAPONS, GRENADE, blastDamage } from '@shared/rules.js';
import { Orientation, dirFromAngles, offscreenAngle, screenFov } from './orientation.js';
import { FrameSensor } from './frames.js';
import { aim } from './aim.js';
import { quality, fitCanvas, setText } from './quality.js';
import { DamageNumbers } from './damage.js';
import { Grenades } from './grenades.js';
import { Rangefinder } from './rangefinder.js';
import { blastDistance } from './throw.js';
import { DRONES, ZOMBIES, droneWave, zombieWave, waveHp, isBossWave, damageFor, segmentDistance } from './waves.js';
import { DroneModel, Beam, warmDrones } from './gl/drones.js';
import { ZombieModel, warmZombies } from './gl/zombies.js';
import { toThree } from './gl/stage.js';
import { drawBars, drawCrosshair, drawHitmark, drawHurt } from './hud.js';
import { sfx, vibrate } from './fx.js';
import { profile } from './profile.js';

const DRONE_ATTACK_DIST = 2.2;
const ZOMBIE_ATTACK_DIST = 1.6;
const ZOMBIE_STRIKE_AT = 0.45; // fração da animação em que o golpe acerta
const tmp = new THREE.Vector3();

// ------------------------------------------------------------------ drones
class Drone {
  constructor(game, type, az, wave) {
    this.def = DRONES[type];
    this.game = game;
    this.hp = this.maxHp = waveHp(this.def, wave);
    this.az = az;
    this.el = 5 + Math.random() * 20;
    this.dist = 9 + Math.random() * 4;
    this.wobble = Math.random() * Math.PI * 2;
    this.chargeStart = 0;
    this.nextAttack = performance.now() + 2500 + Math.random() * 2500;
    this.smokeAt = 0;
    this.pos = new THREE.Vector3();
    this.model = new DroneModel(type, this.def);
    game.stage.world.add(this.model.root);
  }

  get dir() { return dirFromAngles(this.az, this.el + Math.sin(this.wobble) * 3); }
  get threat() { return !!this.chargeStart; }

  update(dt, t) {
    const d = this.def;
    this.wobble += dt * 2;
    this.az += Math.sin(this.wobble * 0.5) * dt * 8 * d.speed;
    const stopAt = Math.max(d.keepDist ?? 0, DRONE_ATTACK_DIST);
    if (this.dist > stopAt) this.dist -= d.speed * dt;
    if (this.dist <= stopAt + 0.1 && t >= this.nextAttack && !this.chargeStart) this.chargeStart = t;
    let charge = 0;
    if (this.chargeStart) {
      charge = Math.min(1, (t - this.chargeStart) / d.chargeMs);
      if (charge >= 1) {
        this.chargeStart = 0;
        charge = 0;
        this.nextAttack = t + 2000 + Math.random() * 2000;
        const beam = new Beam(this.model.eyeWorld(tmp).clone(), d.color);
        this.game.beams.push(beam);
        this.game.stage.world.add(beam.mesh);
        this.game.hurt(d.attack, t);
      }
    }
    this.charge = charge;
    toThree(this.dir, this.dist, this.pos);
    const health = this.hp / this.maxHp;
    this.model.update(dt, t, { pos: this.pos, az: this.az, charge, health });
    if (health < 0.5 && t >= this.smokeAt) {
      this.smokeAt = t + 90;
      this.game.stage.particles.spawn(this.pos, { vel: [0, 0.5, 0], spread: 0.15, size: 0.15 * d.size, grow: 0.5 * d.size, life: 0.9, color: 0x2c2c2e, alpha: 0.7, map: 'puff' });
      if (Math.random() < 0.3) this.game.stage.particles.spawn(this.pos, { spread: 1.2, size: 0.05, life: 0.3, color: 0xffd27a, additive: true, gravity: 4 });
    }
  }

  // Retorna { gap, crit }: gap <= 0 é acerto. A câmera do drone é o ponto fraco.
  aim(view, tol) {
    const p = view.project(this.pos);
    if (!p) return null;
    const cx = view.sw / 2, cy = view.sh / 2;
    const eye = view.project(this.model.eyeWorld(tmp));
    const crit = !!eye && Math.hypot(eye.x - cx, eye.y - cy) <= (0.13 * this.def.size / this.dist) * view.f;
    return { gap: Math.hypot(p.x - cx, p.y - cy) - (this.def.size * 0.5 / this.dist) * view.f - tol, crit };
  }

  get body() { return { point: this.pos, width: this.def.size * 0.4, air: true, enemy: true, ref: this }; }

  anchor(out) { return out.copy(this.pos).setY(this.pos.y + this.def.size * 0.25); }

  onHit(point) {
    this.model.hit();
    this.game.stage.particles.burst(point, 7, { spread: 1.8, size: 0.06, life: 0.35, color: 0xffd890, additive: true, gravity: 5 });
  }

  onKill() {
    const s = this.def.size, p = this.game.stage.particles;
    p.spawn(this.pos, { size: 0.5 * s, grow: 1.4 * s, life: 0.28, color: 0xffe2a8, additive: true, alpha: profile.settings.reduceFlashes ? 0.3 : 1 });
    p.burst(this.pos, 8, { spread: 1.1 * s, size: 0.35 * s, grow: 0.7 * s, life: 0.55, color: 0xff7a22, additive: true, alpha: 0.8 });
    p.burst(this.pos, 7, { vel: [0, 0.6, 0], spread: 0.7 * s, size: 0.4 * s, grow: 1.2 * s, life: 1.4, color: 0x242426, alpha: 0.8, map: 'puff' });
    p.burst(this.pos, 12, { spread: 3.2, size: 0.05, life: 0.7, color: 0xffc46b, additive: true, gravity: 6 });
    sfx.boom();
  }

  fall(dt) { return this.model.fall(dt); }
  dispose() { this.model.dispose(); }
}

// ------------------------------------------------------------------ zumbis
class Zombie {
  constructor(game, type, az, wave) {
    this.def = ZOMBIES[type];
    this.game = game;
    this.hp = this.maxHp = waveHp(this.def, wave);
    this.az = az;
    this.dist = 9 + Math.random() * 4;
    this.weave = Math.random() * Math.PI * 2;
    this.state = 'walk';
    this.until = 0;
    this.groanAt = performance.now() + 800 + Math.random() * 5000;
    this.model = new ZombieModel(this.def);
    this.model.place(this.az, this.dist);
    game.stage.world.add(this.model.root);
    this.head = new THREE.Vector3();
    this.a = new THREE.Vector3();
    this.b = new THREE.Vector3();
  }

  get dir() { return dirFromAngles(this.az, (Math.atan2(-0.4, this.dist) * 180) / Math.PI); }
  get threat() { return this.state === 'attack' || this.dist < 3; }

  walk() {
    this.state = 'walk';
    this.model.play(this.def.run ? 'Correr' : 'Andar', { speed: this.def.animSpeed ?? 1 });
  }

  update(dt, t) {
    const d = this.def;
    if (this.state === 'walk') {
      this.weave += dt;
      this.dist -= d.speed * dt;
      this.az += (Math.sin(this.weave) * 0.35 * dt * 57.3) / Math.max(2, this.dist);
      // não atravessa quem está ao lado
      for (const o of this.game.enemies) {
        if (o === this) continue;
        const gapDeg = (((o.az - this.az) % 360) + 540) % 360 - 180;
        const side = (Math.abs(gapDeg) / 57.3) * this.dist;
        if (side < 0.7 && Math.abs(o.dist - this.dist) < 0.6) this.az -= Math.sign(gapDeg || 1) * dt * 40 / Math.max(1, this.dist);
      }
      if (this.dist <= ZOMBIE_ATTACK_DIST * d.scale) {
        this.dist = ZOMBIE_ATTACK_DIST * d.scale;
        this.state = 'attack';
        const ms = this.model.play('Ataque', { once: true, speed: 0.75 });
        this.strikeAt = t + ms * ZOMBIE_STRIKE_AT;
        this.until = t + ms;
        sfx.groan(1.25);
      }
    } else if (this.state === 'attack') {
      if (this.strikeAt && t >= this.strikeAt) { this.strikeAt = 0; this.game.hurt(d.attack, t); }
      if (t >= this.until) { this.state = 'pause'; this.until = t + 500; this.model.play('Parado'); }
    } else if (t >= this.until) this.walk();
    if (t >= this.groanAt) { this.groanAt = t + 4000 + Math.random() * 6000; sfx.groan(d.boss ? 0.6 : 0.8 + Math.random() * 0.4, 1 / Math.max(1, this.dist / 3)); }
    this.model.place(this.az, this.dist);
    this.model.update(dt, { visible: this.game.inView(this.model.root.position, 1.6 * d.scale), far: this.dist > 7 });
  }

  aim(view, tol) {
    const s = this.def.scale, m = this.model;
    const cx = view.sw / 2, cy = view.sh / 2;
    m.bone('head', this.head).y += 0.09 * s;
    const h = view.project(this.head);
    // cabeça exige mira de verdade: sem a tolerância da arma
    if (h && Math.hypot(h.x - cx, h.y - cy) <= (0.15 * s / h.dist) * view.f) return { gap: -1e6, crit: true };
    let gap = Infinity;
    for (const [from, to, r] of [['neck', 'hips', 0.24], ['hips', 'footL', 0.12], ['hips', 'footR', 0.12]]) {
      const a = view.project(m.bone(from, this.a)), b = view.project(m.bone(to, this.b));
      if (!a || !b) continue;
      gap = Math.min(gap, segmentDistance(cx, cy, a, b) - (r * s / ((a.dist + b.dist) / 2)) * view.f);
    }
    return Number.isFinite(gap) ? { gap: gap - tol, crit: false } : null;
  }

  get body() { return { point: this.model.root.position, height: 1.65 * this.def.scale, width: 0.2 * this.def.scale, enemy: true, ref: this }; }

  anchor(out) { return this.model.bone('head', out).setY(out.y + 0.25 * this.def.scale); }

  onHit(point, { crit, damage }) {
    this.model.hit();
    this.game.stage.particles.burst(point, crit ? 12 : 7, { spread: 1.1, size: 0.07, grow: 0.06, life: 0.45, color: 0x5a0a0a, alpha: 0.9, gravity: 5 });
    // tiro forte interrompe o avanço; o chefe não cambaleia
    if (this.def.boss || (damage < 40 && !crit)) return;
    this.state = 'stagger';
    this.strikeAt = 0;
    this.until = performance.now() + this.model.play('Dano', { once: true, speed: 1.3, fade: 0.05 });
  }

  onKill() {
    this.model.play('Queda', { once: true, speed: 1.35, fade: 0.08 });
    this.deadAt = performance.now();
    sfx.groan(0.55);
    sfx.thud();
  }

  fall(dt) { return this.model.fall(dt, performance.now() - this.deadAt); }
  dispose() { this.model.dispose(); }
}

const KINDS = {
  drones: { make: Drone, defs: DRONES, wave: droneWave, warm: () => warmDrones(DRONES), noun: 'drones', record: 'soloBestWave', intro: 'Prepare-se: gire o corpo, eles vêm de todos os lados' },
  zombies: { make: Zombie, defs: ZOMBIES, wave: zombieWave, warm: warmZombies, noun: 'zumbis', record: 'zombieBestWave', intro: 'Mire na cabeça. Gire o corpo: eles cercam você', staggerMs: 1100 },
};

const warmed = new Set();

// ------------------------------------------------------------------ jogo
export class SoloGame {
  constructor({ canvas, video, ui, stage, viewModel, mode = 'drones', onEnd }) {
    this.canvas = canvas;
    this.video = video;
    this.ctx = canvas.getContext('2d');
    this.ui = ui; // { hp, ammo, info, banner }
    this.stage = stage;
    this.mode = mode;
    this.kind = KINDS[mode];
    this.onEnd = onEnd;
    this.ori = new Orientation(canvas);
    this.sensor = new FrameSensor(video, {
      onLight: (light) => stage.setLight(light),
      onFlow: (r) => this.ori.onFlow(r, this.flowScale()),
      wantFlow: () => this.ori.wantsFlow,
    });
    this._view = this.makeView();
    this.weapon = WEAPONS[profile.equipped] || WEAPONS.pistol;
    this.vm = this.weapon.viewModel ? viewModel : null;
    this.numbers = new DamageNumbers();
    this.enemies = [];
    this.falling = [];
    this.beams = [];
    this.range = new Rangefinder();
    this.nades = new Grenades({ stage, vm: this.vm, spec: GRENADE.solo, targets: () => this.enemies.map((e) => e.body), onBoom: (at) => this.blast(at) });
    this.reset();
  }

  reset() {
    for (const e of [...this.enemies, ...this.falling]) e.dispose();
    for (const b of this.beams) b.mesh.removeFromParent();
    this.enemies = [];
    this.falling = [];
    this.beams = [];
    this.queue = [];
    this.numbers.clear();
    this.nades.reset();
    this.range.reset();
    this.hp = 100;
    this.wave = 0;
    this.score = 0;
    this.coins = 0;
    this.kills = 0;
    this.crits = 0;
    this.ammo = this.weapon.magazine;
    this.reloadUntil = 0;
    this.lastShot = -1e9;
    this.bloom = 0;
    this.running = false;
    this.hurtT = -1e9;
  }

  // Chamar antes de start(), com a tela de carregamento à frente.
  async prepare() {
    this.vm?.setVisible(true);
    await this.nades.load();
    const nade = this.nades.warm();
    await this.stage.warm([...(warmed.has(this.mode) ? [] : this.kind.warm()), ...nade.world], [...(this.vm ? [this.vm.parts.casing.clone()] : []), ...nade.view]);
    warmed.add(this.mode);
    this.vm?.setVisible(false);
  }

  start() {
    this.reset();
    this.ori.start();
    this.sensor.start();
    this.vm?.start();
    this.vm?.setVisible(true);
    this.running = true;
    this.last = performance.now();
    this.nextWaveAt = this.last + 1500;
    this.banner(this.kind.intro);
    this._raf = requestAnimationFrame((t) => this.loop(t));
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
    this.ori.stop();
    this.sensor.stop();
    this.vm?.stop();
    this.vm?.setVisible(false);
    aim.clear(this.video);
    this.reset();
    this.nades.dispose();
    this.stage.clear();
  }

  banner(text, ms = 2200) {
    this.ui.banner.textContent = text;
    this.ui.banner.classList.add('show');
    clearTimeout(this._bt);
    this._bt = setTimeout(() => this.ui.banner.classList.remove('show'), ms);
  }

  spawnWave(t) {
    this.wave++;
    this.nades.refill();
    const boss = isBossWave(this.wave);
    const baseAz = this.ori.heading();
    // o primeiro aparece à frente; o resto se espalha em 360°
    this.queue = this.kind.wave(this.wave).map((type, i) => ({
      type,
      at: t + i * (this.kind.staggerMs ?? 0),
      az: baseAz + (i === 0 ? Math.random() * 30 - 15 : Math.random() * 360),
    }));
    sfx.wave();
    this.banner(boss ? `ONDA ${this.wave}: CHEFE ${this.kind.defs.colosso.name.toUpperCase()}` : `ONDA ${this.wave}`);
  }

  // Projeção usada pela mira e pelos números: mundo three -> pixels do canvas.
  view() {
    const { width: sw, height: sh } = this.canvas;
    this._view.sw = sw;
    this._view.sh = sh;
    this._view.f = (sh / 2) / Math.tan((this.stage.camera.fov * Math.PI) / 360);
    return this._view;
  }

  makeView() {
    const { stage } = this;
    const v = new THREE.Vector3();
    return {
      sw: 0, sh: 0, f: 1,
      project(p) {
        const { sw, sh, f } = this;
        v.copy(p).applyMatrix4(stage.camera.matrixWorldInverse);
        if (v.z > -0.05) return null;
        return { x: sw / 2 + (v.x / -v.z) * f, y: sh / 2 - (v.y / -v.z) * f, dist: -v.z };
      },
    };
  }

  // Fração do lado maior da imagem -> tangente de ângulo, no campo de visão da câmera.
  flowScale() { return 2 * Math.tan((profile.settings.fov * Math.PI) / 360); }

  // Esfera (posição, raio em metros) dentro do que a tela mostra?
  inView(pos, radius) {
    const { width: w, height: h } = this.canvas;
    const half = Math.atan(Math.tan((this.stage.camera.fov * Math.PI) / 360) * Math.hypot(1, w / Math.max(1, h)));
    const dist = tmp.copy(pos).setY(0).length();
    const cos = pos.dot(this.stage.camera.getWorldDirection(tmp)) / Math.max(0.01, pos.length());
    return dist < radius || Math.acos(Math.max(-1, Math.min(1, cos))) < half + Math.atan(radius / dist);
  }

  get nadeHeld() { return this.nades.held; }

  fire() {
    if (!this.running || this.nadeHeld) return;
    const t = performance.now();
    const w = this.weapon;
    if (this.reloadUntil > t || t - this.lastShot < w.fireIntervalMs) return;
    if (this.ammo <= 0) { sfx.empty(); this.reload(); return; }
    this.ammo--;
    this.lastShot = t;
    this.bloom = 1;
    sfx.shot(w.id);
    vibrate(w.id === 'deagle' ? 35 : 15);
    this.vm?.fire(t, { last: this.ammo === 0 });
    const view = this.view();
    const tol = w.aimRadius * Math.min(view.sw, view.sh);
    let best = null;
    for (const e of this.enemies) {
      const a = e.aim(view, tol);
      if (!a || a.gap > 0) continue;
      // entre dois alvos sob a mira, o tiro para no mais próximo
      if (!best || e.dist < best.e.dist) best = { e, crit: a.crit };
    }
    if (best) this.damage(best.e, best.crit, t);
    if (this.ammo === 0) this.reload(w.viewModel ? 260 : 0);
  }

  // Explosão: atinge todos na área, mais fraca perto da borda.
  blast(at) {
    const t = performance.now();
    let kills = 0;
    for (const e of [...this.enemies]) {
      const dmg = blastDamage(GRENADE.solo, blastDistance(at, e.body));
      if (!dmg) continue;
      this.wound(e, dmg, false, e.anchor(new THREE.Vector3()), t);
      if (e.hp <= 0) kills++;
    }
    if (kills > 1) this.banner(`${kills} abatidos com uma granada`);
  }

  damage(e, crit, t) {
    // ponto de impacto: no eixo da mira, à distância do alvo
    const point = new THREE.Vector3(0, 0, -Math.max(0.6, e.dist - 0.25)).applyMatrix4(this.stage.camera.matrixWorld);
    this.wound(e, damageFor(this.weapon, e.dist, crit), crit, point, t);
  }

  wound(e, dmg, crit, point, t) {
    e.hp -= dmg;
    const kill = e.hp <= 0;
    const at = e.anchor(new THREE.Vector3());
    this.numbers.add(dmg, () => this.view().project(at), t, { crit, kill });
    this.hitmarkT = t;
    this.hitmarkKill = kill;
    if (crit) { this.crits++; sfx.crit(); } else sfx.hit();
    e.onHit(point, { crit, damage: dmg });
    if (kill) this.kill(e, crit);
  }

  reload(delay = 0) {
    const t = performance.now();
    if (this.reloadUntil > t || this.ammo === this.weapon.magazine) return;
    this.reloadUntil = t + delay + this.weapon.reloadMs;
    this.vmReloadAt = this.vm ? t + delay : 0;
    if (!this.vm) sfx.reload();
  }

  kill(e, crit) {
    this.enemies = this.enemies.filter((x) => x !== e);
    this.falling.push(e);
    this.score += e.def.pts * this.wave * (crit ? 1.5 : 1);
    this.coins += e.def.coins;
    this.kills++;
    vibrate([20, 30, 20]);
    e.onKill();
  }

  hurt(amount, t) {
    this.hp -= amount;
    this.hurtT = t;
    sfx.hurt();
    vibrate(60);
  }

  update(dt, t) {
    if (this.reloadUntil && t >= this.reloadUntil) { this.ammo = this.weapon.magazine; this.reloadUntil = 0; }
    if (this.vmReloadAt && t >= this.vmReloadAt) { this.vmReloadAt = 0; this.vm.reload(t, this.weapon.reloadMs); }
    if (this.enemies.length || this.queue.length) this.nextWaveAt = t + 2500;
    else if (t >= this.nextWaveAt) this.spawnWave(t);
    while (this.queue.length && this.queue[0].at <= t) {
      const { type, az } = this.queue.shift();
      this.enemies.push(new this.kind.make(this, type, az, this.wave));
    }
    for (const e of this.enemies) e.update(dt, t);
    this.falling = this.falling.filter((e) => { const on = e.fall(dt); if (!on) e.dispose(); return on; });
    this.beams = this.beams.filter((b) => b.update(dt));
    this.bloom = Math.max(0, this.bloom - dt * 4);
    // regeneração lenta se ninguém atacou há 4 s
    if (t - this.hurtT > 4000) this.hp = Math.min(100, this.hp + dt * 3);
    if (this.hp <= 0) this.finish();
  }

  finish() {
    const result = { mode: this.mode, noun: this.kind.noun, wave: this.wave, score: Math.round(this.score), coins: this.coins + this.wave * 5, kills: this.kills, crits: this.crits };
    profile.stats[this.kind.record] = Math.max(profile.stats[this.kind.record] ?? 0, this.wave);
    result.best = profile.stats[this.kind.record];
    this.stop();
    this.onEnd(result);
  }

  loop(t) {
    if (!this.running) return;
    this._raf = requestAnimationFrame((tt) => this.loop(tt));
    if (quality.skip(t)) return;
    quality.tick(t);
    const dt = Math.max(0, Math.min(0.05, (t - this.last) / 1000));
    this.last = t;
    const R = this.ori.matrix();
    const { clientWidth: w, clientHeight: h } = this.canvas;
    aim.update(dt, this.weapon, this.video);
    this.stage.setFov(screenFov(profile.settings.fov, w, h, this.video.videoWidth, this.video.videoHeight, aim.zoom));
    this.stage.setOrientation(R);
    this.update(dt, t);
    if (!this.running) return;
    this.nades.update(dt, t);
    this.range.update(dt, t, this.nades.range());
    if (!this.running) return;
    this.vm?.update(dt, t, R, aim.k);
    this.stage.render(dt);
    this.draw(t, R);
  }

  draw(t, R) {
    const c = this.canvas, g = this.ctx;
    const { sw, sh, dpr } = fitCanvas(c);
    g.clearRect(0, 0, sw, sh);
    const view = this.view();

    for (const e of this.enemies) {
      const p = view.project(toThree(e.dir, e.dist, tmp));
      if (!p || p.x < -50 || p.x > sw + 50 || p.y < -50 || p.y > sh + 50) { this.drawArrow(g, R, e, sw, sh); continue; }
      const a = view.project(e.anchor(tmp));
      if (a) drawBars(g, a, (e.def.boss ? 0.9 : 0.45) / e.dist * view.f, e, dpr);
    }
    drawCrosshair(g, sw, sh, this.weapon, dpr, t - this.lastShot < 60, null, this.bloom, aim.k);
    if (!this.nadeHeld) this.range.draw(g, sw, sh, dpr, this.weapon.aimRadius * Math.min(sw, sh));
    drawHitmark(g, sw, sh, dpr, 1 - (t - (this.hitmarkT ?? -1e9)) / 250, this.hitmarkKill);
    this.nades.draw(g, sw, sh, dpr);
    this.numbers.draw(g, t, dpr);
    drawHurt(g, sw, sh, 1 - (t - this.hurtT) / 400);

    this.ui.setHp(this.hp);
    this.ui.setAmmo(this.ammo, this.weapon.magazine, this.reloadUntil > t ? this.weapon.reloadMs : 0);
    this.ui.setNades(this.nades.left, this.nades.held);
    const left = this.enemies.length + this.queue.length;
    setText(this.ui.info, `Onda ${this.wave} · ${Math.round(this.score)} pts · ${left} ${this.kind.noun}${this.ori.hasSensor ? '' : ' · arraste para olhar'}`);
    this.ui.setPerf(() => `mira: ${{ gyro: 'giroscópio', visual: 'câmera', drag: 'toque' }[this.ori.source]}`);
  }

  drawArrow(g, R, e, sw, sh) {
    const a = offscreenAngle(R, e.dir);
    const r = Math.min(sw, sh) * 0.42;
    g.save();
    g.translate(sw / 2 + Math.cos(a) * r, sh / 2 + Math.sin(a) * r);
    g.rotate(a);
    g.fillStyle = e.threat ? '#ff3d7f' : e.def.color ?? '#b7d36b';
    g.globalAlpha = 0.85;
    const s = Math.min(sw, sh) * 0.035;
    g.beginPath();
    g.moveTo(s, 0); g.lineTo(-s * 0.6, s * 0.7); g.lineTo(-s * 0.6, -s * 0.7);
    g.closePath();
    g.fill();
    g.restore();
  }
}
