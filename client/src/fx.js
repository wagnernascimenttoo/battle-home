// Som (WebAudio: sintetizado, mais gravações: Desert Eagle, M4A1, zumbis e dor do jogador), vibração e flashes respeitando as configurações.
import { profile } from './profile.js';
import deagleUrl from './assets/desert-eagle.mp3?url';
import m4Url from './assets/m4-shot.mp3?url';
import m4OutUrl from './assets/m4-mag-out.mp3?url';
import m4InUrl from './assets/m4-mag-in.mp3?url';
import m4BoltUrl from './assets/m4-bolt.mp3?url';
import zombie1Url from './assets/zombie-1.mp3?url';
import zombie2Url from './assets/zombie-2.mp3?url';
import zombie3Url from './assets/zombie-3.mp3?url';
import zombie4Url from './assets/zombie-4.mp3?url';
import zombie5Url from './assets/zombie-5.mp3?url';
import hurt1Url from './assets/hurt-1.mp3?url';
import hurt2Url from './assets/hurt-2.mp3?url';
import hurt3Url from './assets/hurt-3.mp3?url';
import hurt4Url from './assets/hurt-4.mp3?url';
import hurt5Url from './assets/hurt-5.mp3?url';

let ctx = null;
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// Sons gravados: decodifica uma vez, corta o silêncio inicial (o MP3 tem ~50 ms, que
// soariam como atraso no gatilho) e nivela o volume pelo pico.
const SAMPLES = {
  deagle: { url: deagleUrl, vol: 0.85 },
  m4: { url: m4Url, vol: 0.55 },
  m4Out: { url: m4OutUrl, vol: 0.6 },
  m4In: { url: m4InUrl, vol: 0.6 },
  m4Bolt: { url: m4BoltUrl, vol: 0.7 },
  zombie1: { url: zombie1Url, vol: 0.75 },
  zombie2: { url: zombie2Url, vol: 0.75 },
  zombie3: { url: zombie3Url, vol: 0.75 },
  zombie4: { url: zombie4Url, vol: 0.75 },
  zombie5: { url: zombie5Url, vol: 0.75 },
  hurt1: { url: hurt1Url, vol: 0.6 },
  hurt2: { url: hurt2Url, vol: 0.6 },
  hurt3: { url: hurt3Url, vol: 0.6 },
  hurt4: { url: hurt4Url, vol: 0.6 },
  hurt5: { url: hurt5Url, vol: 0.6 },
};

async function loadSample(s) {
  const res = await fetch(s.url);
  if (!res.ok) throw new Error(`som ${res.status}`);
  const buffer = await audio().decodeAudioData(await res.arrayBuffer());
  const d = buffer.getChannelData(0);
  let peak = 0, onset = 0;
  for (const x of d) peak = Math.max(peak, Math.abs(x));
  while (onset < d.length && Math.abs(d[onset]) < peak * 0.08) onset++;
  Object.assign(s, { buffer, offset: Math.max(0, onset / buffer.sampleRate - 0.002), gain: s.vol / (peak || 1) });
}

let bus = null;
function output(a) {
  if (!bus) { bus = a.createDynamicsCompressor(); bus.connect(a.destination); }
  return bus;
}

// jitter: varia o tom, para tiros seguidos não soarem idênticos
// pitch: tom base; vol: 0..1 sobre o volume do som; pan: -1 esquerda, 1 direita
function sample(name, fallback, jitter = 0, { pitch = 1, vol = 1, pan = 0 } = {}) {
  if (!profile.settings.sound) return;
  const s = SAMPLES[name];
  if (!s.buffer) { load(s); if (typeof fallback === 'function') fallback(); else tone(fallback); return; } // falhou antes? tenta de novo enquanto joga
  const a = audio();
  const src = a.createBufferSource(), g = a.createGain();
  src.buffer = s.buffer;
  src.playbackRate.value = pitch * (1 + (Math.random() * 2 - 1) * jitter);
  g.gain.value = s.gain * vol;
  src.connect(g);
  // Safari antigo não tem StereoPanner: fica no centro
  if (pan && a.createStereoPanner) { const p = a.createStereoPanner(); p.pan.value = pan; g.connect(p).connect(output(a)); } else g.connect(output(a));
  src.start(0, s.offset);
}

const load = (s) => { s.loading ??= loadSample(s).catch(() => { s.loading = null; }); };

export function unlockAudio() {
  try {
    audio();
    Object.values(SAMPLES).forEach(load);
  } catch { /* sem áudio */ }
}

