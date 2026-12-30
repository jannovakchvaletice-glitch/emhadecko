// Omezení četnosti po jednotlivých adresách, zápisy do KV, odstup po výpadku Golemio
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prilisCasto } from '../functions/_lib/sdilene.ts';

const req = (u: string, ip: string) => new Request('https://emhadecko.online' + u, { headers: { 'cf-connecting-ip': ip } });

test('omezení četnosti: vozidla nespotřebují limit plánování; sdílení má jedno okno pro všechna ID', () => {
  for (let i = 0; i < 30; i++) prilisCasto(req('/api/vozidla', '8.8.8.1'), 120);
  assert.equal(prilisCasto(req('/api/plan?z=1', '8.8.8.1'), 20), false);
  for (let i = 0; i < 19; i++) prilisCasto(req('/api/plan?z=' + i, '8.8.8.1'), 20);
  assert.equal(prilisCasto(req('/api/plan?z=x', '8.8.8.1'), 20), true);
  for (let i = 0; i < 5; i++) prilisCasto(req('/api/sdileni/' + i, '8.8.8.2'), 5);
  assert.equal(prilisCasto(req('/api/sdileni/jine', '8.8.8.2'), 5), true);
});

test('vozidla: v okně pro zálohu se do KV zapíše jen jednou za načtení, ne při každém dotazu', async () => {
  const { onRequestGet: vozidla } = await import('../functions/api/vozidla.ts');
  const puvF = globalThis.fetch, puvD = Date.now; let zapisu = 0;
  globalThis.fetch = (async () => new Response('[]')) as typeof fetch;
  Date.now = () => 600_000 * 3_000_000 + 1000;
  try {
    const env = { KV: { get: async () => null, put: async () => { zapisu++; } } };
    for (let i = 0; i < 25; i++) assert.equal((await vozidla({ request: req('/api/vozidla', '8.8.4.' + i), env } as any)).status, 200);
  } finally { globalThis.fetch = puvF; Date.now = puvD; }
  assert.equal(zapisu, 1);
});
