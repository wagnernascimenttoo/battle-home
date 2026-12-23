// Granadas do jogador, iguais no solo e na partida: segurar mostra a linha e a área,
// soltar arremessa, toque rápido arremessa na hora. Quem usa decide alvos e dano.
import * as THREE from 'three';
import { GRENADE } from '@shared/rules.js';
import { blastDistance, floorTarget, launch, nearestToAim, pointAt } from './throw.js';
import { BlastArea, Shockwave, ThrowLine, buildGrenade, explosion } from './gl/grenade.js';
import { grenadeHand } from './gl/hands.js';
import { FLOOR_Y } from './gl/stage.js';
import { profile } from './profile.js';
import { steer } from './steer.js';
import { sfx, vibrate } from './fx.js';

const HOLD_MS = 170;        // abaixo disso é toque rápido: nem mostra a linha
const DRAG_DEG = 0.14;      // graus por pixel ao arrastar o dedo com a granada na mão
const FLY_SCALE = 1.7;      // no ar ela é aumentada, senão some a poucos metros
const HAND = new THREE.Vector3(-0.10, -0.12, -0.35);
const SWING_MS = 280;
const IDLE = '#19e3b1', DANGER = '#ff4d3d';
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };

export class Grenades {
  // targets(): [{ point, height, width, air, enemy, ref }], posições no mundo
  // onThrow(shot), onBoom(at, shot): shot.id identifica o arremesso
  constructor({ stage, vm = null, spec, targets, onThrow = () => {}, onBoom }) {
    Object.assign(this, { stage, vm, spec, targets, onThrow, onBoom });
    this.dir = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.at = new THREE.Vector3();
    this.goal = new THREE.Vector3();
    this.seq = 0;
    this.line = new ThrowLine();
    this.area = new BlastArea();
    this.shock = new Shockwave();
    this.hand = new THREE.Group();
    this.held3d = buildGrenade();
    this.held3d.scale.setScalar(0.88);
    this.held3d.position.z = -0.008;
    this.hand.add(this.held3d);
    this.hand.visible = false;
    this.pool = [0, 1].map(() => {
      const g = buildGrenade({ armed: true });
      g.scale.setScalar(FLY_SCALE);
      g.visible = false;
      return g;
    });
    this.reset();
    stage.world.add(this.line.mesh, this.area.mesh, this.shock.mesh, ...this.pool);
    stage.view.add(this.hand);
  }

  async load() {
    if (this.glove) return;
    this.glove = await grenadeHand();
    this.glove.position.set(0, 0.06, -0.02); // palma e dedos em volta do corpo da granada
    this.hand.add(this.glove);
  }

  // Cópias para a GPU preparar antes do jogo: { world, view }
  warm() {
    const copy = (o) => { const c = o.clone(); c.visible = true; return c; };
    return { world: [copy(this.line.mesh), copy(this.area.mesh), copy(this.shock.mesh), copy(this.pool[0])], view: [copy(this.hand)] };
  }

  reset() {
    this.left = GRENADE.count;
    this.shots = [];
    this.holdAt = 0;
    this.nextAt = 0;
    this.swingAt = -1e9;
    this.yaw = this.pitch = 0;
    this.raise = 0;
    this.inside = 0;
    this.aimed = null;
    this.shock.life = 0;
    for (const o of [this.line.mesh, this.area.mesh, this.shock.mesh, this.hand, ...this.pool]) o.visible = false;
    this.vm?.lower(0);
  }

