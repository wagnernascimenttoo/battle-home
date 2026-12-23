// Drones 3D originais, montados em código. Medidas em "tamanhos": 1 = envergadura do drone.
import * as THREE from 'three';
import { box, merged, noiseTexture } from './geo.js';
import { shadowBlob } from './floor.js';
import { FLOOR_Y } from './stage.js';

const cyl = (rt, rb, h, x, y, z, seg = 16, rx = 0, rz = 0) => {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
};

// Casco: caixa arredondada e afilada (superelipsoide), frente em +Z.
function hull(w, h, d, x = 0, y = 0, z = 0, e = 0.55) {
  const g = new THREE.SphereGeometry(1, 28, 18);
  const p = g.attributes.position;
  const pw = (v) => Math.sign(v) * Math.abs(v) ** e;
  for (let i = 0; i < p.count; i++) {
    const X = pw(p.getX(i)), Y = pw(p.getY(i)), Z = pw(p.getZ(i));
    const taper = 1 - 0.22 * Math.max(0, Z) - 0.12 * Math.max(0, -Z);
    p.setXYZ(i, X * w / 2 * taper + x, Y * h / 2 * taper + y, Z * d / 2 + z);
  }
  g.computeVertexNormals();
  return g;
}

function tube(a, b, r0, r1, seg = 10) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r1, r0, A.distanceTo(B), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  const m = A.add(B).multiplyScalar(0.5);
  return g.translate(m.x, m.y, m.z);
}

const SPECS = {
  batedor: { rotors: 4, reach: 0.37, rotorR: 0.145, body: [0.24, 0.13, 0.36], duct: false },
  atirador: { rotors: 4, reach: 0.38, rotorR: 0.15, body: [0.23, 0.15, 0.42], duct: false, guns: true },
  blindado: { rotors: 4, reach: 0.37, rotorR: 0.13, body: [0.34, 0.20, 0.42], duct: true, armor: true },
  colosso: { rotors: 6, reach: 0.40, rotorR: 0.12, body: [0.40, 0.22, 0.46], duct: true, armor: true, guns: true, fin: true },
};

let shared;
function materials() {
  if (shared) return shared;
  const grain = noiseTexture({ base: 190, spread: 70, seed: 33 });
  shared = {
    carbon: new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.35, roughness: 0.55, roughnessMap: grain }),
    shell: new THREE.MeshStandardMaterial({ color: 0x5c626b, metalness: 0.35, roughness: 0.36, roughnessMap: grain }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8d9298, metalness: 1, roughness: 0.35, roughnessMap: grain }),
    glass: new THREE.MeshStandardMaterial({ color: 0x05070a, metalness: 0.4, roughness: 0.04 }),
    blade: new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.6 }),
    blur: new THREE.MeshBasicMaterial({ color: 0x20242b, transparent: true, opacity: 0.20, depthWrite: false, side: THREE.DoubleSide }),
    navR: new THREE.MeshBasicMaterial({ color: 0xff2b2b }),
    navG: new THREE.MeshBasicMaterial({ color: 0x2bff6a }),
  };
  return shared;
}

