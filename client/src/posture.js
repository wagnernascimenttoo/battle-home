// Vira a tela junto com o aparelho, mesmo com a rotação automática do Android desligada.
// Só funciona em tela cheia; onde o navegador não deixa (iPhone), a rotação do sistema vale.
import { postureOf } from './orientation.js';
import { profile } from './profile.js';

const HOLD_MS = 500; // tempo na posição nova antes de virar

let locked = null, candidate = null, since = 0, listening = false, denied = false;

function lock(type) {
  if (locked === type || denied) return;
  locked = type;
  screen.orientation.lock(type).catch((e) => {
    locked = null;
    if (e?.name === 'NotSupportedError') denied = true;
  });
}

function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (g?.x == null || !document.fullscreenElement) return;
  const p = postureOf(g);
  if (!p || p === locked) { candidate = null; return; }
  if (p !== candidate) { candidate = p; since = performance.now(); } else if (performance.now() - since > HOLD_MS) lock(p);
}

// Chamar depois de entrar em tela cheia.
export function followPosture() {
  if (!screen.orientation?.lock) return;
  locked = null;
  const mode = profile.settings.screen ?? 'auto';
  if (mode !== 'auto') { lock(mode); return; }
  if (!listening) { listening = true; window.addEventListener('devicemotion', onMotion); }
}

export function releasePosture() {
  if (listening) { listening = false; window.removeEventListener('devicemotion', onMotion); }
  locked = candidate = null;
  try { screen.orientation?.unlock?.(); } catch { /* não estava travada */ }
}
