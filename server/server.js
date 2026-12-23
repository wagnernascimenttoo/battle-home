// Servidor HTTP(S) + WebSocket. Serve o build do cliente e é a autoridade da partida.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Lobby, GameError } from './game.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '../client/dist');
const PORT = Number(process.env.PORT || 8080);
const MAX_MSG_PER_SEC = 40;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.task': 'application/octet-stream',
  '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.webp': 'image/webp',
};

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200); res.end('ok'); return; }
  let file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST)) { res.writeHead(403); res.end(); return; }
  const missing = !fs.existsSync(file) || fs.statSync(file).isDirectory();
  // Arquivo que não existe é 404, nunca a página inicial: durante uma publicação, o aparelho
  // guardaria esse HTML no lugar do som ou do modelo 3D, e a arma ficaria quebrada até limpar o cache.
  if (missing && path.extname(file)) { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end(); return; }
  if (missing) file = path.join(DIST, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(503); res.end('Rode "npm run build" primeiro.'); return; }
  const ext = path.extname(file);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Permissions-Policy': 'camera=(self), accelerometer=(self), gyroscope=(self)',
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(file).pipe(res);
}

// HTTPS opcional (câmera no celular exige contexto seguro). Em produção, use o TLS do provedor.
const server = process.env.TLS_KEY && process.env.TLS_CERT
  ? https.createServer({ key: fs.readFileSync(process.env.TLS_KEY), cert: fs.readFileSync(process.env.TLS_CERT) }, serveStatic)
  : http.createServer(serveStatic);

export const lobby = new Lobby();
const sockets = new Map(); // playerId -> ws

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(room, msg) {
  for (const id of room.players.keys()) send(sockets.get(id), msg);
}

function flush(room) {
  for (const ev of room.drainEvents()) broadcast(room, { t: 'event', ev });
  broadcast(room, { t: 'state', room: room.snapshot() });
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 });

wss.on('connection', (ws) => {
  let room = null;
  let player = null;
  let bucket = MAX_MSG_PER_SEC;
  const refill = setInterval(() => { bucket = MAX_MSG_PER_SEC; }, 1000);

  const attach = (r, p) => {
    room = r; player = p;
    const old = sockets.get(p.id);
    if (old && old !== ws) old.close(4000, 'replaced');
    sockets.set(p.id, ws);
    send(ws, { t: 'joined', code: r.code, playerId: p.id, token: p.token });
    flush(r);
  };

  ws.on('message', (raw) => {
    if (--bucket < 0) return; // flood: ignora
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    try {
      switch (msg.t) {
        case 'create': { const r = lobby.createRoom(msg.name, msg.mode); attach(r.room, r.player); break; }
        case 'join': { const r = lobby.joinRoom(msg.code, msg.name); attach(r.room, r.player); break; }
        case 'rejoin': { const r = lobby.rejoin(msg.code, msg.token); attach(r.room, r.player); break; }
        default: {
          if (!room || !player) throw new GameError('Entre em uma sala primeiro.');
          handleInRoom(ws, room, player, msg);
          flush(room);
        }
      }
    } catch (err) {
      if (err instanceof GameError) send(ws, { t: 'error', message: err.message, ref: msg?.t });
      else { console.error(err); send(ws, { t: 'error', message: 'Erro interno.' }); }
    }
  });

  ws.on('close', () => {
    clearInterval(refill);
    if (room && player && sockets.get(player.id) === ws) {
      sockets.delete(player.id);
      room.disconnect(player.id);
      flush(room);
    }
  });
});

function handleInRoom(ws, room, player, msg) {
  switch (msg.t) {
    case 'mode': room.setMode(player.id, msg.mode); break;
    case 'team': room.setTeam(player.id, msg.playerId ?? player.id, msg.team); break;
    case 'signature': room.setSignature(player.id, msg.playerId ?? player.id, msg.signature); break;
    case 'weapon': room.setWeapon(player.id, msg.weapon); break;
    case 'start': room.start(player.id); break;
    case 'lobby': room.backToLobby(player.id); break;
    case 'reload': room.reload(player.id); break;
    case 'fire': {
      const r = room.fire(player.id, msg.observation ?? null);
      send(ws, { t: 'fireResult', seq: msg.seq, ...r });
      break;
    }
    case 'grenade': room.throwGrenade(player.id, msg.id); break;
    case 'boom': send(ws, { t: 'grenadeResult', id: msg.id, hits: room.explodeGrenade(player.id, msg.id, msg.hits) }); break;
    case 'leave':
      room.removePlayer(player.id);
      sockets.delete(player.id);
      ws.close(1000);
      break;
    case 'ping': send(ws, { t: 'pong', at: msg.at }); break;
    default: throw new GameError('Mensagem desconhecida.');
  }
}

setInterval(() => {
  for (const room of lobby.rooms.values()) {
    const before = room.state;
    room.tick();
    if (room.events.length || before !== room.state || room.state === 'playing') flush(room);
  }
}, 200);
setInterval(() => lobby.sweep(), 5000);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`Battle Home ouvindo em :${PORT}`));
}
export { server };
