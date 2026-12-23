// Modos solo: ondas de drones ou de zumbis ao redor do jogador (360°), chefe a cada 5 ondas.
import * as THREE from 'three';
import { WEAPONS, GRENADE, blastDamage, fireGap } from '@shared/rules.js';
import { Orientation, offscreenAngle, screenFov } from './orientation.js';
import { FrameSensor } from './frames.js';
import { aim } from './aim.js';
import { steer } from './steer.js';
import { LEVELS, quality, fitCanvas, setText } from './quality.js';
import { DamageNumbers } from './damage.js';
import { Grenades } from './grenades.js';
import { Rangefinder } from './rangefinder.js';
import { blastDistance } from './throw.js';
import { DRONES, ZOMBIES, droneWave, zombieWave, isBossWave, damageFor } from './waves.js';
import { Arena } from './arena.js';
import { FloorScan, phoneHeight } from './floorscan.js';
import { Drone, Zombie } from './enemies.js';
import { warmDrones } from './gl/drones.js';
import { warmZombies } from './gl/zombies.js';
import { ArenaMesh } from './gl/floor.js';
import { drawBars, drawClaws, drawCrosshair, drawHitmark, drawHurt, drawHurtFrom } from './hud.js';
import { sfx, vibrate } from './fx.js';
import { profile } from './profile.js';

const HURT_MS = 900;
const tmp = new THREE.Vector3();
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

const KINDS = {
  drones: { make: Drone, defs: DRONES, wave: droneWave, warm: () => warmDrones(DRONES), noun: 'drones', record: 'soloBestWave', intro: 'Prepare-se: eles descem sobre a área marcada', staggerMs: 700 },
  zombies: { make: Zombie, defs: ZOMBIES, wave: zombieWave, warm: warmZombies, noun: 'zumbis', record: 'zombieBestWave', intro: 'Mire na cabeça. Eles saem do chão e cercam você', staggerMs: 1100 },
};

const warmed = new Set();
// Ficam entre uma partida e outra: a direção (bússola ou giroscópio) continua a mesma, então
// o chão marcado ainda vale enquanto o jogador não mudar de lugar.
let ori = null, lastArena = null;