const M4_STEPS = ['m4Out', 'm4In', 'm4Bolt'];
function reloadStep(i, weapon) {
  const click = { freq: [1800, 1100, 2600][i], dur: [0.05, 0.08, 0.10][i], noise: true, vol: [0.18, 0.35, 0.4][i] };
  if (weapon === 'm4') sample(M4_STEPS[i], click);
  else tone(click);
}

// Gemido: dente de serra grave por um filtro de "vogal" que abre e fecha.
function groan(pitch = 1, vol = 0.6) {
  if (!profile.settings.sound) return;
  try {
    const a = audio(), t = a.currentTime, dur = 0.9 + Math.random() * 0.5;
    const o = a.createOscillator(), lfo = a.createOscillator(), depth = a.createGain(), f = a.createBiquadFilter(), g = a.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(92 * pitch, t);
    o.frequency.linearRampToValueAtTime(70 * pitch, t + dur);
    lfo.frequency.value = 21 + Math.random() * 8;
    depth.gain.value = 9;
    lfo.connect(depth).connect(o.frequency);
    f.type = 'bandpass';
    f.Q.value = 3;
    f.frequency.setValueAtTime(320, t);
    f.frequency.linearRampToValueAtTime(720, t + dur * 0.4);
    f.frequency.linearRampToValueAtTime(260, t + dur);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.4 * Math.min(1, vol), t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(output(a));
    o.start(t); lfo.start(t); o.stop(t + dur); lfo.stop(t + dur);
  } catch { /* ignora */ }
}

// Sorteia sem repetir o último: a mesma gravação duas vezes seguidas denuncia o truque.
const lastPick = {};
function pick(key, list) {
  const pool = list.length > 1 ? list.filter((x) => x !== lastPick[key]) : list;
  return (lastPick[key] = pool[Math.floor(Math.random() * pool.length)]);
}

// Trechos escolhidos por duração e volume: curtos no ataque, o longo na morte.
const VOICES = { idle: ['zombie1', 'zombie2', 'zombie5'], rise: ['zombie1', 'zombie2'], attack: ['zombie3', 'zombie5', 'zombie2'], death: ['zombie4'] };
const VOICE_PITCH = { idle: 1, rise: 0.9, attack: 1.2, death: 1.15 };
function zombie(kind, { pitch = 1, vol = 1, pan = 0 } = {}) {
  const p = pitch * VOICE_PITCH[kind];
  sample(pick('zombie', VOICES[kind]), () => groan(p, vol), 0.05, { pitch: p, vol, pan });
}

// Dor do jogador. Numa rajada sai um gemido só, não um por tiro.
const PAIN_GAP_MS = 450;
let painAt = -1e9;
function pain() {
  const t = performance.now();
  if (t - painAt < PAIN_GAP_MS) return;
  painAt = t;
  sample(pick('pain', ['hurt1', 'hurt2', 'hurt3', 'hurt4', 'hurt5']), { freq: 200, to: 80, dur: 0.25, type: 'sawtooth', vol: 0.2 }, 0.04);
}

function tone({ freq = 440, to = freq, dur = 0.1, type = 'square', vol = 0.15, noise = false }) {
  if (!profile.settings.sound) return;
  try {
    const a = audio();
    const t = a.currentTime;
    const g = a.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    g.connect(a.destination);
    if (noise) {
      const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const src = a.createBufferSource();
      src.buffer = buf;
      const f = a.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = freq;
      src.connect(f).connect(g);
      src.start(t);
    } else {
      const o = a.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
      o.connect(g);
      o.start(t);
      o.stop(t + dur);
    }
  } catch { /* ignora */ }
}

function explosion(dist = 4) {
  if (!profile.settings.sound) return;
  try {
    const a = audio(), t = a.currentTime, near = 1 / Math.max(1, dist / 4), dur = 1.5;
    const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1200 + 5000 * near, t);
    f.frequency.exponentialRampToValueAtTime(90, t + dur * 0.8);
    g.gain.setValueAtTime(0.35 + 0.6 * near, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(output(a));
    src.start(t);
    const o = a.createOscillator(), og = a.createGain();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.45);
    og.gain.setValueAtTime(0.4 + 0.5 * near, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    o.connect(og).connect(output(a));
    o.start(t);
    o.stop(t + 0.6);
  } catch { /* ignora */ }
}

const SHOT = {
  deagle: () => sample('deagle', { freq: 1600, dur: 0.35, noise: true, vol: 0.5 }, 0.03),
  m4: () => sample('m4', { freq: 2200, dur: 0.12, noise: true, vol: 0.35 }, 0.025),
  pistol: () => tone({ freq: 1400, to: 300, dur: 0.12, type: 'sawtooth', vol: 0.12 }),
  smg: () => tone({ freq: 1800, to: 500, dur: 0.06, type: 'square', vol: 0.08 }),
  rifle: () => tone({ freq: 1100, to: 180, dur: 0.16, type: 'sawtooth', vol: 0.14 }),
  shotgun: () => { tone({ freq: 2500, dur: 0.25, noise: true, vol: 0.3 }); tone({ freq: 300, to: 60, dur: 0.2, type: 'sine', vol: 0.2 }); },
};

