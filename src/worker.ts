// Vstup Cloudflare Workeru: /api/* obslouží serverové funkce, vše ostatní je statický web ze složky public/.
import { onRequestGet as vozidla } from '../functions/api/vozidla.ts';
import { onRequestGet as odjezdy } from '../functions/api/odjezdy.ts';
import { onRequestGet as spoj } from '../functions/api/spoj.ts';
import { onRequestGet as plan } from '../functions/api/plan.ts';
import { onRequestGet as pesky } from '../functions/api/pesky.ts';
import { json } from '../functions/_lib/sdilene.ts';

interface Env { ASSETS: { fetch(req: Request): Promise<Response> }; KV?: KVNamespace }

const API: Record<string, (ctx: { request: Request; env: Env }) => Promise<Response>> = {
  '/api/vozidla': vozidla as any, '/api/odjezdy': odjezdy as any, '/api/spoj': spoj as any, '/api/plan': plan as any, '/api/pesky': pesky as any,
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const h = API[pathname.replace(/\/$/, '')];
      if (!h) return json({ chyba: 'Neznámá adresa.' }, 404);
      if (request.method !== 'GET' && request.method !== 'HEAD') return json({ chyba: 'Nepovolená metoda.' }, 405);
      return h({ request, env });
    }
    return env.ASSETS.fetch(request);
  },
};
