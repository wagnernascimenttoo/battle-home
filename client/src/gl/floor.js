// O chão real no mundo 3D: tampa que esconde o que está abaixo dele, contorno marcado pelo
// jogador, sombras de contato e o buraco de onde os zumbis saem.
import * as THREE from 'three';
import { BINS } from '../arena.js';
import { glowTexture } from './geo.js';

const RAD = (Math.PI * 2) / BINS;
const WALL = 0.10; // altura da borda luminosa, em metros

// Escreve só na profundidade: a câmera continua aparecendo, mas pernas e drones abaixo do
// piso somem atrás dele. Custa um plano liso, sem recompilar os materiais dos inimigos.
export function floorMask() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ colorWrite: false }));
  m.renderOrder = -10;
  m.visible = false;
  return m;
}

// Área marcada: piso pintado e uma borda acesa onde ele acaba.
export class ArenaMesh {
  constructor() {
    const n = BINS * 9; // por faixa: 1 triângulo de piso + 2 de borda
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const tint = new Float32Array(n * 4), c = new THREE.Color('#19e3b1');
    const alpha = [0.10, 0.34, 0.34, 0.95, 0.95, 0, 0.95, 0, 0];
    for (let i = 0; i < n; i++) tint.set([c.r, c.g, c.b, alpha[i % 9]], i * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.pos);
    g.setAttribute('color', new THREE.BufferAttribute(tint, 4));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.dot = new THREE.Mesh(
      new THREE.RingGeometry(0.07, 0.10, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }),
    );
    this.dot.visible = false;
    this.root = new THREE.Group().add(this.mesh, this.dot);
  }

  update(arena, floorY) {
    this.root.position.y = floorY + 0.01;
    if (this.version === arena.version && this.arena === arena) return;
    this.version = arena.version;
    this.arena = arena;
    const at = (i, r) => [-Math.sin(i * RAD) * r, -Math.cos(i * RAD) * r];
    for (let i = 0; i < BINS; i++) {
      const j = (i + 1) % BINS;
      const open = arena.reach[i] && arena.reach[j];
      const [ax, az] = at(i, open ? arena.reach[i] : 0), [bx, bz] = at(j, open ? arena.reach[j] : 0);
      const w = open ? WALL : 0;
      this.pos.array.set([
        0, 0, 0, ax, 0, az, bx, 0, bz,
        ax, 0, az, bx, 0, bz, ax, w, az,
        bx, 0, bz, bx, w, bz, ax, w, az,
      ], i * 27);
    }
    this.pos.needsUpdate = true;
  }

  // Anel no ponto do chão sob a mira.
  aim(p) {
    this.dot.visible = !!p;
    if (!p) return;
    const a = (p.az * Math.PI) / 180;
    this.dot.position.set(-Math.sin(a) * p.dist, 0.005, -Math.cos(a) * p.dist);
  }

  dispose() {
    this.root.removeFromParent();
    for (const m of [this.mesh, this.dot]) { m.geometry.dispose(); m.material.dispose(); }
  }
}

let blob;
export function shadowBlob(size) {
  blob ??= {
    geo: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    map: glowTexture([[0, 'rgba(0,0,0,0.85)'], [0.35, 'rgba(0,0,0,0.5)'], [0.7, 'rgba(0,0,0,0.14)'], [1, 'rgba(0,0,0,0)']]),
  };
  const m = new THREE.Mesh(blob.geo, new THREE.MeshBasicMaterial({ map: blob.map, transparent: true, depthWrite: false }));
  m.scale.setScalar(size);
  return m;
}

// Buraco com a borda quebrada e terra em volta, pintado uma vez em código.
let hole;
function holeTexture() {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  let s = 77;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.translate(S / 2, S / 2);
  const blot = (r, rough, fill) => {
    g.beginPath();
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2, k = r * (1 - rough + rnd() * rough * 2);
      g.lineTo(Math.cos(a) * k, Math.sin(a) * k);
    }
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  blot(92, 0.10, 'rgba(70,54,40,0.55)');
  blot(76, 0.10, '#4d3c2c');
  blot(64, 0.13, '#2a2018');
  const deep = g.createRadialGradient(0, 0, 8, 0, 0, 60);
  deep.addColorStop(0, '#000');
  deep.addColorStop(0.75, '#060403');
  deep.addColorStop(1, '#1b130d');
  blot(55, 0.12, deep);
  // rachaduras e torrões soltos
  g.lineCap = 'round';
  for (let i = 0; i < 11; i++) {
    let a = (i / 11) * Math.PI * 2 + rnd() * 0.4, r = 62;
    g.beginPath();
    g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    for (let k = 0; k < 3; k++) { r += 10 + rnd() * 10; a += (rnd() - 0.5) * 0.28; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.strokeStyle = 'rgba(12,8,5,0.75)';
    g.lineWidth = 1.2 + rnd() * 2.2;
    g.stroke();
  }
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2, r = 62 + rnd() * 50;
    g.beginPath();
    g.arc(Math.cos(a) * r, Math.sin(a) * r, 1 + rnd() * 4.5, 0, Math.PI * 2);
    g.fillStyle = rnd() < 0.5 ? '#5b4735' : '#33271c';
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Hole {
  constructor(size) {
    hole ??= { geo: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), map: holeTexture() };
    this.mesh = new THREE.Mesh(hole.geo, new THREE.MeshBasicMaterial({ map: hole.map, transparent: true, depthWrite: false }));
    this.mesh.renderOrder = -1; // antes das sombras
    this.mesh.rotation.y = Math.random() * Math.PI * 2;
    this.size = size;
    this.age = 0;
    this.closing = 0;
  }

  // Abre, espera o zumbi sair e se fecha. Devolve false quando some.
  update(dt) {
    this.age += dt;
    if (this.done) this.closing += dt;
    const grow = Math.min(1, this.age / 0.45);
    this.mesh.scale.setScalar(this.size * (1 - (1 - grow) ** 3) || 0.01);
    this.mesh.material.opacity = Math.max(0, 1 - Math.max(0, this.closing - 0.8) / 0.9);
    if (this.closing < 1.7) return true;
    this.dispose();
    return false;
  }

  dispose() { this.mesh.material.dispose(); this.mesh.removeFromParent(); }
}
