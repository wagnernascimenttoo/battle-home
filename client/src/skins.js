// Catálogo de skins (artes originais, pintadas em gl/skins.js). Servem nas duas armas.
export const SKINNABLE = ['deagle', 'm4'];
export const DEFAULT_SKIN = 'padrao';

export const SKINS = [
  { id: 'padrao', name: 'Padrão', price: 0, rarity: 'Original', swatch: 'linear-gradient(135deg,#6b7078,#1d1f23)' },
  { id: 'selva', name: 'Mata Fechada', price: 250, rarity: 'Comum', swatch: 'conic-gradient(#2f4a24,#7d8b3a,#3a3322,#4f6b2f,#2f4a24)' },
  { id: 'acido', name: 'Ácido', price: 400, rarity: 'Incomum', swatch: 'linear-gradient(135deg,#d6f02a,#6f8f12)' },
  { id: 'prisma', name: 'Prisma', price: 600, rarity: 'Rara', swatch: 'linear-gradient(120deg,#ff6b1a 0 35%,#4b1fa8 35% 65%,#1fc7b6 65%)' },
  { id: 'xadrez', name: 'Pista Neon', price: 700, rarity: 'Rara', swatch: 'linear-gradient(120deg,#8a2be2 0 40%,#ff4f9a 40% 60%,#f3f3f3 60% 80%,#27c4ea 80%)' },
  { id: 'respingo', name: 'Respingo', price: 900, rarity: 'Épica', swatch: 'radial-gradient(circle at 30% 30%,#27e0ea 0 14%,transparent 15%),radial-gradient(circle at 70% 60%,#ff4fb0 0 18%,transparent 19%),#8b35e0' },
  { id: 'petalas', name: 'Pétalas', price: 1000, rarity: 'Épica', swatch: 'linear-gradient(120deg,#f4f1f2 0 45%,#ff5f9e 45% 62%,#3a4fd0 62%)' },
  { id: 'ouro', name: 'Ouro Maciço', price: 1500, rarity: 'Lendária', swatch: 'linear-gradient(135deg,#fff0a8,#e0a21a 45%,#8f5a08)' },
];

export const skinById = (id) => SKINS.find((s) => s.id === id) ?? SKINS[0];