const templates = new Map();
function template(type, color) {
  if (templates.has(type)) return templates.get(type);
  const s = SPECS[type], M = materials();
  const [bw, bh, bd] = s.body;
  const root = new THREE.Group();
  const carbon = [], shell = [], metal = [], accent = [], navR = [], navG = [];

  shell.push(hull(bw, bh, bd));
  carbon.push(hull(bw * 0.80, bh * 0.55, bd * 0.92, 0, -bh * 0.36, 0));
  // tampa da bateria, grade de ventilação e antenas
  carbon.push(box(bw * 0.46, bh * 0.20, bd * 0.40, 0, bh * 0.46, -bd * 0.10));
  for (let i = 0; i < 5; i++) metal.push(box(bw * 0.34, 0.004, 0.008, 0, bh * 0.565, -bd * 0.22 + i * 0.022));
  for (const x of [-1, 1]) {
    carbon.push(tube([x * bw * 0.25, bh * 0.35, -bd * 0.40], [x * bw * 0.42, bh * 0.95, -bd * 0.52], 0.005, 0.0035, 6));
    accent.push(box(0.006, bh * 0.16, bd * 0.42, x * bw * 0.468, bh * 0.05, -bd * 0.03));
  }
  const rotorsAt = [];
  for (let i = 0; i < s.rotors; i++) {
    const a = Math.PI / s.rotors + (i * 2 * Math.PI) / s.rotors;
    const x = Math.sin(a) * s.reach, z = Math.cos(a) * s.reach;
    const ix = Math.sin(a) * bw * 0.36, iz = Math.cos(a) * bd * 0.30;
    const y = bh * 0.30;
    carbon.push(tube([ix, 0, iz], [x, y - 0.02, z], 0.026, 0.016));
    metal.push(tube([ix, -0.022, iz], [x, y - 0.035, z], 0.006, 0.006, 6)); // cabo sob o braço
    metal.push(cyl(0.032, 0.034, 0.040, x, y, z), cyl(0.010, 0.010, 0.026, x, y + 0.030, z, 8));
    carbon.push(cyl(0.037, 0.030, 0.012, x, y - 0.026, z));
    (x < 0 ? navR : navG).push(new THREE.SphereGeometry(0.009, 8, 6).translate(x, y - 0.040, z));
    if (s.duct) {
      carbon.push(new THREE.TorusGeometry(s.rotorR * 1.10, 0.014, 8, 28).rotateX(Math.PI / 2).translate(x, y + 0.020, z));
      for (let k = 0; k < 3; k++) {
        const b = a + (k * 2 * Math.PI) / 3;
        carbon.push(tube([x, y - 0.012, z], [x + Math.sin(b) * s.rotorR * 1.1, y + 0.014, z + Math.cos(b) * s.rotorR * 1.1], 0.006, 0.005, 6));
      }
    }
    rotorsAt.push([x, y + 0.040, z]);
  }
  // trem de pouso
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) carbon.push(tube([x * bw * 0.28, -bh * 0.4, z * bd * 0.22], [x * bw * 0.52, -bh * 1.05, z * bd * 0.26], 0.008, 0.006, 6));
    carbon.push(tube([x * bw * 0.52, -bh * 1.05, -bd * 0.40], [x * bw * 0.52, -bh * 1.05, bd * 0.40], 0.007, 0.007, 6));
  }
  if (s.armor) {
    for (const x of [-1, 1]) {
      metal.push(box(0.016, bh * 0.72, bd * 0.62, x * bw * 0.53, 0, 0, 0, 0, x * 0.14));
      for (const z of [-0.2, 0, 0.2]) carbon.push(cyl(0.008, 0.008, 0.008, x * bw * 0.56, bh * 0.2, z * bd, 6, 0, Math.PI / 2));
    }
    metal.push(box(bw * 0.72, 0.016, bd * 0.34, 0, bh * 0.50, bd * 0.20, 0.30));
  }
  if (s.guns) {
    for (const x of [-1, 1]) {
      metal.push(cyl(0.013, 0.013, 0.24, x * bw * 0.34, -bh * 0.62, bd * 0.34, 12, Math.PI / 2));
      carbon.push(cyl(0.020, 0.020, 0.10, x * bw * 0.34, -bh * 0.62, bd * 0.22, 12, Math.PI / 2), box(0.034, 0.05, 0.12, x * bw * 0.34, -bh * 0.52, bd * 0.12));
      accent.push(cyl(0.016, 0.016, 0.010, x * bw * 0.34, -bh * 0.62, bd * 0.34 + 0.118, 12, Math.PI / 2));
    }
  }
  if (s.fin) for (const x of [-1, 1]) shell.push(box(0.014, 0.16, 0.14, x * bw * 0.30, bh * 0.75, -bd * 0.34, -0.35, 0, x * -0.25));

  const accentMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.5 });
  root.add(merged(carbon, M.carbon, 6), merged(shell, M.shell, 6), merged(metal, M.metal, 6), merged(accent, accentMat, 6));
  root.add(merged(navR, M.navR), merged(navG, M.navG));

  // câmera no gimbal: é o "núcleo", ponto fraco do drone
  const eye = new THREE.Group();
  eye.name = 'eye';
  eye.position.set(0, -bh * 0.30, bd * 0.47);
  const er = Math.min(bh * 0.42, 0.075);
  eye.add(merged([new THREE.SphereGeometry(er, 20, 14), cyl(er * 0.80, er * 0.86, er * 0.7, 0, 0, er * 0.75, 20, Math.PI / 2)], M.carbon, 6));
  eye.add(merged([cyl(er * 0.70, er * 0.70, er * 0.1, 0, 0, er * 1.10, 20, Math.PI / 2)], M.glass));
  const iris = new THREE.Mesh(new THREE.CircleGeometry(er * 0.38, 20).translate(0, 0, er * 1.17), new THREE.MeshBasicMaterial({ color }));
  iris.name = 'iris';
  eye.add(iris);
  root.add(eye);

  const bladeGeo = merged([
    box(s.rotorR * 1.9, 0.004, 0.018, 0, 0, 0, 0.18), cyl(0.012, 0.014, 0.014, 0, 0.003, 0, 10),
  ], M.blade).geometry;
  const blurGeo = new THREE.CircleGeometry(s.rotorR, 28).rotateX(-Math.PI / 2);
  rotorsAt.forEach((at, i) => {
    const r = new THREE.Group();
    r.name = `rotor${i}`;
    r.position.set(...at);
    r.add(new THREE.Mesh(bladeGeo, M.blade), new THREE.Mesh(blurGeo, M.blur));
    root.add(r);
  });
  templates.set(type, root);
  return root;
}

