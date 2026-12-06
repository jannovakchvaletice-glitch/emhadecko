// Živý provoz v okrese: dotaz na Transitous (MOTIS v5/map/trips), převod a odstranění duplicit.
// Čisté funkce bez síťového přístupu jsou testované v test/provoz.test.mts.

// výřez okresu Kutná Hora s rezervou (s, w, n, e); po stažení dat okresu lze zpřesnit podle meta.json
export const BBOX = [49.66, 14.98, 50.08, 15.62] as const;
// MOTIS podle „zoom“ vybírá, které spoje vrací; 14 je hodnota ověřená v /mapa projektu Stihnu to?
export const ZOOM = 14;
export const TRANSITOUS = 'https://api.transitous.org/api/';
export const UA = 'emhadecko/1.0 (+https://emhadecko.netlify.app; Jan.novak.chvaletice@gmail.com)';
export const REFERER = 'https://emhadecko.netlify.app/';

export type Druh = 'vlak' | 'bus' | 'mhd';
export interface Vozidlo {
  id: string;        // tripId
  linka: string;     // číslo nebo označení linky
  nazev: string;     // celý název (např. „Os 5012“)
  druh: Druh;
  smer: string;      // cílová stanice (headsign)
  z: string;         // úsek z
  do: string;        // úsek do
  odj: number;       // skutečný odjezd z úseku (ms)
  prij: number;      // skutečný příjezd (ms)
  zpozdeni: number | null; // minuty, null = dopravce nehlásí
  rt: boolean;       // údaje v reálném čase
  g: string;         // trasa úseku, encoded polyline, přesnost 5
}

export function tripsUrl(now: number, bbox: readonly number[] = BBOX): string {
  const s = new Date(now - 60_000).toISOString(), e = new Date(now + 300_000).toISOString();
  return `${TRANSITOUS}v5/map/trips?zoom=${ZOOM}&min=${bbox[0]},${bbox[1]}&max=${bbox[2]},${bbox[3]}&startTime=${encodeURIComponent(s)}&endTime=${encodeURIComponent(e)}`;
}

const RAIL = /RAIL|SUBURBAN|LONG_DISTANCE|HIGHSPEED|NIGHT_RAIL/;
const CITY = /TRAM|TROLLEY|SUBWAY|METRO|FUNICULAR|CABLE/;
export const town = (n?: string) => String(n || '').split(/,|-| u /)[0].trim().toLowerCase();

// Zdrojová data městský a meziměstský autobus nerozlišují: autobus jedoucí mezi dvěma zastávkami
// téže obce označíme jako MHD. Je to odhad, který je třeba ověřit na živých datech.
export function druhOf(mode: string, from?: string, to?: string): Druh {
  if (RAIL.test(mode)) return 'vlak';
  if (CITY.test(mode)) return 'mhd';
  const a = town(from);
  return a && a === town(to) ? 'mhd' : 'bus';
}

export const lineOf = (t: any) => (String(t?.routeShortName || '') || String(t?.displayName || '?').split(' (')[0]).trim() || '?';
const isoD = (t?: string, s?: string) => (t && s ? Math.round((Date.parse(t) - Date.parse(s)) / 60000) : null);
// číslo vlaku: „R9 (R 980)“ → 980, „IC 114 Cracovia“ → 114, tripId PID „cz-PID_…_1234_…“ → 1234
export function trainNum(t: any): string {
  const d = String(t?.displayName || ''), id = String(t?.tripId || '');
  const m = d.match(/\((?:[A-Za-z]{1,4}\s*)?(\d{2,6})\)/) || d.match(/^[A-Za-z]{1,4}\s(\d{2,6})\b/) || id.match(/cz-PID_\d+_(\d{2,6})_/);
  return m ? m[1] : '';
}

/** Převod odpovědi map/trips na seznam vozidel bez duplicit (stejný spoj přichází z více datových sad). */
export function normalize(raw: unknown, now: number): Vozidlo[] {
  if (!Array.isArray(raw)) return [];
  const cand: (Vozidlo & { key: string; num: string })[] = [];
  for (const x of raw as any[]) {
    const t = x?.trips?.[0]; if (!t || typeof x.polyline !== 'string') continue;
    const odj = Date.parse(x.departure), prij = Date.parse(x.arrival);
    if (!(prij > now - 30_000) || !(odj < now + 300_000)) continue;
    const linka = lineOf(t);
    const v: Vozidlo = {
      id: String(t.tripId || ''), linka, nazev: String(t.displayName || linka), druh: druhOf(String(x.mode || ''), x.from?.name, x.to?.name),
      smer: String(t.headsign || x.to?.name || ''), z: String(x.from?.name || ''), do: String(x.to?.name || ''),
      odj, prij, zpozdeni: isoD(x.departure, x.scheduledDeparture), rt: !!x.realTime, g: x.polyline,
    };
    cand.push({ ...v, key: linka.replace(/\s+/g, '').toLowerCase() + '|' + town(v.z) + '|' + town(v.do), num: v.druh === 'vlak' ? trainNum(t) : '' });
  }
  // přednost má záznam s údaji v reálném čase a s hlášeným zpožděním
  cand.sort((a, b) => (+b.rt - +a.rt) || (Math.abs(b.zpozdeni || 0) - Math.abs(a.zpozdeni || 0)));
  const keep: typeof cand = [];
  for (const c of cand) {
    const dup = keep.some(k => (k.num && c.num ? k.num === c.num && Math.abs(k.odj - c.odj) < 20 * 60_000
      : k.key === c.key && Math.abs(k.odj - c.odj - ((k.zpozdeni || 0) - (c.zpozdeni || 0)) * 60_000) <= 120_000));
    if (!dup) keep.push(c);
  }
  return keep.map(({ key, num, ...v }) => v).sort((a, b) => a.odj - b.odj);
}

