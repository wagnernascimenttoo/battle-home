// Detecção de pessoas (MediaPipe Pose) e extração da assinatura de cor do tronco.
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { SIG_BINS, binForPixel, normalizeHist } from '@shared/rules.js';

const L = { LS: 11, RS: 12, LH: 23, RH: 24 };
const SAMPLE_W = 192; // resolução reduzida para amostrar cor (rápido em celular)

export class Vision {
  constructor() {
    this.landmarker = null;
    this.poses = [];
    this.lastTs = -1;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.frame = null; // ImageData do último quadro amostrado
    this.fps = 0;
    this._fpsT = performance.now();
    this._fpsN = 0;
  }

  async init(onStatus = () => {}) {
    if (this.landmarker) return;
    onStatus('Carregando IA de detecção…');
    const fileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
    const make = (delegate, modelAssetPath) => PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: 'VIDEO',
      numPoses: 4,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    const local = '/models/pose_landmarker_lite.task';
    const cdn = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
    const attempts = [['GPU', local], ['CPU', local], ['GPU', cdn], ['CPU', cdn]];
    let lastErr;
    for (const [delegate, path] of attempts) {
      try {
        this.landmarker = await make(delegate, path);
        this.delegate = delegate;
        onStatus(`IA pronta (${delegate})`);
        return;
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }

  // Roda uma detecção no quadro atual do vídeo. Chamar a cada requestAnimationFrame.
  update(video) {
    if (!this.landmarker || video.readyState < 2 || !video.videoWidth) return this.poses;
    const ts = performance.now();
    if (ts <= this.lastTs) return this.poses;
    this.lastTs = ts;
    const res = this.landmarker.detectForVideo(video, ts);
    this.poses = res.landmarks ?? [];
    const h = Math.round(SAMPLE_W * video.videoHeight / video.videoWidth);
    if (this.canvas.width !== SAMPLE_W || this.canvas.height !== h) {
      this.canvas.width = SAMPLE_W;
      this.canvas.height = h;
    }
    this.ctx.drawImage(video, 0, 0, SAMPLE_W, h);
    this.frame = this.ctx.getImageData(0, 0, SAMPLE_W, h);
    this._fpsN++;
    if (ts - this._fpsT > 1000) { this.fps = this._fpsN; this._fpsN = 0; this._fpsT = ts; }
    return this.poses;
  }

  // Quadrilátero do tronco (coordenadas normalizadas), levemente encolhido para não pegar fundo.
  static torsoQuad(lm) {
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

  // Histograma de cor do tronco de uma pose, ou null se houver poucos pixels.
  torsoSignature(lm) {
    const quad = Vision.torsoQuad(lm);
    if (!quad || !this.frame) return null;
    const { width: W, height: H, data } = this.frame;
    const pts = quad.map((p) => ({ x: p.x * W, y: p.y * H }));
    const minX = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.x))));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(...pts.map((p) => p.x))));
    const minY = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.y))));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(...pts.map((p) => p.y))));
    const hist = new Array(SIG_BINS).fill(0);
    let n = 0;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (!inQuad(x + 0.5, y + 0.5, pts)) continue;
        const i = (y * W + x) * 4;
        hist[binForPixel(data[i], data[i + 1], data[i + 2])]++;
        n++;
      }
    }
    return n >= 40 ? normalizeHist(hist) : null;
  }

  // Pose sob a mira (ponto normalizado), considerando a tolerância da arma.
  poseAt(nx, ny, radiusX, radiusY) {
    let best = null, bestD = Infinity;
    for (const lm of this.poses) {
      const pts = lm.filter((p) => vis(p) > 0.5);
      if (pts.length < 6) continue;
      let x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x));
      let y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
      const padX = (x1 - x0) * 0.12 + radiusX, padY = (y1 - y0) * 0.06 + radiusY;
      x0 -= padX; x1 += padX; y0 -= padY; y1 += padY;
      if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
      const q = Vision.torsoQuad(lm);
      const c = q ? { x: (q[0].x + q[2].x) / 2, y: (q[0].y + q[2].y) / 2 } : { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
      const d = Math.hypot(c.x - nx, c.y - ny);
      if (d < bestD) { bestD = d; best = lm; }
    }
    return best;
  }

  // Pose mais central e maior (para escanear um jogador)
  mainPose() {
    let best = null, bestScore = -Infinity;
    for (const lm of this.poses) {
      const q = Vision.torsoQuad(lm);
      if (!q) continue;
      const area = Math.abs((q[1].x - q[0].x) * (q[3].y - q[0].y));
      const cx = (q[0].x + q[2].x) / 2;
      const score = area - Math.abs(cx - 0.5) * 0.2;
      if (score > bestScore) { bestScore = score; best = lm; }
    }
    return best;
  }
}

function vis(p) { return p.visibility ?? 1; }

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
export function coverTransform(video, sw, sh) {
  const vw = video.videoWidth || sw, vh = video.videoHeight || sh;
  const scale = Math.max(sw / vw, sh / vh);
  const dw = vw * scale, dh = vh * scale;
  const ox = (sw - dw) / 2, oy = (sh - dh) / 2;
  return {
    toScreen: (nx, ny) => ({ x: ox + nx * dw, y: oy + ny * dh }),
    toNorm: (x, y) => ({ x: (x - ox) / dw, y: (y - oy) / dh }),
    pxToNormX: (px) => px / dw,
    pxToNormY: (px) => px / dh,
  };
}
