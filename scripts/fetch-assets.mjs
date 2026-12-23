// Copia o runtime WASM do MediaPipe e baixa o modelo de pose para servir localmente
// (sem depender de CDN em tempo de jogo; funciona offline depois do primeiro acesso).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'client/public');
const wasmSrc = path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = path.join(pub, 'mediapipe/wasm');
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
const modelDst = path.join(pub, 'models/pose_landmarker_lite.task');

if (fs.existsSync(wasmSrc)) {
  fs.mkdirSync(wasmDst, { recursive: true });
  for (const f of fs.readdirSync(wasmSrc).filter((n) => n.startsWith('vision_wasm_module_internal'))) fs.copyFileSync(path.join(wasmSrc, f), path.join(wasmDst, f));
  console.log('[assets] wasm do MediaPipe copiado');
} else {
  console.warn('[assets] @mediapipe/tasks-vision não instalado; pulei o wasm');
}

if (!fs.existsSync(modelDst)) {
  fs.mkdirSync(path.dirname(modelDst), { recursive: true });
  try {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    fs.writeFileSync(modelDst, Buffer.from(await res.arrayBuffer()));
    console.log('[assets] modelo de pose baixado');
  } catch (e) {
    console.warn(`[assets] não consegui baixar o modelo (${e.message}). O jogo tentará o CDN em tempo de execução.`);
  }
}
