import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Arena, BODY, MAX_REACH, MIN_REACH, floorPoint } from '../client/src/arena.js';

const paint = (from, to, dist) => {
  const a = new Arena();
  for (let az = from; az <= to; az += 3) a.trace(az, typeof dist === 'function' ? dist(az) : dist);
  a.lift();
  return a;
};
const down = (deg) => ({ x: 0, y: -Math.sin(deg * Math.PI / 180), z: -Math.cos(deg * Math.PI / 180) });

test('a inclinação do celular vira distância no chão', () => {
  assert.ok(Math.abs(floorPoint(down(45), 1.5).dist - 1.5) < 1e-9);
  assert.ok(floorPoint(down(20), 1.5).dist > floorPoint(down(40), 1.5).dist);
  assert.ok(Math.abs(floorPoint(down(45), 1.5).az) < 1e-9);
  assert.equal(floorPoint(down(3), 1.5), null);
  assert.equal(floorPoint({ x: 0, y: 0.4, z: -0.9 }, 1.5), null);
});

test('só o que foi marcado é chão', () => {
  const a = paint(-40, 40, 3);
  assert.ok(a.ready);
  assert.ok(Math.abs(a.at(0) - 3) < 1e-9);
  assert.equal(a.at(120), 0);
  assert.equal(a.fits(120, 1), false);
  assert.equal(new Arena().ready, false);
});

test('ninguém nasce fora do chão nem encostado no móvel', () => {
  // sofá à direita: o chão ali acaba em 1,6 m
  const a = paint(-60, 60, (az) => (az < 0 ? 1.6 : 3.5));
  for (let i = 0; i < 300; i++) {
    const s = a.spawn();
    assert.ok(s.dist <= a.at(s.az) - BODY + 1e-6, `${s.az}° a ${s.dist} m`);
    assert.ok(a.fits(s.az, s.dist));
  }
});

test('na divisa entre o sofá e o chão, vale o lado curto', () => {
  const a = paint(-60, 60, (az) => (az < 0 ? 1.6 : 3.5));
  assert.ok(a.limit(3) <= 1.6);
  assert.ok(a.limit(40) > 3);
});

test('passar de novo corrige o contorno, para menos também', () => {
  const a = paint(-40, 40, 4);
  for (let az = -10; az <= 10; az += 2) a.trace(az, 2);
  assert.ok(a.at(0) <= 2 + 1e-9);
  assert.ok(a.at(30) > 3.9);
});

test('salto da mira não cria chão no meio do caminho', () => {
  const a = new Arena();
  a.trace(0, 3); a.trace(100, 3);
  assert.equal(a.at(50), 0);
});

test('falha pequena fecha pelo lado curto; falha grande continua fechada', () => {
  const a = paint(0, 40, 3);
  for (let az = 50; az <= 90; az += 3) a.trace(az, 2);
  a.reach[9] = 0;
  a.close();
  assert.ok(a.at(45) > 0);
  const b = paint(0, 40, 3);
  for (let az = 90; az <= 120; az += 3) b.trace(az, 3);
  b.close();
  assert.equal(b.at(65), 0);
});

test('distância marcada tem teto', () => {
  assert.equal(paint(0, 30, 50).at(15), MAX_REACH);
});

test('cômodo pequeno recebe menos inimigos por vez', () => {
  assert.ok(paint(-30, 30, 1.8).capacity(9) < paint(-90, 90, 4).capacity(9));
  assert.ok(paint(-10, 10, MIN_REACH + 0.1).capacity(1) >= 1);
  assert.ok(paint(-20, 20, 2).attackers(12) === 1);
});

test('o primeiro inimigo aparece perto de onde o jogador olha', () => {
  const a = Arena.open(3);
  for (let i = 0; i < 50; i++) {
    const { az } = a.spawn({ near: 90 });
    assert.ok(Math.abs(az - 90) <= 60, `${az}`);
  }
});
