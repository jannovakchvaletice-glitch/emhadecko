// Živý provoz v okresech Kutná Hora a Kolín: dotaz na Transitous (MOTIS v5/map/trips), převod a odstranění duplicit.
// Čisté funkce bez síťového přístupu jsou testované v test/provoz.test.mts.

// výřez okresů Kutná Hora a Kolín, Chvaletic, Kojic a trati do Roztok u Jilemnice s rezervou (s, w, n, e); po stažení dat lze zpřesnit podle public/data/okres/meta.json
export const BBOX = [49.66, 14.70, 50.59, 15.62] as const;
// MOTIS podle „zoom“ vybírá, které spoje vrací; 14 je hodnota ověřená v /mapa projektu Stihnu to?
export const ZOOM = 14;
export const TRANSITOUS = 'https://api.transitous.org/api/';
export const UA = 'emhadecko/1.0 (+https://github.com/jannovakchvaletice-glitch/emhadecko; emhadecko@gmail.com)';
export const REFERER = 'https://github.com/jannovakchvaletice-glitch/emhadecko';

export type Druh = 'vlak' | 'bus' | 'mhd';
export interface Usek { odj: number; prij: number; z: string; do: string; zp: number | null; g: string }
export interface Spoj {
  id: string;        // tripId
  linka: string;     // označení linky pro štítek („S28“, „705“, „1“ u MHD)
  nazev: string;     // celý název ze zdroje („S28 (Os 19217)“, „MHD 1“)
  druh: Druh;
  rt: boolean;       // údaje v reálném čase
  useky: Usek[];     // úseky od zastávky k zastávce, seřazené podle času
}

export function tripsUrl(now: number, bbox: readonly number[] = BBOX): string {
  const s = new Date(now - 60_000).toISOString(), e = new Date(now + 900_000).toISOString();
  return `${TRANSITOUS}v5/map/trips?zoom=${ZOOM}&min=${bbox[0]},${bbox[1]}&max=${bbox[2]},${bbox[3]}&startTime=${encodeURIComponent(s)}&endTime=${encodeURIComponent(e)}`;
}

const RAIL = /RAIL|SUBURBAN|LONG_DISTANCE|HIGHSPEED|NIGHT_RAIL/;
const CITY = /TRAM|TROLLEY|SUBWAY|METRO|FUNICULAR|CABLE/;
// úseky delší než 45 min (dálkové spoje bez mezilehlých zastávek) by dávaly nesmyslné polohy
const MAX_USEK = 45 * 60_000;

// PID označuje městské linky „MHD 1“, „MHD 2“… (Kutná Hora); MHD Kolín přichází z celostátních dat JDF
// jen s jedno- či dvoumístným číslem („1“, „4“), kdežto příměstské linky mají tři a více číslic
export function druhOf(mode: string, nazev = ''): Druh {
  if (RAIL.test(mode)) return 'vlak';
  if (CITY.test(mode) || /^MHD\b/i.test(nazev) || (/BUS/.test(mode) && /^\d{1,2}$/.test(nazev.trim()))) return 'mhd';
  return 'bus';
}
export function linkaOf(nazev: string): string {
  const base = nazev.split(' (')[0].trim();
  return base.replace(/^MHD\s+/i, '') || '?';
}
export const lineOf = (t: any) => (String(t?.routeShortName || '') || String(t?.displayName || '?').split(' (')[0]).trim() || '?';
const isoD = (t?: string, s?: string) => (t && s ? Math.round((Date.parse(t) - Date.parse(s)) / 60000) : null);
// číslo vlaku: „R9 (R 980)“ → 980, „IC 114 Cracovia“ → 114, tripId PID „…cz-PID_1028_19217_…“ → 19217
export function trainNum(t: any): string {
  const d = String(t?.displayName || ''), id = String(t?.tripId || '');
  const m = d.match(/\((?:[A-Za-z]{1,4}\s*)?(\d{2,6})\)/) || d.match(/^[A-Za-z]{1,4}\s(\d{2,6})\b/) || id.match(/cz-PID_\d+_(\d{2,6})_/);
  return m ? m[1] : '';
}

