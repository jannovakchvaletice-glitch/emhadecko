// Katalog úkolů: všechna místa musí existovat ve stažených datech okresu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { UKOLY, UROVNE, najdiMisto, ukolyZMist } from '../public/js/ukoly.js';
import { dalsiCas } from '../public/js/cesta.js';

const DATA = new URL('../public/data/okres/', import.meta.url);
test('místa všech úkolů existují v datech okresu', { skip: !existsSync(new URL('poi.json', DATA)) }, () => {
  const p = JSON.parse(readFileSync(new URL('poi.json', DATA))), z = JSON.parse(readFileSync(new URL('zastavky.json', DATA)));
  const svet = { poi: p.poi.map(([t, n, la, lo]) => ({ t, n, x: lo, y: la })), stops: z.st.map(([n, la, lo]) => ({ n, x: lo, y: la })) };
  for (const u of UKOLY) {
    assert.ok(najdiMisto(svet, u.a), `${u.id}: chybí ${u.a[1]}`);
    assert.ok(najdiMisto(svet, u.b), `${u.id}: chybí ${u.b[1]}`);
  }
});

test('každá úroveň má úkoly a úkoly mají jedinečná id', () => {
  for (const L of UROVNE) assert.ok(UKOLY.some(u => u.uroven === L.id));
  assert.equal(new Set(UKOLY.map(u => u.id)).size, UKOLY.length);
});

test('úkoly z vlastních míst', () => {
  const m = [{ id: 'a', nazev: 'Domov' }, { id: 'b', nazev: 'Babička' }, { id: 'c', nazev: 'Škola' }];
  assert.equal(ukolyZMist(m).length, 6);
});

test('herní čas: další výskyt, pracovní den', () => {
  const sobota = new Date(2026, 11, 5, 12, 0).getTime(); // sobota 5. 12. 2026
  const t = new Date(dalsiCas('07:50', true, sobota));
  assert.equal(t.getDay(), 1); assert.equal(t.getHours(), 7); assert.equal(t.getMinutes(), 50);
  const r = new Date(dalsiCas('15:00', false, sobota));
  assert.equal(r.getDate(), 5); assert.equal(r.getHours(), 15);
});
