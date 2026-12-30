// Import kódu postupu, stránka pro rodiče, service worker, kontaktní údaje
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as U from '../public/js/ulozeni.js';

const cti = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const kod = o => btoa(unescape(encodeURIComponent(JSON.stringify(o))));

test('import postupu: cizí HTML a chybné typy se zahodí, platný postup zůstane', () => {
  U.importuj(kod({ zastavky: ['Kolín', 5], body: '<img src=x onerror=alert(1)>', odznaky: 5, historie: 'x', hvezdy: { u1: 3, '"><b>': 2, u2: '<b>' }, nastaveni: { hlas: false },
    mista: [{ id: '"><img src=x>', nazev: 'Domov', ikona: '🏠', lat: 49.9, lon: 15.2 }, { id: 'm2', nazev: 'Bez polohy' }, null] }));
  const D = U.data();
  assert.equal(D.body, 0); assert.deepEqual(D.zastavky, ['Kolín']); assert.deepEqual(D.odznaky, []); assert.deepEqual(D.historie, []);
  assert.deepEqual(D.hvezdy, { u1: 3 }); assert.deepEqual(D.nastaveni, { hlas: false, rodic: true });
  assert.equal(D.mista.length, 1); assert.match(D.mista[0].id, /^[\w-]+$/); assert.equal(D.mista[0].nazev, 'Domov');
  U.smazVse(); U.pridejBody(30); U.sbirej(['Čáslav']); U.hvezdy('u3', 2); U.hvezdy('m-ma1-mb2', 1); U.pridejMisto({ nazev: 'Škola', ikona: '🏫', lat: 49.95, lon: 15.27 });
  const pred = JSON.parse(JSON.stringify(U.data())), k = U.exportuj(); U.smazVse(); U.importuj(k);
  assert.deepEqual(U.data(), pred);
  assert.throws(() => U.importuj(kod({ body: 1 })));
});

test('sdílení: výpadek sítě je přechodná chyba, špatný klíč nebo adresa trvalá', async () => {
  const S = await import('../public/js/sdileni.js'), puv = globalThis.fetch, s = S.novy(), jiny = S.novy();
  const chyba = async f => { globalThis.fetch = f; try { await S.nacti(s); } catch (e) { return !!e.trvala; } throw new Error('měla nastat chyba'); };
  try {
    assert.equal(await chyba(async () => { throw new TypeError('Failed to fetch'); }), false);
    assert.equal(await chyba(async () => new Response('', { status: 503 })), false);
    assert.equal(await chyba(async () => new Response('', { status: 404 })), true);
    const d = await S.sifruj(jiny, { a: 1 });
    assert.equal(await chyba(async () => new Response(JSON.stringify({ d, t: 1 }))), true);
  } finally { globalThis.fetch = puv; }
});

test('aktualizace nemaže mezipaměť aplikace (offline by se už neotevřela)', () => {
  assert.doesNotMatch(cti('public/js/app.js'), /caches\.delete/);
});

test('service worker: seznam souborů odpovídá skutečným a obsahuje celou aplikaci', () => {
  const S = JSON.parse(cti('public/sw.js').match(/const SHELL = (\[[\s\S]*?\]);/)[1].replaceAll("'", '"'));
  const je = u => existsSync(new URL('../public' + (u.endsWith('/') ? u + 'index.html' : u), import.meta.url));
  assert.deepEqual(S.filter(u => !je(u)), []);
  const js = readdirSync(new URL('../public/js/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => '/js/' + f);
  assert.deepEqual([...js, '/rodic/', '/vyvoj/zmeny.json', '/icon-512.png'].filter(f => !S.includes(f)), []);
});

test('ve sledovaných souborech je jediný kontakt emhadecko@gmail.com', () => {
  const f = execFileSync('git', ['grep', '-IohE', '[A-Za-z0-9._-]+@gmail\\.com', '--', '.', ':!public/data'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.deepEqual([...new Set(f.trim().split('\n'))], ['emhadecko@gmail.com']);
});
