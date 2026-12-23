// IA de detecção de pessoas (MediaPipe Pose) fora da thread do jogo: a detecção leva
// dezenas de milissegundos num celular simples e, na thread principal, congelava a tela.
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { torsoHistogram } from './pose.js';

const CDN = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
const LONG_SIDE = 448; // a IA trabalha em 256 px; acima disso só pesa

const canvas = new OffscreenCanvas(LONG_SIDE, LONG_SIDE);
const ctx = canvas.getContext('2d', { willReadFrequently: true });
let landmarker = null;
let lastTs = -1;

async function init({ numPoses }) {
  const fileset = await FilesetResolver.forVisionTasks(`${self.location.origin}/mediapipe/wasm`, true);
  // CPU primeiro: na GPU, a IA disputa com o desenho do jogo e derruba os quadros.
  let error;
  for (const [delegate, modelAssetPath] of [['CPU', '/models/pose_landmarker_lite.task'], ['GPU', '/models/pose_landmarker_lite.task'], ['CPU', CDN], ['GPU', CDN]]) {
    try {
      landmarker = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath, delegate },
        runningMode: 'VIDEO',
        numPoses,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      // a primeira detecção compila os programas da IA: melhor aqui do que com a partida valendo
      landmarker.detectForVideo(canvas, (lastTs = performance.now()));
      return delegate;
    } catch (e) { error = e; landmarker = null; }
  }
  throw error;
}

function detect(frame) {
  const t0 = performance.now();
  const fw = frame.displayWidth ?? frame.width, fh = frame.displayHeight ?? frame.height;
  const k = Math.min(1, LONG_SIDE / Math.max(fw, fh));
  const w = Math.round(fw * k), h = Math.round(fh * k);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.drawImage(frame, 0, 0, w, h);
  frame.close();
  const image = ctx.getImageData(0, 0, w, h);
  lastTs = Math.max(lastTs + 1, t0);
  const landmarks = landmarker.detectForVideo(canvas, lastTs).landmarks ?? [];
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < image.data.length; i += 1028) { r += image.data[i]; g += image.data[i + 1]; b += image.data[i + 2]; n += 255; }
  return {
    // cada pose já sai com a assinatura de cor do mesmo quadro
    poses: landmarks.map((lm) => ({ lm, sig: torsoHistogram(lm, image) })),
    light: { r: r / n, g: g / n, b: b / n },
    ms: performance.now() - t0,
  };
}

self.onmessage = async ({ data }) => {
  if (data.t === 'init') {
    try { self.postMessage({ t: 'ready', delegate: await init(data) }); }
    catch (e) { self.postMessage({ t: 'fail', message: e?.message ?? String(e) }); }
  } else if (data.t === 'frame') {
    try { self.postMessage({ t: 'poses', id: data.id, ...detect(data.frame) }); }
    catch (e) { self.postMessage({ t: 'poses', id: data.id, poses: [], error: e?.message ?? String(e) }); }
  }
};
