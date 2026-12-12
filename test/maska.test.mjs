// Maska území: vozidla mimo okresy (bez mapového podkladu) se na mapě nekreslí.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskaUzemi } from '../public/js/svet.js';

test('maska území z uzavřených prstenců hranic', () => {
  // dva sousední čtverce 10 × 10 km (jako dva okresy)
  const a = [[0, 0], [10000, 0], [10000, 10000], [0, 10000], [0, 0]];
  const b = [[10000, 0], [20000, 0], [20000, 10000], [10000, 10000], [10000, 0]];
  const m = maskaUzemi([a, b], { x0: 0, y0: 0, x1: 20000, y1: 10000 });
  const na = (x, y) => { const i = Math.floor((x - m.x0) / m.cell), j = Math.floor((y - m.y0) / m.cell); return i >= 0 && j >= 0 && i < m.w && j < m.h && m.d[j * m.w + i] === 1; };
  assert.ok(na(5000, 5000));
  assert.ok(na(15000, 5000));
  assert.ok(na(10000, 5000));        // společná hranice
  assert.ok(na(20100, 5000));        // rezerva jedné buňky za hranicí
  assert.ok(!na(21000, 5000));       // 1 km za hranicí už ne
  assert.ok(!na(5000, -1500));
  assert.equal(maskaUzemi([], { x0: 0, y0: 0, x1: 1, y1: 1 }), null);
});
