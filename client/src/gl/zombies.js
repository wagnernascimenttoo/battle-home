// Zumbis 3D animados (modelos do SBB GAME, reduzidos para celular). Ver CREDITOS.md.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { Hole, shadowBlob } from './floor.js';
import { FLOOR_Y } from './stage.js';
import magro from '../assets/zumbi_magro.glb?url';
import mulher from '../assets/zumbi_mulher.glb?url';
import terno from '../assets/zumbi_terno.glb?url';

const URLS = { magro, mulher, terno };
const DEATH_MS = 3200;
const FADE_MS = 700;

let models;
export async function loadZombies() {
  if (models) return;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const loaded = await Promise.all(Object.entries(URLS).map(async ([k, url]) => [k, await loader.loadAsync(url)]));
  // o atlas tem ilhas coladas: com mipmaps as cores vazam e desenham "rachaduras" no corpo
  for (const [, gltf] of loaded) {
    gltf.scene.traverse((o) => {
      if (!o.isMesh || !o.material.map) return;
      o.material.map.generateMipmaps = false;
      o.material.map.minFilter = THREE.LinearFilter;
    });
  }
  models = Object.fromEntries(loaded);
}

// O GLTFLoader remove o ponto dos nomes ("shin.L" vira "shinL").
const BONES = ['head', 'neck', 'chest', 'hips', 'spine', 'upperarmL', 'upperarmR', 'forearmL', 'forearmR', 'footL', 'footR'];
const POSED = ['spine', 'head', 'upperarmL', 'upperarmR', 'forearmL', 'forearmR'];

// Velocidade em que o pé apoiado não escorrega, medida nas próprias animações (m/s, escala 1).
export const STRIDE = { Andar: 1.0, Correr: 5.4 };
// Em que ponto de cada golpe a mão chega mais longe, também medido (fração da animação).
export const STRIKES = { Soco: 0.17, 'Soco forte': 0.40, Ataque: 0.45 };

const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const axis = new THREE.Vector3(), foot = new THREE.Vector3();
const turn = new THREE.Quaternion(), parentQ = new THREE.Quaternion(), rootQ = new THREE.Quaternion();
const D2R = Math.PI / 180;

