// Společné pomůcky serverových funkcí na Cloudflare Pages.
// Úložiště: Workers KV (vazba KV ve wrangler.toml). Bezplatný plán dovoluje 1 000 zápisů denně, proto se zapisuje střídmě.
export interface Env { KV?: KVNamespace }

// krátkodobá paměť v rámci jedné instance (sdílí ji všechny požadavky, které instance obslouží)
const pamet = new Map<string, { t: number; v: unknown }>();
export async function sPameti<T>(klic: string, ttlMs: number, ziskej: () => Promise<T>): Promise<T> {
  const p = pamet.get(klic);
  if (p && Date.now() - p.t < ttlMs) return p.v as T;
  // stejný dotaz už běží v jiném požadavku: počkat na jeho výsledek (30 hráčů najednou = jedno volání zdroje)
  // (kontrola a zahaj() musí proběhnout bez await mezi nimi, jinak by se dotazy rozběhly všechny)
  const od = Date.now();
  while (probiha(klic)) {
    await chvilku();
    const n = pamet.get(klic);
    if (n && n.t >= od) return n.v as T;
    const ch = chyby.get(klic);
    if (ch && ch.t >= od) throw new Error(ch.zprava);
  }
  const hotovo = zahaj(klic);
  try {
    const v = await ziskej();
    pamet.set(klic, { t: Date.now(), v }); chyby.delete(klic);
    if (pamet.size > 500) pamet.delete(pamet.keys().next().value as string);
    return v;
  } catch (e) {
    chyby.set(klic, { t: Date.now(), zprava: (e as Error)?.message || 'chyba' });
    if (chyby.size > 500) chyby.delete(chyby.keys().next().value as string);
    throw e;
  } finally { hotovo(); }
}

// Slučování souběžných dotazů. Workers nedovolují sdílet rozpracovanou operaci (Promise s fetch) mezi požadavky,
// proto se sdílí jen údaj „běží od“ a čekající požadavek se po chvilkách dívá do paměti vlastním časovačem.
// Když první požadavek zanikne (hráč odešel), po LIMIT_CEKANI převezme práci některý z čekajících.
export const LIMIT_CEKANI = 15_000;
const bezi = new Map<string, number>();
const chyby = new Map<string, { t: number; zprava: string }>();
export const probiha = (klic: string) => { const z = bezi.get(klic); return z != null && Date.now() - z < LIMIT_CEKANI; };
export const chvilku = () => new Promise(r => setTimeout(r, 40));
/** Označí dotaz za probíhající; vrácená funkce ho ukončí. */
export function zahaj(klic: string): () => void {
  const z = Date.now(); bezi.set(klic, z);
  return () => { if (bezi.get(klic) === z) bezi.delete(klic); };
}

// jednoduché omezení počtu požadavků na IP a adresu API v rámci instance (náhrada rateLimit z Netlify)
const okna = new Map<string, { t: number; n: number }>();
export function prilisCasto(req: Request, limit: number, oknoMs = 60_000): boolean {
  const now = Date.now();
  // každá adresa má vlastní okno (/api/plan, /api/vozidla…), jinak by si navzájem ubíraly limit
  const ip = (req.headers.get('cf-connecting-ip') || 'x') + ' ' + new URL(req.url).pathname.split('/').slice(0, 3).join('/');
  const o = okna.get(ip);
  if (!o || now - o.t > oknoMs) { okna.set(ip, { t: now, n: 1 }); if (okna.size > 5000) okna.clear(); return false; }
  return ++o.n > limit;
}

export function json(body: unknown, status = 200, maxAge = 0): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': maxAge ? `public, max-age=${Math.min(maxAge, 60)}, s-maxage=${maxAge}` : 'no-store',
    },
  });
}
export const moc = () => json({ chyba: 'Příliš mnoho požadavků, zkus to za chvíli.' }, 429);
