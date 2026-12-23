// Chão livre ao redor do jogador, marcado por ele antes de jogar: para cada direção, até
// onde o piso vai antes do primeiro móvel ou parede. Sem ARCore nem giroscópio o celular não
// enxerga móveis; quem mostra é o jogador. Só matemática, sem tela nem 3D: testável em Node.
// Direções em graus, na convenção de dirFromAngles (0 = norte, crescendo para oeste).
export const BINS = 72;
const STEP = 360 / BINS;
export const MIN_REACH = 1.3;   // menos que isso não cabe um inimigo
export const MAX_REACH = 6;     // além disso 1° de erro na mira já vale mais de 40 cm
const MIN_BINS = 4;             // 20° de abertura
const FALLBACK = 2.4;           // sem marcação: um círculo pequeno, que cabe em quase todo cômodo
export const BODY = 0.28;       // meia largura de um zumbi, em metros

const wrap = (d) => ((d % 360) + 540) % 360 - 180;
const bin = (az) => ((Math.round(az / STEP) % BINS) + BINS) % BINS;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Onde a mira toca o chão: { az, dist } ou null se ela não aponta para o chão.
// dir no sistema do three.js (y para cima); height: altura do celular, em metros.
export function floorPoint(dir, height) {
  if (dir.y > -0.12) return null; // quase no horizonte: qualquer tremor vira metros
  const flat = Math.hypot(dir.x, dir.z);
  if (flat < 0.05) return null;   // apontado para os próprios pés: não há direção
  return { az: (Math.atan2(-dir.x, -dir.z) * 180) / Math.PI, dist: (height * flat) / -dir.y };
}

export class Arena {
  constructor() { this.clear(); }

  clear() {
    this.reach = new Array(BINS).fill(0);
    this.last = null;
    this.version = (this.version ?? 0) + 1;
  }

  // Círculo padrão, para quem pula a marcação.
  static open(radius = FALLBACK) {
    const a = new Arena();
    a.reach.fill(radius);
    a.guessed = true;
    return a;
  }

  // Contorno: liga o ponto anterior ao novo. Passar de novo pela mesma direção corrige.
  trace(az, dist) {
    const d = clamp(dist, 0, MAX_REACH);
    const from = this.last ?? { az, dist: d };
    const turn = wrap(az - from.az);
    // salto grande é perda de rastreio, não um giro: não inventa chão no caminho
    const n = Math.abs(turn) > 40 ? 0 : Math.ceil(Math.abs(turn) / (STEP / 2));
    for (let i = n ? 1 : 0; i <= n; i++) {
      const k = n ? i / n : 1;
      this.reach[bin(from.az + turn * k)] = from.dist + (d - from.dist) * k;
    }
    this.last = { az, dist: d };
    this.version++;
  }

  // Mudou a altura do celular: os ângulos marcados valem, as distâncias mudam com ela.
  scale(k) {
    this.reach = this.reach.map((r) => Math.min(MAX_REACH, r * k));
    this.last = null;
    this.version++;
  }

  // Soltou o botão: o próximo traço não se liga a este.
  lift() { this.last = null; }

  // Fecha falhas de até 10° entre dois trechos marcados, pelo lado mais curto.
  close() {
    const src = this.reach.slice(), at = (i) => src[(i + BINS) % BINS];
    for (let i = 0; i < BINS; i++) {
      if (src[i]) continue;
      const a = at(i - 1) || at(i - 2), b = at(i + 1) || (at(i - 1) ? at(i + 2) : 0);
      if (a && b) this.reach[i] = Math.min(a, b);
    }
    this.version++;
  }

  get open() { return this.reach.filter((r) => r >= MIN_REACH).length; }
  get ready() { return this.open >= MIN_BINS; }
  get degrees() { return this.open * STEP; }
  get area() { return this.reach.reduce((s, r) => s + (r * r * STEP * Math.PI) / 360, 0); }
  // Alcance típico das direções abertas.
  get typical() {
    const r = this.reach.filter((x) => x >= MIN_REACH).sort((a, b) => a - b);
    return r.length ? r[r.length >> 1] : 0;
  }

  // Até onde vai o chão nesta direção; 0 = fechado.
  at(az) {
    const k = az / STEP, i = Math.floor(k), f = k - i;
    const a = this.reach[((i % BINS) + BINS) % BINS], b = this.reach[(((i + 1) % BINS) + BINS) % BINS];
    if (!a || !b) return f < 0.5 ? a : b;
    if (Math.abs(a - b) > 0.5) return Math.min(a, b); // quina de móvel: não é rampa
    return a + (b - a) * f;
  }

  // Distância máxima para um corpo de meia largura `half` caber inteiro no chão livre.
  limit(az, half = BODY) {
    let r = this.at(az);
    // quanto mais perto, maior o ângulo que o corpo ocupa: refaz a conta na distância achada
    for (let i = 0; i < 2; i++) {
      const spread = Math.min(30, (Math.atan(half / Math.max(0.6, r - half)) * 180) / Math.PI);
      for (const o of [-spread, -spread / 2, spread / 2, spread]) r = Math.min(r, this.at(az + o));
    }
    return Math.max(0, r - half);
  }

  fits(az, dist, half = BODY) { return dist <= this.limit(az, half) + 1e-6; }

  // Ponto de entrada na borda do chão, longe de quem já está lá. `near`: prefere esta direção.
  spawn({ rand = Math.random, taken = [], near = null, half = BODY } = {}) {
    let best = null;
    for (let i = 0; i < BINS; i++) {
      const az = i * STEP, dist = this.limit(az, half);
      if (dist < MIN_REACH - BODY - 0.05) continue;
      const gap = taken.length ? Math.min(...taken.map((t) => Math.abs(wrap(t - az)))) : 90;
      const score = Math.min(gap, 60) / 60 + Math.min(dist, 4) / 6 + rand() * 0.7
        - (near == null ? 0 : (Math.abs(wrap(near - az)) / 180) * 3);
      if (!best || score > best.score) best = { score, az, dist };
    }
    // abertura estreita demais para o corpo inteiro: usa a direção mais funda
    if (!best) {
      const i = this.reach.indexOf(Math.max(...this.reach));
      best = { az: i * STEP, dist: Math.max(0.9, this.reach[i] - half) };
    }
    return { az: best.az, dist: best.dist };
  }

  // Quantos inimigos cabem de uma vez sem virar um amontoado (e sem pesar no aparelho).
  capacity(wave = 1) {
    const room = Math.min(Math.floor(this.area / 1.1), Math.floor(this.degrees / 22));
    return clamp(Math.min(room, 3 + Math.floor(wave / 3)), 1, 6);
  }

  // Quantos podem atacar ao mesmo tempo; os outros cercam e esperam a vez.
  attackers(wave = 1) { return clamp(Math.min(1 + Math.floor((wave + 1) / 3), Math.floor(this.degrees / 40)), 1, 3); }
}
