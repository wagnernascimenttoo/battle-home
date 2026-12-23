import './style.css';
import { WEAPONS, MODES, SIG_BINS, similarity, normalizeHist } from '@shared/rules.js';
import { profile, save, addCoins, buy, equip } from './profile.js';
import { Net } from './net.js';
import { Vision } from './vision.js';
import { startCamera, stopCamera, requestMotionPermission } from './camera.js';
import { MatchView } from './match.js';
import { unlockAudio, flash, sfx } from './fx.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const net = new Net();
const vision = new Vision();

const state = {
  screen: null,
  room: null,
  meId: null,
  camMode: null, // 'solo' | 'match' | 'scan'
  scanTarget: null,
  facing: 'environment',
  solo: null,
  lastResultsFrom: null,
};

const hud = {
  hp: $('hud-hp'), ammo: $('hud-ammo'), info: $('hud-info'), feed: $('hud-feed'), banner: $('hud-banner'),
  dead: $('hud-dead'), deadText: $('dead-text'), deadCount: $('dead-count'), flashEl: $('flash'),
};
const match = new MatchView({ video, canvas: overlay, vision, net, ui: hud });

// ---------------------------------------------------------------- navegação
let backTo = 'home';
function show(name) {
  state.screen = name;
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.dataset.screen === name);
  if (name === 'home') renderHome();
  if (name === 'armory') renderArmory();
  if (name === 'settings') renderSettings();
}
document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => show(backTo)));

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------------------------------------------------------- segurança
const age = $('safety-age');
age.addEventListener('change', () => { $('safety-ok').disabled = !age.checked; });
$('safety-ok').addEventListener('click', () => {
  profile.safetyAccepted = true;
  profile.settings.reduceFlashes = $('safety-flash').checked;
  save();
  show('home');
});

// ---------------------------------------------------------------- início
function renderHome() {
  $('home-coins').textContent = profile.coins;
  $('name').value = profile.name;
  $('home-error').textContent = '';
}
function playerName() {
  const n = $('name').value.trim();
  profile.name = n;
  save();
  return n;
}
function requireName() {
  const n = playerName();
  if (!n) { $('home-error').textContent = 'Digite seu nome primeiro.'; return null; }
  return n;
}

// O 3D (three.js, arma, zumbis) só é baixado quando a pessoa entra num jogo.
let view3d = null;
function loadView3D() {
  view3d ??= (async () => {
    const [{ Stage }, { ViewModel }] = await Promise.all([import('./gl/stage.js'), import('./gl/viewmodel.js')]);
    const stage = new Stage($('stage'), video);
    const viewModel = await ViewModel.create(stage.view, { onReloadStep: sfx.reloadStep });
    viewModel.setVisible(false);
    return { stage, viewModel };
  })().catch((e) => { view3d = null; throw e; });
  return view3d;
}

async function startSolo(mode) {
  unlockAudio();
  const motion = await requestMotionPermission().catch(() => false);
  let game;
  try {
    await openCam('solo');
    $('cam-loading').style.display = '';
    $('cam-loading').textContent = mode === 'zombies' ? 'Acordando os zumbis…' : 'Montando os drones…';
    const [{ SoloGame }, { stage, viewModel }] = await Promise.all([
      import('./solo.js'), loadView3D(),
      mode === 'zombies' ? import('./gl/zombies.js').then((m) => m.loadZombies()) : null,
    ]);
    if (state.camMode !== 'solo') return; // saiu durante o carregamento
    game = new SoloGame({ canvas: overlay, ui: hud, stage, viewModel, mode, onEnd: showSoloResults });
  } catch (e) {
    if (state.camMode === 'solo') $('cam-loading').textContent = `Erro: ${e.message}`;
    return;
  }
  $('cam-loading').style.display = 'none';
  state.solo = game;
  $('hud-weapon').textContent = game.weapon.name;
  game.start();
  if (!motion) game.banner('Sem giroscópio: arraste a tela para olhar em volta', 3500);
}

