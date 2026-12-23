// Escaneamento de jogador: guia o enquadramento, captura sozinho quando a imagem está boa
// e mostra o quanto a roupa é fácil de reconhecer antes de confirmar.
import { SIG_BINS, similarity, normalizeHist } from '@shared/rules.js';
import { SKELETON, bodyBox, coverTransform, facing, mainPose, torsoQuad, vis } from './pose.js';
import { corners } from './hud.js';
import { fitCanvas, setText } from './quality.js';

const SAMPLES = 12;        // leituras por lado
const HOLD_MS = 450;       // tempo com tudo certo antes de começar a capturar
const CLASH = 0.8;         // semelhança a partir da qual dois jogadores se confundem
const OK = '#19e3b1', WAIT = '#f5a524';

const STEPS = {
  front: { want: 'front', hint: (n) => `Mire em ${n}, de frente para você` },
  back: { want: 'back', hint: (n) => `Agora peça para ${n} virar de costas` },
  self: { want: null, hint: () => 'Afaste o celular até aparecer ombros e cintura' },
};

export class Scanner {
  constructor({ video, canvas, vision, el, onConfirm }) {
    Object.assign(this, { video, canvas, vision, el, onConfirm });
    el.skip.addEventListener('click', () => this.finish());
    el.again.addEventListener('click', () => this.begin());
    el.confirm.addEventListener('click', () => this.onConfirm(this.signature));
  }

  // others: [{ name, signature }] dos demais jogadores já escaneados
  start({ name, self, mirror, others }) {
    Object.assign(this, { name, self, mirror, others });
    this.vision.start(this.video);
    this.begin();
    const loop = (t) => { this.raf = requestAnimationFrame(loop); this.frame(t); };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.vision.stop();
  }

  begin() {
    this.steps = this.self ? ['self'] : ['front', 'back'];
    this.sums = [];
    this.step = 0;
    this.signature = null;
    this.el.root.dataset.phase = 'aim';
    setText(this.el.title, this.self ? 'Escanear você' : `Escanear ${this.name}`);
    this.enterStep();
  }

  enterStep() {
    this.sum = new Array(SIG_BINS).fill(0);
    this.count = 0;
    this.goodSince = 0;
    this.lastCenter = null;
    this.seen = this.vision.seq;
    this.check = { ok: false, hint: STEPS[this.steps[this.step]].hint(this.name), flags: {} };
    this.el.root.dataset.step = this.steps[this.step];
    this.render();
  }

  // Uma avaliação por leitura da IA. Devolve o primeiro problema, na ordem em que se resolve.
  evaluate(pose) {
    const step = STEPS[this.steps[this.step]];
    const { sw, sh } = this;
    const flags = { person: false, distance: false, light: false, steady: false };
    const lum = this.vision.light ? 0.2126 * this.vision.light.r + 0.7152 * this.vision.light.g + 0.0722 * this.vision.light.b : 0.5;
    flags.light = lum > 0.14 && lum < 0.93;
    if (!pose) {
      this.lastCenter = null;
      return { ok: false, flags, hint: flags.light ? step.hint(this.name) : 'Está escuro demais. Acenda uma luz' };
    }
    flags.person = true;
    const tf = coverTransform(this.video, sw, sh, this.mirror);
    const q = torsoQuad(pose.lm).map((p) => tf.toScreen(p.x, p.y));
    const height = ((q[2].y + q[3].y) - (q[0].y + q[1].y)) / 2 / sh;
    const c = { x: (q[0].x + q[2].x) / 2 / sw, y: (q[0].y + q[2].y) / 2 / sh };
    const move = this.lastCenter ? Math.hypot(c.x - this.lastCenter.x, c.y - this.lastCenter.y) : 1;
    this.lastCenter = c;
    flags.distance = height > 0.12 && height < 0.62;
    flags.steady = move < 0.045;
    const side = facing(pose.lm);
    let hint = null;
    if (!flags.light) hint = lum < 0.5 ? 'Está escuro demais. Acenda uma luz' : 'Luz forte demais atrás da pessoa';
    else if (!flags.distance) hint = height <= 0.12 ? 'Chegue mais perto' : 'Afaste um pouco';
    else if (Math.abs(c.x - (sw > sh ? 0.32 : 0.5)) > 0.27 || c.y < 0.2 || c.y > 0.8) hint = 'Centralize a pessoa';
    else if (step.want && side !== step.want) hint = side === 'side' ? 'De frente ou de costas, não de lado' : step.hint(this.name);
    else if (!flags.steady) hint = 'Segure firme';
    else if (!pose.sig) hint = 'Mostre a roupa inteira, sem braços cruzados';
    return { ok: !hint, flags, hint: hint ?? 'Capturando, segure firme' };
  }

  frame(t) {
    const fit = fitCanvas(this.canvas);
    Object.assign(this, fit);
    const pose = mainPose(this.vision.poses);
    if (!this.signature && this.vision.seq !== this.seen) {
      this.seen = this.vision.seq;
      this.check = this.evaluate(pose);
      if (!this.check.ok) this.goodSince = 0;
      else {
        this.goodSince ||= t;
        if (t - this.goodSince >= HOLD_MS) this.capture(pose.sig);
      }
      this.render();
    }
    this.draw(t, pose);
  }

