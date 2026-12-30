// Polohy při obnovení dat: ubývající úseky spoje a krátký výpadek /api/vozidla
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Provoz } from '../public/js/provoz.js';
import { route } from '../public/js/geo.js';

const svet = { proj: { x: lon => lon * 1000, y: lat => -lat * 1000 } };
const puvFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = puvFetch; });
const novy = () => { const P = new Provoz(svet); P.trasa = g => route(g.split(';').map(b => b.split(',').map(Number))); return P; };
const odpovez = v => { globalThis.fetch = async () => new Response(JSON.stringify({ t: Date.now(), v })); };
const usek = (z, d, a, b, odj, prij) => ({ z, do: d, g: `${a},0;${b},0`, odj, prij, zp: 0 });

test('server odebere projetý úsek → vozidlo neposkočí; přidá úsek na začátek → také ne', async () => {
  const P = novy(), t = Date.now(), min = 60_000;
  const U = () => [usek('A', 'B', 0, 1000, t - 3 * min, t - 1.5 * min), usek('B', 'C', 1000, 3000, t - min, t + min), usek('C', 'D', 3000, 5000, t + 2 * min, t + 4 * min)];
  const s = u => [{ id: 's1', linka: '1', druh: 'bus', useky: u }];
  odpovez(s(U())); await P.nacti();
  const x0 = P.polohy(t)[0].x; assert.ok(Math.abs(x0 - 2000) < 1);
  odpovez(s(U().slice(1))); await P.nacti();
  const x1 = P.polohy(t + 250)[0].x; assert.ok(x1 >= x0 && x1 - x0 < 30, `poskočilo o ${x1 - x0} m`);
  odpovez(s(U())); await P.nacti();
  const x2 = P.polohy(t + 500)[0].x; assert.ok(x2 >= x1 && x2 - x1 < 30, `poskočilo o ${x2 - x1} m`);
});

test('krátký výpadek /api/vozidla nechá živá vozidla; ukázka až po delší době nebo bez dat', async () => {
  const P = novy(), t = Date.now();
  svet.lines = { r: [], M: [], T: [] };
  odpovez([{ id: 's1', linka: '1', druh: 'bus', useky: [usek('A', 'B', 0, 5000, t - 60_000, t + 600_000)] }]); await P.nacti();
  globalThis.fetch = async () => new Response('{}', { status: 503 }); await P.nacti();
  assert.equal(P.ukazka, false); assert.equal(P.stav, 'starší data'); assert.ok(P.polohaSpoje('s1', t));
  P.nacteno = t - 6 * 60_000; await P.nacti();
  assert.equal(P.ukazka, true);
  const Q = novy(); await Q.nacti(); assert.equal(Q.ukazka, true);   // nikdy nic nepřišlo → ukázka hned
});
