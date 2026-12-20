// Zpracuje data OpenStreetMap okresů (Kutná Hora a Kolín) do public/data/okres/.
// Vstup připraví GitHub Actions (.github/workflows/data.yml) nástrojem osmium z balíku ČR od Geofabriku:
//   node scripts/okres.mjs <hranice.geojson> <okres.geojsonseq>
// Výstup: meta.json, prehled.json (celý okres, hrubě), t/<x>_<y>.json (detail ~2×2 km), poi.json, zastavky.json
import { mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { classify, poiType, UNNAMED_OK, DEFAULT_NAME, AREAS, buildTiles, mergeStops, bboxOf, TILE, encode, simplify, prejezdTyp, mostTunel, jeNastupiste, busZastavka, jePristresek, jeNavestidlo } from './lib/mapdata.mjs';

const [hraniceSoubor, dataSoubor] = process.argv.slice(2);
if (!hraniceSoubor || !dataSoubor) { console.error('Použití: node scripts/okres.mjs <hranice.geojson> <okres.geojsonseq>'); process.exit(1); }
const OUT = new URL('../public/data/okres/', import.meta.url);
const OKRES = process.env.OBLAST_NAZEV || 'okresy Kutná Hora a Kolín';

const ll = ring => ring.map(([lon, lat]) => [lat, lon]);
const outerRings = g => g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
const lines = g => g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
const center = g => {
  if (g.type === 'Point') return g.coordinates;
  const r = outerRings(g)[0] || lines(g)[0]; if (!r || !r.length) return null;
  let x = 0, y = 0; for (const [a, b] of r) { x += a; y += b; } return [x / r.length, y / r.length];
};
const isStop = t => t.highway === 'bus_stop' || t.public_transport === 'platform' || /^(station|halt)$/.test(t.railway || '');

async function main() {
  // hranice okresu
  const hr = JSON.parse(await readFile(hraniceSoubor, 'utf8'));
  const geom = hr.type === 'FeatureCollection' ? hr.features[0].geometry : hr.type === 'Feature' ? hr.geometry : hr;
  const border = outerRings(geom).map(ll);
  if (!border.length) throw new Error('Hranice oblasti chybí');
  const bb = bboxOf(border.flat());
  const bbox = [bb[0] - 0.005, bb[1] - 0.008, bb[2] + 0.005, bb[3] + 0.008].map(v => +v.toFixed(4));
  console.log('bbox', bbox);

  const feats = border.map(pts => ({ c: 'H', pts, tags: {} }));
  const poi = [], obce = [], stopsRaw = [], seen = new Set(), neel = [], koleje = [], prejezdy = [], mt = { mz: [], ms: [], tz: [], ts: [], mf: [], tf: [] }, nast = [], busz = [], pristr = [], navest = [];
  let n = 0;
  const rl = createInterface({ input: createReadStream(dataSoubor, 'utf8'), crlfDelay: Infinity });
  for await (let line of rl) {
    line = line.replace(/^\x1e/, '').trim(); if (!line) continue;
    let f; try { f = JSON.parse(line); } catch { continue; }
    const t = f.properties || {}, g = f.geometry; if (!g) continue; n++;
    if (t.name) t.name = String(t.name).replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
    // body: obce a zastávky
    if (g.type === 'Point') {
      const [lon, lat] = g.coordinates;
      if (t.place && t.name && /^(town|village|hamlet|suburb)$/.test(t.place)) obce.push([t.name, +lat.toFixed(5), +lon.toFixed(5), t.place]);
      const pt0 = prejezdTyp(t); if (pt0) prejezdy.push([+lat.toFixed(6), +lon.toFixed(6), pt0]);
      const bz = busZastavka(t); if (bz != null) busz.push([+lat.toFixed(6), +lon.toFixed(6), bz]);
      if (jeNavestidlo(t)) navest.push([+lat.toFixed(6), +lon.toFixed(6)]);
      if (isStop(t) && t.name) stopsRaw.push({ n: t.name, lat, lon, d: [/^(station|halt)$/.test(t.railway || '') || t.train === 'yes' ? 'vlak' : 'bus'] });
    }
    // nástupiště a přístřešky pro pohled z kabiny
    if (jeNastupiste(t)) for (const l of (g.type === 'Point' ? [] : g.type.includes('Polygon') ? outerRings(g) : lines(g))) nast.push([ll(l), String(t.ref || t['railway:platform:ref'] || '')]);
    if (jePristresek(t)) { const c0 = center(g); if (c0) pristr.push([+c0[1].toFixed(6), +c0[0].toFixed(6)]); }
    // místa (POI) z bodů i ploch
    const pt = poiType(t);
    if (pt) {
      const name = t.name || (UNNAMED_OK.has(pt) ? DEFAULT_NAME[pt] : null), c = center(g);
      if (name && c) { const key = pt + '|' + name + '|' + c[1].toFixed(3) + c[0].toFixed(3); if (!seen.has(key)) { seen.add(key); poi.push([pt, name, +c[1].toFixed(5), +c[0].toFixed(5)]); } }
    }
    // čáry a plochy mapy
    const c = classify(t); if (!c) continue;
    if (AREAS.has(c)) for (const r of outerRings(g)) feats.push({ c, pts: ll(r), tags: t });
    else for (const l of lines(g)) feats.push({ c, pts: ll(l), tags: t });
    // neelektrizované tratě (pro odhad motoráku na mapě)
    if (c === 'r' && t.electrified === 'no') for (const l of lines(g)) neel.push(ll(l));
    if (c === 'r') for (const l of lines(g)) koleje.push(ll(l));
    // mosty a tunely trati (r, y) a silnic (M, T, R, s) pro pohled z kabiny
    const most = mostTunel(t);
    if (most && (c === 'r' || c === 'y' || /^[MTRsf]$/.test(c))) for (const l of lines(g)) mt[(most === 'm' ? 'm' : 't') + (c === 'r' || c === 'y' ? 'z' : c === 'f' ? 'f' : 's')].push(ll(l));
  }
  console.log(`načteno ${n} prvků OSM, ${feats.length} mapových prvků`);
  const stops = mergeStops(stopsRaw);

  const { overview, tiles } = buildTiles(feats, bbox);
  await rm(OUT, { recursive: true, force: true });
  await mkdir(new URL('t/', OUT), { recursive: true });
  let bytes = 0, maxTile = 0;
  const put = async (name, obj) => { const s = JSON.stringify(obj); bytes += s.length; await writeFile(new URL(name, OUT), s); return s.length; };
  for (const [k, t] of tiles) maxTile = Math.max(maxTile, await put('t/' + k + '.json', { v: 1, ...t }));
  const ovB = await put('prehled.json', { v: 1, bbox, ...overview });
  await put('poi.json', { v: 1, poi, obce });
  await put('zastavky.json', { v: 1, st: stops });
  await put('neelektro.json', { v: 1, l: neel.map(p => encode(simplify(p, 15))) });
  const vice = viceKolejne(koleje);
  await put('vicekolej.json', { v: 1, l: vice.map(p => encode(simplify(p, 10))) });
  await put('krajina.json', { v: 2, p: prejezdy, ...Object.fromEntries(Object.entries(mt).map(([k, a]) => [k, a.map(p => encode(simplify(p, 2)))])),
    np: nast.map(([p, ref]) => [encode(simplify(p, 1)), ref]), bz: busz, ps: pristr, nv: navest });
  console.log(`nástupiště ${nast.length}, zastávky autobusu ${busz.length} (s přístřeškem ${busz.filter(b => b[2].includes('s')).length}), přístřešky ${pristr.length}, návěstidla ${navest.length}, lávky ${mt.mf.length}, podchody ${mt.tf.length}`);
  console.log(`přejezdy: ${prejezdy.length} (${['Z', 'S', 'K', '?'].map(k => k + ' ' + prejezdy.filter(p => p[2] === k).length).join(', ')}), mosty trati ${mt.mz.length}, mosty silnic ${mt.ms.length}, tunely ${mt.tz.length + mt.ts.length}`);
  console.log(`neelektrizované tratě: ${neel.length} úseků, víc kolejí vedle sebe: ${vice.length} úseků`);
  await put('meta.json', { v: 1, nazev: OKRES, bbox, tile: TILE, tiles: [...tiles.keys()].sort(), poi: poi.length, zastavky: stops.length, vytvoreno: new Date().toISOString(), zdroj: '© přispěvatelé OpenStreetMap (ODbL), balík Geofabrik' });
  console.log(`hotovo: ${tiles.size} dlaždic (největší ${(maxTile / 1024).toFixed(0)} kB), přehled ${(ovB / 1024).toFixed(0)} kB, celkem ${(bytes / 1048576).toFixed(1)} MB, ${poi.length} míst, ${obce.length} obcí, ${stops.length} zastávek`);
}

// Úseky, kde vedle koleje vede další souběžná kolej (dvoukolejné a vícekolejné tratě, stanice).
// V OpenStreetMap se v ČR každá kolej kreslí zvlášť, takže stačí najít souběžnou kolej 3–9 m vedle.
function viceKolejne(linie) {
  const lat0 = 50, kx = Math.cos(lat0 * Math.PI / 180) * 111320, ky = 111320, G = 50;
  const xy = ([la, lo]) => [lo * kx, la * ky];
  const segs = [], mriz = new Map();
  linie.forEach((l, li) => { for (let i = 1; i < l.length; i++) { const a = xy(l[i - 1]), b = xy(l[i]); const sg = { li, a, b }; segs.push(sg);
    for (const [x, y] of [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]) { const k = Math.floor(x / G) + ',' + Math.floor(y / G); let m = mriz.get(k); if (!m) mriz.set(k, m = new Set()); m.add(sg); } } });
  const vzd = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy); };
  const out = []; let beh = null;
  linie.forEach((l, li) => {
    beh = null;
    for (let i = 1; i < l.length; i++) {
      const a = xy(l[i - 1]), b = xy(l[i]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = [b[0] - a[0], b[1] - a[1]], dl = Math.hypot(...d) || 1;
      let souběh = false;
      for (let gx = -1; gx <= 1 && !souběh; gx++) for (let gy = -1; gy <= 1 && !souběh; gy++) {
        const c = mriz.get((Math.floor(m[0] / G) + gx) + ',' + (Math.floor(m[1] / G) + gy)); if (!c) continue;
        for (const sg of c) { if (sg.li === li) continue; const e = [sg.b[0] - sg.a[0], sg.b[1] - sg.a[1]], el = Math.hypot(...e) || 1;
          if (Math.abs((d[0] * e[0] + d[1] * e[1]) / dl / el) < 0.94) continue; const v = vzd(m, sg.a, sg.b); if (v > 2.5 && v < 9) { souběh = true; break; } }
      }
      if (souběh) { if (!beh) { beh = [l[i - 1]]; out.push(beh); } beh.push(l[i]); } else beh = null;
    }
  });
  return out.filter(p => p.length > 1);
}

main().catch(e => { console.error(e); process.exit(1); });
