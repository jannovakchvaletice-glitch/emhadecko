// GET /api/gps – skutečné GPS polohy vozidel PID (Golemio API, Operátor ICT).
// Podmínky Golemio: zákaz vytěžování (stejná volání z mnoha zařízení / stále dokola) a klíč jen na serveru.
// Proto: Golemio volá jen server, nejvýš jednou za ~20 s (paměť instance + Cache API pro všechny instance
// v datovém centru); klienti dostávají kopii a jen výřez podle oblasti (bb) nebo jednoho spoje (trip).
// Bez klíče 503, při chybě Golemio 502 (s posledními známými daty, pokud jsou), bez filtru 400.
import { BBOX } from '../../lib/provoz.mts';
import { json, prilisCasto, moc, probiha, chvilku, zahaj } from '../_lib/sdilene.ts';

interface RL { limit(o: { key: string }): Promise<{ success: boolean }> }
export interface GpsEnv { GOLEMIO_TOKEN?: string; GPS_LIMIT?: RL }

// kompaktní záznam: t = gtfs_trip_id, l = linka, y = typ, a/o = lat/lon (5 des. míst), b = směr (°), d = zpoždění (s), s = stav
export type GV = { t: string; l: string; y: string; a: number; o: number; b: number | null; d: number | null; s: string | null };
type Snimek = { at: number; v: GV[] };

const PLATNOST = 20_000, PLATNOST_CACHE = 25_000;
const ZDROJ = 'PID / Golemio (Operátor ICT)';
const KLIC_CACHE = 'https://emhadecko.online/__cache/gps-v1';
// oblast hry (jih, západ, sever, východ) → boundingBox Golemio: horní lat, levá lon, dolní lat, pravá lon
const OBLAST = `${BBOX[2]},${BBOX[1]},${BBOX[0]},${BBOX[3]}`;

let pamet: Snimek | null = null, pauzaDo = 0;   // pauzaDo: po chybě Golemio chvíli nevolat
export const _reset = () => { pamet = null; pauzaDo = 0; };   // pro testy

export function prevod(j: any): GV[] {
  const v: GV[] = [];
  for (const f of j?.features ?? []) {
    const g = f?.geometry, p = f?.properties ?? {};
    if (!g || g.type !== 'Point' || !Array.isArray(g.coordinates) || !p.gtfs_trip_id) continue;
    if (p.state_position === 'canceled' || p.state_position === 'before_track') continue;
    const lon = Number(g.coordinates[0]), lat = Number(g.coordinates[1]);   // GeoJSON: [lon, lat]
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    v.push({
      t: String(p.gtfs_trip_id), l: String(p.gtfs_route_short_name ?? ''), y: String(p.route_type ?? ''),
      a: +lat.toFixed(5), o: +lon.toFixed(5),
      b: typeof p.bearing === 'number' ? p.bearing : null, d: typeof p.delay === 'number' ? p.delay : null,
      s: p.state_position ?? null,
    });
  }
  return v;
}

async function vsechny(env: GpsEnv): Promise<{ snimek: Snimek | null; chyba: boolean }> {
  // Golemio právě volá jiný požadavek → počkat na jeho data
  while (!(pamet && Date.now() - pamet.at < PLATNOST) && Date.now() >= pauzaDo && probiha('gps')) await chvilku();
  if (pamet && Date.now() - pamet.at < PLATNOST) return { snimek: pamet, chyba: false };
  if (Date.now() < pauzaDo) return { snimek: pamet, chyba: true };
  const hotovo = zahaj('gps');
  try { return await stahni(env); } finally { hotovo(); }
}

async function stahni(env: GpsEnv): Promise<{ snimek: Snimek | null; chyba: boolean }> {
  const cache = (globalThis as any).caches?.default, ck = new Request(KLIC_CACHE);
  if (cache) {
    try { const c = await cache.match(ck); if (c) { const j = await c.json() as Snimek; if (Date.now() - j.at < PLATNOST_CACHE) { pamet = j; return { snimek: j, chyba: false }; } } } catch { /* bez mezipaměti */ }
  }
  try {
    const r = await fetch(`https://api.golemio.cz/v2/public/vehiclepositions?boundingBox=${OBLAST}`, {
      headers: { 'X-Access-Token': env.GOLEMIO_TOKEN!, 'Accept-Encoding': 'gzip', Accept: 'application/json' }, signal: AbortSignal.timeout(8_000),
    });
    if (!r.ok) throw new Error('Golemio ' + r.status);
    pamet = { at: Date.now(), v: prevod(await r.json()) };
    if (cache) await cache.put(ck, new Response(JSON.stringify(pamet), { headers: { 'cache-control': 'max-age=30' } })).catch(() => {});
    return { snimek: pamet, chyba: false };
  } catch (e) {
    pauzaDo = Date.now() + PLATNOST;
    console.error('gps:', String(e));
    return { snimek: pamet, chyba: true };   // poslední známá data (mohou být null)
  }
}

async function omezeno(env: GpsEnv, request: Request) {
  if (env.GPS_LIMIT) {
    try { const { success } = await env.GPS_LIMIT.limit({ key: 'gps:' + (request.headers.get('cf-connecting-ip') || '?') }); return !success; } catch { /* záložní omezení níže */ }
  }
  return prilisCasto(request, 60);
}

export const onRequestGet = async ({ request, env }: { request: Request; env: GpsEnv }) => {
  if (await omezeno(env, request)) return moc();
  if (!env.GOLEMIO_TOKEN) return json({ chyba: 'GPS polohy nejsou nastavené (chybí klíč Golemio).' }, 503);
  const u = new URL(request.url), trip = u.searchParams.get('trip'), bb = (u.searchParams.get('bb') || '').split(',').map(Number);
  const maBB = bb.length === 4 && bb.every(Number.isFinite);
  if (!trip && !maBB) return json({ chyba: 'Chybí oblast (bb=sever,západ,jih,východ) nebo spoj (trip).' }, 400);
  const { snimek, chyba } = await vsechny(env);
  if (!snimek) return json({ chyba: 'Zdroj GPS je nedostupný.' }, 502);
  let v = snimek.v;
  if (trip) v = v.filter(x => x.t === trip);
  else { const [n, w, s, e] = bb; v = v.filter(x => x.a <= n && x.a >= s && x.o >= w && x.o <= e).slice(0, 1500); }
  return json({ t: snimek.at, src: ZDROJ, ...(chyba ? { stare: true } : {}), v }, chyba ? 502 : 200, chyba ? 0 : 10);
};
