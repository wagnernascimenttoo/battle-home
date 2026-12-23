import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../shared/rules.js';
import { SKINS, SKINNABLE, DEFAULT_SKIN, skinById } from '../client/src/skins.js';

test('catálogo de skins é coerente', () => {
  assert.equal(new Set(SKINS.map((s) => s.id)).size, SKINS.length);
  assert.equal(skinById(DEFAULT_SKIN).price, 0);
  assert.equal(skinById('não existe').id, DEFAULT_SKIN);
  for (const s of SKINS) if (s.id !== DEFAULT_SKIN) assert.ok(s.price > 0);
  for (const id of SKINNABLE) assert.ok(WEAPONS[id]?.viewModel);
});
