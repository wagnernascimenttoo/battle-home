// Geometria e cor sobre as poses do MediaPipe. Sem DOM: usado na página, no worker e nos testes.
import { SIG_BINS, binForPixel, normalizeHist } from '@shared/rules.js';

const L = { NOSE: 0, LS: 11, RS: 12, LH: 23, RH: 24 };
export const SKELETON = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [24, 26], [25, 27], [26, 28]];

export const vis = (p) => p?.visibility ?? 1;

// Quadrilátero do tronco (coordenadas normalizadas), levemente encolhido para não pegar fundo.
export function torsoQuad(lm) {
  const ls = lm[L.LS], rs = lm[L.RS];
  if (!ls || !rs || vis(ls) < 0.5 || vis(rs) < 0.5) return null;
  let lh = lm[L.LH], rh = lm[L.RH];
  if (!lh || !rh || vis(lh) < 0.3 || vis(rh) < 0.3) {
    // quadril fora do quadro: estima pelo ombro
    const w = Math.hypot(ls.x - rs.x, ls.y - rs.y);
    lh = { x: ls.x, y: ls.y + w * 1.3 };
    rh = { x: rs.x, y: rs.y + w * 1.3 };
  }
  const quad = [ls, rs, rh, lh].map((p) => ({ x: p.x, y: p.y }));
  const cx = quad.reduce((s, p) => s + p.x, 0) / 4;
  const cy = quad.reduce((s, p) => s + p.y, 0) / 4;
  return quad.map((p) => ({ x: cx + (p.x - cx) * 0.75, y: cy + (p.y - cy) * 0.8 }));
}

// Histograma de cor do tronco, ou null se houver poucos pixels.
export function torsoHistogram(lm, { width: W, height: H, data }) {
  const quad = torsoQuad(lm);
  if (!quad) return null;
  const pts = quad.map((p) => ({ x: p.x * W, y: p.y * H }));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const minX = Math.max(0, Math.floor(Math.min(...xs))), maxX = Math.min(W - 1, Math.ceil(Math.max(...xs)));
  const minY = Math.max(0, Math.floor(Math.min(...ys))), maxY = Math.min(H - 1, Math.ceil(Math.max(...ys)));
  // cerca de 1500 amostras bastam: de perto, pula pixels
  const step = Math.max(1, Math.floor(Math.sqrt(((maxX - minX) * (maxY - minY)) / 1500)));
  const hist = new Array(SIG_BINS).fill(0);
  let n = 0;
  for (let y = minY; y <= maxY; y += step) {
    for (let x = minX; x <= maxX; x += step) {
      if (!inQuad(x + 0.5, y + 0.5, pts)) continue;
      const i = (y * W + x) * 4;
      hist[binForPixel(data[i], data[i + 1], data[i + 2])]++;
      n++;
    }
  }
  return n >= 40 ? normalizeHist(hist) : null;
}

// Caixa dos pontos visíveis, ou null se a pose for pouco confiável.
export function bodyBox(lm) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, n = 0;
  for (const p of lm) {
    if (vis(p) <= 0.5) continue;
    n++;
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  return n >= 6 ? { x0, x1, y0, y1 } : null;
}

const center = (q) => ({ x: (q[0].x + q[2].x) / 2, y: (q[0].y + q[2].y) / 2 });

// Pose sob a mira (ponto normalizado), considerando a tolerância da arma.
export function poseAt(poses, nx, ny, radiusX, radiusY) {
  let best = null, bestD = Infinity;
  for (const pose of poses) {
    const b = bodyBox(pose.lm);
    if (!b) continue;
    const padX = (b.x1 - b.x0) * 0.12 + radiusX, padY = (b.y1 - b.y0) * 0.06 + radiusY;
    if (nx < b.x0 - padX || nx > b.x1 + padX || ny < b.y0 - padY || ny > b.y1 + padY) continue;
    const q = torsoQuad(pose.lm);
    const c = q ? center(q) : { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
    const d = Math.hypot(c.x - nx, c.y - ny);
    if (d < bestD) { bestD = d; best = pose; }
  }
  return best;
}

// Pose mais central e maior (para escanear um jogador)
export function mainPose(poses) {
  let best = null, bestScore = -Infinity;
  for (const pose of poses) {
    const q = torsoQuad(pose.lm);
    if (!q) continue;
    const area = Math.abs((q[1].x - q[0].x) * (q[3].y - q[0].y));
    const score = area - Math.abs(center(q).x - 0.5) * 0.2;
    if (score > bestScore) { bestScore = score; best = pose; }
  }
  return best;
}

// De costas, o ombro esquerdo da pessoa aparece à esquerda da imagem. De lado, ombros juntos.
export function facing(lm) {
  const dx = lm[L.LS].x - lm[L.RS].x;
  const height = Math.abs((lm[L.LH].y + lm[L.RH].y) / 2 - (lm[L.LS].y + lm[L.RS].y) / 2) || 1;
  if (Math.abs(dx) < height * 0.12) return 'side';
  return dx > 0 ? 'front' : 'back';
}

function inQuad(x, y, q) {
  // ponto em polígono (ray casting)
  let inside = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    const xi = q[i].x, yi = q[i].y, xj = q[j].x, yj = q[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Mapeia coordenadas normalizadas do vídeo para a tela, considerando object-fit: cover.
export function coverTransform(video, sw, sh, mirror = false, zoom = 1) {
  const vw = video.videoWidth || sw, vh = video.videoHeight || sh;
  const scale = Math.max(sw / vw, sh / vh) * zoom;
  const dw = vw * scale, dh = vh * scale;
  const ox = (sw - dw) / 2, oy = (sh - dh) / 2;
  const flip = (x) => (mirror ? sw - x : x);
  return {
    toScreen: (nx, ny) => ({ x: flip(ox + nx * dw), y: oy + ny * dh }),
    toNorm: (x, y) => ({ x: (flip(x) - ox) / dw, y: (y - oy) / dh }),
    pxToNormX: (px) => px / dw,
    pxToNormY: (px) => px / dh,
  };
}
