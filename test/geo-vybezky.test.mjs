import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bezVybezku } from '../public/js/geo.js';

test('výběžek trasy (zajede a vrátí se) se odstraní, běžná trasa zůstane', () => {
  // jede na východ, v x = 500 odbočí 350 m na jih do slepé koleje a po ní se vrátí, pak pokračuje na východ
  const s = [[0, 0], [250, 0], [500, 0], [500, 175], [500, 350], [500, 180], [502, 5], [750, 0], [1000, 0]];
  const r = bezVybezku(s);
  assert.ok(r.every(([, y]) => y < 10));
  assert.deepEqual(r[0], [0, 0]); assert.deepEqual(r.at(-1), [1000, 0]);
  const zatacka = [[0, 0], [100, 0], [170, 70], [170, 170], [100, 240]];   // ostrá, ale skutečná zatáčka
  assert.deepEqual(bezVybezku(zatacka), zatacka);
});
