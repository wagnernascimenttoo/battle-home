// Partículas em sprites reaproveitados: fumaça, fogo, faíscas e respingos.
import * as THREE from 'three';
import { glowTexture } from './geo.js';

const MAX = 90;

export class Particles {
  constructor(scene) {
    this.tex = {
      glow: glowTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]),
      puff: glowTexture([[0, 'rgba(255,255,255,0.55)'], [0.5, 'rgba(255,255,255,0.28)'], [1, 'rgba(255,255,255,0)']]),
    };
    this.pool = Array.from({ length: MAX }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, transparent: true, depthWrite: false }));
      s.visible = false;
      scene.add(s);
      return { s, life: 0, v: new THREE.Vector3() };
    });
    this.next = 0;
  }

  spawn(pos, { vel = [0, 0, 0], spread = 0, size = 0.1, grow = 0, life = 0.6, color = 0xffffff, alpha = 1, additive = false, gravity = 0, map = 'glow' }) {
    const p = this.pool[this.next];
    this.next = (this.next + 1) % MAX;
    const j = () => (Math.random() - 0.5) * 2 * spread;
    p.v.set(vel[0] + j(), vel[1] + j(), vel[2] + j());
    Object.assign(p, { life, max: life, size, grow, alpha, gravity });
    const m = p.s.material;
    m.map = this.tex[map];
    m.color.set(color);
    m.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.s.position.copy(pos);
    p.s.visible = true;
    this.apply(p);
  }

  burst(pos, n, opts) { for (let i = 0; i < n; i++) this.spawn(pos, opts); }

  apply(p) {
    const k = p.life / p.max;
    p.s.scale.setScalar(p.size + p.grow * (1 - k));
    p.s.material.opacity = p.alpha * k;
  }

  update(dt) {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.s.visible = false; continue; }
      p.v.y -= p.gravity * dt;
      p.s.position.addScaledVector(p.v, dt);
      this.apply(p);
    }
  }

  clear() { for (const p of this.pool) { p.life = 0; p.s.visible = false; } }
}
