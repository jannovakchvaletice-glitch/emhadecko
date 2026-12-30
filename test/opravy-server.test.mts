// Souběžné dotazy na zdroje dat a časové limity
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../functions/_lib/sdilene.ts';
import { fetchJson, fetchVozidla } from '../lib/provoz.mts';
import { onRequestGet as gps, _reset } from '../functions/api/gps.ts';

const { sPameti } = S, LIMIT_CEKANI = (S as any).LIMIT_CEKANI ?? 15_000;
const puvF = globalThis.fetch, puvD = Date.now, puvE = console.error;
afterEach(() => { globalThis.fetch = puvF; Date.now = puvD; console.error = puvE; _reset(); });
const pauza = (ms: number) => new Promise(r => setTimeout(r, ms));

test('30 souběžných dotazů = jedno volání zdroje', async () => {
  let n = 0;
  const v = await Promise.all(Array.from({ length: 30 }, () => sPameti('t1', 1000, async () => { n++; await pauza(120); return { a: 1 }; })));
  assert.equal(n, 1); assert.ok(v.every(x => x.a === 1));
});

test('chyba zdroje se předá všem čekajícím bez dalšího volání; pozdější dotaz to zkusí znovu', async () => {
  let n = 0;
  const f = () => sPameti('t2', 1000, async () => { n++; await pauza(80); throw new Error('strop'); });
  const v = await Promise.allSettled(Array.from({ length: 10 }, f));
  assert.equal(n, 1); assert.ok(v.every(x => x.status === 'rejected' && x.reason.message === 'strop'));
  await assert.rejects(f()); assert.equal(n, 2);
});

test('zrušený první dotaz nezablokuje ostatní', async () => {
  let t = Date.now(); Date.now = () => t;
  void sPameti('t3', 1000, () => new Promise(() => {}));   // nikdy neskončí (požadavek zanikl)
  const cekajici = sPameti('t3', 1000, async () => 'ok');
  await pauza(80); t += LIMIT_CEKANI + 1;
  assert.equal(await cekajici, 'ok');
});

test('prázdný výsledek (null) se čekajícím předá také', async () => {
  let n = 0;
  const v = await Promise.all([1, 2, 3].map(() => sPameti('t4', 1000, async () => { n++; await pauza(60); return null; })));
  assert.equal(n, 1); assert.deepEqual(v, [null, null, null]);
});

test('GPS: souběžné dotazy volají Golemio jednou; volání má časový limit', async () => {
  let n = 0, limit = 0;
  globalThis.fetch = (async (_u: string, o: RequestInit) => { n++; if (o.signal) limit++; await pauza(80); return new Response('{"features":[]}'); }) as typeof fetch;
  const r = await Promise.all(Array.from({ length: 20 }, (_, i) => gps({ request: new Request('https://x.cz/api/gps?bb=51,14,49,16', { headers: { 'cf-connecting-ip': '7.7.7.' + i } }), env: { GOLEMIO_TOKEN: 'k' } })));
  assert.ok(r.every(x => x.status === 200)); assert.equal(n, 1); assert.equal(limit, 1);
});

test('volání Transitous mají časový limit', async () => {
  const s: unknown[] = [];
  const f = (async (_u: string, o: RequestInit) => { s.push(o.signal); return new Response('[]'); }) as typeof fetch;
  await fetchJson('https://x.cz', f); await fetchVozidla(Date.now(), f);
  assert.ok(s.length === 2 && s.every(x => x instanceof AbortSignal));
});
