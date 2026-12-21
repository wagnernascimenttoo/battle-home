// Lógica de salas e partidas. Sem I/O: testável isoladamente.
import { randomUUID } from 'node:crypto';
import {
  WEAPONS, MODES, MATCH, TEAMS, makeRoomCode, bestMatch, isValidSignature,
} from '../shared/rules.js';

const MAX_NAME = 16;
const RECONNECT_GRACE_MS = 30_000;

function cleanName(name) {
  const s = String(name ?? '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, MAX_NAME);
  return s || 'Jogador';
}

export class GameError extends Error {}

export class Lobby {
  constructor({ now = () => Date.now(), rand = Math.random } = {}) {
    this.rooms = new Map();
    this.now = now;
    this.rand = rand;
  }

  createRoom(hostName, modeId = 'ffa') {
    let code;
    do code = makeRoomCode(this.rand); while (this.rooms.has(code));
    const room = new Room(code, MODES[modeId] ? modeId : 'ffa', this.now);
    this.rooms.set(code, room);
    const player = room.addPlayer(hostName);
    room.hostId = player.id;
    return { room, player };
  }

  joinRoom(code, name) {
    const room = this.rooms.get(String(code ?? '').toUpperCase().trim());
    if (!room) throw new GameError('Sala não encontrada. Confira o código.');
    return { room, player: room.addPlayer(name) };
  }

  rejoin(code, token) {
    const room = this.rooms.get(String(code ?? '').toUpperCase());
    const player = room && [...room.players.values()].find((p) => p.token === token);
    if (!player) throw new GameError('Sessão expirada.');
    player.connected = true;
    player.disconnectedAt = null;
    return { room, player };
  }

  // Remove salas vazias e jogadores desconectados há muito tempo.
  sweep() {
    const t = this.now();
    for (const [code, room] of this.rooms) {
      for (const p of [...room.players.values()]) {
        const grace = room.state === 'lobby' ? 10_000 : RECONNECT_GRACE_MS;
        if (!p.connected && t - p.disconnectedAt >= grace) room.removePlayer(p.id);
      }
      if (room.players.size === 0) this.rooms.delete(code);
    }
  }
}

export class Room {
  constructor(code, modeId, now) {
    this.code = code;
    this.modeId = modeId;
    this.now = now;
    this.players = new Map();
    this.hostId = null;
    this.state = 'lobby'; // lobby | playing | ended
    this.startedAt = 0;
    this.endsAt = 0;
    this.teamScore = { alfa: 0, bravo: 0 };
    this.winner = null;
    this.events = []; // eventos pendentes para enviar (tag, fim etc.)
  }

  get mode() { return MODES[this.modeId]; }

  addPlayer(name) {
    if (this.state !== 'lobby') throw new GameError('A partida já começou.');
    if (this.players.size >= MODES.teams.maxPlayers) throw new GameError('Sala cheia.');
    const id = randomUUID().slice(0, 8);
    const p = {
      id, token: randomUUID(), name: cleanName(name), team: null,
      signature: null, connected: true, disconnectedAt: null,
      hp: MATCH.maxHp, alive: true, respawnAt: 0, protectedUntil: 0,
      weapon: 'pistol', ammo: WEAPONS.pistol.magazine, reloadUntil: 0, lastShotAt: 0,
      tags: 0, deaths: 0, shots: 0, hits: 0,
    };
    this.players.set(id, p);
    this.rebalanceTeams();
    return p;
  }

  removePlayer(id) {
    this.players.delete(id);
    if (this.hostId === id) this.hostId = this.players.keys().next().value ?? null;
    if (this.state === 'lobby') this.rebalanceTeams();
  }

  disconnect(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = false;
    p.disconnectedAt = this.now();
  }

  rebalanceTeams() {
    if (!this.mode.teams) {
      for (const p of this.players.values()) p.team = null;
      return;
    }
    let i = 0;
    for (const p of this.players.values()) {
      if (!p.team) p.team = TEAMS[i % 2];
      i++;
    }
    const count = (t) => [...this.players.values()].filter((p) => p.team === t).length;
    // corrige desequilíbrio maior que 1
    while (Math.abs(count('alfa') - count('bravo')) > 1) {
      const big = count('alfa') > count('bravo') ? 'alfa' : 'bravo';
      const mover = [...this.players.values()].reverse().find((p) => p.team === big);
      mover.team = big === 'alfa' ? 'bravo' : 'alfa';
    }
  }

  requireHost(id) {
    if (id !== this.hostId) throw new GameError('Só o anfitrião pode fazer isso.');
  }

  setMode(byId, modeId) {
    this.requireHost(byId);
    if (this.state !== 'lobby') throw new GameError('Partida em andamento.');
    if (!MODES[modeId]) throw new GameError('Modo inválido.');
    if (this.players.size > MODES[modeId].maxPlayers) throw new GameError('Jogadores demais para esse modo.');
    this.modeId = modeId;
    for (const p of this.players.values()) p.team = null;
    this.rebalanceTeams();
  }

  setTeam(byId, targetId, team) {
    if (this.state !== 'lobby' || !this.mode.teams) throw new GameError('Times só no lobby do modo Equipes.');
    if (byId !== targetId) this.requireHost(byId);
    if (!TEAMS.includes(team)) throw new GameError('Time inválido.');
    const p = this.players.get(targetId);
    if (!p) throw new GameError('Jogador não encontrado.');
    const size = [...this.players.values()].filter((x) => x.team === team && x.id !== targetId).length;
    if (size >= 3) throw new GameError('Time cheio (máx. 3).');
    p.team = team;
  }

  // Qualquer jogador pode escanear qualquer outro (é assim que se cadastra a roupa de alguém).
  setSignature(byId, targetId, signature) {
    if (!this.players.has(byId)) throw new GameError('Jogador inválido.');
    if (this.state === 'playing') throw new GameError('Não é possível trocar a assinatura durante a partida.');
    const p = this.players.get(targetId);
    if (!p) throw new GameError('Jogador não encontrado.');
    if (!isValidSignature(signature)) throw new GameError('Assinatura inválida.');
    p.signature = signature.map((x) => Math.round(x * 1000) / 1000);
  }

  setWeapon(id, weaponId) {
    const p = this.players.get(id);
    if (!p || !WEAPONS[weaponId]) throw new GameError('Arma inválida.');
    p.weapon = weaponId;
    p.ammo = WEAPONS[weaponId].magazine;
    p.reloadUntil = 0;
  }

  start(byId) {
    this.requireHost(byId);
    if (this.state === 'playing') throw new GameError('Partida já em andamento.');
    const players = [...this.players.values()];
    if (players.length < this.mode.minPlayers) throw new GameError(`Mínimo de ${this.mode.minPlayers} jogadores.`);
    if (players.length > this.mode.maxPlayers) throw new GameError(`Máximo de ${this.mode.maxPlayers} jogadores neste modo.`);
    const missing = players.filter((p) => !p.signature).map((p) => p.name);
    if (missing.length) throw new GameError(`Falta escanear: ${missing.join(', ')}.`);
    if (this.mode.teams) {
      const a = players.filter((p) => p.team === 'alfa').length;
      if (a === 0 || a === players.length) throw new GameError('Cada time precisa de pelo menos 1 jogador.');
    }
    const t = this.now();
    this.state = 'playing';
    this.startedAt = t;
    this.endsAt = t + MATCH.durationMs;
    this.teamScore = { alfa: 0, bravo: 0 };
    this.winner = null;
    for (const p of players) {
      Object.assign(p, {
        hp: MATCH.maxHp, alive: true, respawnAt: 0, protectedUntil: t + MATCH.spawnProtectionMs,
        ammo: WEAPONS[p.weapon].magazine, reloadUntil: 0, lastShotAt: 0,
        tags: 0, deaths: 0, shots: 0, hits: 0,
      });
    }
  }

  isOpponent(a, b) {
    if (a.id === b.id) return false;
    if (this.mode.teams) return a.team !== b.team;
    return true;
  }

  reload(id) {
    const p = this.players.get(id);
    if (!p || this.state !== 'playing') return;
    const w = WEAPONS[p.weapon];
    if (p.ammo < w.magazine && p.reloadUntil <= this.now()) p.reloadUntil = this.now() + w.reloadMs;
  }

  // observation: histograma de cor do que estava sob a mira, ou null se não havia pessoa.
  // O SERVIDOR decide quem foi atingido; o cliente nunca diz "acertei o fulano".
  fire(id, observation) {
    if (this.state !== 'playing') throw new GameError('Sem partida em andamento.');
    const p = this.players.get(id);
    if (!p) throw new GameError('Jogador inválido.');
    const t = this.now();
    const w = WEAPONS[p.weapon];
    if (!p.alive) return { result: 'dead' };
    if (p.reloadUntil > t) return { result: 'reloading' };
    if (p.reloadUntil && p.reloadUntil <= t) { p.ammo = w.magazine; p.reloadUntil = 0; }
    // tolerância de 15% para jitter de rede
    if (t - p.lastShotAt < w.fireIntervalMs * 0.85) return { result: 'too_fast' };
    if (p.ammo <= 0) { p.reloadUntil = t + w.reloadMs; return { result: 'empty' }; }

    p.ammo--;
    p.lastShotAt = t;
    p.shots++;
    if (p.ammo === 0) p.reloadUntil = t + w.reloadMs;
    if (!observation) return { result: 'miss' };
    if (!isValidSignature(observation)) throw new GameError('Observação inválida.');

    // Compara com TODOS os jogadores (inclusive aliados): se a roupa parecer mais com
    // um aliado, é melhor não marcar acerto do que punir o inimigo errado.
    const others = [...this.players.values()].filter((o) => o.id !== p.id);
    const m = bestMatch(observation, others);
    if (!m || m.score < MATCH.minMatchScore || m.margin < MATCH.minMatchMargin) {
      return { result: 'unidentified', score: m?.score ?? 0 };
    }
    const target = this.players.get(m.id);
    if (!this.isOpponent(p, target)) return { result: 'friendly', targetId: target.id };
    if (!target.alive) return { result: 'target_down', targetId: target.id };
    if (target.protectedUntil > t) return { result: 'protected', targetId: target.id };

    p.hits++;
    target.hp = Math.max(0, target.hp - w.damage);
    this.events.push({ type: 'hit', shooterId: p.id, targetId: target.id, damage: w.damage, hp: target.hp });
    if (target.hp === 0) this.tag(p, target, t);
    return { result: 'hit', targetId: target.id, damage: w.damage, score: m.score };
  }

  tag(shooter, target, t) {
    target.alive = false;
    target.deaths++;
    target.respawnAt = t + MATCH.respawnMs;
    shooter.tags++;
    if (this.mode.teams) this.teamScore[shooter.team]++;
    this.events.push({ type: 'tag', shooterId: shooter.id, targetId: target.id, weapon: shooter.weapon });
    const reached = this.mode.teams
      ? this.teamScore[shooter.team] >= this.mode.scoreLimit
      : shooter.tags >= this.mode.scoreLimit;
    if (reached) this.end();
  }

  tick() {
    if (this.state !== 'playing') return;
    const t = this.now();
    for (const p of this.players.values()) {
      if (!p.alive && p.respawnAt <= t) {
        p.alive = true;
        p.hp = MATCH.maxHp;
        p.protectedUntil = t + MATCH.spawnProtectionMs;
        p.ammo = WEAPONS[p.weapon].magazine;
        p.reloadUntil = 0;
        this.events.push({ type: 'respawn', playerId: p.id });
      }
      if (p.reloadUntil && p.reloadUntil <= t) { p.ammo = WEAPONS[p.weapon].magazine; p.reloadUntil = 0; }
    }
    if (t >= this.endsAt) this.end();
  }

  end() {
    if (this.state !== 'playing') return;
    this.state = 'ended';
    const players = [...this.players.values()];
    if (this.mode.teams) {
      const { alfa, bravo } = this.teamScore;
      this.winner = alfa === bravo ? null : (alfa > bravo ? 'alfa' : 'bravo');
    } else {
      const sorted = [...players].sort((a, b) => b.tags - a.tags || a.deaths - b.deaths);
      this.winner = sorted[0] && (!sorted[1] || sorted[0].tags > sorted[1].tags) ? sorted[0].id : null;
    }
    const rewards = {};
    for (const p of players) {
      const won = this.mode.teams ? p.team === this.winner : p.id === this.winner;
      rewards[p.id] = MATCH.coinsPlay + p.tags * MATCH.coinsPerTag + (won ? MATCH.coinsWin : 0);
    }
    this.events.push({ type: 'end', winner: this.winner, rewards });
  }

  backToLobby(byId) {
    this.requireHost(byId);
    this.state = 'lobby';
  }

  // Estado público (sem tokens). As assinaturas vão junto para a mira mostrar o nome
  // do alvo em tempo real; a decisão do acerto continua sendo do servidor.
  snapshot() {
    const t = this.now();
    return {
      code: this.code, mode: this.modeId, state: this.state, hostId: this.hostId,
      endsInMs: this.state === 'playing' ? Math.max(0, this.endsAt - t) : 0,
      teamScore: this.teamScore, winner: this.winner,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, team: p.team, scanned: !!p.signature, signature: p.signature, connected: p.connected,
        hp: p.hp, alive: p.alive, respawnInMs: p.alive ? 0 : Math.max(0, p.respawnAt - t),
        protected: p.protectedUntil > t, weapon: p.weapon, ammo: p.ammo,
        reloading: p.reloadUntil > t, tags: p.tags, deaths: p.deaths,
        accuracy: p.shots ? Math.round((p.hits / p.shots) * 100) : 0,
      })),
    };
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }
}
