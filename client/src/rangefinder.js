// Medidor de distância sob a mira. No solo a medida é exata; de uma pessoa ou do chão, é uma
// estimativa (tamanho do corpo na câmera e inclinação do celular) e aparece com "≈".
const HOLD_MS = 400; // segura o último valor quando a detecção pisca

export class Rangefinder {
  constructor() { this.reset(); }

  reset() { this.samples = []; this.value = null; this.key = null; this.seenAt = -1e9; }

  // r: { m, key, kind } ou null. kind: 'target' | 'person' | 'floor'
  update(dt, t, r) {
    if (!r) { if (t - this.seenAt > HOLD_MS) this.value = null; return; }
    this.seenAt = t;
    if (r.key !== this.key) { this.samples = []; this.value = null; this.key = r.key; }
    this.kind = r.kind;
    // mediana de poucas leituras tira os saltos; a média móvel tira o tremor
    this.samples.push(r.m);
    if (this.samples.length > 7) this.samples.shift();
    const mid = r.kind === 'person' ? [...this.samples].sort((a, b) => a - b)[this.samples.length >> 1] : r.m;
    this.value = this.value == null ? mid : this.value + (mid - this.value) * (1 - Math.exp(-dt / 0.12));
  }

  get text() {
    if (this.value == null) return '';
    const m = this.value < 10 ? this.value.toFixed(1).replace('.', ',') : String(Math.round(this.value));
    return `${this.kind === 'target' ? '' : '≈ '}${m} m`;
  }

  draw(g, sw, sh, dpr, r) {
    if (this.value == null) return;
    const x = sw / 2, y = sh / 2 + r + 22 * dpr;
    g.save();
    g.font = `700 ${14 * dpr}px ui-monospace, Menlo, monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const w = g.measureText(this.text).width / 2 + 8 * dpr, h = 11 * dpr;
    g.fillStyle = 'rgba(6,9,16,0.55)';
    g.fillRect(x - w, y - h, w * 2, h * 2);
    g.fillStyle = this.kind === 'floor' ? 'rgba(255,255,255,0.75)' : '#ffffff';
    g.fillText(this.text, x, y + dpr);
    g.restore();
  }
}
