// Entrega de quadros da câmera para os workers, sem copiar pixels na thread do jogo.

// VideoFrame é só uma referência ao quadro. Se o navegador não tiver, ou se as dimensões
// indicarem rotação não aplicada, cai para um ImageBitmap já reduzido.
export async function grabFrame(video, longSide) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (window.VideoFrame) {
    try {
      const f = new VideoFrame(video, { timestamp: Math.round(performance.now() * 1000) });
      if (f.displayWidth === vw && f.displayHeight === vh) return f;
      f.close();
    } catch { /* usa o ImageBitmap */ }
  }
  const k = Math.min(1, longSide / Math.max(vw, vh));
  return createImageBitmap(video, { resizeWidth: Math.round(vw * k), resizeHeight: Math.round(vh * k), resizeQuality: 'low' });
}

// Chama fn a cada quadro novo da câmera (e não a cada quadro da tela). Devolve a função que para.
export function onCameraFrame(video, fn) {
  let on = true, id = 0;
  const native = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  let lastTime = -1;
  const tick = () => {
    if (!on) return;
    if (native || video.currentTime !== lastTime) { lastTime = video.currentTime; fn(); }
    next();
  };
  const next = () => { id = native ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick); };
  next();
  return () => { on = false; if (native) video.cancelVideoFrameCallback(id); else cancelAnimationFrame(id); };
}

const LIGHT_MS = 700;

// Sensor de ambiente: luz a cada 0,7 s; movimento em todo quadro se `wantFlow()` pedir.
export class FrameSensor {
  constructor(video, { onLight, onFlow, wantFlow = () => false }) {
    this.video = video;
    Object.assign(this, { onLight, onFlow, wantFlow });
  }

  start() {
    try { this.worker = new Worker(new URL('./frame.worker.js', import.meta.url), { type: 'module' }); } catch { return; }
    this.busy = false;
    this.lightAt = 0;
    this.worker.onmessage = ({ data }) => {
      this.busy = false;
      this.onLight(data.light);
      if (data.flow) this.onFlow(data.flow);
    };
    this.worker.onerror = () => this.stop();
    this.cancel = onCameraFrame(this.video, () => this.frame());
  }

  async frame() {
    const worker = this.worker, t = performance.now(), flow = this.wantFlow();
    if (!worker || this.busy || this.video.readyState < 2 || (!flow && t < this.lightAt)) return;
    this.busy = true;
    this.lightAt = t + LIGHT_MS;
    try {
      const frame = await grabFrame(this.video, 192);
      if (this.worker === worker) worker.postMessage({ frame, flow }, [frame]);
      else frame.close();
    } catch { this.busy = false; }
  }

  stop() { this.cancel?.(); this.worker?.terminate(); this.worker = null; }
}
