// Společné pomůcky serverových funkcí na Cloudflare Pages.
// Úložiště: Workers KV (vazba KV ve wrangler.toml). Bezplatný plán dovoluje 1 000 zápisů denně, proto se zapisuje střídmě.
export interface Env { KV?: KVNamespace }

// krátkodobá paměť v rámci jedné instance (sdílí ji všechny požadavky, které instance obslouží)
const pamet = new Map<string, { t: number; v: unknown }>();
export async function sPameti<T>(klic: string, ttlMs: number, ziskej: () => Promise<T>): Promise<T> {
  const p = pamet.get(klic);
  if (p && Date.now() - p.t < ttlMs) return p.v as T;
  const v = await ziskej();
  pamet.set(klic, { t: Date.now(), v });
  if (pamet.size > 500) pamet.delete(pamet.keys().next().value as string);
  return v;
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
