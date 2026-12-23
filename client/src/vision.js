// Lado da página da detecção de pessoas: manda quadros ao worker e guarda o último resultado.
import { grabFrame, onCameraFrame } from './frames.js';

const FRAME_SIDE = 448;
const MIN_GAP_MS = 45; // no máximo ~22 detecções/s: acima disso só gasta bateria

export class Vision {
  constructor() {
    this.poses = [];   // [{ lm, sig }]
    this.seq = 0;      // muda a cada resultado novo
    this.light = null;
    this.fps = 0;
    this.ms = 0;
    this.worker = null;
    this.ready = null;
  }

  init(onStatus = () => {}) {
    if (this.ready) return this.ready;
    onStatus('Carregando IA de detecção…');
    this.ready = new Promise((resolve, reject) => {
      this.worker = new Worker(new URL('./vision.worker.js', import.meta.url), { type: 'module' });
      this.worker.onerror = (e) => reject(new Error(e.message || 'a IA não carregou'));
      this.worker.onmessage = ({ data }) => {
        if (data.t === 'ready') { this.delegate = data.delegate; resolve(); }
        else if (data.t === 'fail') reject(new Error(data.message));
        else this.onPoses(data);
      };
      this.worker.postMessage({ t: 'init', numPoses: 4 });
    }).catch((e) => { this.worker?.terminate(); this.worker = null; this.ready = null; throw e; });
    return this.ready;
  }

  start(video) {
    this.stop();
    this.busy = false;
    this.session = (this.session ?? 0) + 1;
    this.sentAt = 0;
    this.count = 0;
    this.countAt = performance.now();
    this.cancel = onCameraFrame(video, () => this.send(video));
  }

  stop() {
    this.cancel?.();
    this.cancel = null;
    this.poses = [];
    this.fps = 0;
  }

  async send(video) {
    const t = performance.now();
    if (!this.worker || this.busy || video.readyState < 2 || t - this.sentAt < MIN_GAP_MS) return;
    this.busy = true;
    this.sentAt = t;
    const id = this.session;
    try {
      const frame = await grabFrame(video, FRAME_SIDE);
      if (id !== this.session || !this.cancel) { frame.close(); return; }
      this.worker.postMessage({ t: 'frame', id, frame }, [frame]);
    } catch { if (id === this.session) this.busy = false; }
  }

  onPoses(data) {
    if (data.id !== this.session || !this.cancel) return;
    this.busy = false;
    this.poses = data.poses;
    this.seq++;
    if (data.light) this.light = data.light;
    this.ms = data.ms ?? this.ms;
    this.count++;
    const t = performance.now();
    if (t - this.countAt >= 1000) { this.fps = Math.round(this.count * 1000 / (t - this.countAt)); this.count = 0; this.countAt = t; }
  }
}
