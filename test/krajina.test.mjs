// Krajina podél trasy pro pohled z kabiny: plochy, křížení, přejezdy, mosty a tunely.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vPolygonu, prusecik, spojRozsahy, rozeberDlazdici, vytvorKrajinu } from '../public/js/krajina.js';
import { Proj } from '../public/js/geo.js';
import { bodNa } from '../public/js/kabina.js';
import { encode } from '../scripts/lib/mapdata.mjs';

test('geometrie: bod v ploše, průsečík, spojení rozsahů', () => {
  const ctverec = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(vPolygonu(5, 5, ctverec), true);
  assert.equal(vPolygonu(15, 5, ctverec), false);
  assert.equal(prusecik([0, 0], [10, 0], [5, -5], [5, 5]), 0.5);
  assert.equal(prusecik([0, 0], [10, 0], [5, 1], [5, 5]), null);
  assert.deepEqual(spojRozsahy([[200, 260], [100, 200], [400, 450]]), [[100, 260], [400, 450]]);
});

// malý svět: jedna dlaždice, trať vede od západu na východ, les vlevo (sever), pole vpravo, silnice napříč s přejezdem
const P = new Proj(50, 15);
const ll = (x, y) => P.ll(x, y);
function svet() {
  const meta = { bbox: [49.98, 14.97, 50.02, 15.03], tile: { dlat: 0.04, dlon: 0.06 }, tiles: ['0_0'] };
  return { meta, base: '/', tileSet: new Set(meta.tiles), proj: P };
}
const plocha = pts => encode(pts.map(([x, y]) => ll(x, y)));
const dlazdice = {
  F: [plocha([[-900, -20], [900, -20], [900, -400], [-900, -400]])],   // y < 0 = sever = vlevo při jízdě na východ
  Z: [plocha([[-900, 20], [900, 20], [900, 400], [-900, 400]])],
  T: [plocha([[300, -500], [300, 500]])],                                 // silnice napříč v x = 300 (přejezd)
  R: [plocha([[600, -500], [600, 500]])],                                 // silnice v x = 600 (pod mostem trati)
  w: [plocha([[800, -500], [800, 500]])],                                 // potok v x = 800
  b: [plocha([[100, 40], [112, 40], [112, 50], [100, 50]])],             // dům vpravo
};
const doplnky = { v: 1, p: [[...ll(300, 2), 'Z']], mz: [plocha([[580, 0], [620, 0]])], ms: [], tz: [plocha([[-700, 0], [-600, 0]])], ts: [] };
const T = (() => { const pts = []; for (let x = -900; x <= 900; x += 10) pts.push([x, 0]); const cum = pts.map((_, i) => i * 10); return { pts, cum, delka: cum.at(-1) }; })();

test('trasa: plochy po stranách, přejezd se závorami, most, potok, tunel, budova', async () => {
  const K = vytvorKrajinu(svet(), async u => u.includes('krajina.json') ? doplnky : { l: dlazdice });
  const R = K.trasa(T, true, bodNa);
  for (let i = 0; i < 5; i++) { R.useky(0, 1800); await new Promise(r => setTimeout(r, 5)); }
  assert.equal(R.trida(500, -50), 'F');                 // vlevo les
  assert.equal(R.trida(500, 50), 'Z');                  // vpravo pole
  const U = R.useky(0, 1800).filter(Boolean);
  assert.equal(U.length, 10);
  const kr = U.flatMap(u => u.krizeni).map(k => [Math.round(k.w), k.c, k.typ]);
  assert.deepEqual(kr, [[1200, 'T', 'prejezdZ'], [1500, 'R', 'pod'], [1700, 'w', 'voda']]);
  assert.deepEqual(spojRozsahy(U.flatMap(u => u.tunel)), [[200, 300]]);
  assert.ok(U.flatMap(u => u.most).some(([a, b]) => a <= 1500 && b >= 1500));
  assert.equal(U.flatMap(u => u.budovy).length, 1);
  assert.ok(U.flatMap(u => u.stromy).length > 50);       // les vlevo je hustý
});

test('bez krajina.json se přejezdy nevymýšlejí, potok zůstává', async () => {
  const K = vytvorKrajinu(svet(), async u => { if (u.includes('krajina.json')) throw new Error('404'); return { l: dlazdice }; });
  const R = K.trasa(T, true, bodNa);
  for (let i = 0; i < 5; i++) { R.useky(0, 1800); await new Promise(r => setTimeout(r, 5)); }
  const kr = R.useky(0, 1800).filter(Boolean).flatMap(u => u.krizeni).map(k => [k.c, k.typ]);
  assert.deepEqual(kr, [['T', null], ['R', null], ['w', 'voda']]);
});

test('mimo území s mapou je krajina neznámá (kabina kreslí obecnou)', async () => {
  const s = svet(); s.tileSet = new Set();
  const R = vytvorKrajinu(s, async () => ({ l: {} })).trasa(T, true, bodNa);
  for (let i = 0; i < 3; i++) { R.useky(0, 400); await new Promise(r => setTimeout(r, 5)); }
  assert.equal(R.trida(100, 30), null);
  assert.equal(R.zname(100), false);
});

test('rozbor dlaždice: plochy, čáry, budovy', () => {
  const d = rozeberDlazdici(dlazdice, P);
  assert.equal(d.plochy.F.length, 1); assert.equal(d.budovy.length, 1);
  assert.ok(Math.abs(d.budovy[0].plocha - 120) < 5);
  assert.ok(d.cary.some(c => c.c === 'w'));
});
