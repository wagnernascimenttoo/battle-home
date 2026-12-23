import './style.css';
import { WEAPONS, MODES } from '@shared/rules.js';
import { profile, save, addCoins, equip, equippedSkin } from './profile.js';
import { renderArmory, leaveArmory } from './armory.js';
import { weaponImage } from './weapon-images.js';
import { Net } from './net.js';
import { Vision } from './vision.js';
import { startCamera, stopCamera, requestMotionPermission } from './camera.js';
import { MatchView } from './match.js';
import { Scanner } from './scanner.js';
import { setHp, setAmmo, setNades, setPerf, kick, followFinger } from './controls.js';
import { quality } from './quality.js';
import { aim } from './aim.js';
import { steer } from './steer.js';
import { followPosture, releasePosture } from './posture.js';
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
  setHp, setAmmo, setNades, setPerf, info: $('hud-info'), feed: $('hud-feed'), banner: $('hud-banner'),
  dead: $('hud-dead'), deadText: $('dead-text'), deadCount: $('dead-count'), flashEl: $('flash'),
};
const match = new MatchView({ video, canvas: overlay, vision, net, ui: hud });

// ---------------------------------------------------------------- navegação
let backTo = 'home';
function show(name) {
  if (state.screen === 'armory' && name !== 'armory') leaveArmory();
  state.screen = name;
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.dataset.screen === name);
  if (name === 'home') { renderHome(); leaveFullscreen(); }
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

// ---------------------------------------------------------------- versão nova no ar
// O app aberto pede partes da versão antiga, que já não existem: recarrega uma vez.
window.addEventListener('vite:preloadError', (e) => {
  if (sessionStorage.getItem('bh.reloaded') || state.room) return;
  sessionStorage.setItem('bh.reloaded', '1');
  e.preventDefault();
  location.reload();
});

// ---------------------------------------------------------------- início
function renderHome() {
  $('home-coins').textContent = profile.coins;
  $('home-gun').src = weaponImage(profile.equipped, equippedSkin(profile.equipped));
  $('home-gun-name').textContent = WEAPONS[profile.equipped].name;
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
    const [{ Stage }, { ViewModel }, { Grenades }] = await Promise.all([import('./gl/stage.js'), import('./gl/viewmodel.js'), import('./grenades.js')]);
    const stage = new Stage($('stage'));
    const viewModel = new ViewModel(stage.view, { onReloadStep: sfx.reloadStep });
    return { stage, viewModel, Grenades };
  })().catch((e) => { view3d = null; throw e; });
  return view3d;
}

async function equipView(view, weapon = profile.equipped) {
  await view.viewModel.equip(weapon, equippedSkin(weapon));
  return view;
}

async function startSolo(mode) {
  unlockAudio();
  goFullscreen();
  const motion = await requestMotionPermission().catch(() => false);
  let game;
  try {
    await openCam('solo');
    $('cam-loading').style.display = '';
    $('cam-loading').textContent = mode === 'zombies' ? 'Acordando os zumbis…' : 'Montando os drones…';
    const [{ SoloGame }, { stage, viewModel }] = await Promise.all([
      import('./solo.js'), loadView3D().then(equipView),
      mode === 'zombies' ? import('./gl/zombies.js').then((m) => m.loadZombies()) : null,
    ]);
    if (state.camMode !== 'solo') return; // saiu durante o carregamento
    game = new SoloGame({ canvas: overlay, video, ui: hud, stage, viewModel, mode, onEnd: showSoloResults });
    await game.prepare();
    if (state.camMode !== 'solo') return;
  } catch (e) {
    if (state.camMode === 'solo') $('cam-loading').textContent = `Erro: ${e.message}`;
    return;
  }
  $('cam-loading').style.display = 'none';
  state.solo = game;
  $('hud-weapon').textContent = game.weapon.name;
  $('btn-nade').hidden = false;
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
  goFullscreen();
  requestMotionPermission().catch(() => {}); // iPhone: só vale dentro de um toque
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
  goFullscreen();
  requestMotionPermission().catch(() => {});
  try { await net.join(code, n); } catch (e) { $('home-error').textContent = e.message; }
});
$('go-armory').addEventListener('click', () => { backTo = 'home'; show('armory'); });
$('go-settings').addEventListener('click', () => { backTo = 'home'; show('settings'); });