// Menor giro de um ângulo ao outro, em radianos.
const turnTo = (from, to) => ((((to - from) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;

const BLADES_NEAR = 6; // além disso, só o disco borrado da hélice aparece

export class DroneModel {
  constructor(type, def) {
    this.def = def;
    this.root = new THREE.Group();
    this.body = template(type, def.color).clone();
    this.body.scale.setScalar(def.size);
    this.root.add(this.body);
    this.eye = this.body.getObjectByName('eye');
    this.iris = this.eye.getObjectByName('iris');
    this.iris.material = this.iris.material.clone();
    this.base = new THREE.Color(def.color);
    this.hot = new THREE.Color(0xff2a1a);
    this.rotors = this.body.children.filter((c) => c.name.startsWith('rotor'));
    this.pitch = this.roll = 0;
    this.shake = 0;
    this.yaw = null;
    this.shadow = shadowBlob(def.size * 0.95);
  }

  attach(world) { world.add(this.root, this.shadow); }

  hit() { this.shake = 1; }

  // acc: aceleração no mundo (m/s²): o drone se inclina para onde acelera, como um de verdade.
  // charge 0..1: carregando o ataque; kick 0..1: coice do disparo
  update(dt, t, { pos, acc, charge, health, kick = 0, visible = true }) {
    this.root.visible = this.shadow.visible = visible;
    this.root.position.copy(pos);
    const face = Math.atan2(-pos.x, -pos.z);
    // vira com atraso, em vez de encarar o jogador grudado
    if (this.yaw == null) this.yaw = face;
    const turn = turnTo(this.yaw, face), max = dt * 3.2;
    this.yaw += Math.max(-max, Math.min(max, turn));
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), k = 1 - Math.exp(-dt / 0.12);
    const ahead = acc.x * s + acc.z * c, side = acc.x * c - acc.z * s;
    const lim = (v) => Math.max(-0.6, Math.min(0.6, v));
    this.pitch += (lim(ahead * 0.085) - this.pitch) * k;
    this.roll += (lim(-side * 0.085) - this.roll) * k;
    this.shake = Math.max(0, this.shake - dt * 5);
    this.root.rotation.set(0, this.yaw, 0);
    const wob = health < 0.4 ? 0.09 : 0.018;
    this.body.rotation.set(
      this.pitch + Math.sin(t / 310 + this.root.id) * wob - this.shake * 0.35 - kick * 0.22,
      Math.sin(t / 900 + this.root.id) * 0.05,
      this.roll + Math.sin(t / 260 + this.root.id) * wob + this.shake * 0.25 * Math.sin(t / 20),
    );
    // olho acompanha a altura do jogador, compensando a inclinação do corpo
    this.eye.rotation.x = Math.atan2(pos.y, Math.hypot(pos.x, pos.z)) - this.body.rotation.x;
    const near = pos.lengthSq() < BLADES_NEAR * BLADES_NEAR;
    this.rotors.forEach((r, i) => { r.children[0].visible = near; r.rotation.y += (i % 2 ? 1 : -1) * dt * 55; });
    this.iris.material.color.copy(this.base).lerp(this.hot, charge ? 0.35 + 0.65 * charge : 0).multiplyScalar(1 + charge * 1.5);
    this.iris.scale.setScalar(1 + charge * 0.9);
    this.castShadow();
  }

  // Mais alto, sombra maior e mais fraca.
  castShadow() {
    const { x, y, z } = this.root.position, h = Math.max(0, y - FLOOR_Y);
    this.shadow.position.set(x, FLOOR_Y + 0.006, z);
    this.shadow.scale.setScalar(this.def.size * (0.85 + h * 0.18));
    this.shadow.material.opacity = Math.max(0, 0.75 - h * 0.2);
  }

  eyeWorld(out) { return this.iris.getWorldPosition(out); }

  // Abatido: perde sustentação, cai girando, quica e fica no chão. Retorna false quando termina.
  // onLand é chamado a cada batida no chão.
  fall(dt, vel, onLand) {
    const p = this.root.position, rest = FLOOR_Y + this.def.size * 0.09;
    this.fallV ??= vel.clone().setY(Math.max(0.4, vel.y));
    this.spin ??= new THREE.Vector3(3 + Math.random() * 3, 5 * (Math.random() < 0.5 ? -1 : 1), 3 + Math.random() * 4);
    if (!this.landed) {
      this.fallV.y -= 9.8 * dt;
      p.addScaledVector(this.fallV, dt);
      this.body.rotation.x += this.spin.x * dt;
      this.root.rotation.y += this.spin.y * dt;
      this.body.rotation.z += this.spin.z * dt;
      if (p.y <= rest) {
        p.y = rest;
        onLand?.(-this.fallV.y);
        if (this.fallV.y > -1.6) { this.landed = 0.001; }
        this.fallV.set(this.fallV.x * 0.45, -this.fallV.y * 0.28, this.fallV.z * 0.45);
        this.spin.multiplyScalar(0.35);
      }
    } else {
      this.landed += dt;
      // assenta deitado, no ângulo mais próximo
      const k = 1 - Math.exp(-dt / 0.06);
      for (const a of ['x', 'z']) this.body.rotation[a] += (Math.round(this.body.rotation[a] / Math.PI) * Math.PI + 0.12 - this.body.rotation[a]) * k;
      if (this.landed > 1.3) p.y -= dt * this.def.size * 0.9; // some no piso
    }
    for (const r of this.rotors) r.rotation.y += dt * (this.landed ? 0 : 9);
    this.castShadow();
    if (this.landed > 1.3) this.shadow.material.opacity *= Math.max(0, 1 - (this.landed - 1.3) / 0.5);
    return !(this.landed > 1.8);
  }

  dispose() { this.iris.material.dispose(); this.shadow.material.dispose(); this.root.removeFromParent(); this.shadow.removeFromParent(); }
}

// Um de cada, para preparar a GPU antes do jogo. Não descartar: seguram os programas prontos.
export function warmDrones(defs) {
  return [...Object.entries(defs).map(([type, def]) => new DroneModel(type, def).root), new Sight(0xffffff).mesh, new Bolt(new THREE.Vector3(0, 0, -3), 0xffffff).mesh, shadowBlob(1)];
}

const glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
const UP = new THREE.Vector3(0, 1, 0), way = new THREE.Vector3();
let rod;
const rodGeo = () => (rod ??= new THREE.CylinderGeometry(1, 1, 1, 6, 1, true));

// Mira a laser do drone: aparece enquanto ele carrega e avisa de onde vem o tiro.
export class Sight {
  constructor(color) {
    this.mesh = new THREE.Mesh(rodGeo(), glow(color, 0));
    this.mesh.frustumCulled = false;
  }

  // k: 0..1 da carga
  set(from, k, t) {
    this.mesh.visible = k > 0;
    if (!k) return;
    way.set(0, -0.32, 0).sub(from);
    const len = way.length() * Math.min(1, k * 4);
    way.normalize();
    this.mesh.scale.set(0.0022 + 0.002 * k, len, 0.0022 + 0.002 * k);
    this.mesh.position.copy(from).addScaledVector(way, len / 2);
    this.mesh.quaternion.setFromUnitVectors(UP, way);
    // treme de leve no começo e firma antes do disparo, sem piscar
    this.mesh.material.opacity = 0.22 + 0.5 * k + 0.08 * Math.sin(t / 45) * (1 - k);
  }

  dispose() { this.mesh.material.dispose(); this.mesh.removeFromParent(); }
}

const BOLT_SPEED = 8;
// Tiro que viaja até o jogador, em vez de um raio instantâneo.
export class Bolt {
  constructor(from, color, onArrive) {
    this.onArrive = onArrive;
    this.from = from.clone();
    this.to = new THREE.Vector3((Math.random() - 0.5) * 0.24, -0.16 - Math.random() * 0.1, 0);
    this.T = this.from.distanceTo(this.to) / BOLT_SPEED;
    this.age = 0;
    this.dir = this.to.clone().sub(this.from).normalize();
    this.mesh = new THREE.Group().add(
      new THREE.Mesh(rodGeo(), glow(0xffffff, 0.95)),
      new THREE.Mesh(rodGeo(), glow(color, 0.55)),
    );
    this.mesh.children[0].scale.set(0.009, 0.24, 0.009);
    this.mesh.children[1].scale.set(0.024, 0.36, 0.024);
    this.mesh.quaternion.setFromUnitVectors(UP, this.dir);
    this.mesh.position.copy(this.from);
  }

  update(dt) {
    this.age += dt;
    this.mesh.position.copy(this.from).lerp(this.to, Math.min(0.92, this.age / this.T));
    if (this.age < this.T) return true;
    this.onArrive?.();
    this.dispose();
    return false;
  }

  dispose() { for (const m of this.mesh.children) m.material.dispose(); this.mesh.removeFromParent(); }
}
