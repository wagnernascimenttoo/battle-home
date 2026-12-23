// Perfil local: moedas, armas desbloqueadas, configurações de segurança.
// Protótipo: fica no aparelho. Em produção, moedas precisam ficar no servidor.
import { WEAPONS } from '@shared/rules.js';

const KEY = 'bh.profile.v1';
const DEFAULTS = {
  name: '',
  coins: 0,
  unlocked: ['pistol', 'deagle'],
  equipped: 'deagle',
  safetyAccepted: false,
  settings: { reduceFlashes: false, haptics: true, sound: true, showSkeleton: false, fov: 62 },
  stats: { soloBestWave: 0, zombieBestWave: 0, matches: 0, tags: 0 },
};

export const profile = load();

function load() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}');
    // perfis de antes da Desert Eagle: recebem a arma já equipada, uma única vez
    if (p.unlocked && !p.unlocked.includes('deagle')) { p.unlocked.push('deagle'); p.equipped = 'deagle'; }
    return { ...DEFAULTS, ...p, settings: { ...DEFAULTS.settings, ...p.settings }, stats: { ...DEFAULTS.stats, ...p.stats } };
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
