// Opakované stažení chybějících částí mapy, potvrzení ukončení cesty, čitelnost a velikost tlačítek
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Proj } from '../public/js/geo.js';
import { encode } from '../scripts/lib/mapdata.mjs';
import { Svet } from '../public/js/svet.js';
import { vytvorKrajinu } from '../public/js/krajina.js';

const puvF = globalThis.fetch, puvD = Date.now;
afterEach(() => { globalThis.fetch = puvF; Date.now = puvD; });
const tik = () => new Promise(r => setTimeout(r, 5));
const cti = p => readFileSync(new URL('../public/' + p, import.meta.url), 'utf8');

test('mapa: chybějící dlaždice se nestahuje v každém snímku, ale po prodlevě znovu', async () => {
  const s = new Svet(); let t = 1_000_000, n = 0, jde = false; Date.now = () => t;
  s.proj = new Proj(50, 15); s.base = '/x/'; s.meta = { bbox: [50, 15, 50.1, 15.1], tile: { dlat: 0.1, dlon: 0.1 }, v: '1' }; s.tileSet = new Set(['0_0']); s.build = () => ({});
  globalThis.fetch = async () => { n++; return new Response('{"l":{}}', { status: jde ? 200 : 503 }); };
  const v = { x0: s.proj.x(15.04), x1: s.proj.x(15.05), y0: s.proj.y(50.05), y1: s.proj.y(50.04) };
  for (let i = 0; i < 20; i++) { s.want(v, 1); await tik(); }
  assert.equal(n, 1);
  t += 4000; jde = true; s.want(v, 1); await tik();
  assert.equal(n, 2); assert.equal(s.want(v, 1).length, 1);
});

test('kabina: krajina se po obnovení signálu doplní', async () => {
  const proj = new Proj(50, 15); let t = 1_000_000, jde = false, n = 0; Date.now = () => t;
  const svet = { proj, base: '/x/', meta: { bbox: [49.9, 14.9, 50.1, 15.1], tile: { dlat: 0.2, dlon: 0.2 }, v: '1' }, tileSet: new Set(['0_0']) };
  const les = encode([[49.95, 14.95], [50.05, 14.95], [50.05, 15.05], [49.95, 15.05]]);
  const K = vytvorKrajinu(svet, async u => { if (u.includes('krajina.json')) return {}; n++; if (!jde) throw new Error('503'); return { l: { F: [les] } }; });
  const T = { pts: [[0, 0], [500, 0]], cum: [0, 500], delka: 500, zs: [] }, k = K.trasa(T, true, (_, w) => [w, 0]);
  k.trida(100, 10); await tik();
  for (let i = 0; i < 10; i++) { assert.equal(k.trida(100, 10), '-'); await tik(); }   // bez signálu prázdná krajina, žádné další dotazy
  assert.equal(n, 1);
  t += 4000; jde = true; k.trida(200, 10); await tik();
  assert.equal(n, 2); assert.equal(k.trida(100, 10), 'F');
});

test('hra venku: ukončení cesty se potvrzuje', () => {
  const s = cti('js/venku.js');
  assert.match(s, /on\('konec', \(\) => \{ if \(confirmKonec\(\)\) ukonci\(\); \}\)/);
  assert.match(s, /const confirmKonec = \(\) => confirm\(/);
});

test('barvy textu a tlačítek mají kontrast alespoň 4,5 : 1', () => {
  const L = h => { const v = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const K = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => p - q); return (y + 0.05) / (x + 0.05); };
  for (const f of ['css/app.css', 'css/uvod.css']) {
    const s = cti(f), b = n => s.match(new RegExp(`--${n}:(#[0-9a-f]{6})`))[1];
    for (const p of ['#ffffff', b('karta'), b('papir'), '#fbecd2']) assert.ok(K(b('acc'), p) >= 4.5, `${f} acc / ${p}`);
    for (const n of ['modra', 'vlak']) assert.ok(K('#ffffff', b(n)) >= 4.5, `${f} ${n}`);
    assert.doesNotMatch(s, /[^-]color:#(9a8a7a|8a7a6a)/);
  }
});
