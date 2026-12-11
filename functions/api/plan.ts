import { planUrl, normalizePlan, fetchJson, inBbox } from '../../lib/provoz.mts';
import { type Env, sPameti, prilisCasto, json, moc } from '../_lib/sdilene.ts';

// GET /api/plan?z=lat,lon&do=lat,lon&cas=ISO[&prijezd=1] – vyhledání spojení (vzorové řešení úkolu, hra venku).
// Souřadnice jsou zastávky nebo veřejná místa; poloha hráče se sem neposílá.
// Šetrnost k Transitous (nad ~720 dotazů denně se předem domluvit): souřadnice na ~10 m, čas na 5 minut,
// výsledek 10 minut v paměti a denní strop dotazů počítaný v KV.
const DENNI_STROP = 400;

const bod = (s: string | null): [number, number] | null => {
  const m = (s || '').split(',').map(Number);
  if (m.length !== 2 || !m.every(Number.isFinite) || !inBbox(m[0], m[1])) return null;
  return [Math.round(m[0] * 1e4) / 1e4, Math.round(m[1] * 1e4) / 1e4];
};

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (prilisCasto(request, 20)) return moc();
  const u = new URL(request.url);
  const z = bod(u.searchParams.get('z')), k = bod(u.searchParams.get('do'));
  if (!z || !k) return json({ chyba: 'Místo mimo mapu hry.' }, 400);
  let cas = Date.parse(u.searchParams.get('cas') || '') || Date.now();
  cas = Math.round(cas / 300_000) * 300_000;
  if (cas < Date.now() - 3_600_000 || cas > Date.now() + 8 * 86_400_000) return json({ chyba: 'Neplatný čas.' }, 400);
  const prijezd = u.searchParams.get('prijezd') === '1';
  const klic = `plan:${z}:${k}:${cas}:${prijezd}`;
  try {
    const spojeni = await sPameti(klic, 600_000, async () => {
      const den = 'plan-pocet:' + new Date().toISOString().slice(0, 10);
      const pocet = env.KV ? Number(await env.KV.get(den).catch(() => 0) || 0) : 0;
      if (pocet >= DENNI_STROP) throw new Error('strop');
      if (env.KV) await env.KV.put(den, String(pocet + 1), { expirationTtl: 3 * 86_400 }).catch(() => {});
      return normalizePlan(await fetchJson(planUrl(z, k, cas, prijezd)));
    });
    return json({ cas, prijezd, spojeni }, 200, 600);
  } catch (e) {
    if ((e as Error).message === 'strop') return json({ chyba: 'Dnes už je vyhledávání spojení vyčerpané, zkus to zítra.' }, 429);
    return json({ chyba: 'Vyhledání spojení teď nejde.' }, 503);
  }
};
