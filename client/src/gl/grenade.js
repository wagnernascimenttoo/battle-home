// Granada estilo "abacaxi" original, montada em código, linha de arremesso, área e explosão.
import * as THREE from 'three';
import { BLAST_CORE } from '@shared/rules.js';
import { box, merged, noiseTexture } from './geo.js';

const OLIVE = new THREE.Color(0x474a2c), GROOVE = new THREE.Color(0x1d1f12), STRIPE = new THREE.Color(0xd9a514);

// Corpo ovalado com os gomos em relevo. Altura total ~9 cm, centro na origem.
function bodyGeometry() {
  const g = new THREE.SphereGeometry(1, 56, 34);
  const p = g.attributes.position, colors = new Float32Array(p.count * 3), c = new THREE.Color();
  const COLS = 8, ROWS = 5;
  const wall = (x) => Math.min(1, Math.abs(((x % 1) + 1) % 1 - 0.5) < 0.38 ? 1 : (0.5 - Math.abs(((x % 1) + 1) % 1 - 0.5)) / 0.12);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i));
    const flat = Math.sqrt(Math.max(0, 1 - y * y)) ** 0.72;
    const band = y > -0.86 && y < 0.72;
    const raised = band ? Math.min(wall((a / (2 * Math.PI)) * COLS), wall(((y + 0.86) / 1.58) * ROWS)) : 0.35;
    const r = 0.0285 * flat * (y > 0 ? 1 - 0.12 * y : 1) * (0.89 + 0.11 * raised);
    p.setXYZ(i, Math.cos(a) * r, y * 0.043, Math.sin(a) * r);
    if (y > 0.76 && y < 0.93) c.copy(STRIPE); else c.copy(GROOVE).lerp(OLIVE, 0.25 + 0.75 * raised);
    c.toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

let parts;
function shared() {
  if (parts) return parts;
  const grain = noiseTexture({ base: 200, spread: 24, seed: 51 });
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x777a78, metalness: 0.85, roughness: 0.5, roughnessMap: grain });
  const cyl = (r0, r1, h, y, seg = 18) => new THREE.CylinderGeometry(r0, r1, h, seg).translate(0, y, 0);
  parts = {
    body: new THREE.Mesh(bodyGeometry(), paint),
    fuze: merged([cyl(0.0115, 0.0125, 0.010, 0.045), cyl(0.0095, 0.0095, 0.012, 0.055), box(0.017, 0.010, 0.022, 0, 0.064, 0.001)], steel),
    // alavanca (desce rente ao corpo) e argola do pino: saem quando ela é arremessada
    safety: merged([
      box(0.013, 0.0022, 0.030, 0, 0.070, 0.008),
      box(0.013, 0.0022, 0.026, 0, 0.0625, 0.0295, 0.70),
      box(0.012, 0.050, 0.0020, 0, 0.030, 0.0385, 0.04),
      new THREE.TorusGeometry(0.0125, 0.0014, 8, 26).rotateY(Math.PI / 2).translate(0.013, 0.052, -0.006),
      new THREE.CylinderGeometry(0.0014, 0.0014, 0.028, 8).rotateZ(Math.PI / 2).translate(0, 0.064, -0.003),
    ], steel),
  };
  return parts;
}

export function buildGrenade({ armed = false } = {}) {
  const s = shared(), g = new THREE.Group();
  g.add(s.body.clone(), s.fuze.clone());
  if (!armed) g.add(s.safety.clone());
  return g;
}

const COLOR_HEAD = '#include <colorspace_fragment>';

