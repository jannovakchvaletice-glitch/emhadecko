import { pesiUrl, normalizePesky, fetchJson, inBbox } from '../../lib/provoz.mts';
import { type Env, sPameti, prilisCasto, json, moc } from '../_lib/sdilene.ts';

// GET /api/pesky?z=lat,lon&do=lat,lon – pěší trasa s odbočkami (když spojem jet nejde, nebo je pěšky rychleji).
// Soukromí: telefon posílá polohu hráče a vlastní místa jen zaokrouhlené (~200 m); veřejná místa a zastávky přesně.
// Server nic neukládá kromě krátké paměti výsledku; dotazy se počítají do stejného denního stropu jako /api/plan.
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
  const klic = `pesky:${z}:${k}`;
  try {
    const trasa = await sPameti(klic, 1_800_000, async () => {
      const den = 'plan-pocet:' + new Date().toISOString().slice(0, 10);
      const pocet = env.KV ? Number(await env.KV.get(den).catch(() => 0) || 0) : 0;
      if (pocet >= DENNI_STROP) throw new Error('strop');
      if (env.KV) await env.KV.put(den, String(pocet + 1), { expirationTtl: 3 * 86_400 }).catch(() => {});
      return normalizePesky(await fetchJson(pesiUrl(z, k, Date.now())));
    });
    if (!trasa) return json({ chyba: 'Pěší trasu se nepodařilo najít.' }, 404);
    return json({ trasa }, 200, 1800);
  } catch (e) {
    if ((e as Error).message === 'strop') return json({ chyba: 'Dnes už je vyhledávání vyčerpané, zkus to zítra.' }, 429);
    return json({ chyba: 'Pěší trasa teď nejde vyhledat.' }, 503);
  }
};