// ---------------------------------------------------------------- rede
net.on('joined', (m) => {
  state.meId = m.playerId;
  net.send({ t: 'weapon', weapon: profile.equipped });
  loadView3D().catch(() => {}); // adianta o 3D enquanto as pessoas se escaneiam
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
net.on('grenadeResult', (r) => match.onGrenadeResult(r));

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
  $('lobby-start').textContent = missing ? `Iniciar (${missing === 1 ? 'falta 1 escaneamento' : `faltam ${missing} escaneamentos`})` : `Iniciar: ${mode.name}`;
  if (r.state === 'ended') $('lobby-start').textContent = 'Nova partida';
}

// ---------------------------------------------------------------- câmera
// Tela cheia no celular: some a barra do navegador, que na horizontal come um quinto da altura.
function goFullscreen() {
  if (!matchMedia('(pointer: coarse)').matches || document.fullscreenElement) return;
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(followPosture).catch(() => {});
}
function leaveFullscreen() {
  releasePosture();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

async function openCam(mode) {
  state.camMode = mode;
  const scr = document.querySelector('[data-screen="cam"]');
  scr.dataset.mode = mode;
  quality.begin();
  show('cam');
  $('cam-loading').style.display = '';
  hud.feed.innerHTML = '';
  hud.dead.classList.remove('show');
  try {
    await startCamera(video, mode === 'scan' ? state.facing : 'environment');
    if (mode === 'match' || mode === 'scan') await vision.init((s) => { $('cam-loading').textContent = s; });
    $('cam-loading').style.display = 'none';
  } catch (e) {
    $('cam-loading').textContent = `Erro: ${e.message}. Permita o acesso à câmera e use HTTPS.`;
    throw e;
  }
}

function closeCam() {
  release(true);
  state.solo?.stop();
  state.solo = null;
  match.stop();
  scanner.stop();
  stopCamera(video);
  state.camMode = null;
}

$('cam-exit').addEventListener('click', () => {
  const mode = state.camMode;
  closeCam();
  if (mode === 'solo' || mode === 'bench') show('home');
  else if (mode === 'match') { net.leave(); state.room = null; show('home'); }
  else show('lobby');
});

// gatilho: segurar repete o tiro, e arrastar o mesmo dedo leva a mira pela tela
const fireBtn = $('btn-fire');
let fireAt = null; // { id, x, y, x0, y0 }: o dedo que está no gatilho
fireBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (fireAt) return;
  try { fireBtn.setPointerCapture(e.pointerId); } catch { /* disparo pelo teclado */ }
  kick();
  if (!state.solo?.scan && !thrower()?.held) {
    fireAt = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
    steer.grab();
  }
  if (state.solo) {
    state.solo.fire();
    // as armas 3D já têm o clarão do cano; as outras piscam a tela
    if (!profile.settings.reduceFlashes && !state.solo.weapon.viewModel) flash(hud.flashEl);
    clearInterval(state.soloAuto);
    state.soloAuto = setInterval(() => state.solo?.fire(true), 30);
  } else match.pressTrigger(true);
});
fireBtn.addEventListener('pointermove', (e) => {
  if (e.pointerId !== fireAt?.id) return;
  steer.drag(e.clientX - fireAt.x, e.clientY - fireAt.y, overlay.clientWidth, overlay.clientHeight, profile.settings.fireDrag / 100);
  Object.assign(fireAt, { x: e.clientX, y: e.clientY });
  if (steer.held) followFinger(e.clientX - fireAt.x0, e.clientY - fireAt.y0);
});
// centre: a mira volta na hora, em vez de esperar o próximo toque
const release = (centre = false) => {
  clearInterval(state.soloAuto);
  match.pressTrigger(false);
  fireAt = null;
  steer.drop(performance.now(), centre);
  followFinger(0, 0);
};
const fireEnd = (e) => { if (!fireAt || e.pointerId === fireAt.id) release(); };
fireBtn.addEventListener('pointerup', fireEnd);
fireBtn.addEventListener('pointercancel', fireEnd);
$('btn-aim').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!thrower()?.held) aim.toggle();
});
$('btn-reload').addEventListener('click', () => {
  if (state.solo) state.solo.reload();
  else net.send({ t: 'reload' });
});
// granada: toque arremessa na hora; segurar mostra a linha, o dedo e o celular movem o ponto
const nadeBtn = $('btn-nade'), nadeCancel = $('nade-cancel');
const thrower = () => state.solo?.nades ?? match.nades;
let nadeAt = null;
const overCancel = (e) => {
  const r = nadeCancel.getBoundingClientRect();
  return Math.hypot(e.clientX - r.x - r.width / 2, e.clientY - r.y - r.height / 2) < r.width * 0.75;
};
nadeBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (nadeAt || state.solo?.scan || (!state.solo && !match.canThrow)) return;
  if (!thrower()?.press(performance.now())) return;
  release(true); // solta o gatilho da rajada
  aim.reset();
  try { nadeBtn.setPointerCapture(e.pointerId); } catch { /* teclado */ }
  nadeAt = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