// three (y cima, -z norte) -> mundo do giroscópio (y norte, z cima)
const toGyro = (v) => [v.x, -v.z, v.y];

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
    this.ori = ori ??= new Orientation(canvas);
    this.arena = lastArena ?? Arena.open();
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
    this.bolts = [];
    this.holes = [];
    this.turns = new Set(); // quem está atacando agora
    this.range = new Rangefinder();
    this.nades = new Grenades({ stage, vm: this.vm, spec: this.nadeSpec = { ...GRENADE.solo }, targets: () => this.enemies.map((e) => e.body), onBoom: (at) => this.blast(at) });
    this.reset();
  }

  reset() {
    for (const e of [...this.enemies, ...this.falling]) e.dispose();
    for (const x of [...this.bolts, ...this.holes]) x.dispose();
    this.turns.clear();
    this.enemies = [];
    this.falling = [];
    this.bolts = [];
    this.holes = [];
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
    this.hurtT = this.redT = -1e9;
  }

  // Chamar antes de start(), com a tela de carregamento à frente.
  async prepare() {
    this.vm?.setVisible(true);
    await this.nades.load();
    const nade = this.nades.warm();
    await this.stage.warm([...(warmed.has(this.mode) ? [] : [...this.kind.warm(), new ArenaMesh().root]), ...nade.world], [...(this.vm?.parts.casing ? [this.vm.parts.casing.clone()] : []), ...nade.view]);
    warmed.add(this.mode);
    this.vm?.setVisible(false);
  }

  // Primeiro o jogador mostra o chão; as ondas só começam depois.
  start() {
    this.reset();
    this.ori.start();
    this.sensor.start();
    this.running = true;
    this.last = performance.now();
    this.scan = new FloorScan({ stage: this.stage, ori: this.ori, arena: lastArena, onDone: (arena) => this.begin(arena) });
    this._raf = requestAnimationFrame((t) => this.loop(t));
  }

  begin(arena) {
    this.scan = null;
    this.arena = arena;
    if (!arena.guessed) lastArena = arena;
    this.stage.setFloor(phoneHeight(), true);
    // cômodo pequeno: passos mais curtos e explosão que não pega a sala inteira
    const room = arena.typical;
    this.pace = Math.max(0.6, Math.min(1, 0.45 + room / 7));
    this.nadeSpec.radius = Math.max(1.6, Math.min(GRENADE.solo.radius, room * 0.8));
    this.nadeSpec.min = Math.min(GRENADE.solo.min, room * 0.5);
    this.nadeSpec.max = Math.min(GRENADE.solo.max, Math.max(...arena.reach));
    this.vm?.start();
    this.vm?.setVisible(true);
    this.nextWaveAt = performance.now() + 1500;
    this.banner(this.kind.intro);
  }

  stop() {
    this.running = false;
    this.scan?.dispose();
    this.scan = null;
    cancelAnimationFrame(this._raf);
    this.ori.stop();
    this.sensor.stop();
    this.vm?.stop();
    this.vm?.setVisible(false);
    aim.clear(this.video);
    steer.reset();
    this.reset();
    this.nades.dispose();
    this.stage.setFloor();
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
    this.queue = this.kind.wave(this.wave);
    this.nextSpawn = t;
    sfx.wave();
    this.banner(boss ? `ONDA ${this.wave}: CHEFE ${this.kind.defs.colosso.name.toUpperCase()}` : `ONDA ${this.wave}`);
  }

  // Entra um por vez, na borda do chão livre, e só enquanto couber gente.
  spawnNext(t) {
    // aparelho no limite: menos corpos na tela ao mesmo tempo
    const heavy = quality.level >= LEVELS.length - 1 ? 3 : quality.level >= LEVELS.length - 2 ? 4 : 6;
    if (!this.queue.length || t < this.nextSpawn || this.enemies.length >= Math.min(heavy, this.arena.capacity(this.wave))) return;
    const taken = [...this.enemies, ...this.falling].map((e) => e.az);
    const first = !this.enemies.length;
    const type = this.queue.shift();
    const spot = this.arena.spawn({ taken, half: this.kind.make.half(type), near: first ? this.ori.heading() : null });
    this.enemies.push(new this.kind.make(this, type, spot, this.wave));
    this.nextSpawn = t + this.kind.staggerMs * (0.7 + Math.random() * 0.6);
  }

  // Vez de atacar: sem isso todos batem juntos, e nenhum golpe se lê.
  claim(e) {
    if (this.turns.has(e)) return true;
    if (this.turns.size >= this.arena.attackers(this.wave)) return false;
    this.turns.add(e);
    return true;
  }

  release(e) { this.turns.delete(e); }

  get wide() { return this.canvas.width > this.canvas.height; }

  // Lado de onde vem o som: -1 esquerda, 1 direita.
  pan(pos) {
    const p = tmp.copy(pos).applyMatrix4(this.stage.camera.matrixWorldInverse);
    return (p.x / (Math.hypot(p.x, p.z) || 1)) * 0.8;
  }

  // A mira está sobre este ponto? (raio em metros)
  aimedAt(pos, radius) {
    const p = this.view().project(pos);
    return !!p && Math.hypot(p.x - this._view.cx, p.y - this._view.cy) < (radius / p.dist) * this._view.f;
  }

  // Projeção usada pela mira e pelos números: mundo three -> pixels do canvas.
  view() {
    const { width: sw, height: sh } = this.canvas;
    this._view.sw = sw;
    this._view.sh = sh;
    const at = steer.point(sw, sh);
    this._view.cx = at.x;
    this._view.cy = at.y;
    this._view.f = (sh / 2) / Math.tan((this.stage.camera.fov * Math.PI) / 360);
    return this._view;
  }

  makeView() {
    const { stage } = this;
    const v = new THREE.Vector3();
    return {
      sw: 0, sh: 0, cx: 0, cy: 0, f: 1,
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

  // held: tiro repetido por manter o botão apertado
  fire(held = false) {
    if (!this.running || this.scan || this.nadeHeld) return;
    const t = performance.now();
    const w = this.weapon;
    if (this.reloadUntil > t || t - this.lastShot < fireGap(w, held)) return;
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
      const dmg = blastDamage(this.nadeSpec, blastDistance(at, e.body));
      if (!dmg) continue;
      this.wound(e, dmg, false, e.anchor(new THREE.Vector3()), t);
      if (e.hp <= 0) kills++;
    }
    if (kills > 1) this.banner(`${kills} abatidos com uma granada`);
  }

  damage(e, crit, t) {
    // ponto de impacto: no eixo da mira, à distância do alvo
    const point = steer.ray(this.stage.camera, new THREE.Vector3()).multiplyScalar(Math.max(0.6, e.dist - 0.25));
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
    if (this.scan || this.reloadUntil > t || this.ammo === this.weapon.magazine) return;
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

  // from: de onde veio, no mundo; melee: { claw, heavy } num golpe corpo a corpo
  hurt(amount, t, from, melee = null) {
    if (!this.running) return;
    this.hp -= amount;
    this.hurtT = t;
    // rajada não pisca: um clarão vermelho por vez, no máximo 2 por segundo (epilepsia)
    if (t - this.redT > 500) this.redT = t;
    this.hurtFrom = from.clone();
    this.claws = melee && { side: melee.claw, heavy: melee.heavy, tilt: Math.random() * 0.4 - 0.2 };
    if (melee) sfx.claw(); else sfx.burn();
    sfx.pain();
    vibrate(melee ? [90, 30, 50] : 60);
    this.jolt(melee ? (melee.heavy ? 16 : 10) : 4);
  }

  // Tranco: câmera e mundo 3D andam juntos, os botões não saem do lugar.
  jolt(px) {
    if (reduceMotion.matches || profile.settings.reduceFlashes) return;
    const a = Math.random() * 6.3, x = Math.cos(a) * px, y = Math.sin(a) * px;
    const at = (k) => ({ transform: `translate(${(x * k).toFixed(1)}px, ${(y * k).toFixed(1)}px) scale(${1 + px * 0.005 * Math.abs(k)})` });
    for (const el of [this.video, this.stage.canvas]) el.animate([at(0), at(1), at(-0.6), at(0.3), at(0)], { duration: 260, easing: 'ease-out', composite: 'add' });
  }

  update(dt, t) {
    if (this.reloadUntil && t >= this.reloadUntil) { this.ammo = this.weapon.magazine; this.reloadUntil = 0; }
    if (this.vmReloadAt && t >= this.vmReloadAt) { this.vmReloadAt = 0; this.vm.reload(t, this.weapon.reloadMs); }
    if (this.enemies.length || this.queue.length) this.nextWaveAt = t + 2500;
    else if (t >= this.nextWaveAt) this.spawnWave(t);
    this.spawnNext(t);
    for (const e of this.enemies) e.update(dt, t);
    this.falling = this.falling.filter((e) => { const on = e.fall(dt); if (!on) e.dispose(); return on; });
    this.bolts = this.bolts.filter((b) => b.update(dt));
    this.holes = this.holes.filter((h) => h.update(dt));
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
    quality.tick(t);
    const dt = Math.max(0, Math.min(0.05, (t - this.last) / 1000));
    this.last = t;
    const R = this.ori.matrix();
    const { clientWidth: w, clientHeight: h } = this.canvas;
    aim.update(dt, this.weapon, this.video);
    steer.update(dt, t);
    this.stage.setFov(screenFov(profile.settings.fov, w, h, this.video.videoWidth, this.video.videoHeight, aim.zoom));
    this.stage.setOrientation(R);
    if (this.scan) { this.scan.update(); this.stage.render(dt); this.drawScan(); return; }
    this.update(dt, t);
    if (!this.running) return;
    this.nades.update(dt, t);
    this.range.update(dt, t, this.nades.range());
    if (!this.running) return;
    this.vm?.update(dt, t, R, aim.k, steer.turn(this.stage.viewCamera));
    this.stage.render(dt);
    this.draw(t, R);
  }

  drawScan() {
    const { sw, sh, dpr } = fitCanvas(this.canvas), g = this.ctx;
    g.clearRect(0, 0, sw, sh);
    drawCrosshair(g, sw, sh, { aimRadius: 0.03 }, dpr, false);
  }

  draw(t, R) {
    const c = this.canvas, g = this.ctx;
    const { sw, sh, dpr } = fitCanvas(c);
    g.clearRect(0, 0, sw, sh);
    const view = this.view(), at = steer.point(sw, sh);

    for (const e of this.enemies) {
      const p = view.project(e.focus(tmp));
      if (!p || p.x < -50 || p.x > sw + 50 || p.y < -50 || p.y > sh + 50) { this.drawArrow(g, R, e, sw, sh); continue; }
      const a = view.project(e.anchor(tmp));
      if (a) drawBars(g, a, (e.def.boss ? 0.9 : 0.45) / e.dist * view.f, e, dpr);
    }
    drawCrosshair(g, sw, sh, this.weapon, dpr, t - this.lastShot < 60, null, this.bloom, aim.k, at);
    if (!this.nadeHeld) this.range.draw(g, at, dpr, this.weapon.aimRadius * Math.min(sw, sh));
    drawHitmark(g, at, dpr, 1 - (t - (this.hitmarkT ?? -1e9)) / 250, this.hitmarkKill);
    this.nades.draw(g, sw, sh, dpr);
    this.numbers.draw(g, t, dpr);
    const hurt = 1 - (t - this.hurtT) / HURT_MS;
    drawHurt(g, sw, sh, 1 - (t - this.redT) / 400);
    if (hurt > 0) {
      const p = view.project(this.hurtFrom);
      if (!p || p.x < 0 || p.x > sw) drawHurtFrom(g, sw, sh, dpr, hurt, offscreenAngle(R, toGyro(this.hurtFrom)));
      if (this.claws) drawClaws(g, sw, sh, hurt, this.claws);
    }

    this.ui.setHp(this.hp);
    this.ui.setAmmo(this.ammo, this.weapon.magazine, this.reloadUntil > t ? this.weapon.reloadMs : 0);
    this.ui.setNades(this.nades.left, this.nades.held);
    const left = this.enemies.length + this.queue.length;
    setText(this.ui.info, `Onda ${this.wave} · ${Math.round(this.score)} pts · ${left} ${this.kind.noun}${this.ori.hasSensor ? '' : ' · arraste para olhar'}`);
    this.ui.setPerf(() => `mira: ${{ gyro: 'giroscópio', visual: 'câmera', drag: 'toque' }[this.ori.source]}`);
  }

  drawArrow(g, R, e, sw, sh) {
    const a = offscreenAngle(R, toGyro(e.focus(tmp)));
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
