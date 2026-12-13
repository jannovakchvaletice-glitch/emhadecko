import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kategorie, nastavNeelektro, naNeelektro, jePID } from '../public/js/vlaky.js';

test('druh vlaku z čísla a dopravce', () => {
  assert.equal(kategorie({ nazev: 'S27 (Os 15915)', linka: 'S27' }), 'osobni');
  assert.equal(kategorie({ nazev: 'S2', linka: 'S2', cislo: 'Os 5826' }), 'osobni');
  assert.equal(kategorie({ nazev: 'V41 (Sp 1812)' }), 'spesny');
  assert.equal(kategorie({ nazev: 'R18', linka: 'R18', cislo: 'R 889' }), 'rychlik');
  assert.equal(kategorie({ nazev: 'Ex2', cislo: 'Ex 127 Bečva' }), 'expres');
  assert.equal(kategorie({ nazev: 'rj 251' }), 'expres');
  assert.equal(kategorie({ nazev: 'RJX 254' }), 'expres');
  assert.equal(kategorie({ nazev: 'RJ 1015' }), 'regiojet');
  assert.equal(kategorie({ nazev: 'LE 1255' }), 'leo');
  assert.equal(kategorie({ nazev: 'R14 (R 1067)', dopravce: 'ARRIVA vlaky s.r.o.' }), 'arriva');
});

test('neelektrizovaná trať a PID', () => {
  nastavNeelektro([[[0, 0], [1000, 0]]]);
  assert.ok(naNeelektro(500, 20));
  assert.ok(!naNeelektro(500, 200));
  assert.ok(jePID({ id: '20261213_11:00_cz-PID_405_351_261213' }));
  assert.ok(!jePID({ id: '20261213_10:35_cz-JDF-merged_jdf:trip:169221:' }));
});

test('počasí a noc', async () => {
  const { druhPocasi, jeNoc } = await import('../public/js/pocasi.js');
  assert.equal(druhPocasi(73), 'snih');
  assert.equal(druhPocasi(61), 'dest');
  assert.equal(druhPocasi(0), 'jasno');
  const { upresni } = await import('../public/js/pocasi.js');
  assert.equal(upresni('dest', { temperature_2m: 2, precipitation: 0.2 }), 'snih');
  assert.equal(upresni('dest', { temperature_2m: 6, precipitation: 0.2 }), 'dest');
  assert.equal(upresni('zatazeno', { temperature_2m: 4, snowfall: 0.1 }), 'snih');
  assert.ok(jeNoc(new Date('2026-12-13T22:00:00Z')));
  assert.ok(!jeNoc(new Date('2026-12-13T11:00:00Z')));
  assert.ok(jeNoc(new Date('2026-12-13T16:00:00Z')));   // v prosinci po 17. hodině tma
});

test('číslo verze aplikace odpovídá přehledu změn', async () => {
  const { VERZE_APP } = await import('../public/js/verze.js');
  const { readFileSync } = await import('node:fs');
  const z = JSON.parse(readFileSync(new URL('../public/vyvoj/zmeny.json', import.meta.url)));
  assert.equal(z.verze[0].verze, VERZE_APP);
});