/* ---------- geometrie na serveru (poloha spoje v čase) ---------- */
function decode(s: string, pr = 5): [number, number][] {
  const f = 10 ** pr, pts: [number, number][] = []; let i = 0, la = 0, lo = 0;
  while (i < s.length) {
    for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const v = r & 1 ? ~(r >> 1) : r >> 1; if (k) lo += v; else la += v; }
    pts.push([la / f, lo / f]);
  }
  return pts;
}
const distM = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));
function pointAlong(pts: [number, number][], f: number): [number, number] | null {
  if (!pts.length) return null; if (pts.length === 1) return pts[0];
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distM(pts[i - 1], pts[i]));
  const d = Math.max(0, Math.min(1, f)) * cum[cum.length - 1];
  let i = 1; while (i < pts.length - 1 && cum[i] < d) i++;
  const t = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1), a = pts[i - 1], b = pts[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
/** Poloha spoje v čase t: jede po úseku, stojí v zastávce mezi úseky; null = ještě nevyjel nebo už dojel. */
export function polohaSpoje(s: Spoj, t: number): { p: [number, number]; stoji: boolean } | null {
  const u = s.useky; if (!u.length || t < u[0].odj || t > u[u.length - 1].prij + 60_000) return null;
  for (let i = 0; i < u.length; i++) {
    if (t >= u[i].odj && t <= u[i].prij) { const p = pointAlong(decode(u[i].g), (t - u[i].odj) / ((u[i].prij - u[i].odj) || 1)); return p && { p, stoji: false }; }
    if (t > u[i].prij && (i === u.length - 1 || t < u[i + 1].odj)) { const g = decode(u[i].g); return g.length ? { p: g[g.length - 1], stoji: true } : null; }
  }
  return null;
}
const inBox = (p: [number, number], b: readonly number[] = BBOX) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
// stejná zastávka v různých datových sadách („Čáslav,aut.st.“ × „Čáslav,autobusové stanoviště“): společný začátek skoro celého kratšího názvu
const podobne = (a: string, b: string) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i >= Math.min(a.length, b.length) - 3; };
const normName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/hlavni nadrazi|hl\.?\s*n\.?/g, 'hln').replace(/[^a-z0-9]/g, '');

/**
 * Převod odpovědi map/trips na spoje. Úseky téhož tripId se spojí do jednoho spoje;
 * stejný spoj z více datových sad (PID × CZPTT × JDF) se pozná podle čísla vlaku,
 * nebo podle linky a polohy, a zůstane jen jednou.
 */
