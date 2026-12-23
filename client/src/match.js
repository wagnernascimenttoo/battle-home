// Tela de partida multijogador: câmera + IA + mira. O servidor decide os acertos.
import { WEAPONS, GRENADE, MATCH, bestMatch, fireGap } from '@shared/rules.js';
import { SKELETON, bodyBox, coverTransform, poseAt, torsoQuad, vis } from './pose.js';
import { blastDistance, personDistance } from './throw.js';
import { Orientation, screenFov } from './orientation.js';
import { FrameSensor } from './frames.js';
import { Rangefinder } from './rangefinder.js';
import { aim } from './aim.js';
import { steer } from './steer.js';
import { quality, fitCanvas, setText } from './quality.js';
import { TargetFrame, drawCrosshair, drawHitmark, drawHurt } from './hud.js';
import { DamageNumbers } from './damage.js';
import { sfx, vibrate } from './fx.js';
import { profile } from './profile.js';

const SEEN_MS = 1000; // quem saiu da câmera há mais tempo que isso não é atingido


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
    this.nades = null;
    this.range = new Rangefinder();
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
    this.frame = new TargetFrame();
  }

  // view: { stage, viewModel, Grenades }, ou null sem WebGL (a partida segue sem arma na tela)
  async setView(view) {
    this.stage = view?.stage ?? null;
    this.vm = view?.viewModel ?? null;
    this.nades?.dispose();
    this.nades = null;
    if (!view) return;
    this.nades = new view.Grenades({
      stage: this.stage, vm: this.vm.parts ? this.vm : null, spec: GRENADE.match, targets: () => this.people(),
      onThrow: (s) => this.onThrow(s), onBoom: (at, s) => this.onBoom(at, s),
    });
    await this.nades.load();
    const nade = this.nades.warm();
    await this.stage.warm(nade.world, nade.view);
  }

  setRoom(room, meId) { this.room = room; this.meId = meId; }

  get me() { return this.room?.players.find((p) => p.id === this.meId); }
  get weapon() { return WEAPONS[this.me?.weapon] || WEAPONS.pistol; }
  name(id) { return this.room?.players.find((p) => p.id === id)?.name ?? '?'; }

  start() {
    this.running = true;
    this.last = performance.now();
    this.numbers.clear();
    this.reloading = false;
    this.vision.start(this.video);
    this.frame.reset();
    this.vm?.start();
    this.seen = new Map();
    this.range.reset();
    this.peopleSeq = -1;
    this.boomPoints = new Map();
    this.ori = new Orientation(this.canvas);
    this.ori.start();
    this.sensor = null;
    this._raf = requestAnimationFrame((t) => this.loop(t));
  }

  stop() {
    this.running = false;
    this.triggerHeld = false;
    cancelAnimationFrame(this._raf);
    this.vision.stop();
    this.ori?.stop();
    this.sensor?.stop();
    this.sensor = null;
    this.nades?.dispose();
    this.nades = null;
    aim.clear(this.video);
    steer.reset();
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
    this.updateNades(t, dt);
    this.vm.update(dt, t, null, aim.k, steer.turn(this.stage.viewCamera));
    this.stage.setLight(this.vision.light);
    this.stage.render(dt);
  }

  // ---------------------------------------------------------------- granadas
  get canThrow() { return !!this.nades && !!this.me?.alive && this.room?.state === 'playing'; }
  get nadeHeld() { return !!this.nades?.held; }

  updateNades(t, dt) {
    const { nades, video } = this;
    if (!nades) return;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.stage.setFov(screenFov(profile.settings.fov, w, h, video.videoWidth, video.videoHeight, aim.zoom));
    this.stage.setOrientation(this.ori.matrix());
    // sem giroscópio, o movimento da câmera segura a granada no lugar enquanto ela existe
    if (nades.active && this.ori.wantsFlow && !this.sensor) {
      const k = 2 * Math.tan((profile.settings.fov * Math.PI) / 360);
      this.sensor = new FrameSensor(video, { onLight: () => {}, onFlow: (r) => this.ori.onFlow(r, k), wantFlow: () => !!this.nades?.active });
      this.sensor.start();
    }
    if (!this.me.alive && nades.held) nades.cancel();
    nades.left = this.me.grenades ?? 0;
    this.people(); // mantém as últimas posições vistas
    nades.update(dt, t);
    this.range.update(dt, t, nades.range());
    this.ui.setNades(nades.left, nades.held);
  }

  // Posição estimada de cada pessoa vista: direção pela tela, distância pelo tamanho do tronco.
  people() {
    if (this.peopleSeq === this.vision.seq) return this.peopleList;
    this.peopleSeq = this.vision.seq;
    const { width: sw, height: sh } = this.canvas, cam = this.stage.camera, t = performance.now();
    const tf = coverTransform(this.video, sw, sh, false, aim.zoom);
    const f = (sh / 2) / Math.tan((cam.fov * Math.PI) / 360);
    const others = (this.room?.players ?? []).filter((p) => p.id !== this.meId && p.signature);
    this.peopleList = this.vision.poses.filter((p) => p.sig && torsoQuad(p.lm)).map(({ lm, sig }) => {
      const [ls, rs, lh, rh] = [11, 12, 23, 24].map((i) => tf.toScreen(lm[i].x, lm[i].y));
      const dist = personDistance(ls, rs, lh, rh, f);
      const point = cam.position.clone().set(((ls.x + rs.x) / 2 - sw / 2) / f, (sh / 2 - (ls.y + rs.y) / 2) / f, -1)
        .multiplyScalar(dist).applyQuaternion(cam.quaternion);
      point.y = this.nades.floor;
      const m = bestMatch(sig, others);
      const known = m && m.score >= MATCH.minMatchScore && m.margin >= MATCH.minMatchMargin;
      const player = known ? others.find((p) => p.id === m.id) : null;
      const enemy = !player || ((this.room.mode !== 'teams' || player.team !== this.me?.team) && player.alive);
      const body = { point, height: 1.7, width: 0.2, enemy, sig, kind: 'person', ref: player?.id };
      if (player) this.seen.set(player.id, { body, t });
      return body;
    });
    return this.peopleList;
  }

  onThrow(s) {
    this.me.grenades--; // previsão local; o servidor corrige
    this.net.send({ t: 'grenade', id: s.id });
  }

  // O cliente só relata quem estava à vista e a que distância; o servidor identifica e pune.
  onBoom(at, s) {
    const t = performance.now(), hits = [];
    this.people();
    for (const [id, { body, t: when }] of this.seen) {
      if (t - when > SEEN_MS) continue;
      const dist = blastDistance(at, body);
      if (dist > GRENADE.match.radius) continue;
      hits.push({ observation: body.sig, dist });
      this.boomPoints.set(id, body.point.clone().setY(body.point.y + 1.75));
    }
    this.net.send({ t: 'boom', id: s.id, hits });
  }

  onGrenadeResult({ hits }) {
    const t = performance.now(), cam = this.stage?.camera;
    if (!hits.length || !cam) return;
    this.hitmarkT = t;
    sfx.hit();
    for (const h of hits) {
      const p = this.boomPoints.get(h.targetId);
      if (!p) continue;
      this.numbers.add(h.damage, () => {
        const v = p.clone().project(cam);
        return v.z > 1 ? null : { x: (v.x * 0.5 + 0.5) * this.canvas.width, y: (0.5 - v.y * 0.5) * this.canvas.height };
      }, t);
    }
  }

  // Ponto da tela, em pixels, logo acima do tronco na mira (ou a própria mira).
  hitPoint(pose) {
    const { width: sw, height: sh } = this.canvas;
    const q = pose && torsoQuad(pose.lm);
    if (!q) return steer.point(sw, sh);
    return this.aimNorm(sw, sh).tf.toScreen((q[0].x + q[1].x) / 2, Math.min(q[0].y, q[1].y));
  }

  // Raio de tolerância da arma convertido para coordenadas normalizadas do vídeo
  aimNorm(sw, sh) {
    const tf = coverTransform(this.video, sw, sh, false, aim.zoom);
    const at = steer.point(sw, sh), c = tf.toNorm(at.x, at.y);
    const rpx = this.weapon.aimRadius * Math.min(sw, sh);
    return { c, rx: tf.pxToNormX(rpx), ry: tf.pxToNormY(rpx), tf };
  }

  computeLock(sw, sh) {
    const { c, rx, ry } = this.aimNorm(sw, sh);
    const pose = poseAt(this.vision.poses, c.x, c.y, rx, ry);
    if (!pose) return null;
    const { sig } = pose;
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

  // held: tiro repetido por manter o botão apertado
  tryFire(held = false) {
    const me = this.me;
    if (!me || !me.alive || this.nadeHeld || this.room?.state !== 'playing') return;
    const t = performance.now();
    const w = this.weapon;
    if (t - this.lastShotLocal < fireGap(w, held)) return;
    if (me.reloading) return;
    if (me.ammo <= 0) { this.lastShotLocal = t; sfx.empty(); this.net.send({ t: 'reload' }); return; }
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
      sfx.burn();
      sfx.pain();
      vibrate(80);
      this.toast(`Atingido por ${this.name(ev.shooterId)} (-${ev.damage})`);
    }
    if (ev.type === 'grenade' && ev.playerId !== me) { sfx.pin(); this.toast(`Granada de ${this.name(ev.playerId)}!`); }
    if (ev.type === 'boom' && ev.playerId !== me) sfx.explosion(6);
    if (ev.type === 'tag') {
      const line = document.createElement('div');
      line.textContent = `${this.name(ev.shooterId)} ⟶ ${this.name(ev.targetId)} · ${(ev.weapon === GRENADE.id ? GRENADE : WEAPONS[ev.weapon])?.name ?? ''}`;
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
    this._raf = requestAnimationFrame((tt) => this.loop(tt));
    quality.tick(t);
    if (this.triggerHeld) this.tryFire(true);
    const dt = Math.max(0, Math.min(0.05, (t - this.last) / 1000));
    this.last = t;
    this.bloom = Math.max(0, this.bloom - dt * 4);
    if (!this.me?.alive) { aim.reset(); steer.drop(t, true); }
    aim.update(dt, this.weapon, this.video);
    steer.update(dt, t);
    this.renderView(t, dt);
    this.draw(t, dt);
  }

  draw(t, dt) {
    const c = this.canvas, g = this.ctx;
    const { sw, sh, dpr } = fitCanvas(c);
    g.clearRect(0, 0, sw, sh);
    const { tf } = this.aimNorm(sw, sh), at = steer.point(sw, sh);

    if (profile.settings.showSkeleton) {
      g.strokeStyle = 'rgba(25,227,177,0.6)';
      g.lineWidth = 2 * dpr;
      for (const { lm } of this.vision.poses) {
        for (const [a, b] of SKELETON) {
          if (vis(lm[a]) < 0.5 || vis(lm[b]) < 0.5) continue;
          const p = tf.toScreen(lm[a].x, lm[a].y), q = tf.toScreen(lm[b].x, lm[b].y);
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
        }
      }
    }

    this.lock = this.computeLock(sw, sh);
    let lockColor = null, box = null, label = '', hp = null;
    if (this.lock) {
      const target = this.lock.match && this.room.players.find((p) => p.id === this.lock.match.id);
      lockColor = '#f5a524'; // pessoa na mira, mas não identificada
      label = 'IDENTIFICANDO';
      if (target) {
        const enemy = this.room.mode !== 'teams' || target.team !== this.me?.team;
        lockColor = enemy ? '#ff3d7f' : '#4da3ff';
        label = `${target.name}${target.alive ? '' : ' (fora)'}`;
        hp = target.hp / 100;
      }
      const b = bodyBox(this.lock.pose.lm);
      if (b) box = { a: tf.toScreen(b.x0, b.y0), b: tf.toScreen(b.x1, b.y1) };
    }
    this.frame.draw(g, dt, dpr, { box, color: lockColor, label, hp, locked: !!this.lock?.match, sh });
    drawCrosshair(g, sw, sh, this.weapon, dpr, t - this.muzzleT < 60, lockColor, this.bloom, aim.k, at);
    if (this.nades && !this.nadeHeld) this.range.draw(g, at, dpr, this.weapon.aimRadius * Math.min(sw, sh));

    drawHitmark(g, at, dpr, 1 - (t - this.hitmarkT) / 250);
    this.nades?.draw(g, sw, sh, dpr);
    this.numbers.draw(g, t, dpr);
    drawHurt(g, sw, sh, 1 - (t - this.hurtT) / 450);

    const me = this.me;
    if (me && this.room) {
      this.ui.setHp(me.hp);
      this.ui.setAmmo(me.ammo, this.weapon.magazine, me.reloading ? this.weapon.reloadMs : 0);
      const secs = Math.ceil(this.room.endsInMs / 1000);
      const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      const score = this.room.mode === 'teams'
        ? `Alfa ${this.room.teamScore.alfa} × ${this.room.teamScore.bravo} Bravo`
        : `${me.tags} eliminações`;
      setText(this.ui.info, `${clock} · ${score}`);
      this.ui.setPerf(() => `IA ${this.vision.fps}/s, ${Math.round(this.vision.ms)} ms (${this.vision.delegate}) · rede ${this.net.rtt} ms`);
      this.ui.dead.classList.toggle('show', !me.alive);
      if (!me.alive) setText(this.ui.deadCount, `Volta em ${Math.ceil(me.respawnInMs / 1000)}s`);
    }
  }
}
