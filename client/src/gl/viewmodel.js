// Arma em primeira pessoa: coice com molas, ferrolho, cápsulas, recarga e balanço do corpo.
import * as THREE from 'three';
import { profile } from '../profile.js';
import { glowTexture } from './geo.js';
import { applySkin } from './skins.js';

// Cada arma só é baixada e montada quando alguém a equipa.
const BUILDERS = {
  deagle: async () => (await import('./deagle.js')).buildDeagle(),
  m4: async () => (await import('./m4.js')).buildM4(),
  ...Object.fromEntries(['pistol', 'smg', 'rifle', 'shotgun'].map((id) => [id, async () => (await import('./blasters.js')).BLASTERS[id]()])),
};

export async function buildWeapon(id, skin) {
  const parts = await BUILDERS[id]();
  applySkin(parts.slots, id, skin);
  return { ...parts, skin };
}

// quanto da virada a mão acompanha na cintura; para cima quase nada, senão a arma tampa o alvo
const HIP_ORBIT = { yaw: 0.4, pitch: 0.1 };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
// sobe de a até b, fica, e desce de c até d
const plateau = (p, a, b, c, d) => ease((p - a) / (b - a)) * (1 - ease((p - c) / (d - c)));

// Posição da mão num instante da recarga: interpola os pontos do roteiro da arma.
function keyframe(keys, p) {
  if (p <= keys[0][0] || p >= keys.at(-1)[0]) return [0, 0, 0, 0];
  const i = keys.findIndex((k) => k[0] > p);
  const a = keys[i - 1], b = keys[i], k = ease((p - a[0]) / (b[0] - a[0]));
  return [1, 2, 3, 4].map((j) => a[j] + (b[j] - a[j]) * k);
}

class Spring {
  constructor(k, c) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  kick(v) { this.v += v; }
  step(dt) { this.v += (-this.k * this.x - this.c * this.v) * dt; this.x += this.v * dt; return this.x; }
  reset() { this.x = this.v = 0; }
}

