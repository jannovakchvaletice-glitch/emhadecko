// Převede výřez Kutné Hory z projektu Stihnu to? (mapa-kh.json) do formátu dlaždic emhadecka.
// Slouží jako záloha, dokud nejsou stažená data celého okresu.
// Použití: node scripts/demo-kh.mjs <cesta k mapa-kh.json>
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { decode, buildTiles, TILE } from './lib/mapdata.mjs';

const src = process.argv[2];
if (!src) { console.error('Použití: node scripts/demo-kh.mjs <mapa-kh.json>'); process.exit(1); }
const OUT = new URL('../public/data/demo-kh/', import.meta.url);
const j = JSON.parse(await readFile(src, 'utf8'));
const ok = p => p.length > 1 && p.every(q => q[0] > 40 && q[0] < 60 && q[1] > 5 && q[1] < 30);
const feats = [];
for (const [c, arr] of Object.entries(j.l)) for (const s of arr) { try { const pts = decode(s); if (ok(pts)) feats.push({ c, pts, tags: {} }); } catch { /* poškozený záznam */ } }
const bbox = j.bbox;
const { overview, tiles } = buildTiles(feats, bbox);
await rm(OUT, { recursive: true, force: true });
await mkdir(new URL('t/', OUT), { recursive: true });
for (const [k, t] of tiles) await writeFile(new URL('t/' + k + '.json', OUT), JSON.stringify({ v: 1, ...t }));
await writeFile(new URL('prehled.json', OUT), JSON.stringify({ v: 1, bbox, ...overview }));
await writeFile(new URL('poi.json', OUT), JSON.stringify({ v: 1, poi: [] }));
await writeFile(new URL('zastavky.json', OUT), JSON.stringify({ v: 1, st: j.st.map(([n, la, lo]) => [n, la, lo, 'vlak']) }));
await writeFile(new URL('meta.json', OUT), JSON.stringify({ v: 1, nazev: 'Kutná Hora (výřez)', ukazka: true, bbox, tile: TILE, tiles: [...tiles.keys()].sort(), vytvoreno: new Date().toISOString(), zdroj: '© přispěvatelé OpenStreetMap (ODbL)' }));
console.log(`${feats.length} prvků → ${tiles.size} dlaždic`);
