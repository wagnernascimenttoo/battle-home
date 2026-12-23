// Arma em primeira pessoa: coice com molas, ferrolho, cápsulas, recarga e balanço do corpo.
import * as THREE from 'three';
import { profile } from '../profile.js';
import { buildDeagle } from './deagle.js';
import { glowTexture } from './geo.js';

const BASE = { x: 0.012, y: -0.108, z: -0.37 };
const AIM = { pitch: 0.085, yaw: 0.045 };
const PIVOT = new THREE.Vector3(0, -0.085, 0.02); // punho: a arma gira em torno dele
const SLIDE_TRAVEL = 0.046;

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
// sobe de a até b, fica, e desce de c até d
const plateau = (p, a, b, c, d) => ease((p - a) / (b - a)) * (1 - ease((p - c) / (d - c)));

class Spring {
  constructor(k, c) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  kick(v) { this.v += v; }
  step(dt) { this.v += (-this.k * this.x - this.c * this.v) * dt; this.x += this.v * dt; return this.x; }
  reset() { this.x = this.v = 0; }
}

export class ViewModel {
  static async create(scene, { onReloadStep = () => {} } = {}) {
    const vm = new ViewModel(await buildDeagle(), scene);
    vm.onReloadStep = onReloadStep;
    return vm;
  }

