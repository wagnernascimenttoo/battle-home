import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Lobby } from '../server/game.js';
import { SIG_BINS, MATCH, WEAPONS, makeRoomCode, CODE_ALPHABET } from '../shared/rules.js';

function sig(bin) { const s = new Array(SIG_BINS).fill(0); s[bin] = 1; return s; }
function mixed(a, b, w) { const s = new Array(SIG_BINS).fill(0); s[a] = w; s[b] = 1 - w; return s; }

function setup(mode = 'ffa', n = 2) {
  let t = 1000;
  const lobby = new Lobby({ now: () => t });
  const { room, player: host } = lobby.createRoom('Ana', mode);
  const players = [host];
  for (let i = 1; i < n; i++) players.push(lobby.joinRoom(room.code, `P${i}`).player);
  players.forEach((p, i) => room.setSignature(host.id, p.id, sig(i * 2)));
  return { lobby, room, players, advance: (ms) => { t += ms; } };
}

test('código de sala tem 4 letras sem ambíguas', () => {
  for (let i = 0; i < 200; i++) {
    const c = makeRoomCode();
    assert.match(c, /^[A-Z]{4}$/);
    for (const ch of c) assert.ok(CODE_ALPHABET.includes(ch));
  }
});

test('não começa sem todos escaneados', () => {
  const lobby = new Lobby();
  const { room, player } = lobby.createRoom('Ana');
  lobby.joinRoom(room.code, 'Bia');
  room.setSignature(player.id, player.id, sig(0));
  assert.throws(() => room.start(player.id), /Falta escanear: Bia/);
});

test('só anfitrião inicia', () => {
  const { room, players } = setup();
  assert.throws(() => room.start(players[1].id), /anfitrião/);
});

test('acerto identifica o alvo pela assinatura e aplica dano', () => {
  const { room, players, advance } = setup();
  const [a, b] = players;
  room.start(a.id);
  advance(MATCH.spawnProtectionMs + 1);
  const r = room.fire(a.id, mixed(2, 5, 0.9));
  assert.equal(r.result, 'hit');
  assert.equal(r.targetId, b.id);
  assert.equal(b.hp, MATCH.maxHp - WEAPONS.pistol.damage);
});

test('observação ambígua não marca acerto', () => {
  const { room, players, advance } = setup('ffa', 3);
  room.start(players[0].id);
  advance(MATCH.spawnProtectionMs + 1);
  const r = room.fire(players[0].id, mixed(2, 4, 0.5));
  assert.equal(r.result, 'unidentified');
});

test('cadência e munição são impostas pelo servidor', () => {
  const { room, players, advance } = setup();
  const [a] = players;
  room.start(a.id);
  advance(MATCH.spawnProtectionMs + 1);
  assert.equal(room.fire(a.id, null).result, 'miss');
  assert.equal(room.fire(a.id, null).result, 'too_fast');
  for (let i = 1; i < WEAPONS.pistol.magazine; i++) { advance(WEAPONS.pistol.fireIntervalMs); room.fire(a.id, null); }
  assert.equal(a.ammo, 0);
  advance(WEAPONS.pistol.fireIntervalMs);
  assert.equal(room.fire(a.id, null).result, 'reloading');
  advance(WEAPONS.pistol.reloadMs);
  room.tick();
  assert.equal(a.ammo, WEAPONS.pistol.magazine);
});

test('eliminação, respawn e fim por placar', () => {
  const { room, players, advance } = setup();
  const [a, b] = players;
  room.setWeapon(a.id, 'shotgun');
  room.start(a.id);
  for (let k = 0; k < 10; k++) {
    advance(MATCH.spawnProtectionMs + WEAPONS.shotgun.reloadMs + 10);
    room.tick();
    advance(WEAPONS.shotgun.fireIntervalMs);
    room.fire(a.id, sig(2));
    advance(WEAPONS.shotgun.fireIntervalMs);
    room.fire(a.id, sig(2));
    if (room.state !== 'playing') break;
    assert.equal(b.alive, false);
    advance(MATCH.respawnMs);
    room.tick();
    assert.equal(b.alive, true);
  }
  assert.equal(room.state, 'ended');
  assert.equal(room.winner, a.id);
  const end = room.drainEvents().find((e) => e.type === 'end');
  assert.equal(end.rewards[a.id], MATCH.coinsPlay + 10 * MATCH.coinsPerTag + MATCH.coinsWin);
});

test('times: sem fogo amigo e times balanceados', () => {
  const { room, players, advance } = setup('teams', 4);
  const alfa = players.filter((p) => p.team === 'alfa');
  assert.equal(alfa.length, 2);
  room.start(players[0].id);
  advance(MATCH.spawnProtectionMs + 1);
  const shooter = players[0];
  const ally = players.find((p) => p.team === shooter.team && p !== shooter);
  const idx = players.indexOf(ally);
  assert.equal(room.fire(shooter.id, sig(idx * 2)).result, 'friendly');
  assert.equal(ally.hp, MATCH.maxHp);
});

test('proteção de spawn', () => {
  const { room, players } = setup();
  room.start(players[0].id);
  assert.equal(room.fire(players[0].id, sig(2)).result, 'protected');
});

test('nome é sanitizado', () => {
  const lobby = new Lobby();
  const { player } = lobby.createRoom('<script>alert(1)</script>');
  assert.ok(!player.name.includes('<'));
  assert.ok(player.name.length <= 16);
});
