import { inBbox, reverseUrl, stoptimesUrl, pickStop, normalizeBoard, fetchJson } from '../../lib/provoz.mts';
import { type Env, sPameti, prilisCasto, json, moc } from '../_lib/sdilene.ts';

// GET /api/odjezdy?lat=&lon=[&cas=ISO] – jízdní řád zastávky (souřadnice zastávky z mapy hry, ne poloha hráče).
// Párování zastávky na ID v Transitous se ukládá do KV na 30 dní, odjezdy se drží 60 s v paměti instance.
const DAY = 86_400_000;

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (prilisCasto(request, 60)) return moc();
  const u = new URL(request.url);
  const lat = Math.round(Number(u.searchParams.get('lat')) * 1e5) / 1e5, lon = Math.round(Number(u.searchParams.get('lon')) * 1e5) / 1e5;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !inBbox(lat, lon)) return json({ chyba: 'Zastávka mimo mapu hry.' }, 400);
  const casParam = u.searchParams.get('cas');
  let cas: number | undefined;
  if (casParam) {
    cas = Math.floor(Date.parse(casParam) / 60_000) * 60_000;
    if (!Number.isFinite(cas) || cas < Date.now() - 3_600_000 || cas > Date.now() + 8 * DAY) return json({ chyba: 'Neplatný čas.' }, 400);
  }
  const key = `zastavka:${lat.toFixed(5)},${lon.toFixed(5)}`;
  try {
    const stop = await sPameti(key, DAY, async () => {
      const ulozena = env.KV ? await env.KV.get(key, 'json').catch(() => null) as { id: string; name: string } | null : null;
      if (ulozena) return ulozena;
      const s = pickStop(await fetchJson(reverseUrl(lat, lon)), lat, lon);
      if (s && env.KV) await env.KV.put(key, JSON.stringify(s), { expirationTtl: 30 * DAY / 1000 }).catch(() => {});
      return s;
    });
    if (!stop) return json({ chyba: 'Zastávku se nepodařilo najít v jízdních řádech.' }, 404, 3600);
    const now = Date.now(), od = cas ?? now;
    const odjezdy = await sPameti(`odjezdy:${stop.id}:${cas ?? Math.floor(now / 60_000)}`, 60_000,
      async () => normalizeBoard(await fetchJson(stoptimesUrl(stop.id, 20, cas)), od).slice(0, 14));
    return json({ t: now, od, zastavka: stop.name, odjezdy }, 200, cas && cas > now + 3_600_000 ? 600 : 60);
  } catch {
    return json({ chyba: 'Jízdní řád teď není dostupný.' }, 503);
  }
};