  dispose() {
    this.reset();
    for (const o of [this.line.mesh, this.area.mesh, this.shock.mesh, this.hand, ...this.pool]) o.removeFromParent();
    for (const { mesh } of [this.line, this.area, this.shock]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  }

  get floor() { return FLOOR_Y; }

  refill() { this.left = GRENADE.count; }

  get held() { return this.holdAt > 0; }
  get active() { return this.held || this.shots.length > 0; }

  // Devolve false se não há granada para usar.
  press(t) {
    if (this.held) return false;
    if (this.left <= 0) { sfx.empty(); return false; }
    if (t < this.nextAt) return false;
    this.holdAt = t;
    this.yaw = this.pitch = 0;
    this.aimed = null;
    sfx.pin();
    vibrate(10);
    return true;
  }

  // O dedo também ajusta o ponto, útil em aparelho sem giroscópio.
  drag(dx, dy) {
    if (!this.held) return;
    this.yaw = Math.max(-25, Math.min(25, this.yaw - dx * DRAG_DEG));
    this.pitch = Math.max(-30, Math.min(30, this.pitch - dy * DRAG_DEG));
  }

  cancel() { this.holdAt = 0; this.aimed = null; }

  release(t) {
    if (!this.held) return;
    const plan = this.aimed ?? this.plan();
    this.cancel();
    const model = this.pool.find((m) => !this.shots.some((s) => s.model === m)) ?? this.pool[0];
    const shot = { ...plan, id: ++this.seq, t0: t, model, landed: false, spin: 5 + Math.random() * 5 };
    this.left--;
    this.shots.push(shot);
    this.swingAt = t;
    this.nextAt = t + GRENADE.cooldownMs;
    sfx.toss();
    vibrate(20);
    this.onThrow(shot);
  }

  // O que está sob a mira, para o medidor de distância: alvo, pessoa ou chão.
  range() {
    const dir = steer.ray(this.stage.camera, this.dir);
    const hit = nearestToAim(dir, this.targets(), 2)?.target;
    if (hit) return { m: Math.hypot(hit.point.x, hit.air ? hit.point.y : 0, hit.point.z), key: hit.ref ?? 'person', kind: hit.kind ?? 'target' };
    if (dir.y > -0.09) return null; // quase no horizonte: o chão fica longe demais para medir
    return { m: (FLOOR_Y / dir.y) * Math.hypot(dir.x, dir.z), key: 'floor', kind: 'floor' };
  }

  // Trajetória para a mira atual.
  plan(dt = 1) {
    const cam = this.stage.camera, { dir, right } = this;
    right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    dir.set(0, 0, -1).applyQuaternion(cam.quaternion);
    dir.applyAxisAngle(right, (this.pitch * Math.PI) / 180);
    dir.applyAxisAngle(cam.up, (this.yaw * Math.PI) / 180).normalize();
    const list = this.targets();
    const snap = nearestToAim(dir, list.filter((x) => x.enemy))?.target;
    const to = snap?.point ?? floorTarget(dir, FLOOR_Y, this.spec);
    // desliza até o ponto novo: esconde o tremor dos sensores e da detecção
    if (this.aimed) this.goal.lerp(to, 1 - Math.exp(-dt / 0.05)); else this.goal.copy(to);
    const from = this.at.copy(HAND).applyMatrix4(cam.matrixWorld);
    const shot = launch(from, this.goal, !!snap?.air);
    this.inside = list.filter((x) => x.enemy && blastDistance(shot.to, x) <= this.spec.radius).length;
    return shot;
  }

  update(dt, t) {
    this.updateShots(dt, t);
    const aiming = this.held && t - this.holdAt >= HOLD_MS;
    if (aiming) {
      const p = this.aimed = this.plan(dt);
      const color = this.inside ? DANGER : IDLE;
      this.line.set((k, out) => out.copy(pointAt(p, k * p.T, out)), color, t);
      this.area.set(p.to, this.spec, color, t, { facing: p.air ? this.stage.camera.quaternion : null });
    } else {
      this.line.mesh.visible = false;
      const last = this.shots.at(-1);
      if (last) this.area.set(last.to, this.spec, DANGER, t, { facing: last.air ? this.stage.camera.quaternion : null, alpha: 0.55 });
      else this.area.mesh.visible = false;
    }
    this.shock.update(dt);
    this.updateHand(dt, t);
  }

  updateShots(dt, t) {
    for (const s of this.shots) {
      const age = (t - s.t0) / 1000;
      if (age >= s.end) continue;
      pointAt(s, age, s.model.position);
      s.model.position.y += 0.05;
      s.model.visible = true;
      const spin = s.landed ? s.spin * 0.4 : s.spin;
      s.model.rotation.x -= spin * dt;
      s.model.rotation.z += spin * 0.6 * dt;
      if (!s.landed && !s.air && age >= s.T) { s.landed = true; sfx.clink(); }
    }
    const done = this.shots.filter((s) => (t - s.t0) / 1000 >= s.end);
    if (!done.length) return;
    this.shots = this.shots.filter((s) => !done.includes(s));
    for (const s of done) { s.model.visible = false; this.boom(s); }
  }

  boom(s) {
    const at = this.at.copy(s.to), dist = at.length(), soft = profile.settings.reduceFlashes;
    explosion(this.stage.particles, at.clone().setY(at.y + (s.air ? 0 : 0.35)), this.spec.radius / 3.6, soft);
    this.shock.fire(at, this.spec.radius, s.air ? this.stage.camera.quaternion : null, soft);
    sfx.explosion(dist);
    vibrate([Math.round(140 / Math.max(1, dist / 3)), 40, 40]);
    this.vm?.shake(1.6 / Math.max(1, dist / 3));
    this.onBoom(s.to, s);
  }

  // Mão esquerda: sobe com a granada, balança para a frente e some. A arma abaixa junto.
  updateHand(dt, t) {
    const swing = (t - this.swingAt) / SWING_MS;
    const want = this.held || swing < 1 ? 1 : 0;
    this.raise += (want - this.raise) * (1 - Math.exp(-dt / 0.055));
    this.vm?.lower(this.raise);
    const h = this.hand;
    h.visible = this.held || swing < 1;
    if (!h.visible) return;
    this.held3d.visible = this.held;
    const s = this.held ? 0 : ease(swing), up = this.held ? this.raise : 1;
    h.position.set(-0.050 + s * 0.045, -0.100 - (1 - up) * 0.16 + Math.sin(s * Math.PI) * 0.09 - s * 0.10, -0.40 - s * 0.16);
    h.rotation.set(-s * 1.1 + Math.sin(t / 700) * 0.02, 0, 0.12 - s * 0.3);
  }

  // Distância e quantos inimigos a explosão pega, ao lado da área.
  draw(g, sw, sh, dpr) {
    if (!this.aimed || !this.held) return;
    const v = this.at.copy(this.aimed.to).project(this.stage.camera);
    if (v.z > 1) return;
    const x = Math.max(70 * dpr, Math.min(sw - 70 * dpr, (v.x * 0.5 + 0.5) * sw));
    const y = Math.max(sh * 0.2, Math.min(sh * 0.7, (0.5 - v.y * 0.5) * sh - 34 * dpr));
    const m = Math.hypot(this.aimed.to.x, this.aimed.to.z);
    const text = `${m.toFixed(m < 10 ? 1 : 0).replace('.', ',')} m${this.inside ? ` · ${this.inside} no alcance` : ''}`;
    g.save();
    g.font = `800 ${14 * dpr}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.lineWidth = 3.5 * dpr;
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(0,0,0,0.75)';
    g.strokeText(text, x, y);
    g.fillStyle = this.inside ? '#ff8a7d' : '#ffffff';
    g.fillText(text, x, y);
    g.restore();
  }
}