export class ViewModel {
  constructor(scene, { onReloadStep = () => {} } = {}) {
    this.scene = scene;
    this.onReloadStep = onReloadStep;
    this.guns = {};
    this.parts = null;
    this.root = new THREE.Group();
    this.hinge = new THREE.Group();
    this.root.add(this.hinge);
    this.root.visible = false;
    scene.add(this.root);

    this.pitch = new Spring(210, 17);
    this.back = new Spring(330, 24);
    this.roll = new Spring(170, 14);
    this.yaw = new Spring(170, 15);
    this.swayX = new Spring(90, 15);
    this.swayY = new Spring(90, 15);
    this.casings = [];

    const flashTex = glowTexture([[0, 'rgba(255,255,240,1)'], [0.2, 'rgba(255,214,120,0.95)'], [0.5, 'rgba(255,130,30,0.45)'], [1, 'rgba(255,80,0,0)']]);
    this.fireTex = flashTex;
    this.plasmaTex = glowTexture([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,255,255,0.75)'], [1, 'rgba(255,255,255,0)']]);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
    this.flash.visible = false;
    this.flashLight = new THREE.PointLight(0xffb45a, 0, 1.5);
    this.flashLight.position.set(0, 0.10, -0.12);
    this.hinge.add(this.flashLight);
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

  // Prepara a arma (e a skin) antes de o jogo começar. Armas sem modelo 3D ficam sem mãos.
  async equip(id, skin) {
    this.wanted = id;
    if (!BUILDERS[id]) { this.parts = null; return; }
    this.guns[id] ??= buildWeapon(id, skin).catch((e) => { delete this.guns[id]; throw e; });
    const parts = await this.guns[id];
    if (this.wanted !== id) return; // trocou de arma durante o carregamento
    if (parts.skin !== skin) { applySkin(parts.slots, id, skin); parts.skin = skin; }
    const { rig } = parts;
    if (this.parts) this.hinge.remove(this.parts.gun);
    this.id = id;
    this.parts = parts;
    this.rig = rig;
    parts.gun.position.fromArray(rig.pivot).negate();
    this.hinge.position.fromArray(rig.pivot);
    this.hinge.add(parts.gun);
    parts.muzzle.add(this.flash);
    this.flash.material.map = rig.tint ? this.plasmaTex : this.fireTex;
    this.flash.material.color.set(rig.tint ?? 0xffffff);
    this.flashLight.color.set(rig.tint ?? 0xffb45a);
    this.reset();
  }

  reset() {
    this.shotAt = -1e9;
    this.drawAt = -1; // começa a animação de sacar no próximo quadro
    this.reloadAt = 0;
    this.reloadMs = 0;
    this.step = 0;
    this.walk = 0;
    this.low = 0;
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

  // 0 = arma na mira, 1 = abaixada (a outra mão está com a granada)
  lower(k) { this.low = k; }

  shake(k) { this.pitch.kick(k * 1.4); this.roll.kick((Math.random() - 0.5) * k * 3); this.back.kick(k * 0.15); }

  setVisible(v) { this.root.visible = v && !!this.parts; }

  fire(t, { last = false } = {}) {
    if (!this.parts) return;
    const { kick } = this.rig;
    this.shotAt = t;
    this.empty = last && this.rig.locksOpen;
    this.pitch.kick(kick.pitch * (1 + Math.random() * 0.18));
    this.back.kick(kick.back);
    this.roll.kick((Math.random() - 0.35) * kick.roll);
    this.yaw.kick((Math.random() - 0.5) * kick.yaw);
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
    if (!this.parts.casing) return; // armas de energia não soltam cápsula
    const mesh = this.parts.casing.clone();
    mesh.scale.setScalar(this.rig.casing);
    mesh.position.fromArray(this.rig.eject).applyMatrix4(this.parts.gun.matrixWorld);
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

  // turn: { yaw, pitch } até a mira, quando o dedo a tirou do centro
  update(dt, t, R = null, aimK = 0, turn = null) {
    if (!this.parts) return;
    if (this.drawAt < 0) this.drawAt = t;
    this.followTurn(R, dt);
    const { gun, slide, rack: lever, mag, trigger, hammer, hands } = this.parts;
    const { base, aim, slideTravel, tilt: lean, raise: lift, magDrop } = this.rig;
    const since = t - this.shotAt;

    // passos integrados em fatias curtas: molas rígidas explodem com quadros longos
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) for (const s of [this.pitch, this.back, this.roll, this.yaw, this.swayX, this.swayY]) s.step(h);

    // respiração + passos reais lidos do acelerômetro
    this.walk += dt * (5 + this.step * 3);
    const bob = Math.min(1, this.step) * 0.006;
    const breath = Math.sin(t / 900) * 0.0012;
    const draw = 1 - ease((t - this.drawAt) / 420);

    let tilt = 0, magOut = 0, rack = 0, hand = [0, 0, 0, 0];
    if (this.reloadAt) {
      const p = (t - this.reloadAt) / this.reloadMs;
      tilt = plateau(p, 0, 0.14, 0.86, 1);
      hand = keyframe(this.rig.hand, p);
      magOut = p < 0.4 ? ease((p - 0.12) / 0.2) : 1 - ease((p - 0.46) / 0.14);
      rack = plateau(p, 0.72, 0.80, 0.83, 0.86);
      const marks = [0.12, 0.6, 0.84];
      while (this.steps < 3 && p >= marks[this.steps]) {
        this.onReloadStep(this.steps, this.id);
        if (this.steps > 0) this.pitch.kick(0.9);
        if (this.steps === 1) this.back.kick(-0.25);
        this.steps++;
      }
      if (p >= 0.84) this.empty = false;
      if (p >= 1) this.reloadAt = 0;
    }

    // olho na alça: a linha de mira da arma vai para o centro da tela; recarregando, sai dela
    const ads = aimK * (1 - tilt) * (1 - draw) * (1 - this.low), hip = 1 - ads, sway = 1 - ads * 0.75;
    const { eye } = this.rig;
    this.root.position.set(
      base[0] * hip + eye[0] * ads + (Math.sin(this.walk) * bob + this.swayX.x * 0.10) * sway - tilt * 0.012,
      base[1] * hip + eye[1] * ads + (breath - Math.abs(Math.cos(this.walk)) * bob + this.swayY.x * 0.08) * sway - draw * 0.20 - this.low * 0.10 + tilt * lift,
      base[2] * hip + eye[2] * ads + this.back.x,
    );
    this.hinge.rotation.set(
      aim[0] * hip + this.pitch.x * (1 - ads * 0.5) - draw * 0.9 - this.low * 0.5 + tilt * lean[0],
      aim[1] * hip + (this.yaw.x - this.swayX.x * 0.5) * sway + tilt * lean[1],
      (this.roll.x * 0.5 - this.swayX.x * 0.35) * sway + tilt * lean[2],
    );

    // mira fora do centro: pela alça, a arma gira em volta do olho e a linha de mira cai nela;
    // na cintura, o cano vira para lá e a mão acompanha só em parte
    const { yaw = 0, pitch = 0 } = turn ?? {};
    const orbitX = HIP_ORBIT.pitch * hip + ads, orbitY = HIP_ORBIT.yaw * hip + ads;
    this.root.rotation.set(pitch * orbitX, yaw * orbitY, 0, 'YXZ');
    this.root.position.applyQuaternion(this.root.quaternion);
    this.hinge.rotation.x += pitch * (1 - orbitX);
    this.hinge.rotation.y += yaw * (1 - orbitY);

    // ferrolho: recua em ~35 ms, volta em ~70 ms; trava aberto no último tiro
    let travel = since < 35 ? since / 35 : 1 - ease((since - 35) / 70);
    if (this.empty) travel = since < 35 ? since / 35 : 1;
    travel = Math.max(travel, rack);
    slide.position.z = travel * slideTravel;
    if (lever) lever.position.z = rack * slideTravel;
    if (hammer) hammer.rotation.x = 0.75 * Math.max(travel, since < 260 || this.empty ? 1 : 0.62);
    trigger.rotation.x = since < 110 ? 0.35 : 0;
    if (!this.ejected && since >= 25 && since < 400) { this.ejected = true; this.eject(); }

    // recarga: mão esquerda desce, traz o carregador e depois puxa o ferrolho
    hands.left.position.set(hand[0], hand[1], hand[2]);
    hands.left.rotation.z = hand[3];
    mag.position.fromArray(magDrop).multiplyScalar(magOut);
    mag.visible = magOut < 0.98;

    // clarão: curto, e fraco quando "Reduzir flashes" está ligado
    const soft = profile.settings.reduceFlashes;
    const fl = since < 55 ? 1 - since / 55 : 0;
    this.flash.visible = fl > 0;
    this.flash.material.opacity = fl * (soft ? 0.25 : 1);
    this.flash.scale.setScalar((soft ? 0.05 : this.rig.flash) * (1.2 - fl * 0.4));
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
