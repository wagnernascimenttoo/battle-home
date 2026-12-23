// Perfil local: moedas, armas desbloqueadas, configurações de segurança.
// Protótipo: fica no aparelho. Em produção, moedas precisam ficar no servidor.
import { WEAPONS } from '@shared/rules.js';
import { SKINS, SKINNABLE, DEFAULT_SKIN } from './skins.js';

const KEY = 'bh.profile.v1';
const DEFAULTS = {
  name: '',
  coins: 0,
  skinBonus: false,
  unlocked: ['pistol', 'deagle', 'm4'],
  skins: {}, // { [arma]: { owned: [ids], equipped: id } }
  equipped: 'deagle',
  safetyAccepted: false,
  settings: { reduceFlashes: false, haptics: true, sound: true, showSkeleton: false, seated: false, fov: 62, fireDrag: 100 },
  stats: { soloBestWave: 0, zombieBestWave: 0, matches: 0, tags: 0 },
};

// Bônus único de lançamento da loja de skins, para dar o que experimentar.
export const SKIN_BONUS = 1500;

export const profile = load();
for (const id of SKINNABLE) profile.skins[id] ??= { owned: [DEFAULT_SKIN], equipped: DEFAULT_SKIN };
if (!profile.skinBonus) { profile.skinBonus = true; profile.coins += SKIN_BONUS; }

function load() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}');
    // perfis de antes da Desert Eagle: recebem a arma já equipada, uma única vez
    if (p.unlocked && !p.unlocked.includes('deagle')) { p.unlocked.push('deagle'); p.equipped = 'deagle'; }
    if (p.unlocked && !p.unlocked.includes('m4')) p.unlocked.push('m4');
    return { ...structuredClone(DEFAULTS), ...p, settings: { ...DEFAULTS.settings, ...p.settings }, stats: { ...DEFAULTS.stats, ...p.stats } };
  } catch { return structuredClone(DEFAULTS); }
}

export function save() { localStorage.setItem(KEY, JSON.stringify(profile)); }

export function addCoins(n) { profile.coins += Math.max(0, Math.round(n)); save(); }

export function buy(weaponId) {
  const w = WEAPONS[weaponId];
  if (!w || profile.unlocked.includes(weaponId)) return false;
  if (profile.coins < w.price) return false;
  profile.coins -= w.price;
  profile.unlocked.push(weaponId);
  save();
  return true;
}

export function equip(weaponId) {
  if (!profile.unlocked.includes(weaponId)) return false;
  profile.equipped = weaponId;
  save();
  return true;
}

export const equippedSkin = (weaponId) => profile.skins[weaponId]?.equipped ?? DEFAULT_SKIN;
export const ownsSkin = (weaponId, skinId) => !!profile.skins[weaponId]?.owned.includes(skinId);

export function buySkin(weaponId, skinId) {
  const skin = SKINS.find((s) => s.id === skinId);
  if (!skin || !profile.skins[weaponId] || ownsSkin(weaponId, skinId) || profile.coins < skin.price) return false;
  profile.coins -= skin.price;
  profile.skins[weaponId].owned.push(skinId);
  save();
  return true;
}

export function equipSkin(weaponId, skinId) {
  if (!ownsSkin(weaponId, skinId)) return false;
  profile.skins[weaponId].equipped = skinId;
  save();
  return true;
}
