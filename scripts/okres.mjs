// Stáhne mapová data okresu Kutná Hora z Overpass API a uloží je do public/data/okres/.
// Spouští se z GitHub Actions (.github/workflows/data.yml) nebo ručně: node scripts/okres.mjs
// Výstup: meta.json, prehled.json (celý okres, hrubě), t/<x>_<y>.json (detail ~2×2 km), poi.json, zastavky.json
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { classify, poiType, UNNAMED_OK, DEFAULT_NAME, buildTiles, mergeStops, bboxOf, TILE } from './lib/mapdata.mjs';

const OKRES = 'okres Kutná Hora';
const OUT = new URL('../public/data/okres/', import.meta.url);
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const UA = 'emhadecko-data/1.0 (https://github.com/jannovakchvaletice-glitch/emhadecko; Jan.novak.chvaletice@gmail.com)';
let AREA = ''; // nastaví se podle nalezené hranice okresu (area id = 3600000000 + id relace)

async function overpass(q, label) {
  let last;
  for (let attempt = 0; attempt < 8; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const t0 = Date.now();
      const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      const text = await r.text();
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + text.slice(0, 160).replace(/\s+/g, ' '));
      let j; try { j = JSON.parse(text); } catch { throw new Error('nečekaná odpověď: ' + text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200)); }
      if (j.remark) console.log(`${label}: poznámka Overpass: ${j.remark}`);
      if (/runtime error|timed out|out of memory/i.test(j.remark || '')) throw new Error(j.remark);
      console.log(`${label}: ${j.elements.length} prvků (${((Date.now() - t0) / 1000).toFixed(0)} s, ${url})`);
      return j.elements;
    } catch (e) { last = e; console.warn(`${label}: pokus ${attempt + 1} selhal (${e.message}), čekám…`); await new Promise(r => setTimeout(r, Math.min(180000, 30000 * (attempt + 1)))); }
  }
  throw last;
}

const ll = g => g.map(p => [p.lat, p.lon]);
// spojí lomené čáry se společnými konci do uzavřených okruhů (vnější hranice multipolygonů)
function rings(ways) {
  const segs = ways.filter(w => w && w.length > 1).map(w => w.slice()), out = [];
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  while (segs.length) {
    let cur = segs.shift(), grew = true;
    while (!same(cur[0], cur[cur.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], e = cur[cur.length - 1];
        if (same(e, s[0])) cur = cur.concat(s.slice(1));
        else if (same(e, s[s.length - 1])) cur = cur.concat(s.slice(0, -1).reverse());
        else if (same(cur[0], s[s.length - 1])) cur = s.concat(cur.slice(1));
        else if (same(cur[0], s[0])) cur = s.slice().reverse().concat(cur.slice(1));
        else continue;
        segs.splice(i, 1); grew = true; break;
      }
    }
    out.push(cur);
  }
  return out;
}
function outerRings(rel) { return rings((rel.members || []).filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry).map(m => ll(m.geometry))); }

function toFeatures(els, out) {
  for (const el of els) {
    const c = classify(el.tags); if (!c) continue;
    if (el.type === 'way' && el.geometry) out.push({ c, pts: ll(el.geometry), tags: el.tags });
    else if (el.type === 'relation') for (const r of outerRings(el)) out.push({ c, pts: r, tags: el.tags });
  }
}

