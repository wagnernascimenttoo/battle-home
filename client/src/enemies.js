// Comportamento dos inimigos do solo. Todos vivem dentro do chão livre marcado (arena.js):
// ninguém atravessa móvel nem parede. Poucos atacam por vez; o resto cerca e espera.
import * as THREE from 'three';
import { BODY } from './arena.js';
import { DRONES, ZOMBIES, waveHp, segmentDistance } from './waves.js';
import { Bolt, DroneModel, Sight } from './gl/drones.js';
import { STRIKES, ZombieModel } from './gl/zombies.js';
import { Hole } from './gl/floor.js';
import { FLOOR_Y } from './gl/stage.js';
import { sfx } from './fx.js';
import { profile } from './profile.js';

const DEG = 180 / Math.PI;
const tmp = new THREE.Vector3(), acc = new THREE.Vector3(), right = new THREE.Vector3();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rand = (a, b) => a + Math.random() * (b - a);
const wrap = (d) => ((d % 360) + 540) % 360 - 180;
const azOf = (p) => Math.atan2(-p.x, -p.z) * DEG;
// Quem está fora da tela espera mais para atacar: golpe que não dá para ver não é justo.
const BLIND_WAIT = 2600;
function fair(e, t, radius) {
  if (e.game.inView(e.focus(tmp), radius)) { e.waiting = 0; return true; }
  e.waiting ||= t;
  return t - e.waiting > BLIND_WAIT;
}
const place = (az, dist, y, out) => out.set(-Math.sin(az / DEG) * dist, y, -Math.cos(az / DEG) * dist);

// ------------------------------------------------------------------ drones
const LOW = 1.25, HIGH = 2.05;    // altura de voo sobre o piso: acima da mesa, abaixo do teto
const ENTER_MS = 1300;
const BURST = { batedor: 1, atirador: 3, blindado: 2, colosso: 5 };

const wingspan = (def) => Math.min(0.42, def.size * 0.4);

export class Drone {
  static half(type) { return wingspan(DRONES[type]); }

  constructor(game, type, spot, wave) {
    this.type = type;
    this.def = DRONES[type];
    this.game = game;
    this.hp = this.maxHp = waveHp(this.def, wave);
    this.born = performance.now();
    this.pos = place(spot.az, spot.dist, 0, new THREE.Vector3());
    this.vel = new THREE.Vector3();
    this.goal = new THREE.Vector3();
    this.safe = { az: spot.az, dist: spot.dist }; // último ponto bom, para onde voltar
    this.retarget(this.born, spot);
    this.pos.y = this.goal.y + 2.4; // desce de cima, fora do quadro
    this.nextAttack = this.born + ENTER_MS + rand(900, 2600);
    this.nextDodge = this.born + 2500;
    this.chargeStart = 0;
    this.shots = 0;
    this.kick = 0;
    this.smokeAt = 0;
    this.model = new DroneModel(type, this.def);
    this.sight = new Sight(0xff3b2a);
    this.model.attach(game.stage.world);
    game.stage.world.add(this.sight.mesh);
    sfx.rotor(this.def.size);
  }

  get dist() { return this.pos.length(); }
  get az() { return azOf(this.pos); }
  get threat() { return this.chargeStart > 0 || this.shots > 0; }
  get half() { return wingspan(this.def); }

  // Próximo ponto de voo, sempre sobre o chão livre.
  retarget(t, spot = null) {
    const { arena } = this.game, near = Math.max(1.5, this.def.size * 1.3);
    for (let i = 0; i < 8; i++) {
      const az = spot ? spot.az : this.az + rand(-45, 45);
      const max = arena.limit(az, this.half);
      if (max < 0.9) continue;
      // o atirador prefere o fundo; os outros chegam mais perto
      const dist = this.def.keepDist ? max * rand(0.85, 1) : rand(Math.min(near, max), max);
      place(az, dist, FLOOR_Y + rand(LOW, HIGH), this.goal);
      break;
    }
    this.goalUntil = t + rand(1200, 2800) / this.def.speed ** 0.5;
  }