export class ZombieModel {
  constructor(def) {
    const src = models[def.model];
    this.def = def;
    this.root = clone(src.scene);
    this.root.scale.setScalar(def.scale);
    this.materials = [];
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; // a caixa do esqueleto não acompanha a animação
      o.material = o.material.clone();
      if (def.tint) o.material.color.multiply(new THREE.Color(def.tint));
      this.materials.push(o.material);
    });
    this.bones = Object.fromEntries(BONES.map((n) => [n, this.root.getObjectByName(n)]));
    // uma sombra larga do corpo e uma escura sob cada pé: é o que prende a figura ao chão
    this.shadow = shadowBlob(1.15 * def.scale);
    this.shadow.material.opacity = 0.6;
    this.feet = ['footL', 'footR'].map((bone) => ({ bone, mesh: shadowBlob(0.36 * def.scale) }));
    this.ground = new THREE.Group().add(this.shadow, ...this.feet.map((f) => f.mesh));
    this.mixer = new THREE.AnimationMixer(this.root);
    this.clips = src.animations;
    this.flash = 0;
    // postura de zumbi por cima da animação: braços à frente (0..1+), tronco curvado e cabeça torta
    this.pose = { arms: 0, lean: 0, tilt: 0 };
    this.want = { arms: 0.3, lean: 0.15, tilt: 1 };
    this.skew = Math.random() < 0.5 ? -1 : 1; // um braço mais alto que o outro
    this.rest = new Map();
    this.play('Andar');
    this.mixer.update(Math.random());
  }

  attach(world) { world.add(this.root, this.ground); }

  play(name, { once = false, speed = 1, fade = 0.18 } = {}) {
    const clip = this.clips.find((c) => c.name === name);
    if (!clip) return 0;
    const a = this.mixer.clipAction(clip);
    if (this.action === a && !once) { a.timeScale = speed; return clip.duration * 1000; }
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    a.timeScale = speed;
    if (this.action && this.action !== a) a.crossFadeFrom(this.action, fade, false);
    a.play();
    this.action = a;
    return (clip.duration / Math.abs(speed)) * 1000;
  }

  // Anda na cadência da velocidade real: o pé apoiado fica parado no chão.
  walk(speed) { this.play('Andar', { speed: speed / (STRIDE.Andar * this.def.scale) }); }

  set speed(k) { if (this.action) this.action.timeScale = k; }

  hit() { this.flash = 1; }

  // sink: quanto o corpo está abaixo do piso; yaw: desvio em relação a encarar o jogador
  place(az, dist, { sink = 0, yaw = 0 } = {}) {
    const a = az * D2R;
    this.root.position.set(-Math.sin(a) * dist, FLOOR_Y - sink, -Math.cos(a) * dist);
    this.root.rotation.y = Math.atan2(-this.root.position.x, -this.root.position.z) + yaw;
    this.sink = sink;
  }

  // Gira um osso em torno de um eixo do corpo, seja qual for o eixo local dele.
  bend(name, ax, angle) {
    const b = this.bones[name];
    if (!b || !angle) return;
    b.parent.getWorldQuaternion(parentQ);
    axis.copy(ax).applyQuaternion(rootQ).applyQuaternion(parentQ.invert()).normalize();
    b.quaternion.premultiply(turn.setFromAxisAngle(axis, angle));
    b.updateMatrixWorld(true);
  }

  applyPose(dt) {
    const p = this.pose, k = 1 - Math.exp(-dt / 0.16);
    for (const n in p) p[n] += (this.want[n] - p[n]) * k;
    for (const n of POSED) if (this.bones[n]) this.rest.set(n, this.bones[n].quaternion.clone());
    this.root.getWorldQuaternion(rootQ);
    const t = performance.now() / 1000 + this.root.id;
    this.bend('spine', X, p.lean);
    this.bend('head', X, -p.lean * 0.7);
    this.bend('head', Z, this.skew * p.tilt * (0.22 + 0.06 * Math.sin(t * 1.7)));
    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const reach = p.arms * (s === this.skew ? 1.25 : 0.95) + Math.sin(t * 2.1 + s) * 0.05 * p.arms;
      this.bend(`upperarm${side}`, X, -reach);
      this.bend(`forearm${side}`, X, -reach * 0.22);
    }
  }

  // O mixer só reescreve o osso quando o valor muda: sem devolver a pose original, a
  // curvatura se somaria a cada quadro.
  unpose() {
    for (const [n, q] of this.rest) this.bones[n].quaternion.copy(q);
    this.rest.clear();
  }

  // Fora da tela só o relógio da animação anda; longe, ela atualiza quadro sim, quadro não.
  update(dt, { visible = true, far = false } = {}) {
    this.root.visible = this.ground.visible = visible;
    this.pending = (this.pending ?? 0) + dt;
    this.skipped = far && !this.skipped;
    this.flash = Math.max(0, this.flash - dt * 7);
    for (const m of this.materials) m.emissive?.setRGB(this.flash * 0.5, this.flash * 0.05, this.flash * 0.05);
    if (!visible || this.skipped) { this.root.updateMatrixWorld(); return; }
    this.unpose();
    this.mixer.update(this.pending);
    this.root.updateMatrixWorld();
    this.applyPose(this.pending);
    this.pending = 0;
    this.groundShadows();
  }

  groundShadows() {
    const { position: p } = this.root, up = Math.max(0, 1 - (this.sink ?? 0) / this.def.scale) * (this.fade ?? 1);
    this.shadow.position.set(p.x, FLOOR_Y + 0.006, p.z);
    this.shadow.material.opacity = 0.6 * up;
    for (const { bone, mesh } of this.feet) {
      this.bone(bone, foot);
      const lift = Math.max(0, foot.y - FLOOR_Y - 0.08 * this.def.scale);
      mesh.position.set(foot.x, FLOOR_Y + 0.008, foot.z);
      mesh.material.opacity = up * up * Math.max(0, 0.95 - lift * 6);
    }
  }

  bone(name, out) {
    const b = this.bones[name];
    return b ? b.getWorldPosition(out) : out.copy(this.root.position);
  }

  // Corpo caído: fica no chão e some aos poucos. Retorna false quando termina.
  fall(dt, elapsed) {
    Object.assign(this.want, { arms: 0, lean: 0 });
    const left = DEATH_MS - elapsed;
    this.fade = Math.max(0, Math.min(1, left / FADE_MS));
    this.update(dt);
    if (this.fade < 1) {
      for (const m of this.materials) { if (!m.transparent) { m.transparent = true; m.needsUpdate = true; } m.opacity = this.fade; }
    }
    return left > 0;
  }

  dispose() {
    for (const m of this.materials) m.dispose();
    for (const m of this.ground.children) m.material.dispose();
    this.mixer.stopAllAction();
    this.root.removeFromParent();
    this.ground.removeFromParent();
  }
}

// Um de cada modelo, opaco e desaparecendo, para preparar a GPU antes do jogo.
// Não descartar: seguram os programas prontos.
export function warmZombies() {
  return Object.keys(URLS).flatMap((model) => [false, true].map((fading) => {
    const z = new ZombieModel({ model, scale: 1 });
    if (fading) for (const m of z.materials) m.transparent = true;
    return z.root;
  })).concat(new Hole(1).mesh, shadowBlob(1));
}
