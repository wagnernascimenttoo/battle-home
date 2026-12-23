// Física do arremesso, sem tela nem 3D: testável em Node. Eixos do three.js (y para cima),
// com o jogador na origem. Pontos e vetores são objetos { x, y, z }.
import { GRENADE } from '../../shared/rules.js';

export const GRAVITY = 9.8;
const ROLL = 0.25;   // quanto ela ainda rola depois de tocar o chão, em metros
const BOUNCE = 0.28; // fração da velocidade vertical devolvida pelo chão

// Onde a mira toca o chão, entre o alcance mínimo e o máximo. Mirando no horizonte ou
// acima dele, vale o alcance máximo.
export function floorTarget(dir, floorY, { min, max }) {
  const flat = Math.hypot(dir.x, dir.z) || 1e-6;
  const reach = dir.y < 0 ? (floorY / dir.y) * flat : Infinity;
  const d = Math.max(min, Math.min(max, reach));
  return { x: (dir.x / flat) * d, y: floorY, z: (dir.z / flat) * d };
}

// Alvo mais próximo da mira: { target, angle } ou null. Cada alvo é uma coluna de `height`
// metros a partir de `point` (0 para drones).
export function nearestToAim(dir, targets, minDeg = 3.5, halfWidth = 0.35) {
  let best = null;
  for (const target of targets) {
    const { x, y, z } = target.point;
    for (const k of target.height ? [0, 0.35, 0.7, 1] : [0]) {
      const Y = y + k * (target.height ?? 0), n = Math.hypot(x, Y, z);
      if (n < 0.1) continue;
      const angle = Math.acos(Math.max(-1, Math.min(1, (x * dir.x + Y * dir.y + z * dir.z) / n)));
      if (angle > Math.max((minDeg * Math.PI) / 180, Math.atan(halfWidth / n))) continue;
      if (!best || angle < best.angle) best = { target, angle };
    }
  }
  return best;
}

// Parábola que sai de `from` e para em `to`. `air`: explode ao chegar, sem tocar o chão.
export function launch(from, to, air = false) {
  const dx = to.x - from.x, dz = to.z - from.z, flat = Math.hypot(dx, dz) || 1e-6;
  const roll = air ? 0 : Math.min(ROLL, flat * 0.3);
  const ux = dx / flat, uz = dz / flat, run = flat - roll;
  const T = 0.34 + 0.055 * flat;
  return {
    from: { ...from }, to: { ...to }, air, T, roll, ux, uz,
    v: { x: (ux * run) / T, y: (to.y - from.y + 0.5 * GRAVITY * T * T) / T, z: (uz * run) / T },
    end: T + (air ? 0 : GRENADE.fuseMs / 1000),
  };
}

export function pointAt(l, t, out = {}) {
  if (t <= l.T) {
    out.x = l.from.x + l.v.x * t;
    out.y = l.from.y + l.v.y * t - 0.5 * GRAVITY * t * t;
    out.z = l.from.z + l.v.z * t;
    return out;
  }
  const s = t - l.T, k = Math.min(1, s / (l.end - l.T || 1));
  const back = l.roll * (1 - k) ** 2;
  const up = BOUNCE * (GRAVITY * l.T - l.v.y);
  out.x = l.to.x - l.ux * back;
  out.y = l.to.y + Math.max(0, up * s - 0.5 * GRAVITY * s * s);
  out.z = l.to.z - l.uz * back;
  return out;
}

// Distância da explosão ao corpo do alvo.
export function blastDistance(at, target) {
  const { x, y, z } = target.point;
  const Y = Math.max(y, Math.min(y + (target.height ?? 0), at.y));
  return Math.max(0, Math.hypot(at.x - x, at.y - Y, at.z - z) - (target.width ?? 0));
}

// Distância de uma pessoa pela câmera: o tronco adulto tem perto de 0,5 m, então o tamanho
// dele na tela diz a que distância está. `lm`: pontos em pixels; `f`: distância focal em pixels.
export function personDistance(ls, rs, lh, rh, f) {
  const torso = Math.hypot((ls.x + rs.x - lh.x - rh.x) / 2, (ls.y + rs.y - lh.y - rh.y) / 2);
  const shoulders = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  // de lado os ombros encolhem e abaixado o tronco encolhe: vale a medida que indicar mais perto
  const d = Math.min((f * 0.5) / Math.max(1, torso), (f * 0.36) / Math.max(1, shoulders));
  return Math.max(0.6, Math.min(15, d));
}
