import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRENADE } from '../shared/rules.js';
import { blastDistance, floorTarget, launch, nearestToAim, personDistance, pointAt } from '../client/src/throw.js';

const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);
const FLOOR = -1.5;

test('a mira no chão define onde ela cai; no horizonte vale o alcance máximo', () => {
  const s = Math.SQRT1_2;
  near(floorTarget({ x: 0, y: -s, z: -s }, FLOOR, { min: 1, max: 12 }).z, -1.5);
  near(floorTarget({ x: 0, y: 0, z: -1 }, FLOOR, GRENADE.solo).z, -GRENADE.solo.max);
  near(floorTarget({ x: 0, y: -1, z: 0.0001 }, FLOOR, GRENADE.solo).z, GRENADE.solo.min);
});

test('a granada termina exatamente no ponto mostrado e nunca atravessa o chão', () => {
  for (const d of [2, 5, 12]) {
    for (const air of [false, true]) {
      const to = { x: d * 0.6, y: air ? 1 : FLOOR, z: -d * 0.8 };
      const l = launch({ x: -0.1, y: -0.1, z: -0.3 }, to, air);
      const end = pointAt(l, l.end);
      for (const k of 'xyz') near(end[k], to[k]);
      for (let t = 0; t <= l.end; t += 0.02) assert.ok(pointAt(l, t).y >= FLOOR - 1e-6);
      assert.ok(l.end * 1000 > 300 && l.end * 1000 < 4000, 'cabe no prazo do servidor');
    }
  }
});

test('gruda no alvo sob a mira e ignora quem está longe dela', () => {
  const a = { point: { x: 0, y: FLOOR, z: -5 }, height: 1.7 }, b = { point: { x: 5, y: FLOOR, z: 0 }, height: 1.7 };
  assert.equal(nearestToAim({ x: 0, y: 0, z: -1 }, [b, a]).target, a);
  assert.equal(nearestToAim({ x: 0, y: 0, z: 1 }, [a, b]), null);
});

test('distância da explosão é medida até o corpo, não até os pés', () => {
  near(blastDistance({ x: 0, y: 0, z: 0 }, { point: { x: 2, y: FLOOR, z: 0 }, height: 1.7, width: 0.2 }), 1.8);
});

test('tamanho do tronco dá a distância da pessoa', () => {
  const f = 1000, at = (m) => [[-0.18, -0.25], [0.18, -0.25], [-0.12, 0.25], [0.12, 0.25]].map(([x, y]) => ({ x: (x / m) * f, y: (y / m) * f }));
  for (const m of [1.5, 3, 6]) near(personDistance(...at(m), f), m);
});