export async function fetchVozidla(now = Date.now(), fetcher: typeof fetch = fetch): Promise<Vozidlo[]> {
  const r = await fetcher(tripsUrl(now), { headers: { 'User-Agent': UA, Referer: REFERER, Accept: 'application/json' } });
  if (!r.ok) throw new Error('Transitous HTTP ' + r.status);
  return normalize(await r.json(), now);
}

/* ---------- jízdní řád zastávky (odjezdy) ---------- */
export interface Odjezd {
  cas: number;            // skutečný (předpokládaný) odjezd, ms
  plan: number;           // odjezd podle jízdního řádu, ms
  zpozdeni: number | null;
  linka: string;
  druh: Druh;
  smer: string;
  nastupiste: string;
  zastavka: string;       // název nástupiště, ze kterého spoj jede
  dopravce: string;
  trip: string;
  rt: boolean;
}

export const inBbox = (lat: number, lon: number, b: readonly number[] = BBOX) => lat >= b[0] && lat <= b[2] && lon >= b[1] && lon <= b[3];

export const reverseUrl = (lat: number, lon: number) => `${TRANSITOUS}v1/reverse-geocode?place=${lat},${lon}&type=STOP`;
export const stoptimesUrl = (stopId: string, n = 16) => `${TRANSITOUS}v5/stoptimes?stopId=${encodeURIComponent(stopId)}&n=${n}&radius=150&language=cs`;

// nejbližší zastávka Transitous k bodu (do 300 m)
export function pickStop(raw: unknown, lat: number, lon: number): { id: string; name: string } | null {
  if (!Array.isArray(raw)) return null;
  let best: any = null, bd = 300;
  for (const m of raw as any[]) {
    if (!m?.id || typeof m.lat !== 'number') continue;
    const dLat = (m.lat - lat) * 111320, dLon = (m.lon - lon) * 111320 * Math.cos(lat * Math.PI / 180), d = Math.hypot(dLat, dLon);
    if (d < bd) { bd = d; best = m; }
  }
  return best ? { id: String(best.id), name: String(best.name || '') } : null;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Odjezdy ze zastávky; stejný spoj z více datových sad se sloučí (linka, plánovaný čas ±2 min, začátek směru). */
export function normalizeBoard(raw: any, now: number): Odjezd[] {
  const list: Odjezd[] = [];
  for (const x of raw?.stopTimes || []) {
    if (x.cancelled || x.tripCancelled || !x.place?.departure) continue;
    const cas = Date.parse(x.place.departure), plan = Date.parse(x.place.scheduledDeparture || x.place.departure);
    if (!(cas > now - 60_000)) continue;
    list.push({
      cas, plan, zpozdeni: isoD(x.place.departure, x.place.scheduledDeparture), linka: lineOf(x), druh: druhOf(String(x.mode || ''), x.place?.name, x.headsign),
      smer: String(x.headsign || ''), nastupiste: String(x.place.track || x.place.scheduledTrack || ''), zastavka: String(x.place.name || ''),
      dopravce: String(x.agencyName || ''), trip: String(x.tripId || ''), rt: !!x.realTime,
    });
  }
  list.sort((a, b) => a.plan - b.plan);
  const out: Odjezd[] = [];
  for (const x of list) {
    const i = out.findIndex(y => y.linka === x.linka && Math.abs(y.plan - x.plan) <= 120_000 && norm(y.smer).slice(0, 4) === norm(x.smer).slice(0, 4));
    if (i < 0) { out.push(x); continue; }
    const y = out[i];
    if ((x.rt && !y.rt) || (!y.nastupiste && x.nastupiste)) out[i] = { ...y, ...x, nastupiste: x.nastupiste || y.nastupiste };
  }
  return out.sort((a, b) => a.cas - b.cas);
}

export async function fetchJson(url: string, fetcher: typeof fetch = fetch) {
  const r = await fetcher(url, { headers: { 'User-Agent': UA, Referer: REFERER, Accept: 'application/json' } });
  if (!r.ok) throw new Error('Transitous HTTP ' + r.status);
  return r.json();
}