function showSoloResults(r) {
  closeCam();
  addCoins(r.coins);
  $('res-title').textContent = `Você caiu na onda ${r.wave}`;
  $('res-body').innerHTML = `<p>${r.kills} ${r.noun} abatidos · ${r.crits} críticos · ${r.score} pontos</p><p>Recorde: onda ${r.best}</p>`;
  $('res-coins').textContent = r.coins;
  state.lastResultsFrom = r.mode;
  show('results');
}
$('go-solo').addEventListener('click', () => startSolo('drones'));
$('go-zombies').addEventListener('click', () => startSolo('zombies'));

async function createRoom(mode) {
  const n = requireName();
  if (!n) return;
  unlockAudio();
  try { await net.create(n, mode); } catch (e) { $('home-error').textContent = e.message; }
}
$('go-create-ffa').addEventListener('click', () => createRoom('ffa'));
$('go-create-teams').addEventListener('click', () => createRoom('teams'));
$('code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });
$('go-join').addEventListener('click', async () => {
  const n = requireName();
  if (!n) return;
  const code = $('code').value.trim();
  if (code.length !== 4) { $('home-error').textContent = 'O código tem 4 letras.'; return; }
  unlockAudio();
  try { await net.join(code, n); } catch (e) { $('home-error').textContent = e.message; }
});
$('go-armory').addEventListener('click', () => { backTo = 'home'; show('armory'); });
$('go-settings').addEventListener('click', () => { backTo = 'home'; show('settings'); });

// ---------------------------------------------------------------- rede
net.on('joined', (m) => {
  state.meId = m.playerId;
  net.send({ t: 'weapon', weapon: profile.equipped });
});
net.on('error', (m) => {
  const target = state.screen === 'lobby' ? $('lobby-error') : $('home-error');
  target.textContent = m.message;
  if (m.message === 'Sessão expirada.') { net.leave(); show('home'); }
  if (state.camMode === 'match') match.toast(m.message);
});
net.on('state', (m) => {
  const prev = state.room?.state;
  state.room = m.room;
  match.setRoom(m.room, state.meId);
  if (m.room.state === 'playing' && state.camMode !== 'match') enterMatch();
  if (m.room.state === 'lobby' && (state.screen === 'home' || state.screen === 'results' || prev === 'ended')) show('lobby');
  if (state.screen === 'lobby') renderLobby();
});
net.on('event', (m) => {
  match.onEvent(m.ev);
  if (m.ev.type === 'hit' && m.ev.targetId === state.meId) flash(hud.flashEl, 'rgba(255,0,60,0.35)');
  if (m.ev.type === 'end') showMatchResults(m.ev);
});
net.on('fireResult', (r) => match.onFireResult(r));

// ---------------------------------------------------------------- sala
document.querySelectorAll('#lobby-modes [data-mode]').forEach((b) =>
  b.addEventListener('click', () => net.send({ t: 'mode', mode: b.dataset.mode })));
$('lobby-start').addEventListener('click', () => net.send({ t: 'start' }));
$('lobby-leave').addEventListener('click', () => { net.leave(); state.room = null; show('home'); });
$('lobby-weapon').addEventListener('change', (e) => {
  equip(e.target.value);
  net.send({ t: 'weapon', weapon: e.target.value });
});

function renderLobby() {
  const r = state.room;
  if (!r) return;
  $('lobby-error').textContent = '';
  $('lobby-code').textContent = r.code;
  const isHost = r.hostId === state.meId;
  document.querySelectorAll('#lobby-modes [data-mode]').forEach((b) => {
    b.classList.toggle('on', b.dataset.mode === r.mode);
    b.disabled = !isHost;
  });
  const mode = MODES[r.mode];
  const list = $('lobby-players');
  list.innerHTML = r.players.map((p) => `
    <li class="${p.team ?? ''}">
      <span class="pname">${esc(p.name)}${p.id === r.hostId ? ' ★' : ''}${p.id === state.meId ? ' (você)' : ''}${p.connected ? '' : ' · offline'}</span>
      ${mode.teams ? `<button class="btn tiny team" data-team="${p.id}" ${isHost || p.id === state.meId ? '' : 'disabled'}>${p.team === 'alfa' ? 'Alfa' : 'Bravo'}</button>` : ''}
      <button class="btn tiny ${p.scanned ? 'ok' : 'warn'}" data-scan="${p.id}">${p.scanned ? '✓ Reescanear' : 'Escanear'}</button>
    </li>`).join('');
  list.querySelectorAll('[data-scan]').forEach((b) => b.addEventListener('click', () => openScan(b.dataset.scan)));
  list.querySelectorAll('[data-team]').forEach((b) => b.addEventListener('click', () => {
    const p = r.players.find((x) => x.id === b.dataset.team);
    net.send({ t: 'team', playerId: p.id, team: p.team === 'alfa' ? 'bravo' : 'alfa' });
  }));
  const sel = $('lobby-weapon');
  const me = r.players.find((p) => p.id === state.meId);
  sel.innerHTML = profile.unlocked.map((id) => `<option value="${id}">${esc(WEAPONS[id].name)} (${WEAPONS[id].category})</option>`).join('');
  sel.value = me?.weapon ?? profile.equipped;
  const missing = r.players.filter((p) => !p.scanned).length;
  $('lobby-start').style.display = isHost ? '' : 'none';
  $('lobby-start').textContent = missing ? `Iniciar (faltam ${missing} escaneamentos)` : `Iniciar: ${mode.name}`;
  if (r.state === 'ended') $('lobby-start').textContent = 'Nova partida';
}

// ---------------------------------------------------------------- câmera
async function openCam(mode) {
  state.camMode = mode;
  const scr = document.querySelector('[data-screen="cam"]');
  scr.dataset.mode = mode;
  show('cam');
  $('cam-loading').style.display = '';
  hud.feed.innerHTML = '';
  hud.dead.classList.remove('show');
  try {
    await startCamera(video, mode === 'scan' ? state.facing : 'environment');
    if (mode !== 'solo') await vision.init((s) => { $('cam-loading').textContent = s; });
    $('cam-loading').style.display = 'none';
  } catch (e) {
    $('cam-loading').textContent = `Erro: ${e.message}. Permita o acesso à câmera e use HTTPS.`;
    throw e;
  }
}

function closeCam() {
  state.solo?.stop();
  state.solo = null;
  match.stop();
  scanStop();
  stopCamera(video);
  state.camMode = null;
}

$('cam-exit').addEventListener('click', () => {
  const mode = state.camMode;
  closeCam();
  if (mode === 'solo') show('home');
  else if (mode === 'match') { net.leave(); state.room = null; show('home'); }
  else show('lobby');
});

// gatilho: pointer events cobrem toque e mouse; segurar = automático na SMG
const fireBtn = $('btn-fire');
fireBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  fireBtn.setPointerCapture(e.pointerId);
  if (state.solo) {
    state.solo.fire();
    // a Desert Eagle já tem o clarão do cano; as outras piscam a tela
    if (!profile.settings.reduceFlashes && !state.solo.weapon.viewModel) flash(hud.flashEl);
    if (state.solo.weapon.id === 'smg') state.soloAuto = setInterval(() => state.solo?.fire(), 50);
  } else match.pressTrigger(true);
});
const release = () => { clearInterval(state.soloAuto); match.pressTrigger(false); };
fireBtn.addEventListener('pointerup', release);
fireBtn.addEventListener('pointercancel', release);
$('btn-reload').addEventListener('click', () => {
  if (state.solo) state.solo.reload();
  else net.send({ t: 'reload' });
});
// teclado no desktop: espaço atira, R recarrega
window.addEventListener('keydown', (e) => {
  if (state.screen !== 'cam' || e.repeat) return;
  if (e.code === 'Space') fireBtn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }));
  if (e.code === 'KeyR') $('btn-reload').click();
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') release(); });

