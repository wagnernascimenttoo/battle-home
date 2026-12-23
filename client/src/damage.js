// Números de dano flutuantes. No solo ficam presos ao alvo no mundo; na partida, à tela.
const LIFE_MS = 900;

export class DamageNumbers {
  constructor() { this.items = []; }

  // at: função que devolve {x, y} em pixels do canvas (ou null se fora de vista)
  add(value, at, t, { crit = false, kill = false } = {}) {
    this.items.push({ text: String(Math.max(1, Math.round(value))), at, t, crit, kill, dx: Math.random() * 2 - 1 });
    if (this.items.length > 24) this.items.shift();
  }

  draw(g, t, dpr) {
    this.items = this.items.filter((n) => t - n.t < LIFE_MS);
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (const n of this.items) {
      const p = n.at();
      if (!p) continue;
      const k = (t - n.t) / LIFE_MS;
      const pop = k < 0.12 ? 0.6 + (k / 0.12) * 0.75 : 1.35 - Math.min(1, (k - 0.12) / 0.15) * 0.35;
      const size = (n.crit ? 38 : 28) * dpr * pop;
      const x = p.x + n.dx * (18 + 22 * k) * dpr;
      const y = p.y - (26 + 70 * (1 - (1 - k) ** 2)) * dpr;
      g.globalAlpha = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
      g.font = `900 ${size}px system-ui, -apple-system, sans-serif`;
      g.lineWidth = Math.max(3, size * 0.17);
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.fillStyle = n.kill ? '#ff3d3d' : n.crit ? '#ffd23f' : '#ffffff';
      g.strokeText(n.text, x, y);
      g.fillText(n.text, x, y);
      if (n.crit) {
        g.font = `800 ${13 * dpr}px system-ui, -apple-system, sans-serif`;
        g.lineWidth = 3 * dpr;
        g.strokeText('CRÍTICO', x, y - size * 0.72);
        g.fillText('CRÍTICO', x, y - size * 0.72);
      }
    }
    g.restore();
  }

  clear() { this.items = []; }
}
