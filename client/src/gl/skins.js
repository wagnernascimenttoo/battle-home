// Pinta as skins em canvas (sem arquivos de imagem) e aplica nos materiais da arma.
// Trocar de skin só troca mapas, cores e uniformes: nenhum shader novo é compilado.
import * as THREE from 'three';

const W = 1024, H = 512;

function rng(seed) {
  let s = seed;
  return (a = 1, b = 0) => { s = (s * 16807) % 2147483647; return b + (s / 2147483647) * (a - b); };
}
const pick = (r, list) => list[Math.floor(r() * list.length)];

function fill(g, w, h, color) { g.fillStyle = color; g.fillRect(0, 0, w, h); }

function gradient(g, w, h, stops, diagonal = false) {
  const k = g.createLinearGradient(0, 0, diagonal ? w : 0, h);
  stops.forEach((c, i) => k.addColorStop(i / (stops.length - 1), c));
  fill(g, w, h, k);
}

function scratches(g, w, h, r, n, color, len = 60) {
  g.strokeStyle = color;
  for (let i = 0; i < n; i++) {
    const x = r(w), y = r(h);
    g.lineWidth = r(1.6, 0.4);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + r(len, 8), y + r(4, -4)); g.stroke();
  }
}

function splat(g, r, x, y, size, color) {
  g.fillStyle = color;
  g.beginPath(); g.arc(x, y, size, 0, 7); g.fill();
  const n = 5 + Math.floor(size / 3);
  for (let i = 0; i < n; i++) {
    const a = r(6.28), d = size * r(2.6, 1.0), s = size * r(0.34, 0.06);
    g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, s, 0, 7); g.fill();
  }
}

function blob(g, r, x, y, size, color, stretch = 1.7) {
  g.fillStyle = color;
  g.beginPath();
  const n = 9, pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 6.283, d = size * r(1.25, 0.55);
    return [x + Math.cos(a) * d * stretch, y + Math.sin(a) * d];
  });
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % n];
    if (!i) g.moveTo((ax + pts[n - 1][0]) / 2, (ay + pts[n - 1][1]) / 2);
    g.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
  }
  g.fill();
}

function petal(g, x, y, s, a, color) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.fillStyle = color;
  g.beginPath(); g.moveTo(0, 0);
  g.bezierCurveTo(s * 0.7, -s * 0.3, s * 0.5, -s, s * 0.12, -s * 1.05);
  g.lineTo(0, -s * 0.9); g.lineTo(-s * 0.12, -s * 1.05);
  g.bezierCurveTo(-s * 0.5, -s, -s * 0.7, -s * 0.3, 0, 0);
  g.fill(); g.restore();
}

function dots(g, x0, y0, x1, y1, step, color, grow) {
  g.fillStyle = color;
  for (let y = y0, row = 0; y < y1; y += step, row++) {
    for (let x = x0 + (row % 2) * step / 2; x < x1; x += step) {
      const k = grow((x - x0) / (x1 - x0), (y - y0) / (y1 - y0));
      if (k > 0.05) { g.beginPath(); g.arc(x, y, step * 0.5 * k, 0, 7); g.fill(); }
    }
  }
}

function chevrons(g, w, h, a, b, step) {
  fill(g, w, h, a);
  g.fillStyle = b;
  for (let y = -h; y < h * 2; y += step * 2) {
    g.beginPath();
    g.moveTo(0, y); g.lineTo(w / 2, y + w / 2); g.lineTo(w, y); g.lineTo(w, y + step); g.lineTo(w / 2, y + w / 2 + step); g.lineTo(0, y + step);
    g.fill();
  }
}

const RUBBER = { base: '#17181a', rough: 0.85 };

