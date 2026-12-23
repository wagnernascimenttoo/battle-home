import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, fireGap } from '../shared/rules.js';
import { steer } from '../client/src/steer.js';

const W = 400, H = 800;

test('toque simples não mexe a mira; arrastar segurando mexe, soltar devolve ao centro', () => {
  steer.reset();
  steer.drag(50, 50, W, H);
  assert.deepEqual([steer.x, steer.y], [0, 0], 'sem segurar o tiro o dedo não mira');
  steer.grab();
  steer.drag(2, -3, W, H);
  assert.deepEqual(steer.point(W, H), { x: 200, y: 400 });
  steer.drag(0, -60, W, H);
  assert.ok(steer.point(W, H).y < 330);
  const { y } = steer;
  steer.update(1, 5000);
  assert.equal(steer.y, y, 'segurando, ela fica onde o dedo deixou');
  steer.drop(5000);
  steer.update(0.016, 5100);
  assert.equal(steer.y, y, 'toque seguido retoma do mesmo ponto');
  for (let t = 5300; t < 7000; t += 16) steer.update(0.016, t);
  assert.deepEqual([steer.x, steer.y], [0, 0]);
});

test('a mira para antes da borda e a sensibilidade zero desliga o arrasto', () => {
  steer.reset();
  steer.grab();
  steer.drag(5000, 5000, W, H);
  const p = steer.point(W, H);
  assert.ok(p.x < W * 0.85 && p.y < H * 0.75);
  steer.reset();
  steer.grab();
  steer.drag(100, 100, W, H, 0);
  assert.deepEqual(steer.point(W, H), { x: 200, y: 400 });
});

test('a granada na mão manda a mira para o centro sem esperar', () => {
  steer.reset();
  steer.grab();
  steer.drag(0, -100, W, H);
  steer.drop(1000, true);
  const before = steer.y;
  steer.update(0.05, 1001);
  assert.ok(Math.abs(steer.y) < Math.abs(before));
});

test('direção e giro apontam para o mesmo ponto da tela', () => {
  steer.reset();
  steer.x = 0.2; steer.y = -0.15;
  const cam = { fov: 62, aspect: W / H };
  const f = (H / 2) / Math.tan((cam.fov * Math.PI) / 360), p = steer.point(W, H);
  const s = steer.slope(cam);
  assert.ok(Math.abs(s.x - (p.x - W / 2) / f) < 1e-9 && Math.abs(s.y - (H / 2 - p.y) / f) < 1e-9);
  const { yaw, pitch } = steer.turn(cam); // Ry(yaw) * Rx(pitch) * (0, 0, -1)
  const d = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  assert.ok(Math.abs(d[0] / -d[2] - s.x) < 1e-9 && Math.abs(d[1] / -d[2] - s.y) < 1e-9);
  steer.reset();
});

test('segurar repete o tiro das semiautomáticas mais devagar, e o servidor aceita', () => {
  assert.equal(fireGap(WEAPONS.m4, true), WEAPONS.m4.fireIntervalMs);
  assert.ok(fireGap(WEAPONS.deagle, true) > fireGap(WEAPONS.deagle));
  assert.equal(fireGap(WEAPONS.deagle), WEAPONS.deagle.fireIntervalMs);
});
