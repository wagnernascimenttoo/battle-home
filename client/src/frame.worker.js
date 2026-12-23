// Lê quadros reduzidos da câmera fora da thread do jogo: cor média do ambiente e, quando
// o aparelho não tem giroscópio, o movimento da imagem.
import { FlowTracker, grayFromRGBA } from './flow.js';

const LONG_SIDE = 96;
const canvas = new OffscreenCanvas(LONG_SIDE, LONG_SIDE);
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const tracker = new FlowTracker();
let gray = new Float32Array(0);

self.onmessage = ({ data: { frame, flow } }) => {
  const fw = frame.displayWidth ?? frame.width, fh = frame.displayHeight ?? frame.height;
  const k = LONG_SIDE / Math.max(fw, fh);
  const w = Math.round(fw * k / 2) * 2, h = Math.round(fh * k / 2) * 2;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gray = new Float32Array(w * h); }
  ctx.drawImage(frame, 0, 0, w, h);
  frame.close();
  const { data } = ctx.getImageData(0, 0, w, h);
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 64) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n += 255; }
  self.postMessage({
    light: { r: r / n, g: g / n, b: b / n },
    flow: flow ? tracker.push(grayFromRGBA(data, gray), w, h) : null,
  });
};