// paint(g, w, h, r): textura do corpo. grip/mag: cor lisa (base) ou função de pintura (paint).
const LOOKS = {
  deagle: {
    metal: 1, rough: 0.44, grip: RUBBER, mag: { base: '#26282c', rough: 0.5, metal: 0.9 }, trim: '#9a9da3',
    paint(g, w, h, r) { gradient(g, w, h, ['#71757c', '#60646a', '#565a60']); scratches(g, w, h, r, 900, 'rgba(255,255,255,0.05)', 200); scratches(g, w, h, r, 500, 'rgba(0,0,0,0.08)', 200); },
  },
  m4: {
    metal: 0.45, rough: 0.52, grip: RUBBER, mag: { base: '#2b2d31', rough: 0.5, metal: 0.6 }, trim: '#4a4d52',
    paint(g, w, h, r) { gradient(g, w, h, ['#2c2e32', '#222427', '#1b1c1f']); scratches(g, w, h, r, 700, 'rgba(255,255,255,0.035)', 90); scratches(g, w, h, r, 40, 'rgba(190,196,205,0.20)', 26); },
  },
  pistol: {
    metal: 0.35, rough: 0.46, grip: RUBBER, mag: { base: '#20262c', rough: 0.45, metal: 0.5 }, trim: '#8b949c',
    paint(g, w, h, r) { gradient(g, w, h, ['#4a5560', '#2c343c']); scratches(g, w, h, r, 300, 'rgba(255,255,255,0.05)', 80); },
  },
  smg: {
    metal: 0.35, rough: 0.46, grip: RUBBER, mag: { base: '#26231f', rough: 0.45, metal: 0.5 }, trim: '#8d8578',
    paint(g, w, h, r) { gradient(g, w, h, ['#5a5348', '#38332c']); scratches(g, w, h, r, 300, 'rgba(255,255,255,0.05)', 80); },
  },
  rifle: {
    metal: 0.35, rough: 0.46, grip: RUBBER, mag: { base: '#1f2633', rough: 0.45, metal: 0.5 }, trim: '#8a97ac',
    paint(g, w, h, r) { gradient(g, w, h, ['#46536a', '#2a3344']); scratches(g, w, h, r, 300, 'rgba(255,255,255,0.05)', 80); },
  },
  shotgun: {
    metal: 0.35, rough: 0.46, grip: RUBBER, mag: { base: '#261f24', rough: 0.45, metal: 0.5 }, trim: '#94868e',
    paint(g, w, h, r) { gradient(g, w, h, ['#574a52', '#352b32']); scratches(g, w, h, r, 300, 'rgba(255,255,255,0.05)', 80); },
  },
  selva: {
    metal: 0.1, rough: 0.72, grip: { base: '#23281b', rough: 0.85 }, mag: { base: '#4a5a2a', rough: 0.7 }, trim: '#3a3f33',
    paint(g, w, h, r) {
      fill(g, w, h, '#55702f');
      for (const [c, n, s] of [['#2c4522', 34, 58], ['#8c9440', 26, 44], ['#3a3020', 24, 38], ['#1f7a45', 10, 26], ['#1c2716', 22, 24]]) for (let i = 0; i < n; i++) blob(g, r, r(w), r(h), s * r(1.1, 0.5), c);
    },
  },
  acido: {
    metal: 0.75, rough: 0.34, grip: { base: '#3f4438', rough: 0.8 }, mag: { base: '#a9c21c', rough: 0.36, metal: 0.7 }, trim: '#5e6a2a',
    paint(g, w, h, r) {
      gradient(g, w, h, ['#dcf53a', '#a5c01c', '#7f9a14', '#c4de2c'], true);
      g.globalAlpha = 0.35;
      for (let i = 0; i < 26; i++) blob(g, r, r(w), r(h), r(46, 12), pick(r, ['#5d7510', '#eaff6a', '#829c17']), 3.2);
      g.globalAlpha = 1;
      scratches(g, w, h, r, 260, 'rgba(60,72,20,0.35)', 40);
      scratches(g, w, h, r, 200, 'rgba(250,255,200,0.30)', 60);
    },
  },
  prisma: {
    metal: 0.35, rough: 0.34, grip: { base: '#2b1466', rough: 0.6 }, mag: { base: '#ff7a1f', rough: 0.4, metal: 0.3 }, trim: '#1fc7b6',
    paint(g, w, h, r) {
      gradient(g, w, h, ['#ff8a24', '#f04a1c', '#7a1f8f'], true);
      for (let i = 0; i < 26; i++) {
        const x = r(w), y = r(h), s = r(190, 60);
        g.fillStyle = pick(r, ['#ff6b1a', '#ffa024', '#4b1fa8', '#2a1270', '#b02a7a', '#1fc7b6', '#6a2fd0']);
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + s, y + r(s * 0.5, -s * 0.5)); g.lineTo(x + r(s), y + s * r(1, 0.4)); g.fill();
      }
      for (let i = 0; i < 6; i++) { const x = r(w - 200), y = r(h - 120); dots(g, x, y, x + 210, y + 130, 15, pick(r, ['rgba(60,20,140,0.75)', 'rgba(255,170,50,0.75)', 'rgba(40,220,200,0.7)']), (u, v) => (1 - u) * (1 - Math.abs(v - 0.5))); }
    },
  },
  xadrez: {
    metal: 0.25, rough: 0.36, grip: { base: '#23202b', rough: 0.7 }, mag: { base: '#8f35d8', rough: 0.4, metal: 0.3 }, trim: '#27c4ea',
    paint(g, w, h, r) {
      gradient(g, w, h, ['#7b2ff0', '#c13ad0', '#ff4f9a'], true);
      const c = 26;
      g.save(); g.transform(1, 0, -0.45, 1, 0, 0);
      for (const [x0, n] of [[150, 5], [620, 6], [1080, 5]]) {
        g.fillStyle = '#f2f0f4'; g.fillRect(x0, 0, n * c, h);
        g.fillStyle = '#17151d';
        for (let i = 0; i < n; i++) for (let j = 0; j * c < h; j++) if ((i + j) % 2) g.fillRect(x0 + i * c, j * c, c, c);
        g.fillStyle = '#27c4ea'; g.fillRect(x0 - 26, 0, 14, h);
        g.fillStyle = '#ffd23f'; g.fillRect(x0 + n * c + 10, 0, 7, h);
      }
      g.restore();
      g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3;
      for (let i = 0; i < 9; i++) { const x = r(w), y = r(h); g.beginPath(); g.moveTo(x, y); g.lineTo(x + r(160, 60), y); g.stroke(); }
    },
  },
  respingo: {
    metal: 0.2, rough: 0.38, grip: { rough: 0.7, paint: (g, w, h) => chevrons(g, w, h, '#17171b', '#f0a81c', w * 0.2) }, mag: { base: '#1fd0dc', rough: 0.4 }, trim: '#ffa51f',
    paint(g, w, h, r) {
      gradient(g, w, h, ['#9a45f0', '#7a2ad6', '#a24af2'], true);
      for (let i = 0; i < 210; i++) splat(g, r, r(w), r(h), r(1) ** 2.4 * 30 + 4, pick(r, ['#27e0ea', '#ff4fb0', '#1a1426', '#27e0ea', '#ff8fd0', '#ffd23f']));
    },
  },
  petalas: {
    metal: 0.1, rough: 0.34, grip: { base: '#27305e', rough: 0.7 }, mag: { base: '#ff4f97', rough: 0.36 }, trim: '#3a4fd0',
    paint(g, w, h, r) {
      gradient(g, w, h, ['#faf7f8', '#ece6ea', '#f8f4f6']);
      for (const [x, wd, c] of [[60, 90, '#3346c8'], [165, 26, '#7f90ff'], [820, 120, '#3346c8'], [955, 22, '#ff5f9e']]) {
        g.fillStyle = c; g.beginPath(); g.moveTo(x, h); g.lineTo(x + 150, 0); g.lineTo(x + 150 + wd, 0); g.lineTo(x + wd, h); g.fill();
      }
      for (let i = 0; i < 230; i++) petal(g, r(w), r(h), r(52, 16), r(6.28), pick(r, ['#ff5f9e', '#ff8fbb', '#e2316f', '#ffc2d8', '#ff5f9e']));
      for (let i = 0; i < 16; i++) { const x = r(w), y = r(h); for (let k = 0; k < 5; k++) petal(g, x, y, 46, (k * 6.283) / 5, '#f0457f'); g.fillStyle = '#ffe08a'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
    },
  },
  ouro: {
    metal: 1, rough: 0.24, grip: { base: '#111215', rough: 0.55 }, mag: { base: '#d99c1c', rough: 0.26, metal: 1 }, trim: '#ffdf80',
    paint(g, w, h, r) { gradient(g, w, h, ['#ffd860', '#e9ab22', '#c98a12', '#f2bd38']); scratches(g, w, h, r, 500, 'rgba(255,245,190,0.12)', 160); scratches(g, w, h, r, 300, 'rgba(120,70,0,0.10)', 120); },
  },
};

