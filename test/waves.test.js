import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../shared/rules.js';
import {
  DRONES, ZOMBIES, droneWave, zombieWave, waveHp, damageFor, falloff, segmentDistance,
} from '../client/src/waves.js';

test('ondas só usam tipos existentes e crescem', () => {
  for (let w = 1; w <= 20; w++) {
    for (const [make, defs] of [[droneWave, DRONES], [zombieWave, ZOMBIES]]) {
      const list = make(w);
      assert.ok(list.length > 0);
      for (const t of list) assert.ok(defs[t], `${t} na onda ${w}`);
      assert.equal(list.filter((t) => defs[t].boss).length, w % 5 === 0 ? 1 : 0);
    }
  }
  assert.ok(zombieWave(9).length > zombieWave(1).length);
});

test('primeira onda de zumbis só tem o tipo básico', () => {
  assert.deepEqual([...new Set(zombieWave(1, () => 0))], ['errante']);
});

test('Desert Eagle: um tiro na cabeça derruba o errante, no corpo são dois', () => {
  const w = WEAPONS.deagle, hp = waveHp(ZOMBIES.errante, 1);
  assert.ok(damageFor(w, 5, true) >= hp);
  assert.ok(damageFor(w, 5, false) < hp);
  assert.ok(damageFor(w, 5, false) * 2 >= hp);
});

test('escopeta perde dano com a distância, sem ganhar de perto', () => {
  assert.equal(falloff(WEAPONS.shotgun, 1), 1);
  assert.equal(falloff(WEAPONS.shotgun, 30), 0.35);
  assert.equal(falloff(WEAPONS.deagle, 30), 1);
});

test('distância ao segmento considera as pontas', () => {
  const a = { x: 0, y: 0 }, b = { x: 10, y: 0 };
  assert.equal(segmentDistance(5, 3, a, b), 3);
  assert.equal(segmentDistance(13, 4, a, b), 5);
  assert.equal(segmentDistance(3, 4, a, a), 5);
});
