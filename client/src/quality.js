// Qualidade gráfica. Mede o ritmo real dos quadros e troca resolução por fluidez.
import { profile } from './profile.js';

// Do mais bonito ao mais leve. Telas de celular passam de 2,5 pixels físicos por ponto:
// desenhar o 3D em todos eles é o que mais custa numa GPU de entrada.
export const LEVELS = [
  { gl: 2.0, hud: 2.0, particles: 1 },
  { gl: 1.5, hud: 2.0, particles: 1 },
  { gl: 1.15, hud: 1.5, particles: 0.7 },
  { gl: 0.85, hud: 1.5, particles: 0.5 },
  { gl: 0.85, hud: 1.25, particles: 0.4, capMs: 30 }, // 30 quadros constantes em vez de 40 aos trancos
];
const KEY = 'bh.quality.v1';
const WINDOW = 45;          // quadros por medição
const SLOW_MS = 19.5;       // média acima disso: não está segurando 60
const VERY_SLOW_MS = 25;
const CLIMB_AFTER = 10;     // medições boas seguidas antes de tentar subir

function firstGuess() {
  const saved = Number(localStorage.getItem(KEY) ?? NaN);
  if (LEVELS[saved]) return Math.min(saved, LEVELS.length - 2);
  // deviceMemory só existe no Chrome; 4 GB ou menos é aparelho de entrada
  if ((navigator.deviceMemory ?? 8) <= 4) return 2;
  return 1;
}

class Quality {
  constructor() {
    this.level = 1;
    this.fps = 0;
    this.begin();
  }

  get mode() { return profile.settings.quality ?? 'auto'; }

  begin() {
    this.level = this.mode === 'high' ? 0 : this.mode === 'low' ? 3 : firstGuess();
    this.ceiling = 0;
    this.good = 0;
    this.drop();
  }

  drop() { this.sum = 0; this.n = 0; this.last = 0; this.shown = 0; }

  get spec() { return LEVELS[this.level]; }
  dpr(kind) { return Math.min(window.devicePixelRatio || 1, this.spec[kind]); }

  // true: pule este quadro (nível com teto de quadros)
  skip(t) {
    if (this.spec.capMs && t - this.shown < this.spec.capMs) return true;
    this.shown = t;
    return false;
  }

  // Uma vez por quadro desenhado.
  tick(t) {
    const dt = t - this.last;
    this.last = t;
    if (dt <= 0 || dt > 250) { this.sum = this.n = 0; return; } // voltou do fundo ou acabou de abrir
    this.sum += dt;
    if (++this.n < WINDOW) return;
    const avg = this.sum / this.n;
    this.sum = this.n = 0;
    this.fps = Math.round(1000 / avg);
    if (this.mode !== 'auto' || this.spec.capMs) return;
    const lowest = LEVELS.length - 1;
    if (avg > (this.level === lowest - 1 ? VERY_SLOW_MS : SLOW_MS)) {
      this.good = 0;
      if (this.level >= lowest) return;
      this.level = Math.min(lowest, this.level + (avg > VERY_SLOW_MS && this.level < lowest - 2 ? 2 : 1));
      this.ceiling = this.level; // já vimos que acima daqui engasga
      this.persist();
    } else if (avg < SLOW_MS && ++this.good >= CLIMB_AFTER && this.level > this.ceiling) {
      this.good = 0;
      this.level--;
      this.persist();
    }
  }

  persist() { try { localStorage.setItem(KEY, String(this.level)); } catch { /* sem armazenamento */ } }
}

export const quality = new Quality();

// Ajusta um canvas 2D à tela, na densidade do nível atual. Devolve as medidas em pixels.
export function fitCanvas(c) {
  const dpr = quality.dpr('hud');
  const sw = Math.round(c.clientWidth * dpr), sh = Math.round(c.clientHeight * dpr);
  if (c.width !== sw || c.height !== sh) { c.width = sw; c.height = sh; }
  return { sw, sh, dpr };
}

// Escreve no DOM só quando o valor muda: cada escrita custa layout e pintura.
const last = new WeakMap();
export function setText(el, text) {
  if (last.get(el) === text) return;
  last.set(el, text);
  el.textContent = text;
}
