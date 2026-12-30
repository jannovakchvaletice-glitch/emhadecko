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
