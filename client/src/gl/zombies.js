// Zumbis 3D animados (modelos do SBB GAME, reduzidos para celular). Ver CREDITOS.md.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { glowTexture } from './geo.js';
import magro from '../assets/zumbi_magro.glb?url';
import mulher from '../assets/zumbi_mulher.glb?url';
import terno from '../assets/zumbi_terno.glb?url';

const URLS = { magro, mulher, terno };
export const FLOOR_Y = -1.5; // altura média do celular na mão
const DEATH_MS = 3200;
const FADE_MS = 700;

let models;
let shadowMat;
export async function loadZombies() {
  if (models) return;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const loaded = await Promise.all(Object.entries(URLS).map(async ([k, url]) => [k, await loader.loadAsync(url)]));
  shadowMat = new THREE.MeshBasicMaterial({ map: glowTexture([[0, 'rgba(0,0,0,0.62)'], [0.5, 'rgba(0,0,0,0.35)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false });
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
const BONES = ['head', 'neck', 'chest', 'hips', 'shinL', 'shinR', 'footL', 'footR'];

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
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), shadowMat);
    this.shadow.position.y = 0.01;
    this.root.add(this.shadow);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.clips = src.animations;
    this.flash = 0;
    this.play(def.run ? 'Correr' : 'Andar', { speed: def.animSpeed ?? 1 });
    this.mixer.update(Math.random());
  }

  play(name, { once = false, speed = 1, fade = 0.18 } = {}) {
    const clip = this.clips.find((c) => c.name === name);
    if (!clip) return 0;
    const a = this.mixer.clipAction(clip);
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    a.timeScale = speed;
    if (this.action && this.action !== a) a.crossFadeFrom(this.action, fade, false);
    a.play();
    this.action = a;
    return (clip.duration / speed) * 1000;
  }

  hit() { this.flash = 1; }

  place(az, dist) {
    const a = (az * Math.PI) / 180;
    this.root.position.set(-Math.sin(a) * dist, FLOOR_Y, -Math.cos(a) * dist);
    this.root.rotation.y = Math.atan2(-this.root.position.x, -this.root.position.z);
  }

  // Fora da tela só o relógio da animação anda; longe, ela atualiza quadro sim, quadro não.
  update(dt, { visible = true, far = false } = {}) {
    this.root.visible = visible;
    this.pending = (this.pending ?? 0) + dt;
    this.skipped = far && !this.skipped;
    if (visible && !this.skipped) { this.mixer.update(this.pending); this.pending = 0; }
    this.flash = Math.max(0, this.flash - dt * 7);
    for (const m of this.materials) m.emissive?.setRGB(this.flash * 0.5, this.flash * 0.05, this.flash * 0.05);
    this.root.updateMatrixWorld();
  }

  bone(name, out) {
    const b = this.bones[name];
    return b ? b.getWorldPosition(out) : out.copy(this.root.position);
  }

  // Corpo caído: fica no chão e some aos poucos. Retorna false quando termina.
  fall(dt, elapsed) {
    this.update(dt);
    const left = DEATH_MS - elapsed;
    if (left < FADE_MS) {
      for (const m of this.materials) { if (!m.transparent) { m.transparent = true; m.needsUpdate = true; } m.opacity = Math.max(0, left / FADE_MS); }
      this.shadow.visible = false;
    }
    return left > 0;
  }

  dispose() {
    for (const m of this.materials) m.dispose();
    this.mixer.stopAllAction();
    this.shadow.geometry.dispose();
    this.root.removeFromParent();
  }
}

// Um de cada modelo, opaco e desaparecendo, para preparar a GPU antes do jogo.
// Não descartar: seguram os programas prontos.
export function warmZombies() {
  return Object.keys(URLS).flatMap((model) => [false, true].map((fading) => {
    const z = new ZombieModel({ model, scale: 1 });
    if (fading) for (const m of z.materials) m.transparent = true;
    return z.root;
  }));
}
