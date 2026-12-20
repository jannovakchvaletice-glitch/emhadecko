// Zpracování mapových dat: třídění prvků OSM, zjednodušení, kódování a dělení do dlaždic.
// Používá ho skript okresu (scripts/okres.mjs) i převod ukázkových dat (scripts/demo-kh.mjs).

/* ---------- třídy mapových prvků ----------
   M hlavní silnice, T silnice II./III. třídy, R místní ulice, s obslužné cesty,
   f chodníky a polní cesty, r železnice, w vodní toky, A vodní plochy, F les,
   G tráva a sady, Z pole, P parky a hřiště, I průmysl, U obchod a služby,
   L bydlení, b budovy, H hranice okresu, y vedlejší a seřaďovací koleje */
export const CLASSES = ['M', 'T', 'R', 's', 'f', 'r', 'y', 'w', 'A', 'F', 'G', 'Z', 'P', 'I', 'U', 'L', 'b', 'H'];
export const AREAS = new Set(['A', 'F', 'G', 'Z', 'P', 'I', 'U', 'L', 'b']);

export function classify(t) {
  if (!t) return null;
  const h = t.highway;
  if (h) {
    if (/^(motorway|trunk|primary)(_link)?$/.test(h)) return 'M';
    if (/^(secondary|tertiary)(_link)?$/.test(h)) return 'T';
    if (/^(residential|unclassified|living_street|road)$/.test(h)) return 'R';
    if (h === 'service') return 's';
    if (/^(footway|path|pedestrian|steps|cycleway|track|bridleway)$/.test(h)) return 'f';
    return null;
  }
  if (t.railway === 'rail') return /^(siding|yard|spur|crossover)$/.test(t.service || '') ? 'y' : 'r';
  if (t.building) return 'b';
  if (/^(river|stream|canal)$/.test(t.waterway || '')) return 'w';
  if (t.natural === 'water' || t.waterway === 'riverbank' || /^(reservoir|basin)$/.test(t.landuse || '')) return 'A';
  if (t.landuse === 'forest' || t.natural === 'wood') return 'F';
  if (t.landuse === 'farmland') return 'Z';
  if (/^(meadow|grass|orchard|vineyard|allotments|village_green|cemetery)$/.test(t.landuse || '') || /^(grassland|scrub|heath)$/.test(t.natural || '')) return 'G';
  if (/^(park|garden|playground|pitch|recreation_ground|sports_centre|stadium)$/.test(t.leisure || '')) return 'P';
  if (/^(industrial|railway|quarry)$/.test(t.landuse || '')) return 'I';
  if (/^(commercial|retail)$/.test(t.landuse || '')) return 'U';
  if (t.landuse === 'residential') return 'L';
  return null;
}

/* ---------- místa (POI) ---------- */
/* ---------- krajina pro pohled z kabiny: přejezdy, mosty, tunely ---------- */
// zabezpečení železničního přejezdu podle značek OSM: Z závory, S světla (výstražník), K jen výstražný kříž, ? neznámé
export function prejezdTyp(t) {
  if (!t || t.railway !== 'level_crossing') return null;
  const b = t['crossing:barrier'], l = t['crossing:light'];
  if (b && /^(yes|full|half|double_half|gate|gates)$/.test(b)) return 'Z';
  if (l === 'yes' || t['crossing:activation'] === 'automatic' || t.crossing === 'traffic_signals') return 'S';
  if (b === 'no' || l === 'no' || t.crossing === 'uncontrolled' || t.crossing === 'unmarked') return 'K';
  return '?';
}
// most ('m') nebo tunel ('t') na trati či silnici; propustky vodních toků a průjezdy budovami se nepočítají
export function mostTunel(t) {
  if (!t) return null;
  if (t.bridge && t.bridge !== 'no') return 'm';
  if (t.tunnel === 'yes') return 't';
  return null;
}

