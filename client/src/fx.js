// Som sintetizado (WebAudio, sem arquivos), vibração e flashes respeitando as configurações.
import { profile } from './profile.js';

let ctx = null;
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function unlockAudio() { try { audio(); } catch { /* sem áudio */ } }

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

const SHOT = {
  pistol: () => tone({ freq: 1400, to: 300, dur: 0.12, type: 'sawtooth', vol: 0.12 }),
  smg: () => tone({ freq: 1800, to: 500, dur: 0.06, type: 'square', vol: 0.08 }),
  rifle: () => tone({ freq: 1100, to: 180, dur: 0.16, type: 'sawtooth', vol: 0.14 }),
  shotgun: () => { tone({ freq: 2500, dur: 0.25, noise: true, vol: 0.3 }); tone({ freq: 300, to: 60, dur: 0.2, type: 'sine', vol: 0.2 }); },
};

export const sfx = {
  shot: (w) => (SHOT[w] || SHOT.pistol)(),
  hit: () => tone({ freq: 900, to: 1400, dur: 0.08, type: 'triangle', vol: 0.15 }),
  tag: () => { tone({ freq: 600, to: 1200, dur: 0.15, type: 'triangle', vol: 0.2 }); setTimeout(() => tone({ freq: 1200, to: 1800, dur: 0.2, type: 'triangle', vol: 0.2 }), 120); },
  hurt: () => tone({ freq: 200, to: 80, dur: 0.25, type: 'sawtooth', vol: 0.2 }),
  empty: () => tone({ freq: 220, dur: 0.05, type: 'square', vol: 0.08 }),
  reload: () => { tone({ freq: 500, dur: 0.05, vol: 0.08 }); setTimeout(() => tone({ freq: 700, dur: 0.05, vol: 0.08 }), 150); },
  boom: () => tone({ freq: 900, dur: 0.5, noise: true, vol: 0.35 }),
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
