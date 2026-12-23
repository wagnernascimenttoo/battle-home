// Mira aproximada: um toque liga, outro desliga. A imagem da câmera, o mundo 3D e a IA
// usam o mesmo fator, então o que está sob a mira continua sob a mira.
const TIME = 0.07; // constante da suavização, em segundos

export const aim = {
  on: false,
  k: 0,      // 0 = normal, 1 = mirando
  zoom: 1,   // fator atual

  toggle() { this.on = !this.on; return this.on; },

  reset() { this.on = false; },

  // Uma vez por quadro. `video` recebe o zoom por transform, que a GPU faz de graça.
  update(dt, weapon, video) {
    this.k += ((this.on ? 1 : 0) - this.k) * (1 - Math.exp(-dt / TIME));
    if (Math.abs(this.k - (this.on ? 1 : 0)) < 0.002) this.k = this.on ? 1 : 0;
    this.zoom = 1 + ((weapon.zoom ?? 1.5) - 1) * this.k;
    if (this.applied !== this.zoom) {
      this.applied = this.zoom;
      video.style.transform = this.zoom > 1 ? `scale(${this.zoom.toFixed(4)})` : '';
    }
  },

  clear(video) { this.on = false; this.k = 0; this.zoom = this.applied = 1; video.style.transform = ''; },
};
