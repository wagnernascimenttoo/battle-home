// Partículas (fumaça, fogo, faíscas, respingos) em uma única chamada de desenho.
import * as THREE from 'three';
import { glowTexture } from './geo.js';
import { quality } from '../quality.js';

const MAX = 90;

// Alfa pré-multiplicado: com `add` = 1 a cor soma ao fundo; com 0, cobre. Assim brilho e
// fumaça convivem no mesmo lote, sem trocar o modo de mistura.
const VERTEX = `
  attribute float size; attribute vec4 tint; attribute vec2 kind;
  uniform float px;
  varying vec4 vTint; varying vec2 vKind;
  void main() {
    vTint = tint; vKind = kind;
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = size > 0.0 ? projectionMatrix * p : vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = size * px / max(0.05, -p.z);
  }`;
const FRAGMENT = `
  uniform sampler2D glow, puff;
  varying vec4 vTint; varying vec2 vKind;
  void main() {
    float a = (vKind.y > 0.5 ? texture2D(puff, gl_PointCoord).a : texture2D(glow, gl_PointCoord).a) * vTint.a;
    gl_FragColor = vec4(vTint.rgb, 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vKind.x));
  }`;

const color = new THREE.Color();

export class Particles {
  constructor(scene) {
    const tex = {
      glow: glowTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']], 64),
      puff: glowTexture([[0, 'rgba(255,255,255,0.55)'], [0.5, 'rgba(255,255,255,0.28)'], [1, 'rgba(255,255,255,0)']], 64),
    };
    const g = new THREE.BufferGeometry();
    const attr = (n) => new THREE.BufferAttribute(new Float32Array(MAX * n), n).setUsage(THREE.DynamicDrawUsage);
    this.attrs = { position: attr(3), size: attr(1), tint: attr(4), kind: attr(2) };
    for (const [k, a] of Object.entries(this.attrs)) g.setAttribute(k, a);
    this.uniforms = { glow: { value: tex.glow }, puff: { value: tex.puff }, px: { value: 1 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms,
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
    this.pool = Array.from({ length: MAX }, () => ({ life: 0, v: new THREE.Vector3() }));
    this.next = 0;
    this.alive = 0;
  }

  // pxPerUnit: pixels que 1 m ocupa a 1 m de distância
  setScale(pxPerUnit) { this.uniforms.px.value = pxPerUnit; }

  spawn(pos, { vel = [0, 0, 0], spread = 0, size = 0.1, grow = 0, life = 0.6, color: c = 0xffffff, alpha = 1, additive = false, gravity = 0, map = 'glow' }) {
    const i = this.next, p = this.pool[i], a = this.attrs;
    this.next = (this.next + 1) % MAX;
    const j = () => (Math.random() - 0.5) * 2 * spread;
    p.v.set(vel[0] + j(), vel[1] + j(), vel[2] + j());
    Object.assign(p, { life, max: life, size, grow, alpha, gravity });
    color.set(c);
    a.position.setXYZ(i, pos.x, pos.y, pos.z);
    a.tint.setXYZW(i, color.r, color.g, color.b, alpha);
    a.kind.setXY(i, additive ? 1 : 0, map === 'puff' ? 1 : 0);
    a.size.setX(i, size);
    this.alive = Math.max(this.alive, 1);
  }

  burst(pos, n, opts) {
    n = Math.max(2, Math.round(n * quality.spec.particles));
    for (let i = 0; i < n; i++) this.spawn(pos, opts);
  }

  update(dt) {
    this.points.visible = this.alive > 0;
    if (!this.alive) return;
    const { position: P, size: S, tint: T } = this.attrs;
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      const p = this.pool[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { S.array[i] = 0; continue; }
      alive++;
      p.v.y -= p.gravity * dt;
      P.array[i * 3] += p.v.x * dt; P.array[i * 3 + 1] += p.v.y * dt; P.array[i * 3 + 2] += p.v.z * dt;
      const k = p.life / p.max;
      S.array[i] = p.size + p.grow * (1 - k);
      T.array[i * 4 + 3] = p.alpha * k;
    }
    this.alive = alive;
    for (const a of Object.values(this.attrs)) a.needsUpdate = true;
  }

  clear() { for (const p of this.pool) p.life = 0; this.attrs.size.array.fill(0); this.attrs.size.needsUpdate = true; this.alive = 0; this.points.visible = false; }
}
