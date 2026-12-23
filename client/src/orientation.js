// Orientação do aparelho. Três fontes, da melhor para a pior:
//  - 'gyro'   giroscópio (DeviceOrientation relativo)
//  - 'visual' sem giroscópio: movimento da imagem da câmera + gravidade + bússola
//  - 'drag'   sem sensores (computador): arrastar a tela
// Convenção W3C: R mapeia coordenadas da TELA -> mundo (x leste, y norte, z cima).
const D2R = Math.PI / 180;

export function rotationMatrix(alpha, beta, gamma) {
  const a = alpha * D2R, b = beta * D2R, g = gamma * D2R;
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  return [
    cA * cG - sA * sB * sG, -cB * sA, cG * sA * sB + cA * sG,
    cG * sA + cA * sB * sG, cA * cB, sA * sG - cA * cG * sB,
    -cB * sG, sB, cB * cG,
  ];
}

// Os sensores falam no sistema do aparelho em pé; com a tela virada, os eixos X e Y giram.
export function toScreenAxes(R, angleDeg) {
  if (!angleDeg) return R;
  const c = Math.cos(angleDeg * D2R), s = Math.sin(angleDeg * D2R);
  const out = R.slice();
  for (let i = 0; i < 9; i += 3) {
    out[i] = c * R[i] - s * R[i + 1];
    out[i + 1] = s * R[i] + c * R[i + 1];
  }
  return out;
}

export const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;

// g: gravidade nos eixos do aparelho. null quando ele aponta para o chão ou o teto.
export function postureOf(g) {
  const x = Math.abs(g.x), y = Math.abs(g.y);
  if (Math.hypot(x, y) < 5) return null;
  if (y > x * 1.5) return g.y > 0 ? 'portrait-primary' : null;
  if (x > y * 1.5) return g.x > 0 ? 'landscape-primary' : 'landscape-secondary';
  return null;
}

export function headingOf(R) { return Math.atan2(R[2], -R[5]) / D2R; }

export function dirFromAngles(azDeg, elDeg) {
  const az = azDeg * D2R, el = elDeg * D2R;
  // az = 0 aponta para "norte" (y), crescendo para oeste para casar com alpha (anti-horário)
  return [-Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)];
}

const wrap = (d) => ((d % 360) + 540) % 360 - 180;

// Fusão para aparelhos sem giroscópio. A câmera dá o movimento rápido e preciso; a
// gravidade (acelerômetro) e a bússola só corrigem o desvio, devagar, sem tremer a mira.
export class VisualGyro {
  constructor() {
    this.up = null;        // vertical do mundo, nos eixos da tela
    this.az = 0;           // direção da mira, em graus
    this.compassOffset = null;
    this.lost = 1;         // 0 = câmera medindo bem, 1 = câmera cega
    this.h = [0, 0, -1];
    this.shown = null;     // valores suavizados para desenhar a 60 quadros/s
  }

  // g: aceleração com gravidade, já nos eixos da tela; dt em segundos
  gravity(g, dt) {
    const n = Math.hypot(...g);
    if (n < 3) return;
    const u = g.map((x) => x / n);
    if (!this.up) { this.up = u; return; }
    // balançar o aparelho polui a leitura: confia menos quando a força não é ~1 g
    const trust = Math.max(0.1, 1 - Math.abs(n - 9.81) / 4);
    const k = Math.min(1, (dt * trust) / (0.6 - 0.45 * this.lost));
    this.up = unit(this.up.map((x, i) => x + (u[i] - x) * k));
  }

  // dx, dy: quanto a imagem andou (direita e baixo), em tangente de ângulo
  flow(dx, dy, ok) {
    this.lost += ((ok ? 0 : 1) - this.lost) * (ok ? 0.25 : 0.12);
    if (!ok || !this.up) return;
    const [ux, uy, uz] = this.up;
    const a = dx, b = -dy;
    this.az = wrap(this.az + (a * uy - b * ux) / D2R);
    this.up = unit([ux - a * uz, uy - b * uz, uz + b * uy + a * ux]);
  }

  compass(az, dt) {
    if (this.compassOffset == null) { this.compassOffset = wrap(this.az - az); return; }
    const k = Math.min(1, dt / (6 - 5.6 * this.lost));
    this.az = wrap(this.az + wrap(az + this.compassOffset - this.az) * k);
  }

  matrix(dt) {
    if (!this.up) return null;
    if (!this.shown) this.shown = { az: this.az, up: this.up };
    // a câmera mede a 30 Hz e a tela desenha a 60: interpola para não andar aos trancos
    const k = 1 - Math.exp(-dt / 0.03), s = this.shown;
    s.az += wrap(this.az - s.az) * k;
    s.up = unit(s.up.map((x, i) => x + (this.up[i] - x) * k));
    const u = s.up;
    const h = [u[2] * u[0], u[2] * u[1], u[2] * u[2] - 1]; // frente (0,0,-1) sem a parte vertical
    if (Math.hypot(...h) > 0.08) this.h = unit(h);
    const f = this.h;
    const r = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
    const c = Math.cos(s.az * D2R), n = Math.sin(s.az * D2R);
    return [
      r[0] * c - f[0] * n, r[1] * c - f[1] * n, r[2] * c - f[2] * n,
      r[0] * n + f[0] * c, r[1] * n + f[1] * c, r[2] * n + f[2] * c,
      u[0], u[1], u[2],
    ];
  }
}

function unit(v) { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); }

