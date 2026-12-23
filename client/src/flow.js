// Giroscópio visual: mede quanto a imagem da câmera andou desde um quadro de referência.
// É o que substitui o giroscópio em celulares que não têm um (ex.: Galaxy A14 4G).
// Só matemática, sem DOM: roda no worker e nos testes.

const COARSE = 2;           // busca grosseira em meia resolução
const SEARCH = 0.3;         // deslocamento máximo procurado, em fração do lado maior
const REKEY = 0.12;         // troca a referência depois de andar esta fração do lado maior
const MIN_NCC = 0.6;        // abaixo disso, os quadros não casam
const MIN_TEXTURE = 1.2;    // parede lisa ou escuro: sem textura não há o que medir

export function grayFromRGBA(rgba, out) {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) / 256;
  return out;
}

// Tira ruído do sensor e garante gradiente suave para o ajuste subpixel.
function blur(src, w, h) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    tmp[i] = (src[x ? i - 1 : i] + 2 * src[i] + src[x < w - 1 ? i + 1 : i]) / 4;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    out[i] = (tmp[y ? i - w : i] + 2 * tmp[i] + tmp[y < h - 1 ? i + w : i]) / 4;
  }
  return out;
}

function half(src, w, h) {
  const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * 2 * w + x * 2;
    out[y * W + x] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]) / 4;
  }
  return out;
}

function texture(img, w, h) {
  let s = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    s += Math.abs(img[i + 1] - img[i - 1]) + Math.abs(img[i + w] - img[i - w]);
  }
  return s / (2 * w * h);
}

// Correlação normalizada entre a[x, y] e b[x + dx, y + dy]: imune a mudança de brilho e contraste.
function ncc(a, b, w, h, dx, dy, step) {
  const x0 = Math.max(0, -dx), x1 = Math.min(w, w - dx), y0 = Math.max(0, -dy), y1 = Math.min(h, h - dy);
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const p = a[y * w + x], q = b[(y + dy) * w + x + dx];
    n++; sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q;
  }
  const va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  return va > 1e-3 && vb > 1e-3 ? (sab - (sa * sb) / n) / Math.sqrt(va * vb) : -1;
}

// Ajuste fino por Gauss-Newton (Lucas-Kanade de translação).
function refine(a, b, w, h, dx, dy) {
  for (let it = 0; it < 6; it++) {
    const x0 = Math.ceil(Math.max(1, 1 - dx)), x1 = Math.floor(Math.min(w - 2, w - 3 - dx));
    const y0 = Math.ceil(Math.max(1, 1 - dy)), y1 = Math.floor(Math.min(h - 2, h - 3 - dy));
    if (x1 - x0 < 8 || y1 - y0 < 8) return null;
    const ix = Math.floor(dx), iy = Math.floor(dy), fx = dx - ix, fy = dy - iy;
    const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
    const at = (i) => b[i] * w00 + b[i + 1] * w10 + b[i + w] * w01 + b[i + w + 1] * w11;
    let mean = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { mean += at((y + iy) * w + x + ix) - a[y * w + x]; n++; }
    mean /= n;
    let gxx = 0, gyy = 0, gxy = 0, ex = 0, ey = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const gx = (a[i + 1] - a[i - 1]) / 2, gy = (a[i + w] - a[i - w]) / 2;
      const e = at((y + iy) * w + x + ix) - a[i] - mean;
      const k = Math.abs(e) < 12 ? 1 : 12 / Math.abs(e); // quem anda na sala pesa menos
      gxx += k * gx * gx; gyy += k * gy * gy; gxy += k * gx * gy; ex += k * gx * e; ey += k * gy * e;
    }
    const det = gxx * gyy - gxy * gxy;
    if (det < 1e-3) return null;
    const ux = (gyy * ex - gxy * ey) / det, uy = (gxx * ey - gxy * ex) / det;
    dx -= ux; dy -= uy;
    if (Math.abs(ux) + Math.abs(uy) < 0.005) break;
  }
  return { dx, dy };
}

export class FlowTracker {
  constructor() { this.key = null; }

  // gray: Float32Array w*h. Devolve o deslocamento do conteúdo desde a última chamada, em
  // fração do lado maior da imagem, ou ok=false quando não dá para medir.
  push(gray, w, h) {
    const side = Math.max(w, h);
    const fine = blur(gray, w, h);
    const cur = { fine, coarse: half(fine, w, h), w, h, tex: texture(fine, w, h) };
    if (!this.key || this.key.w !== w || this.key.h !== h) return this.rekey(cur, false);
    if (cur.tex < MIN_TEXTURE || this.key.tex < MIN_TEXTURE) return this.rekey(cur, false);

    const cw = w >> 1, ch = h >> 1;
    const reach = Math.round(side * SEARCH / COARSE);
    const px = Math.round((this.sx + this.vx) / COARSE), py = Math.round((this.sy + this.vy) / COARSE);
    let best = -2, bx = 0, by = 0;
    const scan = (cx, cy, r, step) => {
      for (let dy = cy - r; dy <= cy + r; dy += step) {
        if (Math.abs(dy) > ch * 0.55) continue;
        for (let dx = cx - r; dx <= cx + r; dx += step) {
          if (Math.abs(dx) > cw * 0.55) continue;
          const s = ncc(this.key.coarse, cur.coarse, cw, ch, dx, dy, 2);
          if (s > best) { best = s; bx = dx; by = dy; }
        }
      }
    };
    scan(px, py, 3, 1);              // perto do previsto: resolve quase todos os quadros
    if (best < 0.85) { scan(0, 0, reach, 2); scan(bx, by, 1, 1); } // giro brusco: procura em tudo
    const r = best >= MIN_NCC ? refine(this.key.fine, fine, w, h, bx * COARSE, by * COARSE) : null;
    if (!r || Math.hypot(r.dx - bx * COARSE, r.dy - by * COARSE) > 4) return this.rekey(cur, false);

    const dx = r.dx - this.sx, dy = r.dy - this.sy;
    this.vx = dx; this.vy = dy;
    this.sx = r.dx; this.sy = r.dy;
    // comparar sempre com a referência, e não com o quadro anterior, evita acumular erro parado
    if (Math.hypot(r.dx, r.dy) > side * REKEY || best < 0.8) this.rekey(cur, true);
    return { ok: true, dx: dx / side, dy: dy / side, score: best };
  }

  rekey(cur, keepVelocity) {
    this.key = cur;
    this.sx = this.sy = 0;
    if (!keepVelocity) this.vx = this.vy = 0;
    return { ok: false, dx: 0, dy: 0, score: 0 };
  }
}
