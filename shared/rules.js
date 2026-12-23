// Regras compartilhadas entre cliente e servidor.
// O servidor é a autoridade: o cliente usa isto só para feedback imediato.

// critMult: multiplicador de ponto fraco (cabeça do zumbi, câmera do drone), só no solo.
// zoom: aproximação do botão de mira (padrão 1,5).
// viewModel: tem modelo 3D em primeira pessoa. auto: segurar atira em rajada; as outras repetem mais devagar.
export const WEAPONS = {
  pistol: {
    id: 'pistol', name: 'Faísca P9', category: 'Pistola',
    damage: 25, fireIntervalMs: 300, magazine: 12, reloadMs: 1200,
    aimRadius: 0.06, // fração do lado menor da tela tolerada em torno da mira
    price: 0,
    viewModel: true,
  },
  deagle: {
    id: 'deagle', name: 'Desert Eagle', category: 'Pistola pesada',
    damage: 53, fireIntervalMs: 380, magazine: 7, reloadMs: 2200,
    aimRadius: 0.045, price: 0, critMult: 2.5, viewModel: true, zoom: 1.4,
  },
  m4: {
    id: 'm4', name: 'M4A1', category: 'Fuzil automático',
    damage: 17, fireIntervalMs: 90, magazine: 30, reloadMs: 2700,
    aimRadius: 0.045, price: 0, critMult: 2, viewModel: true, auto: true, zoom: 1.9,
  },
  smg: {
    id: 'smg', name: 'Enxame S30', category: 'Submetralhadora',
    damage: 12, fireIntervalMs: 100, magazine: 30, reloadMs: 1800,
    aimRadius: 0.08, price: 400, auto: true,
    viewModel: true,
  },
  rifle: {
    id: 'rifle', name: 'Lança R7', category: 'Fuzil',
    damage: 34, fireIntervalMs: 220, magazine: 20, reloadMs: 2200,
    aimRadius: 0.04, price: 900,
    viewModel: true,
  },
  shotgun: {
    id: 'shotgun', name: 'Trovão X2', category: 'Escopeta',
    damage: 60, fireIntervalMs: 850, magazine: 6, reloadMs: 2600,
    aimRadius: 0.14, price: 700,
    viewModel: true,
  },
};

// Intervalo entre tiros. Segurando o botão, a arma que não é automática também repete, mas mais
// devagar: quem toca no ritmo certo continua atirando mais rápido.
export const HOLD_SLOWDOWN = 1.25;
export const fireGap = (w, held = false) => w.fireIntervalMs * (held && !w.auto ? HOLD_SLOWDOWN : 1);

export const MODES = {
  ffa: { id: 'ffa', name: 'Todos contra todos', minPlayers: 2, maxPlayers: 4, scoreLimit: 10, teams: false },
  teams: { id: 'teams', name: 'Equipes 3v3', minPlayers: 2, maxPlayers: 6, scoreLimit: 15, teams: true },
};

export const MATCH = {
  durationMs: 5 * 60 * 1000,
  maxHp: 100,
  respawnMs: 5000,
  spawnProtectionMs: 2000,
  // Confiança mínima da identificação visual para o servidor aceitar um acerto
  minMatchScore: 0.55,
  minMatchMargin: 0.05,
  coinsPerTag: 10,
  coinsWin: 50,
  coinsPlay: 15,
};

export const TEAMS = ['alfa', 'bravo'];

// Sem letras ambíguas (I, O, 0, 1) para ditar o código em voz alta
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function makeRoomCode(rand = Math.random) {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}

// --- Assinatura visual -------------------------------------------------------
// Histograma de cor HSV do tronco: 12 matizes x 2 níveis (saturação/valor) + 4
// tons acromáticos (preto, cinza escuro, cinza claro, branco) = 28 bins.
export const SIG_BINS = 12 * 2 + 4;

export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max === 0 ? 0 : d / max, max];
}

export function binForPixel(r, g, b) {
  const [h, s, v] = rgbToHsv(r, g, b);
  if (s < 0.22 || v < 0.18) {
    // acromático
    if (v < 0.18) return 24;
    if (v < 0.45) return 25;
    if (v < 0.75) return 26;
    return 27;
  }
  const hueBin = Math.floor(h / 30) % 12;
  const tone = v > 0.6 ? 1 : 0;
  return hueBin * 2 + tone;
}

export function normalizeHist(hist) {
  let sum = 0;
  for (const x of hist) sum += x;
  if (sum <= 0) return hist.map(() => 0);
  return hist.map((x) => x / sum);
}

// Coeficiente de Bhattacharyya: 1 = idêntico, 0 = nada em comum
export function similarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.sqrt(Math.max(0, a[i]) * Math.max(0, b[i]));
  return Math.min(1, s);
}

// Retorna {id, score, margin} do melhor candidato, ou null.
export function bestMatch(hist, candidates) {
  let best = null, second = 0;
  for (const c of candidates) {
    if (!c.signature) continue;
    const score = similarity(hist, c.signature);
    if (!best || score > best.score) {
      if (best) second = Math.max(second, best.score);
      best = { id: c.id, score };
    } else if (score > second) second = score;
  }
  if (!best) return null;
  return { ...best, margin: best.score - second };
}

export function isValidSignature(sig) {
  return Array.isArray(sig) && sig.length === SIG_BINS &&
    sig.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1);
}

// --- Granada -----------------------------------------------------------------
// Cada jogador tem `count` por onda (solo) ou por partida (com amigos). Distâncias em metros.
// Raio e queda de dano seguem a HE do CS, em escala: lá são 98 de dano e 350 unidades
// (1 unidade = 1 polegada, ou seja, 8,9 m), o que cobriria uma casa inteira.
const CS_RADIUS = 350 * 0.0254;
export const GRENADE = {
  id: 'grenade', name: 'Granada', count: 3, cooldownMs: 900, fuseMs: 450,
  solo: { damage: 180, radius: CS_RADIUS * 0.5, min: 2, max: 12 },    // 4,4 m
  match: { damage: 98, radius: CS_RADIUS * 0.34, min: 1.5, max: 8 },  // 3,0 m: um cômodo
};
export const BLAST_CORE = 1 / 3; // até este ponto do raio o dano ainda passa de 60%

// Queda gaussiana com sigma = raio / 3, a mesma curva do CS.
export function blastDamage(spec, dist) {
  if (!(dist >= 0) || dist > spec.radius) return 0;
  const s = spec.radius / 3;
  return Math.round(spec.damage * Math.exp((-dist * dist) / (2 * s * s)));
}
