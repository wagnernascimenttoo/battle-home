// Tela de partida multijogador: câmera + IA + mira. O servidor decide os acertos.
import { WEAPONS, MATCH, bestMatch } from '@shared/rules.js';
import { Vision, coverTransform } from './vision.js';
import { drawCrosshair, drawHitmark, drawHurt } from './hud.js';
import { DamageNumbers } from './damage.js';
import { sfx, vibrate } from './fx.js';
import { profile } from './profile.js';

const SKELETON = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [24, 26], [25, 27], [26, 28]];
const DETECT_INTERVAL_MS = 45; // ~22 detecções/s: equilíbrio entre bateria e resposta

export class MatchView {
  constructor({ video, canvas, vision, net, ui }) {
    this.video = video;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.vision = vision;
    this.net = net;
    this.ui = ui; // { hp, ammo, info, feed, banner, dead, deadText, flashEl }
    this.stage = null; // palco 3D e arma: opcionais, ver setView()
    this.vm = null;
    this.numbers = new DamageNumbers();
    this.bloom = 0;
    this.room = null;
    this.meId = null;
    this.lock = null;
    this.hitmarkT = -1e9;
    this.hurtT = -1e9;
    this.muzzleT = -1e9;
    this.lastShotLocal = -1e9;
    this.running = false;
    this.triggerHeld = false;
    this.lastDetect = 0;
  }

  setView(stage, viewModel) { this.stage = stage; this.vm = viewModel; }

  setRoom(room, meId) { this.room = room; this.meId = meId; }

  get me() { return this.room?.players.find((p) => p.id === this.meId); }
  get weapon() { return WEAPONS[this.me?.weapon] || WEAPONS.pistol; }
  name(id) { return this.room?.players.find((p) => p.id === id)?.name ?? '?'; }

  start() {
    this.running = true;
    this.last = performance.now();
    this.numbers.clear();
    this.reloading = false;
    this.vm?.start();
    this._raf = requestAnimationFrame((t) => this.loop(t));
  }

  stop() {
    this.running = false;
    this.triggerHeld = false;
    cancelAnimationFrame(this._raf);
    if (!this.vm) return;
    this.vm.stop();
    this.vm.setVisible(false);
    this.stage.clear();
  }

  // A arma acompanha o servidor: some se o jogador caiu, recarrega quando ele manda.
  renderView(t, dt) {
    const me = this.me;
    if (!this.vm || !me) return;
    this.vm.setVisible(!!this.weapon.viewModel && me.alive);
    if (me.reloading && !this.reloading) this.vm.reload(t, this.weapon.reloadMs);
    this.reloading = me.reloading;
    this.vm.update(dt, t);
    this.stage.render(dt, t);
  }

  // Ponto da tela, em pixels, logo acima do tronco na mira (ou o centro).
  hitPoint(pose) {
    const { width: sw, height: sh } = this.canvas;
    const q = pose && Vision.torsoQuad(pose);
    if (!q) return { x: sw / 2, y: sh / 2 };
    return this.aimNorm(sw, sh).tf.toScreen((q[0].x + q[1].x) / 2, Math.min(q[0].y, q[1].y));
  }

  // Raio de tolerância da arma convertido para coordenadas normalizadas do vídeo
  aimNorm(sw, sh) {
    const tf = coverTransform(this.video, sw, sh);
    const c = tf.toNorm(sw / 2, sh / 2);
    const rpx = this.weapon.aimRadius * sw;
    return { c, rx: tf.pxToNormX(rpx), ry: tf.pxToNormY(rpx), tf };
  }

  computeLock(sw, sh) {
    const { c, rx, ry } = this.aimNorm(sw, sh);
    const pose = this.vision.poseAt(c.x, c.y, rx, ry);
    if (!pose) return null;
    const sig = this.vision.torsoSignature(pose);
    if (!sig) return { pose, sig: null, match: null };
    const others = (this.room?.players ?? []).filter((p) => p.id !== this.meId && p.signature);
    const m = bestMatch(sig, others);
    const ok = m && m.score >= MATCH.minMatchScore && m.margin >= MATCH.minMatchMargin;
    return { pose, sig, match: ok ? m : null };
  }

  pressTrigger(down) {
    this.triggerHeld = down;
    if (down) this.tryFire();
  }

  tryFire() {
    const me = this.me;
    if (!me || !me.alive || this.room?.state !== 'playing') return;
    const t = performance.now();
    const w = this.weapon;
    if (t - this.lastShotLocal < w.fireIntervalMs) return;
    if (me.reloading) return;
    if (me.ammo <= 0) { sfx.empty(); this.net.send({ t: 'reload' }); return; }
    this.lastShotLocal = t;
    // Usa o quadro mais recente para a observação
    const { width: sw, height: sh } = this.canvas;
    const lock = this.computeLock(sw, sh);
    this.net.fire(lock?.sig ?? null);
    me.ammo--; // previsão local; o servidor corrige no próximo estado
    this.muzzleT = t;
    this.bloom = 1;
    this.shotPoint = this.hitPoint(lock?.pose);
    if (w.viewModel) this.vm?.fire(t, { last: me.ammo <= 0 });
    sfx.shot(w.id);
    vibrate(w.id === 'deagle' ? 35 : 15);
  }

