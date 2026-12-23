// Utilitários de modelagem procedural: tudo vira geometria não indexada com UV por projeção,
// para poder fundir peças do mesmo material em uma única chamada de desenho.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UV_SCALE = 14; // repetições de textura por metro

export function boxUV(geo, scale = UV_SCALE) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [z, x] : [x, y];
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  return g;
}

export function merged(parts, material, scale) {
  return new THREE.Mesh(mergeGeometries(parts.map((p) => boxUV(p, scale))), material);
}

export function box(w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
}

export function shape(points) {
  const s = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

// Perfil lateral: pontos em [distância à frente, altura], extrudado na largura (X). Frente = -Z.
export function sideProfile(points, width, bevel = 0.001, holes = []) {
  const s = Array.isArray(points) ? shape(points) : points;
  s.holes.push(...holes);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 10,
  });
  return g.translate(0, 0, -(width - bevel * 2) / 2).rotateY(Math.PI / 2);
}

// Seção transversal em [x, y], extrudada de `from` até `to` metros à frente.
export function crossSection(points, from, to, bevel = 0.001, holes = []) {
  const s = Array.isArray(points) ? shape(points) : points;
  s.holes.push(...holes);
  const len = to - from;
  return new THREE.ExtrudeGeometry(s, {
    depth: len - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 12,
  }).translate(0, 0, -to + bevel);
}

// Textura de ruído em tons de cinza; `stretch` > 1 cria riscos (metal escovado).
export function noiseTexture({ size = 128, base = 190, spread = 60, stretch = 1, seed = 7 } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let y = 0; y < size; y++) {
    let v = rnd();
    for (let x = 0; x < size; x++) {
      if (x % stretch === 0) v = rnd();
      const k = Math.max(0, Math.min(255, base + (v - 0.5) * spread));
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = k;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// Brilho radial suave (fumaça, clarões, faíscas).
export function glowTexture(stops, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) r.addColorStop(o, col);
  g.fillStyle = r;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Pintura: projeta a arma inteira de lado em uma única textura (2:1), para a skin atravessar
// as peças sem emendas. `view` = { back: z traseiro, length: comprimento, y: altura central }.
export function painted(parts, material, view) {
  const g = mergeGeometries(parts.map((p) => boxUV(p)));
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const h = view.length / 2;
  for (let i = 0; i < p.count; i++) {
    const front = Math.abs(n.getZ(i)) > 0.8 ? p.getX(i) : 0;
    const top = Math.abs(n.getY(i)) > 0.7 ? p.getX(i) : 0;
    uv.setXY(i, (view.back - p.getZ(i) + front) / view.length, 0.5 + (p.getY(i) - view.y + top) / h);
  }
  return new THREE.Mesh(g, material);
}