export function normalize(raw: unknown, now: number): Spoj[] {
  if (!Array.isArray(raw)) return [];
  const byTrip = new Map<string, Spoj & { num: string; sodj: number }>();
  for (const x of raw as any[]) {
    const t = x?.trips?.[0]; if (!t?.tripId || typeof x.polyline !== 'string') continue;
    const odj = Date.parse(x.departure), prij = Date.parse(x.arrival);
    if (!(prij >= odj) || prij - odj > MAX_USEK) continue;
    const nazev = String(t.displayName || t.routeShortName || '?');
    let s = byTrip.get(t.tripId);
    if (!s) byTrip.set(t.tripId, s = { id: t.tripId, linka: linkaOf(nazev), nazev, druh: druhOf(String(x.mode || ''), nazev), rt: false, useky: [], num: '', sodj: Infinity });
    if (RAIL.test(String(x.mode))) s.num = s.num || trainNum(t);
    s.rt ||= !!x.realTime;
    s.sodj = Math.min(s.sodj, Date.parse(x.scheduledDeparture || x.departure));
    s.useky.push({ odj, prij, z: String(x.from?.name || ''), do: String(x.to?.name || ''), zp: isoD(x.departure, x.scheduledDeparture), g: x.polyline });
  }
  const cand: { s: Spoj & { num: string; sodj: number }; pos: [number, number] | null; z0: string; kam: string }[] = [];
  for (const s of byTrip.values()) {
    s.useky.sort((a, b) => a.odj - b.odj);
    const last = s.useky[s.useky.length - 1];
    if (last.prij < now - 60_000 || s.useky[0].odj > now + 900_000) continue;
    // spoj musí v okresu (výřezu) aspoň chvíli být
    if (!s.useky.some(u => decode(u.g).some(p => inBox(p)))) continue;
    const q = polohaSpoje(s, now) ?? polohaSpoje(s, s.useky[0].odj);
    // kam vozidlo právě jede: cíl aktuálního úseku (rozliší spoje téže linky v opačných směrech)
    const ted = s.useky.find(u => now >= u.odj && now <= u.prij) || s.useky.find(u => u.odj > now) || last;
    cand.push({ s, pos: q ? q.p : null, z0: normName(s.useky[0].z), kam: normName(ted.do) });
  }
  // pořadí: s údaji v reálném čase, s číslem vlaku v názvu, pak stabilně podle id (aby se při obnovení nestřídaly kopie)
  cand.sort((a, b) => (+b.s.rt - +a.s.rt) || (+/\(/.test(b.s.nazev) - +/\(/.test(a.s.nazev)) || (a.s.id < b.s.id ? -1 : 1));
  const keep: typeof cand = [];
  for (const c of cand) {
    const dup = keep.some(k => {
      if (k.s.druh !== c.s.druh) return false;
      if (k.s.num && c.s.num) return k.s.num === c.s.num;
      if (k.s.linka.toLowerCase() !== c.s.linka.toLowerCase()) return false;
      if (k.pos && c.pos) return distM(k.pos, c.pos) < (c.s.druh === 'vlak' ? 1500 : 700) && Math.abs(k.s.sodj - c.s.sodj) < 30 * 60_000 && podobne(k.kam, c.kam);
      return podobne(k.z0, c.z0) && Math.abs(k.s.sodj - c.s.sodj) <= 120_000;
    });
    if (!dup) keep.push(c);
  }
  return keep.map(({ s: { num, sodj, ...s } }) => s).sort((a, b) => a.useky[0].odj - b.useky[0].odj);
}

const LIMIT_MS = 12_000;   // pomalý zdroj nesmí zdržovat hráče; pak se použijí záložní data nebo hláška
export async function fetchVozidla(now = Date.now(), fetcher: typeof fetch = fetch): Promise<Spoj[]> {
  const r = await fetcher(tripsUrl(now), { headers: { 'User-Agent': UA, Referer: REFERER, Accept: 'application/json' }, signal: AbortSignal.timeout(LIMIT_MS) });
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
export const stoptimesUrl = (stopId: string, n = 16, cas?: number) => `${TRANSITOUS}v5/stoptimes?stopId=${encodeURIComponent(stopId)}&n=${n}&radius=150&language=cs` + (cas ? `&time=${encodeURIComponent(new Date(cas).toISOString())}` : '');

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
      cas, plan, zpozdeni: isoD(x.place.departure, x.place.scheduledDeparture), linka: linkaOf(String(x.displayName || '') || lineOf(x)), druh: druhOf(String(x.mode || ''), String(x.displayName || x.routeShortName || '')),
      smer: String(x.headsign || x.tripTo?.name || ''), nastupiste: String(x.place.track || x.place.scheduledTrack || ''), zastavka: String(x.place.name || ''),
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
  const r = await fetcher(url, { headers: { 'User-Agent': UA, Referer: REFERER, Accept: 'application/json' }, signal: AbortSignal.timeout(LIMIT_MS) });
  if (!r.ok) throw new Error('Transitous HTTP ' + r.status);
  return r.json();
}

/* ---------- celá trasa spoje (v5/trip) ---------- */
export interface Zastavka { n: string; lat: number; lon: number; prij: number | null; odj: number | null; zp: number | null; nast: string }
export interface Trasa { linka: string; nazev: string; druh: Druh; smer: string; rt: boolean; zastavky: Zastavka[]; g: string; pr: number; cislo?: string; dopravce?: string }

export const tripUrl = (tripId: string) => `${TRANSITOUS}v5/trip?tripId=${encodeURIComponent(tripId)}&language=cs`;
const ms = (s?: string) => (s ? Date.parse(s) : null);
const zast = (p: any): Zastavka => ({
  n: String(p?.name || ''), lat: +p?.lat, lon: +p?.lon, prij: ms(p?.arrival), odj: ms(p?.departure),
  zp: isoD(p?.departure || p?.arrival, p?.scheduledDeparture || p?.scheduledArrival), nast: String(p?.track || p?.scheduledTrack || ''),
});

export function normalizeTrip(raw: any): Trasa | null {
  const l = raw?.legs?.find((x: any) => x.mode !== 'WALK'); if (!l) return null;
  const nazev = String(l.displayName || l.routeShortName || '?');
  return {
    linka: linkaOf(nazev), nazev, druh: druhOf(String(l.mode || ''), nazev), smer: String(l.headsign || l.tripTo?.name || ''), rt: !!l.realTime,
    zastavky: [l.from, ...(l.intermediateStops || []), l.to].filter(Boolean).map(zast),
    g: String(l.legGeometry?.points || ''), pr: Number(l.legGeometry?.precision || 6),
    cislo: String(l.tripShortName || ''), dopravce: String(l.agencyName || ''),
  };
}

/* ---------- vyhledání spojení (v5/plan) ---------- */
export interface PlanUsek { pesky: boolean; z: string; do: string; zLat: number; zLon: number; doLat: number; doLon: number; odj: number; prij: number; zp: number | null;
  linka?: string; nazev?: string; druh?: Druh; smer?: string; trip?: string; zastavek?: number; metru?: number; g: string; pr: number }
export interface Spojeni { odj: number; prij: number; prestupy: number; useky: PlanUsek[] }

export function planUrl(z: [number, number], k: [number, number], cas: number, prijezd: boolean) {
  return `${TRANSITOUS}v5/plan?fromPlace=${z[0]},${z[1]}&toPlace=${k[0]},${k[1]}&time=${encodeURIComponent(new Date(cas).toISOString())}` +
    `&arriveBy=${prijezd}&numItineraries=5&maxPreTransitTime=900&maxPostTransitTime=900&language=cs`;
}

export function normalizePlan(raw: any): Spojeni[] {
  const out: Spojeni[] = [];
  for (const it of raw?.itineraries || []) {
    const legs = (it.legs || []).filter((l: any) => l.mode !== 'BIKE' && l.mode !== 'CAR');
    if (legs.some((l: any) => l.cancelled)) continue;
    const useky: PlanUsek[] = legs.map((l: any) => {
      const base = { z: String(l.from?.name || ''), do: String(l.to?.name || ''), zLat: +l.from?.lat, zLon: +l.from?.lon, doLat: +l.to?.lat, doLon: +l.to?.lon,
        odj: Date.parse(l.startTime), prij: Date.parse(l.endTime), zp: isoD(l.startTime, l.scheduledStartTime), g: String(l.legGeometry?.points || ''), pr: Number(l.legGeometry?.precision || 6) };
      if (l.mode === 'WALK') return { pesky: true, ...base, metru: Math.round(l.distance || 0) };
      const nazev = String(l.displayName || l.routeShortName || '?');
      return { pesky: false, ...base, linka: linkaOf(nazev), nazev, druh: druhOf(String(l.mode || ''), nazev), smer: String(l.headsign || l.tripTo?.name || ''), trip: String(l.tripId || ''), zastavek: (l.intermediateStops || []).length + 1 };
    });
    if (!useky.some(u => !u.pesky)) continue;
    out.push({ odj: Date.parse(it.startTime), prij: Date.parse(it.endTime), prestupy: Number(it.transfers || 0), useky });
  }
  return out.sort((a, b) => a.prij - b.prij || b.odj - a.odj);
}

/* ---------- pěší trasa (v5/plan, jen chůze) ---------- */
// Transitous u kroků chůze vrací ulici a tvar, ale směr odbočení jen jako „CONTINUE“ – odbočky se proto
// počítají z tvaru trasy: úhel mezi směrem na konci jedné ulice a na začátku další.
export type Otocka = 'start' | 'rovne' | 'mirne-vlevo' | 'mirne-vpravo' | 'vlevo' | 'vpravo' | 'ostre-vlevo' | 'ostre-vpravo';
export interface PesiKrok { ulice: string; metru: number; otocka: Otocka; lat: number; lon: number }
export interface PesiTrasa { metru: number; sekund: number; g: string; pr: number; kroky: PesiKrok[] }

export function pesiUrl(z: [number, number], k: [number, number], cas: number) {
  return `${TRANSITOUS}v5/plan?fromPlace=${z[0]},${z[1]}&toPlace=${k[0]},${k[1]}&time=${encodeURIComponent(new Date(cas).toISOString())}` +
    `&directModes=WALK&transitModes=WALK&maxDirectTime=5400&numItineraries=1&language=cs`;
}
const smerovka = (a: [number, number], b: [number, number]) =>
  Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI;   // 0 = sever, 90 = východ
// směr na konci / začátku úseku: bod ~15 m od zlomu, aby drobné zalomení chodníku nemátlo
function smerKonec(p: [number, number][], odKonce: boolean): number | null {
  if (p.length < 2) return null;
  const pts = odKonce ? [...p].reverse() : p, a = pts[0];
  let b = pts[1];
  for (const q of pts.slice(1)) { b = q; if (distM(a, q) >= 15) break; }
  const s = smerovka(a, b);
  return odKonce ? (s + 180) % 360 : s;
}
export function otockaZUhlu(d: number): Otocka {
  const u = ((d + 540) % 360) - 180;          // -180…180, kladné = doprava
  const a = Math.abs(u), s = u > 0 ? 'vpravo' : 'vlevo';
  if (a < 25) return 'rovne';
  if (a < 60) return `mirne-${s}` as Otocka;
  if (a < 135) return s as Otocka;
  return `ostre-${s}` as Otocka;
}
export function normalizePesky(raw: any): PesiTrasa | null {
  const d = raw?.direct?.[0]; const l = d?.legs?.find((x: any) => x.mode === 'WALK'); if (!l) return null;
  // sloučit po sobě jdoucí kroky stejné ulice (bezejmenné = „cesta“)
  const useky: { ulice: string; metru: number; pts: [number, number][] }[] = [];
  for (const s of l.steps || []) {
    const ulice = String(s.streetName || '').trim();
    let pts: [number, number][] = []; try { pts = decode(String(s.polyline?.points || ''), Number(s.polyline?.precision || 6)); } catch { /* bez tvaru */ }
    const posl = useky[useky.length - 1];
    if (posl && (posl.ulice === ulice || +s.distance < 8)) { posl.metru += +s.distance || 0; posl.pts.push(...pts); }
    else useky.push({ ulice, metru: +s.distance || 0, pts });
  }
  const kroky: PesiKrok[] = [];
  useky.forEach((u, i) => {
    if (!u.pts.length) return;
    let otocka: Otocka = 'start';
    if (i > 0) {
      const a = smerKonec(useky[i - 1].pts, true), b = smerKonec(u.pts, false);
      otocka = a == null || b == null ? 'rovne' : otockaZUhlu(b - a);
    }
    const [lat, lon] = u.pts[0];
    // rovně do jiné ulice s krátkým předchozím úsekem nemá smysl hlásit zvlášť – sloučit
    const prev = kroky[kroky.length - 1];
    if (prev && otocka === 'rovne' && !u.ulice) { prev.metru += u.metru; return; }
    kroky.push({ ulice: u.ulice, metru: Math.round(u.metru), otocka, lat: +lat.toFixed(6), lon: +lon.toFixed(6) });
  });
  return { metru: Math.round(+l.distance || kroky.reduce((a, k) => a + k.metru, 0)), sekund: Math.round(+d.duration || +l.duration || 0),
    g: String(l.legGeometry?.points || ''), pr: Number(l.legGeometry?.precision || 6), kroky };
}
