// Drones 3D originais, montados em código. Medidas em "tamanhos": 1 = envergadura do drone.
import * as THREE from 'three';
import { box, merged, noiseTexture } from './geo.js';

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
    this.bank = 0;
    this.shake = 0;
    this.prevAz = null;
  }

  hit() { this.shake = 1; }

  // pos: posição no mundo; az em graus; charge 0..1 (carregando ataque)
  update(dt, t, { pos, az, charge, health }) {
    const lateral = this.prevAz == null || dt <= 0 ? 0 : (az - this.prevAz) / dt;
    this.prevAz = az;
    this.bank += (Math.max(-0.5, Math.min(0.5, lateral * 0.045)) - this.bank) * Math.min(1, dt * 4);
    this.shake = Math.max(0, this.shake - dt * 5);
    this.root.position.copy(pos);
    this.root.rotation.set(0, Math.atan2(-pos.x, -pos.z), 0);
    const wob = health < 0.4 ? 0.10 : 0.03;
    this.body.rotation.set(
      0.10 + Math.sin(t / 310 + az) * wob - this.shake * 0.35,
      Math.sin(t / 700 + az) * 0.10,
      -this.bank + Math.sin(t / 260) * wob + this.shake * 0.25 * Math.sin(t / 20),
    );
    // olho acompanha a altura do jogador
    this.eye.rotation.x = Math.atan2(pos.y, Math.hypot(pos.x, pos.z)) - 0.10;
    const near = pos.lengthSq() < BLADES_NEAR * BLADES_NEAR;
    this.rotors.forEach((r, i) => { r.children[0].visible = near; r.rotation.y += (i % 2 ? 1 : -1) * dt * 55; });
    this.iris.material.color.copy(this.base).lerp(this.hot, charge ? 0.35 + 0.65 * charge : 0).multiplyScalar(1 + charge * 1.5);
    this.iris.scale.setScalar(1 + charge * 0.9);
  }

  eyeWorld(out) { return this.iris.getWorldPosition(out); }

  // Abatido: perde sustentação e cai girando. Retorna false quando termina.
  fall(dt) {
    this.fallV = (this.fallV ?? 0.6) - 9.8 * dt;
    this.root.position.y += this.fallV * dt;
    this.body.rotation.x += dt * 4.5;
    this.body.rotation.z += dt * 6;
    for (const r of this.rotors) r.rotation.y += dt * 9;
    return this.root.position.y > -1.7;
  }

  dispose() { this.iris.material.dispose(); this.root.removeFromParent(); }
}

// Um de cada, para preparar a GPU antes do jogo. Não descartar: seguram os programas prontos.
export function warmDrones(defs) {
  return [...Object.entries(defs).map(([type, def]) => new DroneModel(type, def).root), new Beam(new THREE.Vector3(0, 0, -3), 0xffffff).mesh];
}

// Feixe do disparo do drone até o jogador.
export class Beam {
  constructor(from, color) {
    this.life = 0.16;
    const to = new THREE.Vector3((Math.random() - 0.5) * 0.3, -0.35, 0);
    const len = from.distanceTo(to);
    this.mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, len, 6, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.mesh.position.copy(from).add(to).multiplyScalar(0.5);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
  }

  update(dt) {
    this.life -= dt;
    this.mesh.material.opacity = Math.max(0, this.life / 0.16);
    if (this.life > 0) return true;
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
    return false;
  }
}