function canvasTexture(w, h, seed, paint) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h, rng(seed));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// Materiais que a skin controla. Todos já nascem com mapa, para o shader nunca mudar.
export function skinSlots() {
  const white = () => canvasTexture(2, 2, 1, (g) => fill(g, 2, 2, '#fff'));
  const mat = () => new THREE.MeshStandardMaterial({ map: white() });
  return { paint: mat(), grip: mat(), mag: mat(), trim: mat() };
}

function setPart(m, part) {
  m.map.dispose();
  m.map = canvasTexture(part.paint ? 128 : 2, part.paint ? 128 : 2, 5, part.paint ?? ((g) => fill(g, 2, 2, part.base)));
  m.roughness = part.rough;
  m.metalness = part.metal ?? 0;
}

export function applySkin(slots, weaponId, skinId) {
  const look = LOOKS[skinId] ?? LOOKS[weaponId];
  slots.paint.map.dispose(); // uma textura por arma na memória do celular, não oito
  slots.paint.map = canvasTexture(W, H, 1234, look.paint);
  slots.paint.roughness = look.rough;
  slots.paint.metalness = look.metal;
  setPart(slots.grip, look.grip);
  setPart(slots.mag, look.mag);
  setPart(slots.trim, { base: look.trim, rough: 0.32, metal: 0.85 });
}
