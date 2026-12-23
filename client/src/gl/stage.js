// Palco 3D único do jogo: um canvas WebGL transparente entre a câmera e o HUD.
// Duas cenas: o mundo (drones, zumbis) e a arma em primeira pessoa, desenhada por cima.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Particles } from './particles.js';

const MAX_DPR = 2, MIN_DPR = 0.9;
const LIGHT_SAMPLE_MS = 400;

// mundo do giroscópio (x leste, y norte, z cima) -> three (y cima, -z norte)
export function toThree(v, scale = 1, out = new THREE.Vector3()) {
  return out.set(v[0] * scale, v[2] * scale, -v[1] * scale);
}

export class Stage {
  constructor(canvas, video) {
    this.canvas = canvas;
    this.video = video;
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
    this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    this.frameAvg = 16;
    this.frames = 0;
    this.light = { r: 0.6, g: 0.6, b: 0.6 };
    this.lastSample = 0;
    this.probe = document.createElement('canvas');
    this.probe.width = this.probe.height = 8;
    this.probeCtx = this.probe.getContext('2d', { willReadFrequently: true });
    this._m = new THREE.Matrix4();
  }

  // R: matriz aparelho -> mundo do giroscópio, linha a linha
  setOrientation(R) {
    this._m.set(R[0], R[1], R[2], 0, R[6], R[7], R[8], 0, -R[3], -R[4], -R[5], 0, 0, 0, 0, 1);
    this.camera.quaternion.setFromRotationMatrix(this._m);
    this.camera.updateMatrixWorld();
  }

  setFov(fov) { this.fov = fov; }

  // Ilumina os modelos com a cor e o brilho médios do ambiente visto pela câmera.
  sampleLight(t) {
    if (t - this.lastSample < LIGHT_SAMPLE_MS || this.video.readyState < 2) return;
    this.lastSample = t;
    try {
      this.probeCtx.drawImage(this.video, 0, 0, 8, 8);
      const d = this.probeCtx.getImageData(0, 0, 8, 8).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      const n = (d.length / 4) * 255;
      this.light = { r: r / n, g: g / n, b: b / n };
    } catch { /* mantém a última leitura */ }
  }

  applyLight(dt) {
    const { r, g, b } = this.light;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const max = Math.max(r, g, b, 0.05);
    const k = Math.min(1, dt * 3);
    const level = 0.35 + 1.15 * lum;
    for (const l of this.lights) {
      l.hemi.color.lerp(new THREE.Color(0.5 + 0.5 * r / max, 0.5 + 0.5 * g / max, 0.5 + 0.5 * b / max), k);
      l.hemi.intensity += (level * 0.8 - l.hemi.intensity) * k;
      l.key.intensity += (level * 1.25 - l.key.intensity) * k;
      l.scene.environmentIntensity += (level * 0.8 - l.scene.environmentIntensity) * k;
    }
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this.w !== w || this.h !== h || this.appliedDpr !== this.dpr || this.appliedFov !== this.fov) {
      Object.assign(this, { w, h, appliedDpr: this.dpr, appliedFov: this.fov });
      this.renderer.setPixelRatio(this.dpr);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = this.viewCamera.aspect = w / h;
      if (this.fov) this.camera.fov = this.fov;
      // na horizontal a arma ocuparia a tela inteira: abre o campo de visão dela
      this.viewCamera.fov = w > h ? 40 : 48;
      this.camera.updateProjectionMatrix();
      this.viewCamera.updateProjectionMatrix();
    }
  }

  // Aparelho engasgando: baixa a resolução do 3D em vez de derrubar os quadros.
  adapt(dtMs) {
    this.frameAvg += (dtMs - this.frameAvg) * 0.05;
    if (++this.frames < 90) return;
    if (this.frameAvg > 24 && this.dpr > MIN_DPR) {
      this.dpr = Math.max(MIN_DPR, this.dpr * 0.8);
      this.frames = 0;
    }
  }

  render(dt, t) {
    this.resize();
    this.adapt(dt * 1000);
    this.sampleLight(t);
    this.applyLight(dt);
    this.particles.update(dt);
    this.renderer.clear();
    this.renderer.render(this.world, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.view, this.viewCamera);
  }

  clear() {
    this.particles.clear();
    this.renderer.clear();
  }
}
