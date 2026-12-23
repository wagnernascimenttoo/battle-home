// Desenho 2D do HUD, comum aos modos solo e à partida.
import { profile } from './profile.js';

// Vida (só depois de ferido, ou chefe) e carga do ataque do drone.
export function drawBars(g, p, w, e, dpr) {
  w = Math.max(26 * dpr, w);
  const h = Math.max(3 * dpr, w * 0.05), y = p.y - 14 * dpr;
  if (e.hp < e.maxHp || e.def.boss) {
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(p.x - w / 2 - dpr, y - dpr, w + 2 * dpr, h + 2 * dpr);
    g.fillStyle = e.hp / e.maxHp < 0.35 ? '#ff3d3d' : e.def.color ?? '#b7d36b';
    g.fillRect(p.x - w / 2, y, w * Math.max(0, e.hp / e.maxHp), h);
  }
  if (e.charge) {
    g.fillStyle = 'rgba(255,61,127,0.95)';
    g.fillRect(p.x - w / 2, y + h + 3 * dpr, w * e.charge, h * 0.8);
  }
}

export function drawHitmark(g, sw, sh, dpr, k, kill = false) {
  if (k <= 0) return;
  g.save();
  g.globalAlpha = k;
  g.strokeStyle = kill ? '#ff3d3d' : '#ffffff';
  g.lineWidth = 3 * dpr;
  const s = 18 * dpr, cx = sw / 2, cy = sh / 2;
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    g.beginPath(); g.moveTo(cx + dx * s * 0.5, cy + dy * s * 0.5); g.lineTo(cx + dx * s * 1.2, cy + dy * s * 1.2); g.stroke();
  }
  g.restore();
}

export function drawHurt(g, sw, sh, k) {
  if (k <= 0) return;
  const grd = g.createRadialGradient(sw / 2, sh / 2, sh * 0.25, sw / 2, sh / 2, sh * 0.7);
  grd.addColorStop(0, 'rgba(255,0,60,0)');
  grd.addColorStop(1, `rgba(255,0,60,${(profile.settings.reduceFlashes ? 0.25 : 0.55) * k})`);
  g.fillStyle = grd;
  g.fillRect(0, 0, sw, sh);
}

export function drawCrosshair(g, sw, sh, weapon, dpr, firing, lockColor = null, bloom = 0) {
  const cx = sw / 2, cy = sh / 2;
  const r = Math.max(14 * dpr, weapon.aimRadius * sw) * (1 + bloom * 0.7);
  g.save();
  g.strokeStyle = lockColor || (firing ? '#ffffff' : 'rgba(25,227,177,0.95)');
  g.lineWidth = 2 * dpr;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  const len = Math.max(14 * dpr, weapon.aimRadius * sw) * 0.6;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    g.beginPath();
    g.moveTo(cx + dx * (r - len * 0.3), cy + dy * (r - len * 0.3));
    g.lineTo(cx + dx * (r + len * 0.5), cy + dy * (r + len * 0.5));
    g.stroke();
  }
  g.fillStyle = g.strokeStyle;
  g.beginPath(); g.arc(cx, cy, 2.5 * dpr, 0, Math.PI * 2); g.fill();
  g.restore();
}
