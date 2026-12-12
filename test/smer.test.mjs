// Vozidlo stojící v zastávce má mířit po silnici, ne kolmo ke sloupku zastávky.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../public/js/geo.js';
import { smerNa } from '../public/js/provoz.js';

test('natočení na konci úseku ignoruje kousek ke sloupku', () => {
  // 200 m na východ, pak 8 m kolmo (k zastávce vedle silnice)
  const r = route([[0, 0], [200, 0], [200, -8]]);
  const uh = smerNa(r, r.total);
  assert.ok(Math.abs(uh) < 0.15, `úhel ${uh}`);                 // ≈ 0 = východ
  assert.ok(Math.abs(smerNa(r, 100)) < 0.01);
  assert.equal(smerNa(route([[0, 0], [10, 0]]), 5), null);        // krátký úsek – ponechat původní
});