// ---------------------------------------------------------------- partida
async function enterMatch() {
  if (state.camMode) closeCam();
  try { await openCam('match'); } catch { return; }
  const me = state.room.players.find((p) => p.id === state.meId);
  $('hud-weapon').textContent = WEAPONS[me?.weapon]?.name ?? '';
  match.setRoom(state.room, state.meId);
  // sem WebGL a partida continua, só sem a arma na tela
  const v = await loadView3D().catch(() => null);
  if (state.camMode !== 'match') return;
  match.setView(v?.stage ?? null, v?.viewModel ?? null);
  match.start();
  match.toast('VALENDO!');
}

function showMatchResults(ev) {
  closeCam();
  const r = state.room;
  const coins = ev.rewards?.[state.meId] ?? 0;
  addCoins(coins);
  profile.stats.matches++;
  const me = r.players.find((p) => p.id === state.meId);
  profile.stats.tags += me?.tags ?? 0;
  save();
  let title;
  if (r.mode === 'teams') title = ev.winner ? `Vitória do time ${ev.winner === 'alfa' ? 'Alfa' : 'Bravo'}` : 'Empate';
  else title = ev.winner ? `${r.players.find((p) => p.id === ev.winner)?.name ?? '?'} venceu` : 'Empate';
  $('res-title').textContent = title;
  const rows = [...r.players].sort((a, b) => b.tags - a.tags)
    .map((p) => `<tr class="${p.team ?? ''}"><td>${esc(p.name)}</td><td>${p.tags}</td><td>${p.deaths}</td><td>${p.accuracy}%</td></tr>`).join('');
  $('res-body').innerHTML = `<table class="score"><tr><th>Jogador</th><th>Elim.</th><th>Mortes</th><th>Precisão</th></tr>${rows}</table>`;
  $('res-coins').textContent = coins;
  state.lastResultsFrom = 'match';
  show('results');
}

