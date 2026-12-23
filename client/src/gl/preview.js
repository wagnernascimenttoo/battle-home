// Vitrine giratória do Arsenal. Tem renderizador próprio, solto ao sair da tela,
// e só desenha quando algo muda.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildWeapon } from './viewmodel.js';
import { applySkin } from './skins.js';

const FRAME = {
  deagle: { center: [0, -0.048, -0.122], size: 0.31 },
  m4: { center: [0, -0.045, -0.172], size: 0.76 },
  pistol: { center: [0, -0.052, -0.085], size: 0.31 },
  smg: { center: [0, -0.050, -0.111], size: 0.60 },
  rifle: { center: [0, -0.012, -0.155], size: 0.76 },
  shotgun: { center: [0, -0.025, -0.112], size: 0.66 },
};
const SIDE = Math.PI / 2 - 0.15; // de lado, cano para a esquerda

export class WeaponPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environmentIntensity = 0.65;
    const key = new THREE.DirectionalLight(0xffffff, 1.3), rim = new THREE.DirectionalLight(0x9fc4ff, 2.2);
    key.position.set(1, 3, 2);
    rim.position.set(-2, 1.5, -2);
    this.scene.add(key, rim);
    this.camera = new THREE.PerspectiveCamera(24, 1, 0.05, 10);
    this.turn = new THREE.Group();
    this.scene.add(this.turn);
    this.guns = {};
    this.angle = SIDE;
    this.touched = false;
    this.tilt = 0.12;
    this.drag = null;
    this.onDown = (e) => { this.touched = true; this.drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); };
    this.onMove = (e) => {
      if (!this.drag) return;
      this.angle += (e.clientX - this.drag.x) * 0.01;
      this.tilt = Math.max(-0.6, Math.min(0.9, this.tilt + (e.clientY - this.drag.y) * 0.008));
      this.drag = { x: e.clientX, y: e.clientY };
    };
    this.onUp = () => { this.drag = null; };
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    this.last = 0;
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  async show(id, skin) {
    this.wanted = `${id}:${skin}`;
    this.guns[id] ??= buildWeapon(id, skin);
    const parts = await this.guns[id];
    if (this.wanted !== `${id}:${skin}` || this.dead) return;
    if (parts.skin !== skin) { applySkin(parts.slots, id, skin); parts.skin = skin; }
    parts.hands.left.visible = parts.hands.right.visible = false;
    this.turn.clear();
    this.turn.add(parts.gun);
    parts.gun.position.fromArray(FRAME[id].center).negate();
    this.size = FRAME[id].size;
  }

  loop(t) {
    this.raf = requestAnimationFrame((tt) => this.loop(tt));
    if (t - this.last < 30) return; // 30 qps bastam aqui
    this.last = t;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || !this.size) return;
    if (!this.touched) this.angle = SIDE + Math.sin(t / 1800) * 0.45; // balança até a pessoa girar
    if (this.w !== w || this.h !== h) { this.w = w; this.h = h; this.renderer.setSize(w, h, false); }
    this.camera.aspect = w / h;
    this.camera.position.z = (this.size * 0.56) / (Math.tan((this.camera.fov * Math.PI) / 360) * Math.min(this.camera.aspect, 1.75));
    this.camera.updateProjectionMatrix();
    this.turn.rotation.set(this.tilt, this.angle, 0);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    for (const [k, f] of [['pointerdown', this.onDown], ['pointermove', this.onMove], ['pointerup', this.onUp], ['pointercancel', this.onUp]]) this.canvas.removeEventListener(k, f);
    this.scene.environment.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
