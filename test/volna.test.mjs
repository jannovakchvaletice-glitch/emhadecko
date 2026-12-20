// Volná jízda: graf silnic, pohyb vozidla, volba odbočky, cestující
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postavGraf, moznosti, rovne, vytvorVozidlo, umisti, vytvorCestujici, naHrane } from '../public/js/volna.js';

// křižovatka „T“: silnice západ–východ přes (0,0) a odbočka na jih (y roste na jih) z bodu (100,0);
// odbočka končí 3 m od silnice (ztracený společný bod) – má se přichytit
const cary = [[[-200, 0], [100, 0], [300, 0]], [[100, 3], [100, 200]]];
test('graf: uzly v křižovatce, přichycení volného konce, tři hrany', () => {
  const G = postavGraf(cary);
  assert.equal(G.hrany.length, 3);
  const u = [...G.uzly.values()].find(n => n.hrany.length === 3);
  assert.ok(u && Math.abs(u.p[0] - 100) < 0.01 && Math.abs(u.p[1]) < 0.01);
});
test('vozidlo: rovně je výchozí, šipkou lze odbočit; slepá cesta zastaví', () => {
  const G = postavGraf(cary);
  const m0 = umisti(G, -150, 0, 0);                              // jede na východ
  const V = vytvorVozidlo(G, m0.h, m0.dir, m0.d, 'bus');
  const mo = moznosti(V.h, V.dir);
  assert.equal(mo.length, 2);
  assert.ok(mo[0].uhel < mo[1].uhel);                            // zleva doprava: rovně (0), vpravo na jih (+90°)
  assert.equal(rovne(mo).uhel, mo[0].uhel);
  // bez volby jede rovně
  V.v = 13; V.plyn = true; for (let i = 0; i < 250; i++) V.krok(0.1);
  assert.ok(V.poloha().x > 100 && Math.abs(V.poloha().y) < 1);
  // s volbou vpravo odbočí na jih
  const W = vytvorVozidlo(G, m0.h, m0.dir, m0.d, 'bus'); W.volba = moznosti(W.h, W.dir)[1]; W.v = 13; W.plyn = true;
  for (let i = 0; i < 200; i++) W.krok(0.1);
  assert.ok(W.poloha().y > 10 && Math.abs(W.poloha().x - 100) < 0.5, 'má jet na jih');
  for (let i = 0; i < 300; i++) W.krok(0.1);
  assert.ok(W.konecCesty && W.v === 0);                          // na konci odbočky stojí
  W.otocit(); assert.equal(W.konecCesty, false);
  const vp = W.vpred(500); assert.ok(vp.body.length > 1 && vp.moznosti && vp.moznosti.length === 2);   // zpět ke křižovatce: vlevo / vpravo
});
test('plyn, brzda, nejvyšší rychlost', () => {
  const G = postavGraf([[[0, 0], [5000, 0]]]); const V = vytvorVozidlo(G, G.hrany[0], 1, 0, 'bus');
  V.plyn = true; for (let i = 0; i < 600; i++) V.krok(0.1); assert.ok(Math.abs(V.v - 50 / 3.6) < 0.01);
  V.plyn = false; V.brzda = true; for (let i = 0; i < 100; i++) V.krok(0.1); assert.equal(V.v, 0);
  assert.ok(naHrane(G.hrany[0], -1, 0).x === 5000);
});
test('cestující: čekají s cílem jinde, vystoupí v cíli a přibude hvězdička', () => {
  const Z = [{ id: 'A', n: 'A', x: 0, y: 0 }, { id: 'B', n: 'B', x: 2000, y: 0 }, { id: 'C', n: 'C', x: 100, y: 0 }];
  let r = 0; const C = vytvorCestujici(Z, () => (r = (r + 0.37) % 1));
  C.dopln(0, 0, 0);
  const a = C.cekaji.get('A').lidi; assert.ok(a.length > 0 && a.every(p => p.cil === 'B'));   // C je moc blízko (< 800 m)
  const n = a.length, { dovnitr, ven: nikdo } = C.dvere(Z[0], 1); assert.equal(dovnitr.length, n); assert.equal(nikdo.length, 0); assert.equal(C.cekaji.get('A').lidi.length, 0);
  const { ven } = C.dvere(Z[1], 2); assert.equal(ven.length, n); assert.equal(C.dovezeno, n);
});
