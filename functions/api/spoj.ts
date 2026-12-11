import { tripUrl, normalizeTrip, fetchJson } from '../../lib/provoz.mts';
import { type Env, sPameti, prilisCasto, json, moc } from '../_lib/sdilene.ts';

// GET /api/spoj?trip=<tripId> – celá trasa spoje: zastávky s časy a nástupišti, tvar trasy pro mapu.
export const onRequestGet: PagesFunction<Env> = async ({ request }) => {
  if (prilisCasto(request, 60)) return moc();
  const trip = new URL(request.url).searchParams.get('trip') || '';
  if (!trip || trip.length > 300) return json({ chyba: 'Chybí spoj.' }, 400);
  try {
    const t = await sPameti('spoj:' + trip, 60_000, async () => normalizeTrip(await fetchJson(tripUrl(trip))));
    if (!t) return json({ chyba: 'Spoj nenalezen.' }, 404, 300);
    return json(t, 200, 60);
  } catch {
    return json({ chyba: 'Trasa spoje teď není dostupná.' }, 503);
  }
};
