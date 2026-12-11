// Serverové funkce pro Cloudflare Pages: odpovědi, paměť a KV (Transitous je podvržený).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet as vozidla } from '../functions/api/vozidla.ts';
import { onRequestGet as odjezdy } from '../functions/api/odjezdy.ts';
import { onRequestGet as plan } from '../functions/api/plan.ts';

const kv = () => { const m = new Map<string, string>(); return {
  m, get: async (k: string, t?: string) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)!) : m.get(k)) : null),
  put: async (k: string, v: string) => { m.set(k, v); } }; };
const req = (u: string) => new Request('https://emhadecko.pages.dev' + u, { headers: { 'cf-connecting-ip': '1.2.3.4' } });
let volani: string[] = [];
const podvrh = (odpoved: (u: string) => unknown) => { volani = []; globalThis.fetch = (async (u: string) => { volani.push(String(u)); return new Response(JSON.stringify(odpoved(String(u)))); }) as typeof fetch; };

test('vozidla: druhý dotaz do 20 s jde z paměti, ne z Transitous', async () => {
  podvrh(() => []);
  const env = { KV: kv() };
  const r1 = await vozidla({ request: req('/api/vozidla'), env } as any);
  const r2 = await vozidla({ request: req('/api/vozidla'), env } as any);
  assert.equal(r1.status, 200); assert.equal(r2.status, 200);
  assert.equal(volani.length, 1);
  assert.match(r1.headers.get('cache-control')!, /s-maxage=20/);
  assert.deepEqual((await r2.json()).v, []);
});

test('odjezdy: zastávka se spáruje jednou a uloží do KV', async () => {
  podvrh(u => u.includes('reverse-geocode') ? [{ id: 'cz-PID_U1', name: 'Kutná Hora,Náměstí', lat: 49.9485, lon: 15.268 }] : { stopTimes: [] });
  const env = { KV: kv() };
  const r = await odjezdy({ request: req('/api/odjezdy?lat=49.9485&lon=15.268'), env } as any);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).zastavka, 'Kutná Hora,Náměstí');
  assert.ok([...env.KV.m.keys()].some(k => k.startsWith('zastavka:')));
  const mimo = await odjezdy({ request: req('/api/odjezdy?lat=50.08&lon=14.42'), env } as any);
  assert.equal(mimo.status, 400);
});

test('plan: denní strop dotazů', async () => {
  podvrh(() => ({ itineraries: [] }));
  const env = { KV: kv() };
  env.KV.m.set('plan-pocet:' + new Date().toISOString().slice(0, 10), '400');
  const r = await plan({ request: req(`/api/plan?z=49.95,15.27&do=49.91,15.39&cas=${new Date(Date.now() + 3_600_000).toISOString()}`), env } as any);
  assert.equal(r.status, 429);
  assert.equal(volani.length, 0);
});

import worker from '../src/worker.ts';
test('worker: /api/* jde na funkce, ostatní na statické soubory', async () => {
  podvrh(() => []);
  const env = { KV: kv(), ASSETS: { fetch: async () => new Response('web') } };
  assert.equal(await (await worker.fetch(req('/'), env as any)).text(), 'web');
  assert.equal(await (await worker.fetch(req('/data/okres/meta.json'), env as any)).text(), 'web');
  assert.equal((await worker.fetch(req('/api/vozidla'), env as any)).status, 200);
  assert.equal((await worker.fetch(req('/api/neco'), env as any)).status, 404);
  assert.equal((await worker.fetch(new Request('https://x/api/vozidla', { method: 'POST' }), env as any)).status, 405);
});
