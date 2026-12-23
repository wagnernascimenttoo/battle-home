// Mira guiada pelo dedo que segura o botão de atirar. A imagem é a câmera real e não gira com
// o dedo, então quem anda é a mira dentro da tela. Sem tela nem 3D: testável em Node.
const GAIN = 1.4;       // um arrasto do tamanho da unha sobe do peito à cabeça a ~2,5 m
const SLOP = 6;         // px que o dedo treme num toque simples sem mexer a mira
const REST_MS = 250;    // espera depois de soltar: toques seguidos não perdem o ponto
const BACK = 0.09;      // constante da volta ao centro, em segundos
// até onde ela vai, em fração da tela a partir do centro: fora dos botões e do placar
const LIMIT = { x: 0.3, up: 0.3, down: 0.22 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const steer = {
  x: 0, y: 0,           // desvio do centro, em fração da largura e da altura (y para baixo)
  held: false,
  freeAt: -1e9,

  grab() { this.held = true; this.slop = SLOP; },

  // dx, dy: movimento do dedo em px; w, h: tamanho da tela; gain: sensibilidade (1 = padrão)
  drag(dx, dy, w, h, gain = 1) {
    if (!this.held || !w || !h) return;
    const d = Math.hypot(dx, dy);
    if (this.slop > 0) {
      const over = d - this.slop;
      this.slop -= d;
      if (over <= 0) return;
      dx *= over / d; dy *= over / d;
    }
    this.x = clamp(this.x + (dx * GAIN * gain) / w, -LIMIT.x, LIMIT.x);
    this.y = clamp(this.y + (dy * GAIN * gain) / h, -LIMIT.up, LIMIT.down);
  },

  // now: volta já, sem esperar (granada na mão)
  drop(t, now = false) {
    if (this.held || now) this.freeAt = now ? -1e9 : t;
    this.held = false;
  },

  reset() { this.held = false; this.x = this.y = 0; this.freeAt = -1e9; },

  update(dt, t) {
    if (this.held || (!this.x && !this.y) || t - this.freeAt < REST_MS) return;
    const k = Math.exp(-dt / BACK);
    this.x *= k; this.y *= k;
    if (Math.hypot(this.x, this.y) < 0.001) this.x = this.y = 0;
  },

  // Ponto da mira num canvas de sw x sh.
  point(sw, sh) { return { x: sw * (0.5 + this.x), y: sh * (0.5 + this.y) }; },

  // Direção da mira no espaço da câmera, com z = -1.
  slope(camera) {
    const f = 2 * Math.tan((camera.fov * Math.PI) / 360);
    return { x: this.x * f * camera.aspect, y: -this.y * f };
  },

  // Direção da mira no mundo. out: Vector3
  ray(camera, out) {
    const s = this.slope(camera);
    return out.set(s.x, s.y, -1).normalize().applyQuaternion(camera.quaternion);
  },

  // Giro que leva o centro da tela até a mira, em radianos: primeiro yaw, depois pitch.
  turn(camera) {
    const s = this.slope(camera);
    return { yaw: -Math.atan(s.x), pitch: Math.atan(s.y / Math.hypot(1, s.x)) };
  },
};
