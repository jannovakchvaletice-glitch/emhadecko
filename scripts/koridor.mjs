// Pás mapy podél vlakové trati (např. Roztoky u Jilemnice – Kolín): tvar trati ze skutečného spoje v Transitous,
// kolem něj pás o zadané šířce. Výsledek (GeoJSON Polygon) se v scripts/hranice.mjs sloučí s okresy.
//   node scripts/koridor.mjs <vystup.geojson>
// Když Transitous neodpoví, použije se tvar uložený z minulého běhu (scripts/koridor-trasa.json).
import { readFile, writeFile } from 'node:fs/promises';
import { buffer } from '@turf/buffer';
import { simplify } from '@turf/simplify';
import { lineString } from '@turf/helpers';

const TRATE = [
  { nazev: 'trať Roztoky u Jilemnice – Kolín', z: [50.554512, 15.489874], do: [50.025, 15.2144], sirkaKm: 1.2 },
];
const UA = 'emhadecko/1.0 (+https://github.com/jannovakchvaletice-glitch/emhadecko; Jan.novak.chvaletice@gmail.com)';
const CACHE = new URL('./koridor-trasa.json', import.meta.url);

function decode(s, pr = 6) {
  const f = 10 ** pr, pts = []; let i = 0, la = 0, lo = 0;
  while (i < s.length) {
    for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const v = r & 1 ? ~(r >> 1) : r >> 1; if (k) lo += v; else la += v; }
    pts.push([la / f, lo / f]);
  }
  return pts;
}
// tvar trati: přímý vlak (bez přestupu) v pracovní den ráno; souřadnice [lon, lat]
async function tvarTrati(t) {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7)); d.setUTCHours(5, 0, 0, 0);   // příští pondělí
  const url = `https://api.transitous.org/api/v5/plan?fromPlace=${t.z}&toPlace=${t.do}&time=${d.toISOString()}&transitModes=RAIL&numItineraries=8&language=cs`;
  const r = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://github.com/jannovakchvaletice-glitch/emhadecko' } });
  if (!r.ok) throw new Error('Transitous HTTP ' + r.status);
  const j = await r.json();
  const it = (j.itineraries || []).find(i => i.transfers === 0) || (j.itineraries || [])[0];
  if (!it) throw new Error('žádné spojení');
  const pts = it.legs.filter(l => l.mode !== 'WALK').flatMap(l => decode(l.legGeometry.points, l.legGeometry.precision || 6));
  if (pts.length < 10) throw new Error('krátký tvar');
  console.log(`${t.nazev}: ${it.legs.filter(l => l.mode !== 'WALK').map(l => l.displayName).join(' + ')}, ${pts.length} bodů`);
  return pts.map(([la, lo]) => [+lo.toFixed(5), +la.toFixed(5)]);
}

const vystup = process.argv[2];
if (!vystup) { console.error('Použití: node scripts/koridor.mjs <vystup.geojson>'); process.exit(1); }
let cache = {}; try { cache = JSON.parse(await readFile(CACHE, 'utf8')); } catch { /* první běh */ }
const features = [];
for (const t of TRATE) {
  let coords;
  try { coords = await tvarTrati(t); cache[t.nazev] = coords; }
  catch (e) { coords = cache[t.nazev]; console.log(`${t.nazev}: Transitous neodpověděl (${e.message}), ${coords ? 'použit uložený tvar' : 'tvar chybí'}`); }
  if (!coords) continue;
  const line = simplify(lineString(coords), { tolerance: 0.0002, highQuality: false });
  const pas = buffer(line, t.sirkaKm, { units: 'kilometers', steps: 6 });
  pas.properties = { name: t.nazev };
  features.push(pas);
}
await writeFile(CACHE, JSON.stringify(cache));
await writeFile(vystup, JSON.stringify({ type: 'FeatureCollection', features }));
console.log(`koridory: ${features.length}`);