// budova pro pohled z kabiny: druh + počet podlaží + tvar střechy, např. „d2g“ (rodinný dům, 2 podlaží, sedlová)
// druh: d rodinný dům, p bytový dům, k kostel, n nádražní budova, h hala/sklad/zemědělská, g garáž/kůlna, o veřejná/obchodní, y jiná
export function budovaInfo(t) {
  if (!t || !t.building) return '';
  const b = t.building, a = t.amenity;
  const druh = /^(church|chapel|cathedral)$/.test(b) || a === 'place_of_worship' ? 'k'
    : b === 'train_station' || t.railway === 'station' ? 'n'
    : /^(house|detached|semidetached_house|terrace|bungalow|farm|cabin)$/.test(b) ? 'd'
    : /^(apartments|residential|dormitory)$/.test(b) ? 'p'
    : /^(industrial|warehouse|barn|farm_auxiliary|agricultural|hangar|manufacture|storage_tank|greenhouse|cowshed|stable)$/.test(b) ? 'h'
    : /^(garage|garages|shed|carport|hut|roof)$/.test(b) ? 'g'
    : /^(commercial|retail|office|school|public|civic|hospital|kindergarten|university|government|hotel|supermarket|sports_hall)$/.test(b) ? 'o' : 'y';
  const lv = parseInt(t['building:levels'], 10), patra = lv > 0 && lv < 40 ? String(lv) : '';
  const rs = t['roof:shape'], str = rs === 'flat' ? 'f' : rs === 'gabled' ? 'g' : /^(hipped|half-hipped|pyramidal)$/.test(rs || '') ? 'h' : '';
  return druh + patra + str;
}
// nástupiště vlaku (čára nebo plocha)
export function jeNastupiste(t) { return !!t && (t.railway === 'platform' || (t.public_transport === 'platform' && (t.train === 'yes' || t.railway === 'platform'))); }
// zastávka autobusu (bod) a její vybavení: s přístřešek, b lavička
export function busZastavka(t) {
  if (!t || !(t.highway === 'bus_stop' || (t.public_transport === 'platform' && t.bus === 'yes'))) return null;
  return (t.shelter === 'yes' ? 's' : '') + (t.bench === 'yes' ? 'b' : '');
}
// přístřešek pro cestující
export function jePristresek(t) { return !!t && t.amenity === 'shelter' && (t.shelter_type === 'public_transport' || !t.shelter_type); }
// hlavní návěstidlo (vjezdové, odjezdové, cestové …)
export function jeNavestidlo(t) { return !!t && t.railway === 'signal' && !!(t['railway:signal:main'] || t['railway:signal:combined']); }

export const POI_TYPES = ['skola', 'skolka', 'divadlo', 'kino', 'obchod', 'nadrazi', 'nemocnice', 'urad', 'posta', 'knihovna', 'hriste', 'sportoviste', 'koupaliste', 'kostel', 'pamatka', 'muzeum'];

export function poiType(t) {
  if (!t) return null;
  const a = t.amenity, s = t.shop, l = t.leisure, tu = t.tourism;
  if (a === 'school') return 'skola';
  if (a === 'kindergarten') return 'skolka';
  if (a === 'theatre') return 'divadlo';
  if (a === 'cinema') return 'kino';
  if (/^(station|halt)$/.test(t.railway || '') && t.public_transport !== 'platform') return 'nadrazi';
  if (a === 'hospital' || a === 'clinic' || a === 'doctors' || a === 'dentist') return 'nemocnice';
  if (a === 'pharmacy') return 'lekarna';
  if (a === 'fire_station') return 'hasici';
  if (a === 'police') return 'policie';
  if (a === 'ice_cream' || a === 'cafe' || /^(confectionery|pastry|chocolate)$/.test(s || '')) return 'cukrarna';
  if (a === 'restaurant' || a === 'fast_food') return 'restaurace';
  if (/^(supermarket|convenience|bakery|books|toys|greengrocer|general|department_store|mall|variety_store|chemist|stationery|sports|butcher)$/.test(s || '')) return 'obchod';
  if (a === 'townhall' || t.office === 'government') return 'urad';
  if (a === 'post_office') return 'posta';
  if (a === 'library') return 'knihovna';
  if (l === 'playground') return 'hriste';
  if (/^(sports_centre|stadium|ice_rink|pitch|track)$/.test(l || '')) return 'sportoviste';
  if (l === 'water_park' || l === 'bathing_place' || (l === 'swimming_pool' && t.access !== 'private')) return 'koupaliste';
  if (/^(zoo|theme_park|aquarium)$/.test(tu || '') || t.attraction === 'animal' || l === 'farm') return 'zoo';
  if (tu === 'viewpoint' || (t.man_made === 'tower' && t['tower:type'] === 'observation')) return 'rozhledna';
  if (a === 'place_of_worship') return 'kostel';
  if (tu === 'museum' || tu === 'gallery') return 'muzeum';
  if (/^(castle|monument|ruins|fort|manor)$/.test(t.historic || '') || tu === 'attraction') return 'pamatka';
  if (l === 'park' || l === 'garden' && t.access !== 'private') return 'park';
  return null;
}
// bez názvu má smysl jen u hřiště (jinak by mapa byla plná anonymních bodů)
export const UNNAMED_OK = new Set(['hriste']);
export const DEFAULT_NAME = { hriste: 'Hřiště' };

/* ---------- geometrie ---------- */
const R_EARTH = 6371000, RAD = Math.PI / 180;
export function hav(a, b) {
  const dLat = (b[0] - a[0]) * RAD, dLon = (b[1] - a[1]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(s));
}