  // Impulso lateral: foge da mira ou sente o tiro.
  dodge(t, power) {
    right.set(-this.pos.z, 0, this.pos.x).normalize().multiplyScalar(Math.random() < 0.5 ? -1 : 1);
    this.vel.addScaledVector(right, power).setY(this.vel.y + rand(-0.4, 0.5) * power);
    this.nextDodge = t + rand(1800, 3200);
    this.goalUntil = 0;
  }

  // Mola amortecida com aceleração limitada: tem peso, passa um pouco do ponto e volta.
  fly(dt, t) {
    const entering = t - this.born < ENTER_MS, quick = 1.6 + this.def.speed * 2.4;
    if (t >= this.goalUntil && !this.threat && !entering) this.retarget(t);
    const k = entering ? 9 : quick * 1.5, damp = 2 * Math.sqrt(k) * 0.72;
    acc.copy(this.goal).sub(this.pos).multiplyScalar(k).addScaledVector(this.vel, -damp);
    acc.clampLength(0, entering ? 14 : 3 + this.def.speed * 5);
    // mantém espaço dos outros: dois drones nunca ocupam o mesmo lugar
    for (const o of this.game.enemies) {
      const room = this.def.size * 0.6 + o.def.size * 0.6;
      if (o === this || tmp.copy(this.pos).sub(o.pos).lengthSq() > room * room) continue;
      acc.addScaledVector(tmp.normalize(), 7 * (1 - this.pos.distanceTo(o.pos) / room));
    }
    this.vel.addScaledVector(acc, dt);
    this.pos.addScaledVector(this.vel, dt);
    // o caminho entre dois pontos bons pode cortar por cima de um móvel: contorna pela borda
    const az = this.az, max = this.game.arena.limit(az, this.half), flat = Math.hypot(this.pos.x, this.pos.z);
    if (max >= 0.9) {
      this.safe = { az, dist: Math.min(flat, max) };
      if (flat > max) this.pos.setX(this.pos.x * max / flat).setZ(this.pos.z * max / flat);
    } else {
      place(this.safe.az, this.safe.dist, this.pos.y, this.pos);
      this.vel.multiplyScalar(0.3);
      this.goalUntil = 0;
    }
  }

  update(dt, t) {
    const d = this.def, { game } = this;
    this.fly(dt, t);
    const aimed = !d.boss && d.speed > 0.5 && t >= this.nextDodge && game.aimedAt(this.pos, d.size * 0.35);
    this.watched = aimed ? (this.watched ?? 0) + dt : 0;
    if (this.watched > 0.45 && !this.threat) { this.watched = 0; this.dodge(t, 1.6 + d.speed); }

    let charge = 0;
    if (!this.threat && t >= this.nextAttack && fair(this, t, 0.2) && game.claim(this)) { this.chargeStart = t; this.goal.copy(this.pos); sfx.lock(); }
    if (this.chargeStart) {
      charge = Math.min(1, (t - this.chargeStart) / d.chargeMs);
      if (charge >= 1) { this.chargeStart = 0; this.shots = BURST[this.type]; this.nextShot = t; }
    }
    if (this.shots && t >= this.nextShot) this.shoot(t);
    this.charge = charge;
    this.kick = Math.max(0, this.kick - dt * 7);
    const health = this.hp / this.maxHp;
    this.model.update(dt, t, { pos: this.pos, acc, charge, health, kick: this.kick, visible: game.inView(this.pos, d.size) });
    this.sight.set(this.model.eyeWorld(tmp), charge, t);
    if (health < 0.5 && t >= this.smokeAt) {
      this.smokeAt = t + 90;
      game.stage.particles.spawn(this.pos, { vel: [0, 0.5, 0], spread: 0.15, size: 0.15 * d.size, grow: 0.5 * d.size, life: 0.9, color: 0x2c2c2e, alpha: 0.7, map: 'puff' });
      if (Math.random() < 0.3) game.stage.particles.spawn(this.pos, { spread: 1.2, size: 0.05, life: 0.3, color: 0xffd27a, additive: true, gravity: 4 });
    }
  }

