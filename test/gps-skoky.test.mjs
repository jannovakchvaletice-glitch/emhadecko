// Přechody poloh GPS bez viditelných skoků: dojezd, zmizení a objevení, stálé párování, stojící vozidla
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Provoz } from '../public/js/provoz.js';
import { route } from '../public/js/geo.js';

const svet = { proj: { x: lon => lon * 1000, y: lat => -lat * 1000 } }, puvF = globalThis.fetch, puvD = Date.now;
afterEach(() => { globalThis.fetch = puvF; Date.now = puvD; });
const spoj = (t0, id = 'x_cz-PID_1_2_3', linka = '405') => ({ id, linka, druh: 'bus', useky: [{ odj: t0 - 100_000, prij: t0 + 400_000, r: route([[0, 0], [5000, 0]]), z: 'A', do: 'B', zp: 0 }] });   // 10 m/s, v čase t0 na x = 1000
const gps = (t, x, o = {}) => ({ t, l: '405', typ: 'bus', x, y: 0, b: null, d: 0, s: 'on_track', ...o });
const jedna = (P, t) => P.polohy(t)[0];
// největší viditelný posun mezi snímky (poloha, která je téměř průhledná, se nepočítá)
function sleduj(P, p, od, doT, krok = 50) {
  let max = 0, min = 1; for (let t = od; t <= doT; t += krok) { const q = jedna(P, t); min = Math.min(min, q.alfa ?? 1); if ((p.alfa ?? 1) > 0.15 && (q.alfa ?? 1) > 0.15) max = Math.max(max, Math.abs(q.x - p.x)); p = q; }
  return { max, min, konec: p };
}

for (const [nazev, x] of [['vpředu', 3000], ['vzadu', 200]]) test(`první GPS poloha daleko ${nazev}: vozidlo zmizí a objeví se, neskočí`, () => {
  const P = new Provoz(svet), t0 = 1_000_000; P.list = [spoj(t0)]; const p0 = jedna(P, t0 - 50);
  P.gps = new Map([['1_2_3', gps('1_2_3', x, { tPrij: t0 })]]); P.parujGps();
  const r = sleduj(P, p0, t0, t0 + 2000);
  assert.ok(r.max < 40, `viditelný posun ${r.max} m`); assert.ok(r.min < 0.2);
  assert.ok(Math.abs(r.konec.x - x) < 60 && (r.konec.alfa ?? 1) === 1);
});

test('první GPS poloha blízko: vozidlo jen plynule dojede', () => {
  const P = new Provoz(svet), t0 = 1_000_000; P.list = [spoj(t0)]; const p0 = jedna(P, t0 - 50);
  P.gps = new Map([['1_2_3', gps('1_2_3', 1200, { tPrij: t0 })]]); P.parujGps();
  const r = sleduj(P, p0, t0, t0 + 3000);
  assert.ok(r.max < 5, `posun ${r.max} m`); assert.equal(r.min, 1);
});

test('GPS mimo trasu spoje (objížďka) se posouvá plynule', () => {
  const P = new Provoz(svet), t0 = 1_000_000; P.list = [spoj(t0)];
  P.gps = new Map([['1_2_3', gps('1_2_3', 1000, { y: 500, tPrij: t0 })]]); P.parujGps(); const p0 = jedna(P, t0);
  P.gps.set('1_2_3', gps('1_2_3', 1300, { y: 500, tPrij: t0 + 15_000 }));
  const r = sleduj(P, p0, t0 + 15_000, t0 + 31_000);
  assert.ok(r.max < 5, `posun ${r.max} m`); assert.equal(r.konec.x, 1300);
});

test('náhradní párování drží stejné vozidlo, i když je jiné vozidlo linky blíž', () => {
  const P = new Provoz(svet), t0 = 1_000_000; P.list = [spoj(t0, 'jdf:1')]; Date.now = () => t0;
  P.gps = new Map([['a', gps('a', 1300, { tPrij: t0 })], ['b', gps('b', 2500, { tPrij: t0 })]]); P.parujGps();
  assert.equal(P.gpsPar.get('jdf:1'), 'a');
  P.gps = new Map([['a', gps('a', 1900, { tPrij: t0 })], ['b', gps('b', 1100, { tPrij: t0 })]]); P.parujGps();
  assert.equal(P.gpsPar.get('jdf:1'), 'a');
});

test('stojící vozidlo: potvrzená stejná poloha platí dál, nepotvrzená po 90 s ne', async () => {
  for (const potvrzuje of [true, false]) {
    const P = new Provoz(svet), t0 = 1_000_000; let t = t0; Date.now = () => t; P.list = [spoj(t0)];
    globalThis.fetch = async () => new Response(JSON.stringify({ ...(potvrzuje || t === t0 ? {} : { stare: true }), v: [{ t: '1_2_3', l: '405', y: 'bus', a: 0, o: 1, b: null, d: 0, s: 'on_track' }] }));
    for (; t <= t0 + 150_000; t += 1000) { if ((t - t0) % 15_000 === 0) await P.nactiGps(); jedna(P, t); }
    const q = jedna(P, t);
    assert.equal(!!q.gps, potvrzuje);
    if (potvrzuje) assert.ok(Math.abs(q.x - 1000) < 160, `ujelo na ${q.x}`);
  }
});