  constructor(parts, scene) {
    this.parts = parts;
    this.scene = scene;
    this.root = new THREE.Group();
    this.hinge = new THREE.Group();
    parts.gun.position.copy(PIVOT).negate();
    this.hinge.position.copy(PIVOT);
    this.hinge.add(parts.gun);
    this.root.add(this.hinge);
    scene.add(this.root);
    this.magHome = parts.mag.position.clone();

    this.pitch = new Spring(210, 17);
    this.back = new Spring(330, 24);
    this.roll = new Spring(170, 14);
    this.yaw = new Spring(170, 15);
    this.swayX = new Spring(90, 15);
    this.swayY = new Spring(90, 15);
    this.casings = [];

    const flashTex = glowTexture([[0, 'rgba(255,255,240,1)'], [0.2, 'rgba(255,214,120,0.95)'], [0.5, 'rgba(255,130,30,0.45)'], [1, 'rgba(255,80,0,0)']]);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
    this.flash.visible = false;
    parts.muzzle.add(this.flash);
    this.flashLight = new THREE.PointLight(0xffb45a, 0, 1.5);
    this.flashLight.position.set(0, 0.06, -0.1);
    parts.gun.add(this.flashLight);
    const smokeTex = glowTexture([[0, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)']]);
    this.smoke = Array.from({ length: 5 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: 0xc9ccd0, transparent: true, depthWrite: false, opacity: 0 }));
      s.life = 0;
      scene.add(s);
      return s;
    });
    this.onMotion = (e) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const m = Math.hypot(a.x, a.y, a.z) - 9.81;
      this.step += (Math.min(3, Math.abs(m)) - this.step) * 0.12;
    };
    this.reset();
  }

  reset() {
    this.shotAt = -1e9;
    this.drawAt = -1; // começa a animação de sacar no próximo quadro
    this.reloadAt = 0;
    this.reloadMs = 0;
    this.step = 0;
    this.walk = 0;
    this.lastR = null;
    this.empty = false;
    for (const s of [this.pitch, this.back, this.roll, this.yaw, this.swayX, this.swayY]) s.reset();
    for (const c of this.casings) this.scene.remove(c.mesh);
    this.casings = [];
    for (const s of this.smoke) { s.life = 0; s.material.opacity = 0; }
    this.flash.visible = false;
    this.flashLight.intensity = 0;
  }

  start() { this.reset(); window.addEventListener('devicemotion', this.onMotion); }
  stop() { window.removeEventListener('devicemotion', this.onMotion); }

  setVisible(v) { this.root.visible = v; }

  fire(t, { last = false } = {}) {
    this.shotAt = t;
    this.empty = last;
    this.pitch.kick(4.6 + Math.random() * 0.8);
    this.back.kick(1.35);
    this.roll.kick((Math.random() - 0.35) * 1.8);
    this.yaw.kick((Math.random() - 0.5) * 1.1);
    this.ejected = false;
    this.flash.material.rotation = Math.random() * Math.PI;
    const s = this.smoke.find((x) => x.life <= 0) ?? this.smoke[0];
    s.life = 0.7;
    this.parts.muzzle.getWorldPosition(s.position);
  }

  reload(t, ms) {
    if (this.reloadAt) return;
    this.reloadAt = t;
    this.reloadMs = ms;
    this.steps = 0;
  }

  eject() {
    const mesh = this.parts.casing.clone();
    mesh.position.set(0.016, 0.012, -0.08).applyMatrix4(this.parts.gun.matrixWorld);
    mesh.rotation.set(Math.PI / 2, 0, Math.random());
    this.scene.add(mesh);
    this.casings.push({ mesh, v: new THREE.Vector3(0.45 + Math.random() * 0.2, 0.75 + Math.random() * 0.25, 0.12), w: 14 + Math.random() * 12, life: 0.9 });
  }

  // R: orientação do aparelho (opcional). Girar rápido faz a arma "atrasar" em relação à tela.
  followTurn(R, dt) {
    if (R && this.lastR && dt > 0) {
      const a = this.lastR;
      // movimento da direção de mira (-Z do aparelho) nos eixos X e Y da tela
      const f = [-R[2], -R[5], -R[8]];
      const dx = a[0] * f[0] + a[3] * f[1] + a[6] * f[2];
      const dy = a[1] * f[0] + a[4] * f[1] + a[7] * f[2];
      const lim = (v) => Math.max(-0.25, Math.min(0.25, v));
      this.swayX.kick(-lim(dx) * 9);
      this.swayY.kick(-lim(dy) * 9);
    }
    this.lastR = R ? [...R] : null;
  }

  update(dt, t, R = null) {
    if (this.drawAt < 0) this.drawAt = t;
    this.followTurn(R, dt);
    const { gun, slide, mag, trigger, hammer, hands } = this.parts;
    const since = t - this.shotAt;

    // passos integrados em fatias curtas: molas rígidas explodem com quadros longos
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) for (const s of [this.pitch, this.back, this.roll, this.yaw, this.swayX, this.swayY]) s.step(h);

    // respiração + passos reais lidos do acelerômetro
    this.walk += dt * (5 + this.step * 3);
    const bob = Math.min(1, this.step) * 0.006;
    const breath = Math.sin(t / 900) * 0.0012;
    const draw = 1 - ease((t - this.drawAt) / 420);

    let tilt = 0, raise = 0, handOff = 0, magOut = 0, rack = 0;
    if (this.reloadAt) {
      const p = (t - this.reloadAt) / this.reloadMs;
      tilt = plateau(p, 0, 0.14, 0.86, 1);
      raise = tilt;
      handOff = plateau(p, 0.08, 0.26, 0.46, 0.60);
      magOut = p < 0.4 ? ease((p - 0.12) / 0.2) : 1 - ease((p - 0.46) / 0.14);
      rack = plateau(p, 0.72, 0.80, 0.83, 0.86);
      const marks = [0.12, 0.6, 0.84];
      while (this.steps < 3 && p >= marks[this.steps]) {
        this.onReloadStep(this.steps);
        if (this.steps > 0) this.pitch.kick(0.9);
        if (this.steps === 1) this.back.kick(-0.25);
        this.steps++;
      }
      if (p >= 0.84) this.empty = false;
      if (p >= 1) this.reloadAt = 0;
    }

    this.root.position.set(
      BASE.x + Math.sin(this.walk) * bob + this.swayX.x * 0.10 - raise * 0.012,
      BASE.y + breath - Math.abs(Math.cos(this.walk)) * bob + this.swayY.x * 0.08 - draw * 0.20 + raise * 0.060,
      BASE.z + this.back.x,
    );
    this.hinge.rotation.set(
      AIM.pitch + this.pitch.x - draw * 0.9 + tilt * 0.22,
      AIM.yaw + this.yaw.x - this.swayX.x * 0.5 + tilt * 0.28,
      this.roll.x * 0.5 - this.swayX.x * 0.35 - tilt * 0.42,
    );

    // ferrolho: recua em ~35 ms, volta em ~70 ms; trava aberto no último tiro
    let travel = since < 35 ? since / 35 : 1 - ease((since - 35) / 70);
    if (this.empty) travel = since < 35 ? since / 35 : 1;
    travel = Math.max(travel, rack);
    slide.position.z = travel * SLIDE_TRAVEL;
    hammer.rotation.x = 0.75 * Math.max(travel, since < 260 || this.empty ? 1 : 0.62);
    trigger.rotation.x = since < 110 ? 0.35 : 0;
    if (!this.ejected && since >= 25 && since < 400) { this.ejected = true; this.eject(); }

    // recarga: mão esquerda desce, traz o carregador e depois puxa o ferrolho
    const onSlide = plateau(this.reloadAt ? (t - this.reloadAt) / this.reloadMs : 0, 0.62, 0.72, 0.85, 0.96);
    hands.left.position.set(-handOff * 0.05 - onSlide * 0.012, -handOff * 0.20 + onSlide * 0.062, handOff * 0.05 + onSlide * 0.055 + rack * SLIDE_TRAVEL);
    hands.left.rotation.z = -handOff * 0.35;
    mag.position.copy(this.magHome);
    mag.position.y -= magOut * 0.22;
    mag.position.z += magOut * 0.045;
    mag.visible = magOut < 0.98;

    // clarão: curto, e fraco quando "Reduzir flashes" está ligado
    const soft = profile.settings.reduceFlashes;
    const fl = since < 55 ? 1 - since / 55 : 0;
    this.flash.visible = fl > 0;
    this.flash.material.opacity = fl * (soft ? 0.25 : 1);
    this.flash.scale.setScalar((soft ? 0.05 : 0.13) * (1.2 - fl * 0.4));
    this.flashLight.intensity = soft ? 0 : fl * 0.6;

    for (const s of this.smoke) {
      if (s.life <= 0) continue;
      s.life -= dt;
      const k = Math.max(0, s.life / 0.7);
      s.position.y += dt * 0.06;
      s.scale.setScalar(0.04 + (1 - k) * 0.12);
      s.material.opacity = k * 0.45;
    }
    for (const c of this.casings) {
      c.life -= dt;
      c.v.y -= 4.2 * dt;
      c.mesh.position.addScaledVector(c.v, dt);
      c.mesh.rotation.x += c.w * dt;
      c.mesh.rotation.z += c.w * 0.6 * dt;
      if (c.life <= 0) this.scene.remove(c.mesh);
    }
    this.casings = this.casings.filter((c) => c.life > 0);
    gun.updateMatrixWorld();
  }
}