export const sfx = {
  shot: (w) => (SHOT[w] || SHOT.pistol)(),
  hit: () => tone({ freq: 900, to: 1400, dur: 0.08, type: 'triangle', vol: 0.15 }),
  crit: () => { tone({ freq: 1500, to: 2300, dur: 0.12, type: 'triangle', vol: 0.22 }); tone({ freq: 2600, dur: 0.05, noise: true, vol: 0.12 }); },
  zombie,
  pain,
  thud: () => setTimeout(() => tone({ freq: 160, dur: 0.22, noise: true, vol: 0.5 }), 420),
  // etapas da recarga em primeira pessoa: solta o carregador, encaixa, fecha o ferrolho
  reloadStep,
  tag: () => { tone({ freq: 600, to: 1200, dur: 0.15, type: 'triangle', vol: 0.2 }); setTimeout(() => tone({ freq: 1200, to: 1800, dur: 0.2, type: 'triangle', vol: 0.2 }), 120); },
  empty: () => tone({ freq: 220, dur: 0.05, type: 'square', vol: 0.08 }),
  reload: () => { tone({ freq: 500, dur: 0.05, vol: 0.08 }); setTimeout(() => tone({ freq: 700, dur: 0.05, vol: 0.08 }), 150); },
  boom: () => tone({ freq: 900, dur: 0.5, noise: true, vol: 0.35 }),
  // granada: pino, arremesso, quique e explosão (mais abafada e fraca quanto mais longe)
  pin: () => { tone({ freq: 3400, dur: 0.05, noise: true, vol: 0.3 }); setTimeout(() => tone({ freq: 2600, to: 1900, dur: 0.06, type: 'triangle', vol: 0.10 }), 55); },
  toss: () => tone({ freq: 700, dur: 0.22, noise: true, vol: 0.3 }),
  clink: () => { tone({ freq: 2100, to: 1500, dur: 0.07, type: 'triangle', vol: 0.12 }); setTimeout(() => tone({ freq: 1700, to: 1200, dur: 0.06, type: 'triangle', vol: 0.07 }), 170); },
  explosion,
  // drones: chegada, trava da mira, disparo e queda
  rotor: (size = 1) => { tone({ freq: 95 / size, to: 150 / size, dur: 1.3, type: 'sawtooth', vol: 0.05 }); tone({ freq: 900, dur: 1.2, noise: true, vol: 0.05 }); },
  lock: () => { tone({ freq: 1250, dur: 0.05, type: 'square', vol: 0.05 }); setTimeout(() => tone({ freq: 1650, dur: 0.07, type: 'square', vol: 0.05 }), 130); },
  zap: (size = 1) => tone({ freq: 1900 / size, to: 240, dur: 0.14, type: 'sawtooth', vol: 0.12 }),
  crash: (k = 1) => { tone({ freq: 420, dur: 0.18, noise: true, vol: 0.4 * k }); tone({ freq: 310, to: 170, dur: 0.12, type: 'triangle', vol: 0.18 * k }); },
  burn: () => { tone({ freq: 1500, dur: 0.16, noise: true, vol: 0.28 }); tone({ freq: 520, to: 90, dur: 0.16, type: 'sawtooth', vol: 0.1 }); },
  // zumbis: terra se abrindo e garras
  dig: () => [0, 420, 900].forEach((ms) => setTimeout(() => tone({ freq: 300, dur: 0.4, noise: true, vol: 0.3 }), ms)),
  claw: () => { tone({ freq: 3000, dur: 0.12, noise: true, vol: 0.4 }); tone({ freq: 140, to: 60, dur: 0.18, type: 'sine', vol: 0.35 }); },
  wave: () => tone({ freq: 300, to: 900, dur: 0.4, type: 'triangle', vol: 0.15 }),
};

export function vibrate(pattern) {
  if (profile.settings.haptics && navigator.vibrate) navigator.vibrate(pattern);
}

// Flash de tela: com "reduzir flashes" vira uma borda suave, sem piscar a tela inteira.
export function flash(el, color = 'rgba(255,255,255,0.35)') {
  if (profile.settings.reduceFlashes) {
    el.style.boxShadow = `inset 0 0 40px ${color}`;
    setTimeout(() => { el.style.boxShadow = ''; }, 180);
    return;
  }
  el.style.background = color;
  setTimeout(() => { el.style.background = ''; }, 70);
}