// Fita sempre de frente para o jogador, com largura constante na tela e traços que correm
// na direção do arremesso.
const SEGMENTS = 30;
export class ThrowLine {
  constructor() {
    const n = (SEGMENTS + 1) * 2, g = new THREE.BufferGeometry(), index = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.run = new THREE.BufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('run', this.run);
    for (let i = 0; i < SEGMENTS; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    g.setIndex(index);
    this.uniforms = { color: { value: new THREE.Color() }, time: { value: 0 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
      vertexShader: 'attribute vec2 run; varying vec2 vRun; void main() { vRun = run; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 color; uniform float time; varying vec2 vRun;
        void main() {
          float dash = smoothstep(0.30, 0.38, abs(fract(vRun.x * 2.2 - time * 2.4) - 0.5) + 0.12);
          float edge = 1.0 - smoothstep(0.55, 1.0, abs(vRun.y));
          gl_FragColor = vec4(mix(vec3(0.0), color, edge), (0.35 + 0.65 * dash) * smoothstep(0.0, 0.5, vRun.x) * (0.45 + 0.5 * edge));
          ${COLOR_HEAD}
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    this.p = new THREE.Vector3(); this.q = new THREE.Vector3(); this.side = new THREE.Vector3();
  }

  // at(k, out): ponto da curva, k de 0 a 1
  set(at, color, t) {
    const { p, q, side } = this;
    let len = 0;
    at(0, q);
    for (let i = 0; i <= SEGMENTS; i++) {
      at(i / SEGMENTS, p);
      if (i) len += p.distanceTo(q); else at(1 / SEGMENTS, q).sub(p).negate().add(p);
      side.copy(p).sub(q).cross(p).normalize().multiplyScalar(0.0075 * p.length());
      this.pos.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z);
      this.pos.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z);
      this.run.setXY(i * 2, len, 1);
      this.run.setXY(i * 2 + 1, len, -1);
      q.copy(p);
    }
    this.pos.needsUpdate = this.run.needsUpdate = true;
    this.uniforms.color.value.set(color);
    this.uniforms.time.value = (t / 1000) % 1000;
    this.mesh.visible = true;
  }
}

// Disco que mostra a área atingida: borda, miolo de dano cheio e preenchimento leve.
export class BlastArea {
  constructor() {
    this.uniforms = { color: { value: new THREE.Color() }, core: { value: BLAST_CORE }, time: { value: 0 }, alpha: { value: 1 }, fill: { value: 1 } };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 color; uniform float core, time, alpha, fill; varying vec2 vP;
        void main() {
          float r = length(vP);
          if (r > 1.0) discard;
          float rim = smoothstep(0.93, 0.955, r) * (1.0 - smoothstep(0.98, 1.0, r));
          float ticks = step(0.75, fract(atan(vP.y, vP.x) * 7.6394 + time * 0.4)) * step(0.90, r) * step(r, 0.935);
          float inner = 1.0 - smoothstep(0.0, 0.02, abs(r - core));
          float wave = smoothstep(0.12, 0.0, abs(r - fract(time * 0.8))) * 0.16 * (1.0 - r);
          gl_FragColor = vec4(color, alpha * min(1.0, fill * (0.12 + 0.12 * step(r, core)) + rim * 0.95 + ticks * 0.6 + inner * 0.55 + wave));
          ${COLOR_HEAD}
        }`,
    }));
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
  }

  // facing: quaternion da câmera quando a explosão é no ar (drone)
  set(at, spec, color, t, { facing = null, alpha = 1 } = {}) {
    const m = this.mesh;
    m.position.set(at.x, at.y + (facing ? 0 : 0.03), at.z);
    if (facing) m.quaternion.copy(facing); else m.rotation.set(-Math.PI / 2, 0, 0);
    m.scale.setScalar(spec.radius);
    this.uniforms.color.value.set(color);
    this.uniforms.time.value = (t / 1000) % 1000;
    this.uniforms.alpha.value = alpha;
    this.uniforms.fill.value = facing ? 0.4 : 1; // de frente cobriria a tela de cor
    m.visible = true;
  }
}

// Onda de choque: anel que abre em menos de meio segundo.
export class Shockwave {
  constructor() {
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.visible = false;
    this.life = 0;
  }

  fire(at, radius, facing, soft) {
    this.mesh.position.set(at.x, at.y + 0.05, at.z);
    if (facing) this.mesh.quaternion.copy(facing); else this.mesh.rotation.set(-Math.PI / 2, 0, 0);
    Object.assign(this, { life: 1, radius, soft });
  }

  update(dt) {
    this.life = Math.max(0, this.life - dt / 0.4);
    this.mesh.visible = this.life > 0;
    this.mesh.scale.setScalar(this.radius * (1 - this.life ** 2) || 0.01);
    this.mesh.material.opacity = this.life * (this.soft ? 0.15 : 0.5);
  }
}

export function explosion(particles, at, k, soft) {
  particles.spawn(at, { size: 1.6 * k, grow: 2.4 * k, life: 0.2, color: 0xfff0c8, additive: true, alpha: soft ? 0.25 : 1 });
  particles.burst(at, 12, { vel: [0, 1.2, 0], spread: 2.1 * k, size: 0.7 * k, grow: 1.1 * k, life: 0.5, color: 0xff7a22, additive: true, alpha: soft ? 0.4 : 0.85 });
  particles.burst(at, 11, { vel: [0, 0.9, 0], spread: 1.2 * k, size: 0.8 * k, grow: 1.9 * k, life: 1.7, color: 0x2a2826, alpha: 0.75, map: 'puff' });
  particles.burst(at, 16, { vel: [0, 2.6, 0], spread: 5 * k, size: 0.06, life: 0.7, color: 0xffc46b, additive: true, gravity: 9 });
  particles.burst(at, 8, { vel: [0, 3, 0], spread: 2.6 * k, size: 0.08, life: 0.9, color: 0x17150f, gravity: 10 });
}
