// Marcação do chão livre antes do solo: o jogador segura o botão e contorna com a mira a
// borda do piso. O que ele pintar é onde os inimigos podem pisar.
import * as THREE from 'three';
import { Arena, floorPoint } from './arena.js';
import { ArenaMesh } from './gl/floor.js';
import { STANDING, SEATED } from './gl/stage.js';
import { profile, save } from './profile.js';
import { setText } from './quality.js';
import { vibrate } from './fx.js';

const $ = (id) => document.getElementById(id);
const el = { root: $('hud-floor'), hint: $('floor-hint'), hold: $('floor-hold'), start: $('floor-start'), skip: $('floor-skip'), clear: $('floor-clear'), stances: [...document.querySelectorAll('[data-stance]')] };
const dir = new THREE.Vector3();

export const phoneHeight = () => (profile.settings.seated ? SEATED : STANDING);

export class FloorScan {
  // arena: marcação anterior, para reaproveitar; onDone(arena)
  constructor({ stage, ori, arena, onDone }) {
    Object.assign(this, { stage, ori, onDone });
    this.arena = arena && !arena.guessed ? arena : new Arena();
    this.reused = this.arena.ready;
    this.mesh = new ArenaMesh();
    stage.world.add(this.mesh.root);
    this.abort = new AbortController();
    const on = (target, type, fn) => target.addEventListener(type, fn, { signal: this.abort.signal });
    on(el.hold, 'pointerdown', (e) => {
      e.preventDefault();
      try { el.hold.setPointerCapture(e.pointerId); } catch { /* teclado */ }
      this.holding = true;
      this.reused = false;
      vibrate(15);
    });
    for (const type of ['pointerup', 'pointercancel']) on(el.hold, type, () => this.lift());
    on(el.clear, 'click', () => { this.arena.clear(); this.reused = false; });
    on(el.start, 'click', () => this.finish(this.arena));
    on(el.skip, 'click', () => this.finish(Arena.open()));
    for (const b of el.stances) on(b, 'click', () => this.setStance(b.dataset.stance === 'seated'));
    this.setStance(!!profile.settings.seated, true);
    el.root.hidden = false;
    el.root.parentElement.classList.add('mapping');
  }

  // Sentado, o mesmo ângulo aponta para um ponto mais perto: a marcação antiga encolhe junto.
  setStance(seated, first = false) {
    const before = phoneHeight();
    profile.settings.seated = seated;
    if (!first) { save(); this.arena.scale(phoneHeight() / before); }
    this.stage.setFloor(phoneHeight(), false);
    for (const b of el.stances) b.classList.toggle('on', (b.dataset.stance === 'seated') === seated);
  }

  lift() {
    if (!this.holding) return;
    this.holding = false;
    this.arena.lift();
    this.arena.close();
  }

  update() {
    const p = floorPoint(this.stage.camera.getWorldDirection(dir), phoneHeight());
    const blind = this.ori.source === 'visual' && this.ori.visual.lost > 0.6;
    if (this.holding) {
      if (p && !blind) this.arena.trace(p.az, p.dist); else this.arena.lift();
    }
    this.mesh.aim(p);
    this.mesh.update(this.arena, -phoneHeight());
    const { ready } = this.arena;
    el.start.disabled = !ready;
    el.root.classList.toggle('ready', ready);
    el.hold.classList.toggle('on', !!this.holding);
    setText(el.hint, blind && this.holding ? 'Perdi o movimento da câmera. Gire mais devagar, com mais luz.'
      : !p ? 'Abaixe o celular até a mira tocar o chão.'
        : this.holding ? 'Gire devagar, com a mira onde o chão acaba, na frente dos móveis.'
          : this.reused ? 'Este é o chão da última partida. Se ainda bate com a sala, é só jogar.'
            : ready ? 'Só entra inimigo na área verde. Marque mais um pedaço ou comece.'
              : this.arena.open ? 'Ainda é pouco chão. Segure o botão e gire mais para o lado.'
                : 'Mire onde o chão acaba, segure o botão e gire devagar.');
  }

  finish(arena) {
    this.lift();
    this.dispose();
    this.onDone(arena);
  }

  dispose() {
    this.abort.abort();
    this.mesh.dispose();
    el.root.hidden = true;
    el.root.parentElement.classList.remove('mapping');
  }
}