  shoot(t) {
    const { game, def: d } = this;
    this.shots--;
    this.nextShot = t + 130;
    this.kick = 1;
    this.vel.addScaledVector(tmp.copy(this.pos).normalize(), 0.5);
    const from = this.model.eyeWorld(new THREE.Vector3()), dmg = d.attack / BURST[this.type];
    const bolt = new Bolt(from, d.color, () => game.hurt(dmg, performance.now(), from));
    game.bolts.push(bolt);
    game.stage.world.add(bolt.mesh);
    game.stage.particles.spawn(from, { size: 0.16 * d.size, grow: 0.12, life: 0.09, color: d.color, additive: true });
    sfx.zap(d.size);
    if (!this.shots) { this.nextAttack = t + rand(2000, 4000); game.release(this); }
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

  focus(out) { return out.copy(this.pos); }
  anchor(out) { return out.copy(this.pos).setY(this.pos.y + this.def.size * 0.25); }

  onHit(point, { crit, damage }) {
    const t = performance.now();
    this.model.hit();
    this.game.stage.particles.burst(point, 7, { spread: 1.8, size: 0.06, life: 0.35, color: 0xffd890, additive: true, gravity: 5 });
    if (this.def.boss) return;
    this.vel.addScaledVector(tmp.copy(this.pos).normalize(), Math.min(1.6, damage / 40));
    // tiro forte ou no olho quebra a mira dele
    if (this.chargeStart && (crit || damage >= 40)) { this.chargeStart = 0; this.nextAttack = t + 1200; this.game.release(this); }
    if (t >= this.nextDodge) this.dodge(t, 1.2 + this.def.speed);
  }

  onKill() {
    const s = this.def.size, p = this.game.stage.particles;
    this.game.release(this);
    this.sight.dispose();
    this.dead = true;
    p.spawn(this.pos, { size: 0.5 * s, grow: 1.4 * s, life: 0.28, color: 0xffe2a8, additive: true, alpha: profile.settings.reduceFlashes ? 0.3 : 1 });
    p.burst(this.pos, 8, { spread: 1.1 * s, size: 0.35 * s, grow: 0.7 * s, life: 0.55, color: 0xff7a22, additive: true, alpha: 0.8 });
    p.burst(this.pos, 7, { vel: [0, 0.6, 0], spread: 0.7 * s, size: 0.4 * s, grow: 1.2 * s, life: 1.4, color: 0x242426, alpha: 0.8, map: 'puff' });
    sfx.boom();
  }

  fall(dt) {
    return this.model.fall(dt, this.vel, (speed) => {
      if (speed < 0.8) return;
      sfx.crash(Math.min(1, speed / 5));
      this.game.stage.particles.burst(this.model.root.position, 8, { vel: [0, 1.2, 0], spread: 1.8, size: 0.05, life: 0.5, color: 0xffc46b, additive: true, gravity: 7 });
    });
  }

  dispose() { this.model.dispose(); if (!this.dead) this.sight.dispose(); }
}

// ------------------------------------------------------------------ zumbis
const RISE_MS = 2100;
const RING = 2.1;        // onde o zumbi para e cerca enquanto não é a vez dele
const STRIKE_FROM = 1.45; // daqui ele arma o bote
const REACH = 0.86;      // distância do rosto dele no golpe: o braço tem cerca de 0,5 m
// Na horizontal a tela mostra pouca altura: de tão perto só se veria a barriga.
const WIDE = 0.35;

export class Zombie {
  static half(type) { return BODY * ZOMBIES[type].scale; }