  capture(sig) {
    // leitura muito diferente das anteriores: alguém passou na frente ou a IA pulou de pessoa
    if (this.count >= 3 && similarity(sig, normalizeHist(this.sum)) < 0.6) return;
    sig.forEach((v, i) => { this.sum[i] += v; });
    if (++this.count < SAMPLES) return;
    navigator.vibrate?.(40);
    this.sums.push(normalizeHist(this.sum));
    if (++this.step < this.steps.length) this.enterStep();
    else this.finish();
  }

  finish() {
    if (this.signature || !this.sums.length) return;
    const total = new Array(SIG_BINS).fill(0);
    for (const s of this.sums) s.forEach((v, i) => { total[i] += v; });
    this.signature = normalizeHist(total);
    this.el.root.dataset.phase = 'result';
    const { level, title, text } = rate(this.signature, this.others);
    this.el.root.dataset.level = level;
    setText(this.el.resultTitle, title);
    setText(this.el.resultText, text);
    this.el.palette.replaceChildren(...swatches(this.signature).map(({ color, share }) => {
      const i = document.createElement('i');
      i.style.background = color;
      i.style.flexGrow = share;
      return i;
    }));
  }

  render() {
    const { el, check } = this;
    setText(el.hint, check.hint);
    el.hint.classList.toggle('ok', check.ok);
    for (const chip of el.checks) chip.classList.toggle('ok', !!check.flags[chip.dataset.check]);
    const done = (this.step + this.count / SAMPLES) / this.steps.length;
    el.progress.style.transform = `scaleX(${Math.min(1, done)})`;
    el.root.classList.toggle('no-person', !check.flags.person);
  }

  draw(t, pose) {
    const g = this.canvas.getContext('2d');
    const { sw, sh, dpr } = this;
    g.clearRect(0, 0, sw, sh);
    if (!pose || this.signature) return;
    const color = this.check.ok ? OK : WAIT;
    const tf = coverTransform(this.video, sw, sh, this.mirror);
    const at = (p) => tf.toScreen(p.x, p.y);
    g.lineCap = 'round';
    g.globalAlpha = 0.45;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2 * dpr;
    g.beginPath();
    for (const [a, b] of SKELETON) {
      if (vis(pose.lm[a]) < 0.5 || vis(pose.lm[b]) < 0.5) continue;
      const p = at(pose.lm[a]), q = at(pose.lm[b]);
      g.moveTo(p.x, p.y); g.lineTo(q.x, q.y);
    }
    g.stroke();
    g.globalAlpha = 1;

    // área de onde a cor é lida, com a linha de varredura enquanto captura
    const quad = torsoQuad(pose.lm).map(at);
    g.beginPath();
    quad.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.fillStyle = this.check.ok ? 'rgba(25,227,177,0.16)' : 'rgba(245,165,36,0.12)';
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 2 * dpr;
    g.stroke();
    if (this.check.ok) {
      const k = 0.5 - 0.5 * Math.cos(t / 380);
      const mix = (p, q) => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
      const a = mix(quad[0], quad[3]), b = mix(quad[1], quad[2]);
      g.lineWidth = 9 * dpr; g.strokeStyle = 'rgba(25,227,177,0.25)';
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      g.lineWidth = 2.5 * dpr; g.strokeStyle = '#d6fff3'; g.stroke();
    }
    const box = bodyBox(pose.lm);
    if (!box) return;
    const p = tf.toScreen(box.x0, box.y0), q = tf.toScreen(box.x1, box.y1), m = 14 * dpr;
    corners(g, Math.max(m, Math.min(p.x, q.x) - m), Math.max(m, p.y - m), Math.min(sw - m, Math.max(p.x, q.x) + m), Math.min(sh - m, q.y + m), 26 * dpr, dpr, color);
  }
}

// Quão fácil será distinguir esta roupa das outras.
export function rate(sig, others) {
  const clash = others.map((p) => ({ name: p.name, s: similarity(sig, p.signature) })).sort((a, b) => b.s - a.s)[0];
  if (clash && clash.s > CLASH) {
    return { level: 'bad', title: `Parecida demais com ${clash.name}`, text: `${Math.round(clash.s * 100)}% de semelhança: os tiros entre vocês podem falhar. Troque a camiseta ou use um colete de outra cor.` };
  }
  const gray = sig.slice(24).reduce((s, v) => s + v, 0);
  if (gray > 0.85) {
    return { level: 'mid', title: 'Serve, mas é cor neutra', text: 'Preto, cinza e branco mudam com a luz e se confundem com móveis e paredes. Uma cor viva funciona melhor.' };
  }
  return { level: 'good', title: 'Fácil de reconhecer', text: clash ? `A roupa mais próxima é a de ${clash.name}, com ${Math.round(clash.s * 100)}% de semelhança.` : 'Cor marcante. Os outros jogadores devem usar cores diferentes desta.' };
}

const GRAYS = ['#15171b', '#54585f', '#a0a4ab', '#f1f2f4'];
export function swatches(sig) {
  return sig.map((share, i) => ({
    share, color: i >= 24 ? GRAYS[i - 24] : `hsl(${(i >> 1) * 30 + 15} 72% ${i % 2 ? 58 : 32}%)`,
  })).filter((s) => s.share > 0.06).sort((a, b) => b.share - a.share).slice(0, 5);
}
