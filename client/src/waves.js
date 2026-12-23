// Regras puras das ondas do modo solo (sem tela nem 3D): testáveis em Node.

export const DRONES = {
  batedor: { name: 'Batedor', hp: 30, speed: 0.9, size: 0.7, color: '#19e3b1', attack: 6, chargeMs: 900, coins: 5, pts: 100 },
  blindado: { name: 'Blindado', hp: 110, speed: 0.35, size: 1.0, color: '#f5a524', attack: 12, chargeMs: 1400, coins: 12, pts: 250 },
  atirador: { name: 'Atirador', hp: 50, speed: 0.55, size: 0.8, color: '#8b7bff', attack: 9, chargeMs: 1100, coins: 8, pts: 160, keepDist: 4 },
  colosso: { name: 'Colosso', hp: 900, speed: 0.25, size: 2.2, color: '#ff3d7f', attack: 18, chargeMs: 1600, coins: 120, pts: 2000, boss: true },
};

export const ZOMBIES = {
  errante: { name: 'Errante', model: 'mulher', scale: 1, hp: 90, speed: 0.75, attack: 10, coins: 6, pts: 100 },
  executivo: { name: 'Executivo', model: 'terno', scale: 1.04, tint: '#b9b6ae', hp: 150, speed: 0.6, animSpeed: 0.85, attack: 14, coins: 9, pts: 180 },
  corredor: { name: 'Corredor', model: 'magro', scale: 1, hp: 65, speed: 2.1, run: true, attack: 9, coins: 9, pts: 200 },
  colosso: { name: 'Brutamontes', model: 'terno', scale: 1.5, hp: 1400, speed: 0.5, animSpeed: 0.7, attack: 25, coins: 140, pts: 2500, boss: true, tint: '#9fb58a' },
};

export const HP_PER_WAVE = 0.08;
export const waveHp = (def, wave) => def.hp * (1 + (wave - 1) * HP_PER_WAVE);
export const isBossWave = (wave) => wave % 5 === 0;

export function droneWave(wave, rand = Math.random) {
  if (isBossWave(wave)) return ['colosso', ...Array(Math.floor(wave / 5)).fill('batedor')];
  return Array.from({ length: 2 + wave }, () => {
    const r = rand();
    return wave >= 3 && r < 0.2 ? 'blindado' : wave >= 2 && r < 0.45 ? 'atirador' : 'batedor';
  });
}

export function zombieWave(wave, rand = Math.random) {
  const n = 3 + Math.floor(wave * 1.5);
  const pick = () => {
    const r = rand();
    return wave >= 3 && r < Math.min(0.4, 0.1 + wave * 0.04) ? 'corredor' : wave >= 2 && r < 0.65 ? 'executivo' : 'errante';
  };
  if (isBossWave(wave)) return ['colosso', ...Array.from({ length: Math.ceil(n / 2) }, pick)];
  return Array.from({ length: n }, pick);
}

// Escopeta perde força com a distância.
export function falloff(weapon, dist) {
  return weapon.id === 'shotgun' ? Math.max(0.35, Math.min(1, 1 - (dist - 3) / 10)) : 1;
}

export function damageFor(weapon, dist, crit) {
  return weapon.damage * falloff(weapon, dist) * (crit ? weapon.critMult ?? 2 : 1);
}

// Distância de um ponto ao segmento AB, na tela.
export function segmentDistance(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const k = l2 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2)) : 0;
  return Math.hypot(px - a.x - k * dx, py - a.y - k * dy);
}