$('res-again').addEventListener('click', () => {
  if (state.lastResultsFrom === 'drones' || state.lastResultsFrom === 'zombies') startSolo(state.lastResultsFrom);
  else if (state.room) {
    if (state.room.hostId === state.meId) net.send({ t: 'lobby' });
    show('lobby');
  } else show('home');
});
$('res-home').addEventListener('click', () => {
  if (state.room) { net.leave(); state.room = null; }
  show('home');
});

// ---------------------------------------------------------------- escaneamento
let scanRaf = 0;
let scanSamples = [];
let scanning = false;

async function openScan(playerId) {
  state.scanTarget = playerId;
  const p = state.room.players.find((x) => x.id === playerId);
  // escanear a si mesmo: câmera frontal por padrão
  state.facing = playerId === state.meId ? 'user' : 'environment';
  try { await openCam('scan'); } catch { return; }
  $('scan-text').textContent = playerId === state.meId
    ? 'Segure o celular longe, com ombros e barriga visíveis. Melhor ainda: peça a outro jogador para te escanear.'
    : `Aponte para ${p?.name}. Ombros e cintura precisam aparecer.`;
  $('scan-progress').style.width = '0%';
  scanSamples = [];
  scanning = false;
  scanLoop();
}

function scanLoop() {
  vision.update(video);
  const g = overlay.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const sw = overlay.clientWidth * dpr, sh = overlay.clientHeight * dpr;
  if (overlay.width !== sw || overlay.height !== sh) { overlay.width = sw; overlay.height = sh; }
  g.clearRect(0, 0, sw, sh);
  const pose = vision.mainPose();
  if (pose) {
    const vw = video.videoWidth, vh = video.videoHeight;
    const scale = Math.max(sw / vw, sh / vh);
    const ox = (sw - vw * scale) / 2, oy = (sh - vh * scale) / 2;
    const mirror = state.facing === 'user';
    const q = Vision.torsoQuad(pose).map((p) => ({
      x: mirror ? sw - (ox + p.x * vw * scale) : ox + p.x * vw * scale, y: oy + p.y * vh * scale,
    }));
    g.strokeStyle = scanning ? '#ff3d7f' : '#19e3b1';
    g.lineWidth = 3 * dpr;
    g.beginPath(); q.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.stroke();
    if (scanning) {
      const s = vision.torsoSignature(pose);
      if (s) scanSamples.push(s);
      $('scan-progress').style.width = `${Math.min(100, (scanSamples.length / 25) * 100)}%`;
      if (scanSamples.length >= 25) { finishScan(); return; }
    }
  }
  scanRaf = requestAnimationFrame(scanLoop);
}

