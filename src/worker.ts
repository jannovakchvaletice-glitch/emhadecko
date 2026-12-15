// Vstup Cloudflare Workeru: /api/* obslouží serverové funkce, vše ostatní je statický web ze složky public/.
import { onRequestGet as vozidla } from '../functions/api/vozidla.ts';
import { onRequestGet as odjezdy } from '../functions/api/odjezdy.ts';
import { onRequestGet as spoj } from '../functions/api/spoj.ts';
import { onRequestGet as plan } from '../functions/api/plan.ts';
import { onRequestGet as pesky } from '../functions/api/pesky.ts';
import { onRequestGet as gps } from '../functions/api/gps.ts';
import { json, prilisCasto, moc } from '../functions/_lib/sdilene.ts';
export { Sdileni } from './sdileni.ts';

interface Env { ASSETS: { fetch(req: Request): Promise<Response> }; KV?: KVNamespace; SDILENI?: DurableObjectNamespace; GOLEMIO_TOKEN?: string; GPS_LIMIT?: unknown }
// /api/sdileni/<32 hex znaků> – šifrovaná poloha dítěte pro rodiče (viz src/sdileni.ts)
const SDILENI = /^\/api\/sdileni\/([0-9a-f]{32})$/;

const API: Record<string, (ctx: { request: Request; env: Env }) => Promise<Response>> = {
  '/api/vozidla': vozidla as any, '/api/odjezdy': odjezdy as any, '/api/spoj': spoj as any, '/api/plan': plan as any, '/api/pesky': pesky as any, '/api/gps': gps as any,
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const sd = SDILENI.exec(pathname);
      if (sd) {
        if (!env.SDILENI) return json({ chyba: 'Sdílení teď nejde.' }, 503);
        if (!['GET', 'HEAD', 'PUT', 'DELETE'].includes(request.method)) return json({ chyba: 'Nepovolená metoda.' }, 405);
        if (prilisCasto(request, 90)) return moc();
        return env.SDILENI.get(env.SDILENI.idFromName(sd[1])).fetch(request);
      }
      const h = API[pathname.replace(/\/$/, '')];
      if (!h) return json({ chyba: 'Neznámá adresa.' }, 404);
      if (request.method !== 'GET' && request.method !== 'HEAD') return json({ chyba: 'Nepovolená metoda.' }, 405);
      return h({ request, env });
    }
    return env.ASSETS.fetch(request);
  },
};