  constructor(game, type, spot, wave) {
    this.def = ZOMBIES[type];
    this.game = game;
    this.hp = this.maxHp = waveHp(this.def, wave);
    this.az = spot.az;
    this.dist = spot.dist;
    const now = performance.now();
    this.phase = Math.random() * 6;
    this.side = Math.random() < 0.5 ? -1 : 1;
    this.v = 0;
    this.yaw = 0;
    this.nextTurn = 0;
    this.groanAt = now + rand(2500, 7000);
    this.head = new THREE.Vector3();
    this.a = new THREE.Vector3();
    this.b = new THREE.Vector3();
    this.model = new ZombieModel(this.def);
    this.model.attach(game.stage.world);
    // sai do chão: braços primeiro
    this.state = 'rise';
    this.riseMs = RISE_MS * (this.def.boss ? 1.4 : this.def.run ? 0.65 : 1);
    this.since = now;
    this.dirtAt = 0;
    this.sink = 1.8 * this.def.scale;
    this.model.walk(0.45);
    Object.assign(this.model.want, { arms: 2.2, lean: 0.1, tilt: 1 });
    this.model.pose.arms = 2.2;
    this.model.place(this.az, this.dist, { sink: this.sink });
    this.hole = new Hole(1.5 * this.def.scale);
    this.hole.mesh.position.copy(this.model.root.position).setY(FLOOR_Y + 0.004);
    game.stage.world.add(this.hole.mesh);
    game.holes.push(this.hole);
    sfx.dig();
    this.voice('rise', 0.6);
  }

  get threat() { return this.state === 'windup' || this.state === 'strike' || this.dist < 1.7; }
  // Cada zumbi tem a própria voz: o chefe é mais grave, e o som vem do lado em que ele está.
  voice(kind, vol = 1) {
    this.pitch ??= this.def.boss ? 0.68 : rand(0.88, 1.12);
    sfx.zombie(kind, { pitch: this.pitch, vol, pan: this.game.pan(this.model.root.position) });
  }

  get back() { return this.game.wide ? WIDE : 0; }
  get pace() { return this.def.speed * this.game.pace; }

  update(dt, t) {
    this[this.state](dt, t);
    if (t >= this.groanAt) { this.groanAt = t + rand(4000, 10000); this.voice('idle', 0.7 / Math.max(1, this.dist / 2)); }
    this.model.place(this.az, this.dist, { sink: this.sink, yaw: this.yaw });
    this.model.update(dt, { visible: this.game.inView(this.model.root.position, 1.6 * this.def.scale), far: this.dist > 4 });
  }

  rise(dt, t) {
    const k = clamp((t - this.since) / this.riseMs, 0, 1);
    // três arrancos, com esforço entre eles, em vez de um elevador
    const e = (Math.floor(k * 3) + (1 - (1 - (k * 3) % 1) ** 3)) / 3;
    this.sink = Math.max(0, 1.8 * this.def.scale * (1 - (k >= 1 ? 1 : e)));
    if (t >= this.dirtAt && k < 0.85) {
      this.dirtAt = t + 130;
      const at = tmp.copy(this.model.root.position).setY(FLOOR_Y + 0.05);
      this.game.stage.particles.burst(at, 3, { vel: [0, 1.5, 0], spread: 0.9, size: 0.06, life: 0.7, color: 0x3a2b1e, gravity: 7 });
      this.game.stage.particles.spawn(at, { vel: [0, 0.35, 0], spread: 0.25, size: 0.3, grow: 0.6, life: 0.9, color: 0x6b5a48, alpha: 0.4, map: 'puff' });
    }
    if (k >= 1) { this.sink = 0; this.hole.done = true; this.roam(); }
  }

  roam() {
    this.state = 'walk';
    this.model.walk(Math.max(0.2, this.v));
  }

  // Desloca de lado sem sair do chão livre nem entrar no vizinho. Devolve false se travou.
  sidestep(meters) {
    const az = this.az + (meters / Math.max(0.8, this.dist)) * DEG;
    if (!this.game.arena.fits(az, this.dist)) return false;
    for (const o of this.game.enemies) {
      if (o === this) continue;
      const gap = wrap(o.az - az), wide = (Math.abs(gap) / DEG) * this.dist;
      if (wide < 0.6 && Math.abs(o.dist - this.dist) < 0.6 && Math.sign(gap) === Math.sign(meters)) return false;
    }
    this.az = az;
    return true;
  }