  onFireResult(r) {
    switch (r.result) {
      case 'hit': {
        const p = this.shotPoint ?? this.hitPoint();
        this.hitmarkT = performance.now();
        this.numbers.add(r.damage, () => p, this.hitmarkT);
        sfx.hit();
        break;
      }
      case 'unidentified': this.toast('Alvo não identificado'); break;
      case 'friendly': this.toast(`Aliado: ${this.name(r.targetId)}`); break;
      case 'protected': this.toast('Alvo com proteção de respawn'); break;
      default: break;
    }
  }

  onEvent(ev) {
    const me = this.meId;
    if (ev.type === 'hit' && ev.targetId === me) {
      this.hurtT = performance.now();
      sfx.hurt();
      vibrate(80);
      this.toast(`Atingido por ${this.name(ev.shooterId)} (-${ev.damage})`);
    }
    if (ev.type === 'tag') {
      const line = document.createElement('div');
      line.textContent = `${this.name(ev.shooterId)} ⟶ ${this.name(ev.targetId)} · ${WEAPONS[ev.weapon]?.name ?? ''}`;
      if (ev.shooterId === me) { line.className = 'mine'; sfx.tag(); vibrate([30, 40, 30]); }
      this.ui.feed.prepend(line);
      setTimeout(() => line.remove(), 5000);
      if (ev.targetId === me) {
        this.ui.deadText.textContent = `Eliminado por ${this.name(ev.shooterId)}`;
      }
    }
  }

  toast(text) {
    this.ui.banner.textContent = text;
    this.ui.banner.classList.add('show');
    clearTimeout(this._bt);
    this._bt = setTimeout(() => this.ui.banner.classList.remove('show'), 1200);
  }

  loop(t) {
    if (!this.running) return;
    if (t - this.lastDetect >= DETECT_INTERVAL_MS) {
      this.lastDetect = t;
      this.vision.update(this.video);
    }
    if (this.triggerHeld && this.weapon.id === 'smg') this.tryFire();
    const dt = Math.max(0, Math.min(0.05, (t - this.last) / 1000));
    this.last = t;
    this.bloom = Math.max(0, this.bloom - dt * 4);
    this.renderView(t, dt);
    this.draw(t);
    this._raf = requestAnimationFrame((tt) => this.loop(tt));
  }

  draw(t) {
    const c = this.canvas, g = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const sw = c.clientWidth * dpr, sh = c.clientHeight * dpr;
    if (c.width !== sw || c.height !== sh) { c.width = sw; c.height = sh; }
    g.clearRect(0, 0, sw, sh);
    const { tf } = this.aimNorm(sw, sh);

    if (profile.settings.showSkeleton) {
      g.strokeStyle = 'rgba(25,227,177,0.6)';
      g.lineWidth = 2 * dpr;
      for (const lm of this.vision.poses) {
        for (const [a, b] of SKELETON) {
          if ((lm[a].visibility ?? 1) < 0.5 || (lm[b].visibility ?? 1) < 0.5) continue;
          const p = tf.toScreen(lm[a].x, lm[a].y), q = tf.toScreen(lm[b].x, lm[b].y);
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
        }
      }
    }

    this.lock = this.computeLock(sw, sh);
    let lockColor = null;
    if (this.lock?.match) {
      const target = this.room.players.find((p) => p.id === this.lock.match.id);
      const me = this.me;
      const enemy = !this.room.mode || this.room.mode !== 'teams' || target?.team !== me?.team;
      lockColor = enemy ? '#ff3d7f' : '#4da3ff';
      const q = Vision.torsoQuad(this.lock.pose);
      if (q) {
        const p = tf.toScreen((q[0].x + q[1].x) / 2, Math.min(q[0].y, q[1].y));
        g.font = `${14 * dpr}px system-ui, sans-serif`;
        g.textAlign = 'center';
        g.fillStyle = lockColor;
        g.fillText(`${target?.name ?? ''}${target && !target.alive ? ' (fora)' : ''}`, p.x, p.y - 28 * dpr);
        if (target) {
          const w = 70 * dpr;
          g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(p.x - w / 2, p.y - 22 * dpr, w, 5 * dpr);
          g.fillStyle = lockColor; g.fillRect(p.x - w / 2, p.y - 22 * dpr, w * target.hp / 100, 5 * dpr);
        }
      }
    } else if (this.lock) {
      lockColor = '#f5a524'; // pessoa na mira, mas não identificada
    }
    drawCrosshair(g, sw, sh, this.weapon, dpr, t - this.muzzleT < 60, lockColor, this.bloom);

    drawHitmark(g, sw, sh, dpr, 1 - (t - this.hitmarkT) / 250);
    this.numbers.draw(g, t, dpr);
    drawHurt(g, sw, sh, 1 - (t - this.hurtT) / 450);

    const me = this.me;
    if (me && this.room) {
      this.ui.hp.style.width = `${me.hp}%`;
      this.ui.ammo.textContent = me.reloading ? 'RECARREGANDO' : `${me.ammo}/${this.weapon.magazine}`;
      const secs = Math.ceil(this.room.endsInMs / 1000);
      const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      const score = this.room.mode === 'teams'
        ? `Alfa ${this.room.teamScore.alfa} × ${this.room.teamScore.bravo} Bravo`
        : `${me.tags} eliminações`;
      this.ui.info.textContent = `${clock} · ${score} · IA ${this.vision.fps}fps · ${this.net.rtt}ms`;
      this.ui.dead.classList.toggle('show', !me.alive);
      if (!me.alive) this.ui.deadCount.textContent = `Volta em ${Math.ceil(me.respawnInMs / 1000)}s`;
    }
  }
}
