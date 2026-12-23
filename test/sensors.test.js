import test from 'node:test';
import assert from 'node:assert/strict';
import { FlowTracker } from '../client/src/flow.js';
import { VisualGyro, postureOf, rotationMatrix, toScreenAxes, headingOf, dirFromAngles, screenFov } from '../client/src/orientation.js';

// Cena sintética: textura suave e contínua, amostrada em qualquer posição fracionária.
const waves = Array.from({ length: 40 }, (_, i) => {
  const r = (k) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
  const f = 0.05 + r(1) * 0.35, a = r(2) * Math.PI * 2;
  return [f * Math.cos(a), f * Math.sin(a), r(3) * 6.28, 9 / (1 + f * 6)];
});
const scene = (x, y) => waves.reduce((s, [u, v, p, k]) => s + k * Math.sin(u * x + v * y + p), 120);
function view(ox, oy, { w = 54, h = 96, gain = 1, noise = 0 } = {}) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = scene(x + ox, y + oy) * gain + (Math.random() - 0.5) * noise;
  return out;
}

test('movimento da câmera: soma dos deslocamentos bate com o real, com ruído e mudança de luz', () => {
  const tr = new FlowTracker();
  let x = 0, y = 0, sx = 0, sy = 0, lost = 0;
  tr.push(view(0, 0), 54, 96);
  for (let i = 1; i <= 120; i++) {
    const v = 6 * Math.sin(i / 19); // vai e volta, até 6 px por quadro
    x += v; y += v * 0.3;
    const r = tr.push(view(x, y, { gain: 1 + 0.2 * Math.sin(i / 30), noise: 6 }), 54, 96);
    if (!r.ok) lost++;
    sx -= r.dx * 96; sy -= r.dy * 96;
  }
  assert.ok(lost <= 2, `perdeu ${lost} quadros`);
  assert.ok(Math.hypot(sx - x, sy - y) < 4, `erro final ${Math.hypot(sx - x, sy - y).toFixed(2)} px`);
});

test('movimento da câmera: parado não deriva; parede lisa é recusada', () => {
  const tr = new FlowTracker();
  let sx = 0;
  for (let i = 0; i < 150; i++) sx += tr.push(view(10, 10, { noise: 8 }), 54, 96).dx * 96;
  assert.ok(Math.abs(sx) < 0.3, `derivou ${sx.toFixed(2)} px`);
  const flat = new FlowTracker(), wall = new Float32Array(54 * 96).fill(128);
  flat.push(wall, 54, 96);
  assert.equal(flat.push(wall, 54, 96).ok, false);
});

test('tela deitada: o que está acima da mira continua acima', () => {
  // aparelho em pé (beta 90) girado 90° anti-horário e tela acompanhando
  const upright = rotationMatrix(30, 90, 0);
  const landscape = toScreenAxes(rotationMatrix(30, 90, 0), 0);
  assert.deepEqual(upright, landscape);
  // deitado: X do aparelho aponta para cima, Y para a esquerda
  const [r, u, b] = [0, 1, 2].map((c) => [upright[c], upright[3 + c], upright[6 + c]]);
  const device = [0, 1, 2].flatMap((i) => [u[i], -r[i], b[i]]);
  toScreenAxes(device, 90).forEach((v, i) => assert.ok(Math.abs(v - upright[i]) < 1e-9));
});

test('sem giroscópio: matriz e giro seguem a mesma convenção do giroscópio', () => {
  const v = new VisualGyro();
  v.gravity([0, 9.81, 0], 0.02);
  v.az = 30;
  v.matrix(0.02).forEach((x, i) => assert.ok(Math.abs(x - rotationMatrix(30, 90, 0)[i]) < 1e-9));
  // imagem anda para a esquerda = pessoa virou para a direita = azimute diminui
  for (let i = 0; i < 30; i++) v.flow(-Math.tan(Math.PI / 180), 0, true);
  assert.ok(Math.abs(headingOf(v.matrix(5)) - 0) < 0.1);
  // imagem anda para baixo = câmera subiu
  for (let i = 0; i < 20; i++) v.flow(0, Math.tan(Math.PI / 180), true);
  const R = v.matrix(5), f = [-R[2], -R[5], -R[8]], want = dirFromAngles(0, 20);
  f.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 0.02, `${f} != ${want}`));
});

test('sem giroscópio: bússola tremida não treme a mira, mas corrige o desvio', () => {
  const v = new VisualGyro();
  v.gravity([0, 9.81, 0], 0.02);
  v.compass(100, 0.016);
  let worst = 0;
  for (let i = 0; i < 300; i++) { v.flow(0, 0, true); v.compass(100 + (Math.random() - 0.5) * 16, 0.016); worst = Math.max(worst, Math.abs(v.az)); }
  assert.ok(worst < 1.2, `tremeu ${worst.toFixed(2)}°`);
  // câmera cega (parede lisa) e a pessoa vira 60°: a bússola assume
  for (let i = 0; i < 120; i++) { v.flow(0, 0, false); v.compass(160, 0.016); }
  assert.ok(Math.abs(v.az - 60) < 3, `ficou em ${v.az.toFixed(1)}°`);
});

test('campo de visão: o ajuste vale para o lado maior da imagem', () => {
  assert.ok(Math.abs(screenFov(62, 412, 915, 720, 1280) - 62) < 0.01);
  assert.ok(Math.abs(screenFov(62, 915, 412, 1280, 720) - 30.3) < 0.2);
});

test('aparelho sem giroscópio e sem devicemotion: bússola e câmera assumem', async () => {
  globalThis.screen ??= { orientation: { angle: 0 } };
  const { Orientation } = await import('../client/src/orientation.js');
  const o = new Orientation(null);
  o.startedAt = performance.now() - 2000;
  o._onOri({ alpha: null, beta: 90, gamma: 0 });
  assert.equal(o.source, 'visual');
  const p = new Orientation(null);
  p.startedAt = performance.now() - 2000;
  p._onAbs({ alpha: 40, beta: 90, gamma: 0 });
  assert.equal(p.source, 'visual');
  const R = p.matrix();
  assert.ok(R[7] > 0.99, 'vertical da tela aponta para cima');
});

test('posição do aparelho pela gravidade', () => {
  assert.equal(postureOf({ x: 0, y: 9.8, z: 0 }), 'portrait-primary');
  assert.equal(postureOf({ x: 9.8, y: 0.5, z: 0 }), 'landscape-primary');
  assert.equal(postureOf({ x: -9.8, y: 0.5, z: 0 }), 'landscape-secondary');
  assert.equal(postureOf({ x: 1, y: 1, z: 9.7 }), null);
  assert.equal(postureOf({ x: 7, y: 7, z: 0 }), null);
});
