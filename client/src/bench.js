// Teste de desempenho: liga uma parte do jogo por vez e mede o que cada uma custa no
// aparelho de verdade. É o que diz onde vale a pena cortar.
import * as THREE from 'three';
import { startCamera } from './camera.js';
import { FrameSensor } from './frames.js';
import { drawCrosshair } from './hud.js';
import { WEAPONS } from '@shared/rules.js';

const SETTLE_MS = 500, MEASURE_MS = 2200;

const STEPS = [
  { name: 'Só a câmera' },
  { name: '+ mira 2D', hud: 1.25 },
  { name: '+ sensor de imagem', hud: 1.25, flow: true },
  { name: '+ arma 3D', hud: 1.25, flow: true, gl: 0.85, gun: true },
  { name: '+ 4 zumbis', hud: 1.25, flow: true, gl: 0.85, gun: true, zombies: true },
  { name: 'Tudo, 3D a 60%', hud: 1, flow: true, gl: 0.6, gun: true, zombies: true },
  { name: 'Tudo, sem sensor', hud: 1.25, gl: 0.85, gun: true, zombies: true },
  { name: 'Tudo, câmera 640', hud: 1.25, flow: true, gl: 0.85, gun: true, zombies: true, cam: [640, 480] },
];

export async function runBench({ video, overlay, stage, viewModel, models, onStep, alive }) {
  const g = overlay.getContext('2d');
  const group = new THREE.Group();
  models.forEach((m, i) => { m.place((i - 1.5) * 9, 3.5 + i * 0.4); group.add(m.root); });
  stage.world.add(group);
  viewModel.setVisible(true);
  viewModel.start();
  await stage.warm();
  let flows = 0;
  const sensor = new FrameSensor(video, { onLight: () => {}, onFlow: () => { flows++; }, wantFlow: () => true });
  const rows = [];
  try {
    for (const [i, s] of STEPS.entries()) {
      if (!alive()) return null;
      onStep(i, STEPS.length, s.name);
      if (s.cam) await startCamera(video, 'environment', s.cam);
      if (s.flow && !sensor.worker) sensor.start();
      if (!s.flow) sensor.stop();
      stage.canvas.style.display = s.gl ? '' : 'none';
      overlay.style.display = s.hud ? '' : 'none';
      group.visible = !!s.zombies;
      if (s.gl) { stage.dprOverride = s.gl; stage.setOrientation([1, 0, 0, 0, 0, -1, 0, 1, 0]); }
      const gaps = [];
      let js = 0, start = 0, last = 0;
      flows = 0;
      await new Promise((done) => {
        const loop = (t) => {
          start ||= t;
          const on = t - start > SETTLE_MS, dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
          if (on && last) gaps.push(t - last);
          last = t;
          const t0 = performance.now();
          if (s.hud) {
            const w = Math.round(overlay.clientWidth * s.hud), h = Math.round(overlay.clientHeight * s.hud);
            if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
            g.clearRect(0, 0, w, h);
            drawCrosshair(g, w, h, WEAPONS.deagle, s.hud, false);
          }
          if (s.gl) {
            if (s.zombies) for (const m of models) m.update(dt);
            viewModel.update(dt, t);
            stage.render(dt);
          }
          if (on) js += performance.now() - t0;
          if (!alive() || t - start > SETTLE_MS + MEASURE_MS) done(); else requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });
      gaps.sort((a, b) => a - b);
      const total = gaps.reduce((a, b) => a + b, 0) || 1;
      rows.push({
        name: s.name, fps: Math.round((gaps.length * 1000) / total), slow: Math.round(gaps[Math.floor(gaps.length * 0.95)] ?? 0),
        js: +(js / Math.max(1, gaps.length)).toFixed(1), flow: s.flow ? Math.round((flows * 1000) / (SETTLE_MS + MEASURE_MS)) : null,
      });
    }
  } finally {
    sensor.stop();
    viewModel.stop();
    viewModel.setVisible(false);
    stage.dprOverride = null;
    stage.canvas.style.display = overlay.style.display = '';
    for (const m of models) m.dispose();
    group.removeFromParent();
    stage.clear();
  }
  return rows;
}

// Placa de vídeo e tela: contexto para ler os números.
export function deviceInfo(stage) {
  const gl = stage.renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).replace(/^ANGLE \((.*)\)$/, '$1').slice(0, 60);
  return `${gpu} · tela ${Math.round(innerWidth * devicePixelRatio)}×${Math.round(innerHeight * devicePixelRatio)} · ${navigator.hardwareConcurrency ?? '?'} núcleos · ${navigator.deviceMemory ?? '?'} GB`;
}