// Douglas–Peucker v metrech (lokální rovinná aproximace)
export function simplify(pts, tolM) {
  if (pts.length <= 2 || tolM <= 0) return pts;
  const lat0 = pts[0][0], kx = Math.cos(lat0 * RAD) * 111320, ky = 111320;
  const xy = pts.map(p => [p[1] * kx, p[0] * ky]);
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]], t2 = tolM * tolM;
  while (stack.length) {
    const [i, j] = stack.pop(); let best = -1, bi = -1;
    const [ax, ay] = xy[i], [bx, by] = xy[j], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    for (let k = i + 1; k < j; k++) {
      const [px, py] = xy[k];
      let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
      const qx = ax + t * dx - px, qy = ay + t * dy - py, d = qx * qx + qy * qy;
      if (d > best) { best = d; bi = k; }
    }
    if (best > t2) { keep[bi] = 1; stack.push([i, bi], [bi, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

export function areaM2(pts) {
  if (pts.length < 3) return 0;
  const lat0 = pts[0][0], kx = Math.cos(lat0 * RAD) * 111320, ky = 111320; let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][1] * kx) * (pts[i][0] * ky) - (pts[i][1] * kx) * (pts[j][0] * ky);
  return Math.abs(s / 2);
}

export function bboxOf(pts) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const [la, lo] of pts) { if (la < s) s = la; if (la > n) n = la; if (lo < w) w = lo; if (lo > e) e = lo; }
  return [s, w, n, e];
}

/* ---------- kódování (Google encoded polyline, přesnost 5) ---------- */
export function encode(pts, pr = 5) {
  const f = 10 ** pr; let out = '', pla = 0, plo = 0;
  const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [la, lo] of pts) { const a = Math.round(la * f), b = Math.round(lo * f); out += enc(a - pla) + enc(b - plo); pla = a; plo = b; }
  return out;
}
export function decode(s, pr = 5) {
  const f = 10 ** pr, pts = []; let i = 0, la = 0, lo = 0;
  while (i < s.length) {
    for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const v = r & 1 ? ~(r >> 1) : r >> 1; if (k) lo += v; else la += v; }
    pts.push([la / f, lo / f]);
  }
  return pts;
}

/* ---------- dlaždice ---------- */
// mřížka zhruba 2 × 2 km
export const TILE = { dlat: 0.018, dlon: 0.028 };

export function tileKeys(bb, grid) {
  const [s, w, n, e] = bb, out = [];
  const x0 = Math.floor((w - grid.w) / TILE.dlon), x1 = Math.floor((e - grid.w) / TILE.dlon);
  const y0 = Math.floor((s - grid.s) / TILE.dlat), y1 = Math.floor((n - grid.s) / TILE.dlat);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(x + '_' + y);
  return out;
}

// detailní tolerance zjednodušení (m) podle třídy; přehledová vrstva hrubší
const TOL_DETAIL = { y: 1.5, b: 0.6, f: 1.5, s: 1.5, R: 1.5, T: 2, M: 2, r: 2, w: 2, A: 2, F: 3, G: 3, Z: 4, P: 2, I: 3, U: 3, L: 3, H: 5 };
const TOL_OVERVIEW = { M: 15, T: 20, r: 15, w: 20, A: 20, F: 30, Z: 40, L: 25, H: 25 };
const MIN_AREA_OVERVIEW = { A: 3000, F: 20000, Z: 40000, L: 15000 };
// do přehledu jen větší vodní toky
const OVERVIEW_W = t => /^(river|canal)$/.test(t.waterway || '');

/**
 * features: [{c: třída, pts: [[lat,lon]…], tags}]
 * vrací {overview: {l}, tiles: Map<klíč,{l}>, bbox}
 */
export function buildTiles(features, bbox) {
  const grid = { s: bbox[0], w: bbox[1] };
  const tiles = new Map(), ov = {};
  const push = (obj, c, s) => { (obj[c] || (obj[c] = [])).push(s); };
  for (const ft of features) {
    const { c, pts } = ft; if (!c || pts.length < 2) continue;
    const det = simplify(pts, TOL_DETAIL[c] ?? 2);
    if (AREAS.has(c) && det.length < 3) continue;
    const enc = encode(det);
    for (const k of tileKeys(bboxOf(det), grid)) { let t = tiles.get(k); if (!t) tiles.set(k, t = { l: {} }); push(t.l, c, enc); if (c === 'b') (t.bi || (t.bi = [])).push(budovaInfo(ft.tags)); }
    if (c in TOL_OVERVIEW && (c !== 'w' || OVERVIEW_W(ft.tags || {}))) {
      if (MIN_AREA_OVERVIEW[c] && areaM2(pts) < MIN_AREA_OVERVIEW[c]) continue;
      const o = simplify(pts, TOL_OVERVIEW[c]);
      if (AREAS.has(c) ? o.length >= 3 : o.length >= 2) push(ov, c, encode(o));
    }
  }
  return { overview: { l: ov }, tiles, bbox };
}

// slučování zastávek: stejný název do 250 m = jedna zastávka (průměr poloh)
export function mergeStops(list) {
  const out = [];
  for (const s of list) {
    const tw = out.find(o => o.n === s.n && hav([o.lat, o.lon], [s.lat, s.lon]) < 250);
    if (tw) { tw.k++; tw.lat += (s.lat - tw.lat) / tw.k; tw.lon += (s.lon - tw.lon) / tw.k; tw.d = [...new Set([...tw.d, ...s.d])]; }
    else out.push({ ...s, k: 1 });
  }
  return out.map(o => [o.n, +o.lat.toFixed(5), +o.lon.toFixed(5), o.d.join(',')]);
}