export class Orientation {
  constructor(target) {
    this.alpha = 0; this.beta = 90; this.gamma = 0;
    this.source = 'drag';
    this.target = target;
    this.visual = new VisualGyro();
    this.lastMatrix = performance.now();
    this._onOri = (e) => {
      if (e.alpha == null) { if (e.beta != null) this.useVisual(); return; } // só acelerômetro
      if (this.noGyro) return;
      this.source = 'gyro';
      this.alpha = e.alpha; this.beta = e.beta; this.gamma = e.gamma;
    };
    this._onAbs = (e) => {
      if (e.alpha == null) return;
      const t = performance.now();
      // só a bússola responde: também é aparelho sem giroscópio
      if (this.source === 'drag' && t - this.startedAt > 1000) this.useVisual();
      if (this.source !== 'visual') return;
      const dt = Math.min(0.2, (t - (this._absT ?? t)) / 1000);
      this._absT = t;
      const R = rotationMatrix(e.alpha, e.beta, e.gamma);
      // apontando para o chão ou o teto a direção da bússola não vale
      if (Math.abs(R[8]) < 0.85) this.visual.compass(headingOf(R), dt);
      // sem devicemotion, a vertical também sai daqui
      if (this._motT == null) this.visual.gravity(toScreenAxes(R, screenAngle()).slice(6).map((x) => x * 9.81), dt || 0.02);
    };
    this._onMotion = (e) => {
      const g = e.accelerationIncludingGravity;
      if (g?.x == null) return;
      // acelerômetro sem taxa de rotação = aparelho sem giroscópio, mesmo que o sistema
      // simule um alpha (a simulação treme e atrasa)
      if (e.rotationRate?.alpha == null && e.rotationRate?.beta == null) {
        if (++this._noRate >= 5) this.useVisual();
      } else { this._noRate = 0; }
      if (!this.noGyro) return;
      const a = screenAngle() * D2R, c = Math.cos(a), s = Math.sin(a);
      const t = performance.now();
      this.visual.gravity([c * g.x - s * g.y, s * g.x + c * g.y, g.z], Math.min(0.1, (t - (this._motT ?? t)) / 1000));
      this._motT = t;
    };
    this._noRate = 0;
    this.noGyro = false;
    this._drag = null;
    this._onDown = (e) => { if (this.source !== 'gyro' && e.target === this.target) this._drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; };
    this._onMove = (e) => {
      if (e.pointerId !== this._drag?.id || this.source === 'gyro') return;
      const dx = e.clientX - this._drag.x, dy = e.clientY - this._drag.y;
      Object.assign(this._drag, { x: e.clientX, y: e.clientY });
      if (this.source === 'visual') { this.nudge(dx); return; }
      this.alpha = (this.alpha - dx * 0.25 + 360) % 360;
      this.beta = Math.max(20, Math.min(160, this.beta - dy * 0.25));
    };
    this._onUp = (e) => { if (e.pointerId === this._drag?.id) this._drag = null; };
  }

  useVisual() { this.noGyro = true; this.source = 'visual'; }

  // Sem giroscópio, arrastar continua valendo como ajuste da direção.
  nudge(dx) {
    const v = this.visual;
    v.az = wrap(v.az - dx * 0.25);
    if (v.compassOffset != null) v.compassOffset = wrap(v.compassOffset - dx * 0.25);
  }

  get hasSensor() { return this.source !== 'drag'; }
  get wantsFlow() { return this.source === 'visual'; }

  // r: resultado do FlowTracker; k: converte fração do lado maior da imagem em tangente
  onFlow(r, k) { if (this.source === 'visual') this.visual.flow(r.dx * k, r.dy * k, r.ok); }

  listeners(fn) {
    fn('deviceorientation', this._onOri);
    fn('deviceorientationabsolute', this._onAbs);
    fn('devicemotion', this._onMotion);
    fn('pointerdown', this._onDown);
    fn('pointermove', this._onMove);
    fn('pointerup', this._onUp);
    fn('pointercancel', this._onUp);
  }

  start() { this.startedAt = performance.now(); this.listeners((n, f) => window.addEventListener(n, f)); }
  stop() { this.listeners((n, f) => window.removeEventListener(n, f)); }

  // Uma leitura por quadro desenhado: a suavização do modo visual depende do tempo.
  matrix() {
    const t = performance.now(), dt = Math.min(0.1, (t - this.lastMatrix) / 1000);
    this.lastMatrix = t;
    if (this.source === 'visual') {
      const R = this.visual.matrix(dt);
      if (R) return (this.R = R);
    }
    const angle = this.source === 'gyro' ? screenAngle() : 0;
    return (this.R = toScreenAxes(rotationMatrix(this.alpha, this.beta, this.gamma), angle));
  }

  // Direção para onde a câmera traseira aponta, em azimute (mesma convenção de dirFromAngles)
  heading() { return headingOf(this.R ?? this.matrix()); }
}

// Campo de visão vertical da tela. O ajuste do jogador é o do lado MAIOR da imagem da
// câmera, que fica em pé no retrato e deitado na paisagem.
export function screenFov(longFovDeg, sw, sh, vw = 0, vh = 0, zoom = 1) {
  const long = vw && vh ? Math.max(vw, vh) * Math.max(sw / vw, sh / vh) : Math.max(sw, sh);
  return (2 * Math.atan((sh / long / zoom) * Math.tan((longFovDeg * D2R) / 2))) / D2R;
}

// Ângulo na tela para indicadores fora de vista
export function offscreenAngle(R, v) {
  const x = R[0] * v[0] + R[3] * v[1] + R[6] * v[2];
  const y = R[1] * v[0] + R[4] * v[1] + R[7] * v[2];
  return Math.atan2(-y, x);
}
