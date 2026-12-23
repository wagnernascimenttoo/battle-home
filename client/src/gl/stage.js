// Palco 3D único do jogo: um canvas WebGL transparente entre a câmera e o HUD.
// Duas cenas: o mundo (drones, zumbis) e a arma em primeira pessoa, desenhada por cima.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Particles } from './particles.js';
import { quality } from '../quality.js';
import { floorMask } from './floor.js';

export const STANDING = 1.5, SEATED = 1.1; // altura do celular na mão, em metros
export let FLOOR_Y = -STANDING;             // muda com a postura escolhida no modo solo
const tint = new THREE.Color();

// mundo do giroscópio (x leste, y norte, z cima) -> three (y cima, -z norte)
export function toThree(v, scale = 1, out = new THREE.Vector3()) {
  return out.set(v[0] * scale, v[2] * scale, -v[1] * scale);
}

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.world = new THREE.Scene();
    this.view = new THREE.Scene();
    this.lights = [];
    for (const s of [this.world, this.view]) {
      s.environment = env;
      const hemi = new THREE.HemisphereLight(0xffffff, 0x4a4640, 1);
      const key = new THREE.DirectionalLight(0xffffff, 1.6);
      key.position.set(-1, 3, 2);
      s.add(hemi, key);
      this.lights.push({ scene: s, hemi, key });
    }
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 60);
    this.viewCamera = new THREE.PerspectiveCamera(48, 1, 0.01, 5);
    this.particles = new Particles(this.world);
    this.floor = floorMask();
    this.world.add(this.floor);
    this.light = { r: 0.6, g: 0.6, b: 0.6 }; // cor média do ambiente, medida fora daqui
    this._m = new THREE.Matrix4();
  }

  // R: matriz aparelho -> mundo do giroscópio, linha a linha
  setOrientation(R) {
    this._m.set(R[0], R[1], R[2], 0, R[6], R[7], R[8], 0, -R[3], -R[4], -R[5], 0, 0, 0, 0, 1);
    this.camera.quaternion.setFromRotationMatrix(this._m);
    this.camera.updateMatrixWorld();
  }

  // height: altura do celular; mask: esconder o que estiver abaixo do piso
  setFloor(height = STANDING, mask = false) {
    FLOOR_Y = -height;
    this.floor.position.y = FLOOR_Y - 0.015;
    this.floor.visible = mask;
  }

  setFov(fov) { this.fov = fov; }

  setLight(light) { if (light) this.light = light; }

  // Ilumina os modelos com a cor e o brilho médios do ambiente visto pela câmera.
  applyLight(dt) {
    const { r, g, b } = this.light;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const max = Math.max(r, g, b, 0.05);
    const k = Math.min(1, dt * 3);
    const level = 0.35 + 1.15 * lum;
    tint.setRGB(0.5 + 0.5 * r / max, 0.5 + 0.5 * g / max, 0.5 + 0.5 * b / max);
    for (const l of this.lights) {
      l.hemi.color.lerp(tint, k);
      l.hemi.intensity += (level * 0.8 - l.hemi.intensity) * k;
      l.key.intensity += (level * 1.25 - l.key.intensity) * k;
      l.scene.environmentIntensity += (level * 0.8 - l.scene.environmentIntensity) * k;
    }
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, dpr = this.dprOverride ?? quality.dpr('gl');
    if (!w || !h) return;
    if (this.w !== w || this.h !== h || this.appliedDpr !== dpr || this.appliedFov !== this.fov) {
      Object.assign(this, { w, h, appliedDpr: dpr, appliedFov: this.fov });
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = this.viewCamera.aspect = w / h;
      if (this.fov) this.camera.fov = this.fov;
      // na horizontal a arma ocuparia a tela inteira: abre o campo de visão dela
      this.viewCamera.fov = w > h ? 40 : 48;
      this.camera.updateProjectionMatrix();
      this.viewCamera.updateProjectionMatrix();
      this.particles.setScale((h * dpr / 2) / Math.tan((this.camera.fov * Math.PI) / 360));
    }
  }

  // Compila os programas da GPU e envia as malhas antes de o jogo valer. Sem isso, cada
  // inimigo ou efeito novo congelava a tela na primeira aparição.
  async warm(objects = [], viewObjects = []) {
    this.resize();
    const world = new THREE.Group(), view = new THREE.Group();
    world.position.set(0, 0, -4).applyQuaternion(this.camera.quaternion);
    view.position.z = -1;
    for (const o of objects) world.add(o);
    for (const o of viewObjects) view.add(o);
    this.world.add(world);
    this.view.add(view);
    this.particles.points.visible = true;
    await Promise.all([this.renderer.compileAsync(this.world, this.camera), this.renderer.compileAsync(this.view, this.viewCamera)]);
    this.draw();
    world.removeFromParent();
    view.removeFromParent();
    this.particles.clear();
    this.renderer.clear();
  }

  draw() {
    this.renderer.clear();
    this.renderer.render(this.world, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.view, this.viewCamera);
  }

  render(dt) {
    this.resize();
    this.applyLight(dt);
    this.particles.update(dt);
    this.draw();
  }

  clear() {
    this.particles.clear();
    this.renderer.clear();
  }
}
