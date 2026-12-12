// Z hranic exportovaných nástrojem osmium vybere zadané okresy a spojí je do jedné oblasti (MultiPolygon).
// Výsledek slouží pro výřez dat (osmium extract -p) i jako hranice mapy ve scripts/okres.mjs.
//   node scripts/hranice.mjs <hranice.geojson> <oblast.geojson> "okres Kutná Hora" "okres Kolín" "Chvaletice|8"
// „název|úroveň“ vybere jen hranici dané admin_level (obec = 8), aby se nespletla se stejnojmenným katastrem (10)
import { readFile, writeFile } from 'node:fs/promises';

const [vstup, vystup, ...nazvy] = process.argv.slice(2);
if (!vstup || !vystup || !nazvy.length) { console.error('Použití: node scripts/hranice.mjs <hranice.geojson> <oblast.geojson> <název okresu>…'); process.exit(1); }

const data = JSON.parse(await readFile(vstup, 'utf8'));
const feats = data.type === 'FeatureCollection' ? data.features : [data];
const polygony = [];
for (const spec of nazvy) {
  const [nazev, uroven] = spec.split('|');
  const f = feats.find(f => f.properties?.name === nazev && (!uroven || String(f.properties?.admin_level) === uroven) && /^(Polygon|MultiPolygon)$/.test(f.geometry?.type));
  if (!f) { console.error(`Hranice „${nazev}“ v datech chybí. Nalezené názvy: ${feats.map(f => f.properties?.name).filter(Boolean).slice(0, 30).join(', ')}`); process.exit(1); }
  const g = f.geometry;
  polygony.push(...(g.type === 'Polygon' ? [g.coordinates] : g.coordinates));
  console.log(`${nazev}: ${g.type === 'Polygon' ? 1 : g.coordinates.length} plocha/y`);
}
await writeFile(vystup, JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: nazvy.join(' + ') }, geometry: { type: 'MultiPolygon', coordinates: polygony } }] }));
console.log(`oblast uložena: ${polygony.length} ploch`);