  walk(dt, t) {
    const { game, def: d } = this;
    const mine = game.turns.has(this) || (t >= this.nextTurn && this.dist < (RING + this.back) * d.scale + 0.5 && fair(this, t, 0.3) && game.claim(this));
    const stop = ((mine ? STRIKE_FROM : RING) + this.back) * d.scale;
    const ahead = this.dist - stop;
    // passo manco: acelera e freia a cada passada; a animação acompanha a velocidade
    this.phase += dt * (3 + this.pace * 2.5);
    const limp = 1 + 0.3 * Math.sin(this.phase);
    const wantV = clamp(ahead * 2.5, 0, 1) * this.pace * limp;
    this.v += (wantV - this.v) * (1 - Math.exp(-dt / 0.18));
    this.dist -= this.v * dt;
    // de lado: devagar ao avançar, de verdade ao cercar
    const prowl = ahead < 0.35 && !mine ? 1 : 0.25;
    const sideV = this.side * prowl * Math.min(0.42, this.pace * 0.6);
    const moved = this.sidestep(sideV * dt);
    if (!moved || Math.random() < dt * 0.12) this.side *= -1;
    // corpo vira para onde anda, cabeça e braços continuam no jogador
    const heading = moved ? Math.atan2(sideV, Math.max(this.v, 0.18)) : 0;
    this.yaw += (heading * 0.7 - this.yaw) * (1 - Math.exp(-dt / 0.3));
    const speed = Math.hypot(this.v, moved ? sideV : 0);
    if (speed > 0.08) this.model.walk(speed); else this.model.play('Parado');
    const close = clamp((3 - this.dist) / 1.2, 0, 1);
    Object.assign(this.model.want, { arms: mine ? 1.25 : 0.25 + 0.55 * close, lean: 0.14 + (d.run ? 0.18 : 0.06 * close), tilt: 1 });
    if (mine && this.dist <= (STRIKE_FROM + this.back) * d.scale + 0.06) this.attack(t);
  }

  attack(t) {
    const names = Object.keys(STRIKES), name = this.def.boss ? 'Ataque' : names[Math.floor(Math.random() * names.length)];
    const clip = this.model.clips.find((c) => c.name === name)?.duration ?? 1;
    // o bote é lento até o golpe (dá tempo de reagir) e rápido depois
    this.windMs = this.def.boss ? 900 : this.def.run ? 480 : 640;
    this.model.play(name, { once: true, speed: (clip * STRIKES[name] * 1000) / this.windMs, fade: 0.12 });
    this.restMs = clip * (1 - STRIKES[name]) * 1000;
    this.state = 'windup';
    this.since = t;
    this.from = this.dist;
    Object.assign(this.model.want, { arms: 0.15, lean: -0.12, tilt: 0.4 });
    this.voice('attack');
  }

  windup(dt, t) {
    const k = clamp((t - this.since) / this.windMs, 0, 1);
    // recua um palmo e se joga
    const to = Math.min((REACH + this.back) * this.def.scale, this.from - 0.15);
    this.dist = this.from + (k < 0.4 ? Math.sin((k / 0.4) * Math.PI) * 0.05 : (to - this.from) * ((k - 0.4) / 0.6) ** 2);
    this.yaw *= 1 - Math.min(1, dt * 8);
    if (k > 0.45) this.model.want.lean = 0.34;
    if (k < 1) return;
    this.state = 'strike';
    this.since = t;
    this.model.speed = 1;
    this.game.hurt(this.def.attack, t, this.model.bone('head', this.head), { claw: this.side, heavy: this.def.boss });
  }

  strike(dt, t) {
    if (t - this.since < this.restMs * 0.8) return;
    this.state = 'recover';
    this.since = t;
    this.game.release(this);
    this.nextTurn = t + rand(900, 2200);
    this.model.walk(-0.5);
    Object.assign(this.model.want, { arms: 0.4, lean: 0.12, tilt: 1 });
  }

