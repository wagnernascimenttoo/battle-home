// Tela do Arsenal: aba de armas e aba de skins.
import { WEAPONS } from '@shared/rules.js';
import { SKINS, SKINNABLE, skinById } from './skins.js';
import { weaponImage } from './weapon-images.js';
import { profile, buy, equip, buySkin, equipSkin, equippedSkin, ownsSkin } from './profile.js';

const $ = (id) => document.getElementById(id);
let tab = 'weapons';
let weapon = SKINNABLE[0];
let skin = null; // skin em exibição (pode ainda não ser do jogador)
let preview = null;

async function showPreview() {
  const status = $('skin-status');
  try {
    if (!preview) {
      status.textContent = 'Carregando…';
      const { WeaponPreview } = await import('./gl/preview.js');
      if (tab !== 'skins' || !isOpen()) return;
      if (!preview) {
        // um contexto WebGL descartado não volta: cada visita usa um canvas novo
        const canvas = document.createElement('canvas');
        $('skin-stage').replaceChildren(canvas);
        preview = new WeaponPreview(canvas);
      }
    }
    await preview.show(weapon, skin);
    status.textContent = '';
  } catch {
    status.textContent = 'Não consegui abrir a vitrine 3D neste aparelho.';
  }
}

const isOpen = () => document.querySelector('[data-screen="armory"]').classList.contains('active');

function closePreview() {
  preview?.dispose();
  preview = null;
}

function renderWeapons() {
  $('armory-list').innerHTML = Object.values(WEAPONS).map((w) => {
    const owned = profile.unlocked.includes(w.id);
    const action = profile.equipped === w.id ? '<span class="tag">Em uso</span>'
      : owned ? `<button class="btn tiny" data-equip="${w.id}">Equipar</button>`
        : `<button class="btn tiny" data-buy="${w.id}" ${profile.coins < w.price ? 'disabled' : ''}>◆ ${w.price}</button>`;
    return `<li class="${profile.equipped === w.id ? 'on' : ''}" ${owned ? `data-equip="${w.id}"` : ''}><img src="${weaponImage(w.id, equippedSkin(w.id))}" alt="" width="240" height="120" decoding="async"><div><b>${w.name}</b> <small>${w.category}</small>
      <div class="stats">Dano ${w.damage} · ${Math.round(60000 / w.fireIntervalMs)} tiros/min · pente ${w.magazine}</div></div>${action}</li>`;
  }).join('');
}

function renderSkins() {
  skin ??= equippedSkin(weapon);
  document.querySelectorAll('[data-skin-weapon]').forEach((b) => b.classList.toggle('on', b.dataset.skinWeapon === weapon));
  $('skin-grid').innerHTML = SKINS.map((s) => {
    const label = equippedSkin(weapon) === s.id ? 'Equipada' : ownsSkin(weapon, s.id) ? 'Sua' : `◆ ${s.price}`;
    return `<button class="skin ${s.id === skin ? 'on' : ''}" data-skin="${s.id}" aria-pressed="${s.id === skin}">
      <i style="background:${s.swatch}"></i><b>${s.name}</b><small>${label}</small></button>`;
  }).join('');
  const s = skinById(skin), owned = ownsSkin(weapon, skin), on = equippedSkin(weapon) === skin && profile.equipped === weapon;
  $('skin-name').textContent = s.name;
  $('skin-rarity').textContent = `${s.rarity} · ${WEAPONS[weapon].name}`;
  const act = $('skin-action');
  act.disabled = on || (!owned && profile.coins < s.price);
  act.textContent = on ? 'Equipada' : owned ? 'Equipar' : profile.coins < s.price ? `Faltam ◆ ${s.price - profile.coins}` : `Comprar por ◆ ${s.price}`;
}

export function renderArmory() {
  $('armory-coins').textContent = profile.coins;
  document.querySelectorAll('[data-armory-tab]').forEach((b) => {
    b.classList.toggle('on', b.dataset.armoryTab === tab);
    b.setAttribute('aria-selected', b.dataset.armoryTab === tab);
  });
  $('armory-list').hidden = tab !== 'weapons';
  $('armory-skins').hidden = tab !== 'skins';
  if (tab === 'weapons') { closePreview(); renderWeapons(); } else { renderSkins(); showPreview(); }
}

export function leaveArmory() { closePreview(); skin = null; }

document.querySelectorAll('[data-armory-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.armoryTab; renderArmory(); }));
document.querySelectorAll('[data-skin-weapon]').forEach((b) => b.addEventListener('click', () => { weapon = b.dataset.skinWeapon; skin = null; renderArmory(); }));
$('armory-list').addEventListener('click', (e) => {
  // o cartão inteiro equipa, não só o botão
  const { buy: b, equip: q } = e.target.closest('[data-buy], [data-equip]')?.dataset ?? {};
  if (b) buy(b);
  if (q) equip(q);
  if (b || q) renderArmory();
});
$('skin-grid').addEventListener('click', (e) => {
  const id = e.target.closest('[data-skin]')?.dataset.skin;
  if (id) { skin = id; renderArmory(); }
});
$('skin-action').addEventListener('click', () => {
  // quem equipa a skin quer jogar com a arma: equipa as duas
  if (ownsSkin(weapon, skin) || buySkin(weapon, skin)) { equipSkin(weapon, skin); equip(weapon); }
  renderArmory();
});
