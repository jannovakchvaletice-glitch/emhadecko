// Režim Řídit: poloha na trase a pokyny řidiče podle polohy a času.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodNa, polohaNaTrase, pokynRidice, slovne } from '../public/js/kabina.js';

const T = { pts: [[0, 0], [0, -1000], [1000, -1000]], cum: [0, 1000, 2000], delka: 2000 };
const zs = [{ n: 'Start', s: 0 }, { n: 'Náměstí', s: 1000 }, { n: 'Konečná', s: 2000 }];

test('poloha na trase a bod podle vzdálenosti', () => {
  assert.deepEqual(bodNa(T, 1500), [500, -1000]);
  assert.equal(Math.round(polohaNaTrase(T, 3, -400).s), 400);
  assert.equal(Math.round(polohaNaTrase(T, 600, -1004).s), 1600);
});

test('pokyny autobusu: jízda, blíží se zastávka, zastav, dveře, odjezd, konečná', () => {
  const now = 1_000_000, z = (o) => pokynRidice({ vlak: false, zs, delka: 2000, now, stoji: false, ...o });
  assert.equal(z({ s: 300 }).text, 'Jedeme po trase');
  assert.equal(z({ s: 700 }).text, 'Za 300 m zastávka');
  assert.match(z({ s: 900 }).text, /^Zastavujeme: Náměstí/);
  assert.equal(z({ s: 900 }).krok, 1);
  assert.equal(z({ s: 1000, stoji: true, prij: now - 1000, odj: now + 59_000 }).krok, 2);           // právě zastavil → otevřít dveře
  assert.equal(z({ s: 1000, stoji: true, prij: now - 30_000, odj: now + 30_000 }).text, 'Nástup a výstup');
  assert.equal(z({ s: 1000, stoji: true, prij: now - 55_000, odj: now + 5_000 }).text, 'Dveře se zavírají');
  assert.equal(z({ s: 1040 }).text, 'Odjezd');
  assert.equal(z({ s: 1990 }).text, 'Konečná');
});

test('vlak: návěstidlo a výpravčí', () => {
  const now = 0;
  assert.equal(pokynRidice({ vlak: true, s: 300, zs, delka: 2000, now, stoji: false }).text, 'Návěstidlo: volno');
  assert.match(pokynRidice({ vlak: true, s: 1000, zs, delka: 2000, now, stoji: true, prij: -55_000, odj: 5_000 }).detail, /[Vv]ýpravčí/);
});

test('trasa bez „ostnů“ ke sloupkům zastávek', async () => {
  const { bezOstnu } = await import('../public/js/kabina.js');
  // po silnici na východ, u zastávky odskok 8 m na sever a zpět
  const pts = bezOstnu([[0, 0], [100, 0], [100, -8], [100, 0], [200, 0]]);
  assert.ok(!pts.some(([, y]) => y === -8));
  assert.deepEqual(pts[pts.length - 1], [200, 0]);
});

test('hlášení: jen při změně fáze, rychlý vlak dřív, jednotky slovy', () => {
  const zs = [{ n: 'Start', s: 0 }, { n: 'Náměstí', s: 1000 }, { n: 'Konec', s: 2000 }];
  const now = 1_000_000, z = (o) => pokynRidice({ vlak: false, zs, delka: 2000, now, stoji: false, ...o });
  assert.equal(z({ s: 650 }).faze, z({ s: 700 }).faze);          // 350 m i 300 m = stejné hlášení
  assert.notEqual(z({ s: 650 }).text, z({ s: 700 }).text);       // text na displeji se mění
  assert.equal(z({ s: 300 }).rec, '');                             // jízda se nehlásí
  const vl = o => pokynRidice({ vlak: true, zs, delka: 2000, now, stoji: false, ...o });
  assert.equal(vl({ s: 100, rychl: 30 }).faze, 'blizi:1000');      // 900 m při 108 km/h už je ohlášení
  assert.equal(vl({ s: 100, rychl: 5 }).faze, 'jizda');
  assert.equal(slovne('Za 300 m zastávka'), 'Za 300 metrů zastávka');
  assert.equal(slovne('za 1,5 km'), 'za 1,5 kilometru');
  assert.ok(!/zapni|Otevři|Zavři/.test(JSON.stringify([z({ s: 700 }), z({ s: 1040 })])));
});

test('vyhlazení trasy: zlom v zatáčce se rozloží do oblouku', async () => {
  const { vyhladit } = await import('../public/js/kabina.js');
  const pts = [[0, 0], [100, 0], [100, 100]];             // ostrý zlom 90°
  const h = vyhladit(pts);
  let maxUhel = 0;
  for (let i = 2; i < h.length; i++) {
    const a = [h[i - 1][0] - h[i - 2][0], h[i - 1][1] - h[i - 2][1]], b = [h[i][0] - h[i - 1][0], h[i][1] - h[i - 1][1]];
    const c = (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) || 1);
    maxUhel = Math.max(maxUhel, Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI);
  }
  assert.ok(maxUhel < 25, 'největší zlom ' + maxUhel.toFixed(1) + '°');
  assert.deepEqual(h[0], [0, 0]); assert.deepEqual(h[h.length - 1], [100, 100]);
});
