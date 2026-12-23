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

export function drawCrosshair(g, sw, sh, weapon, dpr, firing, lockColor = null, bloom = 0, aimed = 0) {
  const cx = sw / 2, cy = sh / 2;
  const base = Math.max(14 * dpr, weapon.aimRadius * Math.min(sw, sh));
  const r = base * (1 + bloom * 0.7);
  g.save();
  g.strokeStyle = lockColor || (firing ? '#ffffff' : 'rgba(25,227,177,0.95)');
  g.lineWidth = 2 * dpr;
  // mirando, a alça da própria arma guia o olho: fica só o ponto e os riscos
  g.globalAlpha = 1 - aimed;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  g.globalAlpha = 1 - aimed * 0.6;
  const len = base * 0.6;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    g.beginPath();
    g.moveTo(cx + dx * (r - len * 0.3), cy + dy * (r - len * 0.3));
    g.lineTo(cx + dx * (r + len * 0.5), cy + dy * (r + len * 0.5));
    g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = g.strokeStyle;
  g.beginPath(); g.arc(cx, cy, 2.5 * dpr, 0, Math.PI * 2); g.fill();
  g.restore();
}

// Cantoneiras que se fecham sobre a pessoa na mira. Desliza entre as leituras da IA, que
// chegam bem mais devagar que os quadros da tela.
export class TargetFrame {
  constructor() { this.reset(); }

  reset() { this.r = null; this.k = 0; this.text = ''; }

  draw(g, dt, dpr, { box, color, label, hp, locked, sh }) {
    this.k = Math.max(0, Math.min(1, this.k + (box ? dt / 0.14 : -dt / 0.2)));
    if (box) {
      const to = [Math.min(box.a.x, box.b.x), box.a.y, Math.max(box.a.x, box.b.x), box.b.y];
      const s = 1 - Math.exp(-dt / 0.06);
      this.r = this.r && this.k > dt / 0.14 ? this.r.map((v, i) => v + (to[i] - v) * s) : to;
      Object.assign(this, { color, label, hp, locked });
    }
    if (!this.r || this.k <= 0) return;
    const grow = (1 - this.k) * 26 * dpr + (this.locked ? 6 : 12) * dpr;
    const [x0, y0, x1, y1] = [this.r[0] - grow, this.r[1] - grow, this.r[2] + grow, this.r[3] + grow];
    g.save();
    g.globalAlpha = this.k;
    corners(g, x0, y0, x1, y1, Math.min(26 * dpr, (x1 - x0) * 0.28), dpr, this.color);
    // rótulo sempre dentro da tela, mesmo com a pessoa muito perto
    const x = (x0 + x1) / 2, y = Math.max(sh * 0.16, y0 - 12 * dpr);
    g.font = `800 ${13 * dpr}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.lineWidth = 3 * dpr;
    g.strokeStyle = 'rgba(0,0,0,0.75)';
    g.strokeText(this.label, x, y);
    g.fillStyle = this.color;
    g.fillText(this.label, x, y);
    if (this.hp != null) {
      const w = 76 * dpr;
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x - w / 2, y + 5 * dpr, w, 5 * dpr);
      g.fillStyle = this.color; g.fillRect(x - w / 2, y + 5 * dpr, w * Math.max(0, this.hp), 5 * dpr);
    }
    g.restore();
  }
}

export function corners(g, x0, y0, x1, y1, len, dpr, color) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const [w, c] of [[5.5, 'rgba(0,0,0,0.45)'], [3, color]]) {
    g.lineWidth = w * dpr;
    g.strokeStyle = c;
    g.beginPath();
    for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x1, y1, -1, -1], [x0, y1, 1, -1]]) {
      g.moveTo(x + dx * len, y); g.lineTo(x, y); g.lineTo(x, y + dy * len);
    }
    g.stroke();
  }
}
