// Orientação 3DOF do aparelho (giroscópio) com fallback de mouse/toque para desktop.
// Convenção W3C: R mapeia coordenadas do aparelho -> mundo (x leste, y norte, z cima).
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

// mundo -> aparelho (transposta)
export function worldToDevice(R, v) {
  return [
    R[0] * v[0] + R[3] * v[1] + R[6] * v[2],
    R[1] * v[0] + R[4] * v[1] + R[7] * v[2],
    R[2] * v[0] + R[5] * v[1] + R[8] * v[2],
  ];
}

export function dirFromAngles(azDeg, elDeg) {
  const az = azDeg * D2R, el = elDeg * D2R;
  // az = 0 aponta para "norte" (y), crescendo para oeste para casar com alpha (anti-horário)
  return [-Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)];
}

export class Orientation {
  constructor(target) {
    this.alpha = 0; this.beta = 90; this.gamma = 0;
    this.hasSensor = false;
    this.target = target;
    this._onOri = (e) => {
      if (e.alpha == null) return;
      this.hasSensor = true;
      this.alpha = e.alpha; this.beta = e.beta; this.gamma = e.gamma;
    };
    this._drag = null;
    this._onDown = (e) => { if (!this.hasSensor && e.target === this.target) this._drag = { x: e.clientX, y: e.clientY }; };
    this._onMove = (e) => {
      if (!this._drag || this.hasSensor) return;
      const dx = e.clientX - this._drag.x, dy = e.clientY - this._drag.y;
      this._drag = { x: e.clientX, y: e.clientY };
      this.alpha = (this.alpha - dx * 0.25 + 360) % 360;
      this.beta = Math.max(20, Math.min(160, this.beta - dy * 0.25));
    };
    this._onUp = () => { this._drag = null; };
  }

  start() {
    window.addEventListener('deviceorientation', this._onOri);
    window.addEventListener('pointerdown', this._onDown);
    window.addEventListener('pointermove', this._onMove);
    window.addEventListener('pointerup', this._onUp);
  }

  stop() {
    window.removeEventListener('deviceorientation', this._onOri);
    window.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
  }

  matrix() { return rotationMatrix(this.alpha, this.beta, this.gamma); }

  // Direção para onde a câmera traseira aponta, em azimute (mesma convenção de dirFromAngles)
  heading() {
    const R = this.matrix();
    const f = [-R[2], -R[5], -R[8]]; // eixo -Z do aparelho no mundo
    return Math.atan2(-f[0], f[1]) / D2R;
  }
}

// Projeta uma direção do mundo na tela. Retorna null se estiver atrás da câmera.
export function project(R, dirWorld, sw, sh, vfovDeg) {
  const d = worldToDevice(R, dirWorld);
  const forward = -d[2];
  if (forward <= 0.05) return null;
  const f = (sh / 2) / Math.tan((vfovDeg * D2R) / 2);
  return { x: sw / 2 + (d[0] / forward) * f, y: sh / 2 - (d[1] / forward) * f, depth: forward, f };
}

// Ângulo na tela para indicadores fora de vista
export function offscreenAngle(R, dirWorld) {
  const d = worldToDevice(R, dirWorld);
  return Math.atan2(-d[1], d[0]);
}
