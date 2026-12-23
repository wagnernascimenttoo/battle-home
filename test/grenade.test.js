import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Lobby } from '../server/game.js';
import { GRENADE, MATCH, SIG_BINS, blastDamage } from '../shared/rules.js';

const sig = (bin) => { const s = new Array(SIG_BINS).fill(0); s[bin] = 1; return s; };
function playing(mode = 'ffa', n = 3) {
  let t = 1000;
  const lobby = new Lobby({ now: () => t });
  const { room, player } = lobby.createRoom('Ana', mode);
  const players = [player];
  for (let i = 1; i < n; i++) players.push(lobby.joinRoom(room.code, `P${i}`).player);
  players.forEach((p, i) => room.setSignature(player.id, p.id, sig(i * 2)));
  room.start(player.id);
  t += MATCH.spawnProtectionMs + 1;
  return { room, players, advance: (ms) => { t += ms; } };
}
const seen = (i, dist) => ({ observation: sig(i * 2), dist });

test('dano cai como no CS: cheio no centro, ~60% a um terço do raio, zero fora', () => {
  for (const spec of [GRENADE.solo, GRENADE.match]) {
    assert.equal(blastDamage(spec, 0), spec.damage);
    assert.ok(Math.abs(blastDamage(spec, spec.radius / 3) / spec.damage - 0.607) < 0.01);
    assert.equal(blastDamage(spec, spec.radius + 0.01), 0);
    assert.equal(blastDamage(spec, NaN), 0);
    assert.equal(blastDamage(spec, -1), 0);
  }
});

test('3 granadas por partida, com intervalo entre elas', () => {
  const { room, players: [a], advance } = playing();
  assert.equal(room.throwGrenade(a.id, 1), true);
  assert.equal(room.throwGrenade(a.id, 2), false);
  for (const id of [3, 4]) { advance(GRENADE.cooldownMs); assert.equal(room.throwGrenade(a.id, id), true); }
  advance(GRENADE.cooldownMs);
  assert.equal(room.throwGrenade(a.id, 5), false);
  assert.equal(a.grenades, 0);
});

test('explosão atinge vários, uma vez cada, e só com arremesso válido', () => {
  const { room, players: [a, b, c], advance } = playing();
  assert.deepEqual(room.explodeGrenade(a.id, 1, [seen(1, 0)]), []);
  room.throwGrenade(a.id, 1);
  advance(900);
  const hits = room.explodeGrenade(a.id, 1, [seen(1, 0.5), seen(1, 0), seen(2, 1.5), { observation: 'x', dist: 0 }]);
  assert.equal(hits.length, 2);
  assert.equal(b.hp, MATCH.maxHp - blastDamage(GRENADE.match, 0.5));
  assert.equal(c.hp, MATCH.maxHp - blastDamage(GRENADE.match, 1.5));
  assert.deepEqual(room.explodeGrenade(a.id, 1, [seen(1, 0)]), [], 'a mesma granada não explode duas vezes');
});

test('explosão instantânea ou atrasada demais é recusada', () => {
  const { room, players: [a, b], advance } = playing();
  room.throwGrenade(a.id, 1);
  assert.deepEqual(room.explodeGrenade(a.id, 1, [seen(1, 0)]), []);
  advance(1000);
  room.throwGrenade(a.id, 2);
  advance(9000);
  assert.deepEqual(room.explodeGrenade(a.id, 2, [seen(1, 0)]), []);
  assert.equal(b.hp, MATCH.maxHp);
});

test('granada não fere aliado e conta eliminação com o nome certo', () => {
  const { room, players, advance } = playing('teams', 4);
  const a = players[0];
  const ally = players.findIndex((p, i) => i && p.team === a.team), foe = players.findIndex((p) => p.team !== a.team);
  for (const id of [1, 2]) {
    room.throwGrenade(a.id, id);
    advance(1000);
    room.explodeGrenade(a.id, id, [seen(ally, 0), seen(foe, 0)]);
  }
  assert.equal(players[ally].hp, MATCH.maxHp);
  assert.equal(players[foe].alive, false);
  assert.equal(room.drainEvents().find((e) => e.type === 'tag').weapon, GRENADE.id);
});
