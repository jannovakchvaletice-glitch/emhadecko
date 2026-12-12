// Sdílení polohy dítěte s rodičem: Durable Object jen předává ŠIFROVANOU zprávu (AES-GCM, klíč je pouze v QR kódu /
// v odkazu za znakem #, server ho nikdy nedostane). Drží jen poslední zprávu a sám ji smaže:
// 6 hodin po poslední zprávě, 30 minut po konci cesty, nebo hned, když sdílení kdokoli ukončí.
interface Ulozeno { d: string; t: number; konec?: boolean }
const MAX_ZPRAVA = 8000;
const PO_POSLEDNI = 6 * 3_600_000, PO_KONCI = 30 * 60_000;

export class Sdileni {
  ctx: DurableObjectState;
  constructor(ctx: DurableObjectState, _env: unknown) { this.ctx = ctx; }

  async fetch(req: Request): Promise<Response> {
    const st = this.ctx.storage;
    if (req.method === 'GET' || req.method === 'HEAD') {
      const z = await st.get<Ulozeno>('z');
      return z ? Response.json(z, { headers: { 'cache-control': 'no-store' } }) : new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
    }
    if (req.method === 'DELETE') { await st.deleteAll(); await st.deleteAlarm(); return new Response(null, { status: 204 }); }
    if (req.method === 'PUT') {
      const body = await req.text();
      if (body.length > MAX_ZPRAVA) return new Response('Příliš velká zpráva', { status: 413 });
      let d: string; try { d = String(JSON.parse(body).d || ''); } catch { return new Response('Chybná zpráva', { status: 400 }); }
      if (!/^[A-Za-z0-9_-]{24,}$/.test(d)) return new Response('Chybná zpráva', { status: 400 });
      const konec = new URL(req.url).searchParams.get('konec') === '1';
      await st.put('z', { d, t: Date.now(), konec } satisfies Ulozeno);
      await st.setAlarm(Date.now() + (konec ? PO_KONCI : PO_POSLEDNI));
      return new Response(null, { status: 204 });
    }
    return new Response('Nepovolená metoda', { status: 405 });
  }

  async alarm() { await this.ctx.storage.deleteAll(); }
}