async function main() {
  // 1) hranice okresu
  // hranici hledáme podle názvu; okresy mají v OSM admin_level 7, pro jistotu bereme i jinou úroveň
  const kand = await overpass(`[out:json][timeout:300];rel["boundary"="administrative"]["name"~"^(okres )?Kutná Hora$"];out tags;`, 'hledání hranice');
  for (const k of kand) console.log(`  relace ${k.id}: ${k.tags?.name} (admin_level ${k.tags?.admin_level})`);
  const vybrana = kand.find(k => k.tags?.name === OKRES && k.tags?.admin_level === '7') || kand.find(k => k.tags?.name === OKRES) || kand.find(k => k.tags?.admin_level === '7');
  if (!vybrana) throw new Error('Hranice okresu nenalezena');
  const rel = (await overpass(`[out:json][timeout:300];rel(${vybrana.id});out geom;`, 'hranice'))[0];
  AREA = `[out:json][timeout:900][maxsize:1073741824];area(${3600000000 + vybrana.id})->.a;`;
  const border = outerRings(rel);
  const bb = bboxOf(border.flat());
  const bbox = [bb[0] - 0.005, bb[1] - 0.008, bb[2] + 0.005, bb[3] + 0.008].map(v => +v.toFixed(4));
  console.log('bbox', bbox);

  // 2) mapové prvky (po skupinách, aby dotazy nepřekročily limity)
  const feats = border.map(pts => ({ c: 'H', pts, tags: {} }));
  toFeatures(await overpass(AREA + `way(area.a)["highway"~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|residential|unclassified|living_street|road|service|footway|path|pedestrian|steps|cycleway|track)$"];out geom qt;`, 'cesty'), feats);
  toFeatures(await overpass(AREA + `(way(area.a)["railway"="rail"];way(area.a)["waterway"~"^(river|stream|canal|riverbank)$"];wr(area.a)["natural"~"^(water|wood|grassland|scrub|heath)$"];wr(area.a)["landuse"~"^(forest|farmland|meadow|grass|orchard|vineyard|allotments|village_green|cemetery|reservoir|basin|industrial|railway|quarry|commercial|retail|residential)$"];wr(area.a)["leisure"~"^(park|garden|playground|pitch|recreation_ground|sports_centre|stadium)$"];);out geom qt;`, 'plochy a železnice'), feats);
  toFeatures(await overpass(AREA + `way(area.a)["building"];out geom qt;`, 'budovy'), feats);

  // 3) místa (POI)
  const poiEls = await overpass(AREA + `(nwr(area.a)["amenity"~"^(school|kindergarten|theatre|cinema|hospital|clinic|townhall|post_office|library|place_of_worship)$"];nwr(area.a)["shop"~"^(supermarket|convenience|bakery|books|toys|greengrocer|general)$"];nwr(area.a)["leisure"~"^(playground|sports_centre|stadium|ice_rink|water_park|swimming_pool)$"];nwr(area.a)["office"="government"];nwr(area.a)["historic"~"^(castle|monument|ruins|fort)$"];nwr(area.a)["tourism"~"^(museum|attraction)$"];nwr(area.a)["railway"~"^(station|halt)$"];node(area.a)["place"~"^(town|village|hamlet|suburb)$"];);out center tags qt;`, 'místa');
  const poi = [], obce = [], seen = new Set();
  for (const el of poiEls) {
    if (el.tags?.place && el.tags.name && el.type === 'node') { obce.push([el.tags.name, +el.lat.toFixed(5), +el.lon.toFixed(5), el.tags.place]); continue; }
    const t = poiType(el.tags); if (!t) continue;
    const name = el.tags.name || (UNNAMED_OK.has(t) ? DEFAULT_NAME[t] : null); if (!name) continue;
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon; if (lat == null) continue;
    const key = t + '|' + name + '|' + lat.toFixed(3) + lon.toFixed(3); if (seen.has(key)) continue; seen.add(key);
    poi.push([t, name, +lat.toFixed(5), +lon.toFixed(5)]);
  }

  // 4) zastávky
  const stEls = await overpass(AREA + `(node(area.a)["highway"="bus_stop"];node(area.a)["public_transport"="platform"];node(area.a)["railway"~"^(station|halt)$"];);out qt;`, 'zastávky');
  const stops = mergeStops(stEls.filter(e => e.tags && e.tags.name).map(e => ({ n: e.tags.name, lat: e.lat, lon: e.lon, d: [/^(station|halt)$/.test(e.tags.railway || '') || e.tags.train === 'yes' ? 'vlak' : 'bus'] })));

  // 5) dlaždice a zápis
  const { overview, tiles } = buildTiles(feats, bbox);
  await rm(OUT, { recursive: true, force: true });
  await mkdir(new URL('t/', OUT), { recursive: true });
  let bytes = 0;
  const put = async (name, obj) => { const s = JSON.stringify(obj); bytes += s.length; await writeFile(new URL(name, OUT), s); return s.length; };
  for (const [k, t] of tiles) await put('t/' + k + '.json', { v: 1, ...t });
  const ovB = await put('prehled.json', { v: 1, bbox, ...overview });
  await put('poi.json', { v: 1, poi, obce });
  await put('zastavky.json', { v: 1, st: stops });
  await put('meta.json', { v: 1, nazev: OKRES, bbox, tile: TILE, tiles: [...tiles.keys()].sort(), poi: poi.length, zastavky: stops.length, vytvoreno: new Date().toISOString(), zdroj: '© přispěvatelé OpenStreetMap (ODbL), Overpass API' });
  console.log(`hotovo: ${tiles.size} dlaždic, přehled ${(ovB / 1024).toFixed(0)} kB, celkem ${(bytes / 1048576).toFixed(1)} MB, ${poi.length} míst, ${stops.length} zastávek`);
}

main().catch(e => { console.error(e); process.exit(1); });