nadeBtn.addEventListener('pointermove', (e) => {
  if (e.pointerId !== nadeAt?.id) return;
  thrower()?.drag(e.clientX - nadeAt.x, e.clientY - nadeAt.y);
  Object.assign(nadeAt, { x: e.clientX, y: e.clientY });
  nadeCancel.classList.toggle('over', overCancel(e));
});
const nadeEnd = (e) => {
  if (e.pointerId !== nadeAt?.id) return;
  nadeAt = null;
  nadeCancel.classList.remove('over');
  if (e.type === 'pointercancel' || (e.clientX && overCancel(e))) thrower()?.cancel();
  else thrower()?.release(performance.now());
};
nadeBtn.addEventListener('pointerup', nadeEnd);
nadeBtn.addEventListener('pointercancel', nadeEnd);
// teclado no desktop: espaço atira, R recarrega, G granada
window.addEventListener('keydown', (e) => {
  if (state.screen !== 'cam' || e.repeat) return;
  if (e.code === 'Space') fireBtn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }));
  if (e.code === 'KeyF' && !thrower()?.held) aim.toggle();
  if (e.code === 'KeyR') $('btn-reload').click();
  if (e.code === 'KeyG') nadeBtn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }));
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') release();
  if (e.code === 'KeyG') nadeBtn.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
});

// ---------------------------------------------------------------- teste de desempenho
$('go-bench').addEventListener('click', async () => {
  goFullscreen();
  const loading = $('cam-loading'), alive = () => state.camMode === 'bench';
  let rows, info;
  try {
    await openCam('bench');
    loading.style.display = '';
    loading.textContent = 'Preparando o teste…';
    const [{ runBench, deviceInfo }, view, zombies] = await Promise.all([
      import('./bench.js'), loadView3D().then((v) => equipView(v, 'm4')), import('./gl/zombies.js'),
    ]);
    await zombies.loadZombies();
    if (!alive()) return;
    const models = ['mulher', 'terno', 'magro', 'mulher'].map((model) => new zombies.ZombieModel({ model, scale: 1 }));
    loading.style.display = 'none';
    info = deviceInfo(view.stage);
    rows = await runBench({
      video, overlay, stage: view.stage, viewModel: view.viewModel, models, alive,
      onStep: (i, n, name) => { hud.banner.textContent = `Teste ${i + 1} de ${n}: ${name}`; hud.banner.classList.add('show'); },
    });
  } catch (e) {
    if (alive()) { loading.style.display = ''; loading.textContent = `Erro: ${e.message}`; }
    return;
  } finally { hud.banner.classList.remove('show'); }
  if (!rows) return;
  closeCam();
  $('bench-info').textContent = info;
  $('bench-rows').innerHTML = rows.map((r) => `<tr><td>${r.name}</td><td><b>${r.fps}</b></td><td>${r.slow}</td><td>${r.js}</td><td>${r.flow ?? '-'}</td></tr>`).join('');
  show('bench');
});

