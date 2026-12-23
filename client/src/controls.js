// HUD fixo do jogo: vida, munição e os botões de atirar e recarregar.
import { aim } from './aim.js';
import { quality, setText } from './quality.js';
import { profile } from './profile.js';

const $ = (id) => document.getElementById(id);
const el = { hp: $('hud-hp'), bar: $('hud-hpbar'), ammo: $('hud-ammo'), mag: $('hud-mag'), fire: $('btn-fire'), aim: $('btn-aim'), reload: $('btn-reload'), perf: $('hud-perf'), left: $('fire-left'), nade: $('btn-nade'), nades: $('hud-nades') };
const ARC = 2 * Math.PI * 46; // perímetro do anel do botão de atirar (viewBox 100)

const shown = {};
const changed = (k, v) => shown[k] !== v && ((shown[k] = v), true);

export function setHp(hp) {
  const v = Math.max(0, Math.min(100, Math.round(hp)));
  if (!changed('hp', v)) return;
  el.hp.style.transform = `scaleX(${v / 100})`;
  el.bar.classList.toggle('low', v <= 30);
}

// reloadMs > 0 enquanto recarrega: o anel do botão leva exatamente esse tempo para fechar.
export function setAmmo(ammo, magazine, reloadMs) {
  if (changed('aim', aim.on)) { el.aim.classList.toggle('on', aim.on); el.aim.setAttribute('aria-pressed', aim.on); }
  if (changed('ammo', ammo) | changed('mag', magazine)) {
    setText(el.ammo, String(ammo));
    setText(el.mag, `/${magazine}`);
    el.left.style.strokeDasharray = `${(ARC * ammo) / magazine} ${ARC}`;
    const low = ammo <= Math.max(1, Math.floor(magazine * 0.25));
    for (const b of [el.fire, el.reload]) b.classList.toggle('low', low);
    el.fire.classList.toggle('empty', ammo <= 0);
  }
  if (changed('reload', reloadMs)) {
    el.reload.style.setProperty('--reload', `${reloadMs}ms`);
    for (const b of [el.fire, el.reload]) b.classList.toggle('busy', reloadMs > 0);
  }
}

export function setNades(left, held) {
  if (changed('nades', left)) {
    setText(el.nades, String(left));
    el.nade.classList.toggle('empty', left <= 0);
  }
  if (changed('nadeHeld', held)) el.nade.parentElement.classList.toggle('nade-held', held);
}

let perfAt = 0;
export function setPerf(detail) {
  const t = performance.now();
  if (t < perfAt) return;
  perfAt = t + 500;
  const on = !!profile.settings.showPerf;
  if (changed('perf', on)) el.perf.hidden = !on;
  if (on) setText(el.perf, `${quality.fps} fps · qualidade ${5 - quality.level}/5 · ${detail()}`);
}

// O botão acompanha o dedo que mira, só no desenho: a área de toque não sai do lugar.
const FOLLOW = 20;
export function followFinger(dx, dy) {
  const d = Math.hypot(dx, dy), k = d > FOLLOW ? FOLLOW / d : 1;
  el.fire.classList.toggle('steering', d > 0);
  el.fire.firstElementChild.style.transform = d ? `translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px)` : '';
}

// Resposta imediata ao toque, sem esperar o jogo: anima só transform e opacity.
export function kick() {
  el.fire.classList.remove('kick');
  void el.fire.offsetWidth;
  el.fire.classList.add('kick');
}