function scanStop() { cancelAnimationFrame(scanRaf); scanning = false; }

$('scan-go').addEventListener('click', () => { scanSamples = []; scanning = true; });
$('scan-flip').addEventListener('click', async () => {
  state.facing = state.facing === 'user' ? 'environment' : 'user';
  await startCamera(video, state.facing);
});

function finishScan() {
  scanStop();
  const avg = new Array(SIG_BINS).fill(0);
  for (const s of scanSamples) s.forEach((v, i) => { avg[i] += v; });
  const sig = normalizeHist(avg);
  // Avisa se a roupa é parecida demais com a de outro jogador (ponto fraco do método)
  const clash = state.room.players
    .filter((p) => p.id !== state.scanTarget && p.signature)
    .map((p) => ({ p, s: similarity(sig, p.signature) }))
    .sort((a, b) => b.s - a.s)[0];
  net.send({ t: 'signature', playerId: state.scanTarget, signature: sig });
  closeCam();
  show('lobby');
  if (clash && clash.s > 0.8) {
    $('lobby-error').textContent = `Atenção: a roupa parece muito com a de ${clash.p.name} (${Math.round(clash.s * 100)}%). Acertos entre vocês podem falhar. Troquem de camiseta ou usem coletes de cores diferentes.`;
  }
}

// ---------------------------------------------------------------- arsenal
function renderArmory() {
  $('armory-coins').textContent = profile.coins;
  $('armory-list').innerHTML = Object.values(WEAPONS).map((w) => {
    const owned = profile.unlocked.includes(w.id);
    const eq = profile.equipped === w.id;
    const action = eq ? '<span class="tag">Equipada</span>'
      : owned ? `<button class="btn tiny" data-equip="${w.id}">Equipar</button>`
        : `<button class="btn tiny" data-buy="${w.id}" ${profile.coins < w.price ? 'disabled' : ''}>◆ ${w.price}</button>`;
    return `<li><div><b>${esc(w.name)}</b> <small>${esc(w.category)}</small>
      <div class="stats">Dano ${w.damage} · ${Math.round(60000 / w.fireIntervalMs)} tiros/min · pente ${w.magazine}</div></div>${action}</li>`;
  }).join('');
  $('armory-list').querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => { buy(b.dataset.buy); renderArmory(); }));
  $('armory-list').querySelectorAll('[data-equip]').forEach((b) => b.addEventListener('click', () => { equip(b.dataset.equip); renderArmory(); }));
}

// ---------------------------------------------------------------- ajustes
function renderSettings() {
  document.querySelectorAll('[data-setting]').forEach((el) => {
    const k = el.dataset.setting;
    if (el.type === 'checkbox') el.checked = !!profile.settings[k];
    else el.value = profile.settings[k];
  });
  $('fov-val').textContent = profile.settings.fov;
}
document.querySelectorAll('[data-setting]').forEach((el) => el.addEventListener('input', () => {
  const k = el.dataset.setting;
  profile.settings[k] = el.type === 'checkbox' ? el.checked : Number(el.value);
  $('fov-val').textContent = profile.settings.fov;
  save();
}));

// ---------------------------------------------------------------- inicialização
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
// impede zoom/rolagem acidental durante o jogo
document.addEventListener('gesturestart', (e) => e.preventDefault());

if (!profile.safetyAccepted) show('safety');
else if (net.session) { show('home'); net.resume(); }
else show('home');

// Ganchos de diagnóstico (usados pelos testes automatizados e pelo console)
window.__bh = { net, state, vision, match, profile };