// ---------------------------------------------------------------- partida
async function enterMatch() {
  if (state.camMode) closeCam();
  try { await openCam('match'); } catch { return; }
  const me = state.room.players.find((p) => p.id === state.meId);
  $('hud-weapon').textContent = WEAPONS[me?.weapon]?.name ?? '';
  match.setRoom(state.room, state.meId);
  // sem WebGL a partida continua, só sem a arma na tela
  const v = await loadView3D().then((view) => equipView(view, me?.weapon)).catch((e) => {
    console.error('arma 3D', e);
    match.toast('A arma 3D não carregou. Feche e abra o jogo de novo.');
    return null;
  });
  if (state.camMode !== 'match') return;
  if (v) {
    v.viewModel.setVisible(true);
    await match.setView(v);
    if (state.camMode !== 'match') { match.stop(); return; }
  } else await match.setView(null);
  $('btn-nade').hidden = !v;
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
const scanner = new Scanner({
  video, canvas: overlay, vision,
  el: {
    root: $('hud-scan'), title: $('scan-title'), hint: $('scan-hint'), progress: $('scan-progress'),
    checks: [...document.querySelectorAll('#hud-scan [data-check]')], skip: $('scan-skip'), again: $('scan-again'),
    confirm: $('scan-confirm'), resultTitle: $('scan-result-title'), resultText: $('scan-result-text'), palette: $('scan-palette'),
  },
  onConfirm: (signature) => {
    net.send({ t: 'signature', playerId: state.scanTarget, signature });
    closeCam();
    show('lobby');
  },
});

async function openScan(playerId) {
  state.scanTarget = playerId;
  // escanear a si mesmo: câmera frontal por padrão
  state.facing = playerId === state.meId ? 'user' : 'environment';
  try { await openCam('scan'); } catch { return; }
  startScanner();
}

function startScanner() {
  if (state.camMode !== 'scan') return;
  const { players } = state.room;
  scanner.start({
    name: players.find((x) => x.id === state.scanTarget)?.name ?? 'jogador',
    self: state.scanTarget === state.meId,
    mirror: state.facing === 'user',
    others: players.filter((p) => p.id !== state.scanTarget && p.signature),
  });
}

$('scan-flip').addEventListener('click', async () => {
  scanner.stop();
  state.facing = state.facing === 'user' ? 'environment' : 'user';
  try { await startCamera(video, state.facing); } catch (e) { $('cam-loading').textContent = `Erro: ${e.message}`; $('cam-loading').style.display = ''; return; }
  startScanner();
});

// ---------------------------------------------------------------- ajustes
function renderSettings() {
  document.querySelectorAll('[data-setting]').forEach((el) => {
    const k = el.dataset.setting;
    if (el.type === 'checkbox') el.checked = !!profile.settings[k];
    else el.value = profile.settings[k] ?? 'auto';
  });
  $('fov-val').textContent = profile.settings.fov;
  $('drag-val').textContent = profile.settings.fireDrag;
}
document.querySelectorAll('[data-setting]').forEach((el) => el.addEventListener('input', () => {
  const k = el.dataset.setting;
  profile.settings[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
  $('fov-val').textContent = profile.settings.fov;
  $('drag-val').textContent = profile.settings.fireDrag;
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
window.__bh = { net, state, vision, match, profile, quality, scanner, aim, steer };
