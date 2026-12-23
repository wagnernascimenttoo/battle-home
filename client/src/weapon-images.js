// Fotos das armas para as listas, geradas dos próprios modelos 3D por scripts/weapon-images.mjs.
const FILES = import.meta.glob('./assets/armas/*.webp', { eager: true, query: '?url', import: 'default' });

const file = (name) => FILES[`./assets/armas/${name}.webp`];
export const weaponImage = (id, skin) => file(`${id}-${skin}`) ?? file(`${id}-padrao`);