  // Volta cambaleando para o cerco e cede a vez.
  recover(dt, t) {
    this.dist = Math.min(this.dist + 0.5 * dt, Math.max(this.dist, this.game.arena.limit(this.az)));
    if (t - this.since > 1100) { this.v = 0; this.roam(); }
  }

  stagger(dt, t) {
    this.shove *= Math.exp(-dt / 0.12);
    this.dist = Math.min(this.dist + this.shove * dt, Math.max(this.dist, this.game.arena.limit(this.az)));
    if (t >= this.until) { this.v = 0; this.roam(); }
  }

  aim(view, tol) {
    const s = this.def.scale, m = this.model;
    const cx = view.sw / 2, cy = view.sh / 2;
    m.bone('head', this.head).y += 0.09 * s;
    if (this.head.y < FLOOR_Y) return null; // ainda enterrado
    const h = view.project(this.head);
    // cabeça exige mira de verdade: sem a tolerância da arma
    if (h && Math.hypot(h.x - cx, h.y - cy) <= (0.15 * s / h.dist) * view.f) return { gap: -1e6, crit: true };
    let gap = Infinity;
    for (const [from, to, r] of [['neck', 'hips', 0.24], ['hips', 'footL', 0.12], ['hips', 'footR', 0.12]]) {
      m.bone(from, this.a);
      m.bone(to, this.b);
      if (this.a.y < FLOOR_Y) continue;
      this.b.y = Math.max(this.b.y, FLOOR_Y); // só vale a parte que já saiu do chão
      const a = view.project(this.a), b = view.project(this.b);
      if (!a || !b) continue;
      gap = Math.min(gap, segmentDistance(cx, cy, a, b) - (r * s / ((a.dist + b.dist) / 2)) * view.f);
    }
    return Number.isFinite(gap) ? { gap: gap - tol, crit: false } : null;
  }

  get body() { return { point: tmp.copy(this.model.root.position).setY(FLOOR_Y).clone(), height: Math.max(0.2, 1.65 * this.def.scale - this.sink), width: 0.2 * this.def.scale, enemy: true, ref: this }; }

  focus(out) { return out.copy(this.model.root.position).setY(FLOOR_Y + 1.1 * this.def.scale); }
  anchor(out) { this.model.bone('head', out); return out.setY(Math.max(FLOOR_Y, out.y) + 0.25 * this.def.scale); }

  onHit(point, { crit, damage }) {
    this.model.hit();
    this.game.stage.particles.burst(point, crit ? 12 : 7, { spread: 1.1, size: 0.07, grow: 0.06, life: 0.45, color: 0x5a0a0a, alpha: 0.9, gravity: 5 });
    // tiro forte interrompe até o bote e empurra; o chefe não cambaleia
    if (this.def.boss || this.state === 'rise' || (damage < 40 && !crit)) return;
    this.game.release(this);
    this.state = 'stagger';
    this.shove = Math.min(3, damage / 22);
    this.nextTurn = performance.now() + 900;
    this.until = performance.now() + this.model.play('Dano', { once: true, speed: 1.3, fade: 0.05 });
    Object.assign(this.model.want, { arms: 0, lean: -0.1, tilt: 1 });
  }

  onKill() {
    this.game.release(this);
    this.hole.done = true;
    this.deadAt = performance.now();
    // morto a meio caminho do buraco: afunda de volta em vez de cair em pé dentro dele
    this.buried = this.sink > 0.5;
    if (!this.buried) { this.sink = 0; this.model.place(this.az, this.dist, { yaw: this.yaw }); this.model.play('Queda', { once: true, speed: 1.35, fade: 0.08 }); sfx.thud(); }
    this.voice('death');
  }

  fall(dt) {
    if (this.buried) {
      this.sink += dt * 1.6;
      this.model.place(this.az, this.dist, { sink: this.sink });
      this.model.update(dt);
      return this.sink < 1.9 * this.def.scale;
    }
    return this.model.fall(dt, performance.now() - this.deadAt);
  }

  dispose() { this.model.dispose(); this.hole.done = true; }
}
