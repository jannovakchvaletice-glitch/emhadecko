// Testy zpracování mapových dat: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, simplify, classify, poiType, buildTiles, mergeStops, tileKeys, hav } from '../scripts/lib/mapdata.mjs';

test('kódování polyline je vratné', () => {
  const pts = [[49.94861, 15.26822], [49.95001, 15.27013], [49.94512, 15.26001]];
  assert.deepEqual(decode(encode(pts)), pts);
  assert.equal(encode([[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]), '_p~iF~ps|U_ulLnnqC_mqNvxq`@'); // příklad z dokumentace Google
});

test('zjednodušení zachová krajní body a odstraní body na přímce', () => {
  const line = [[50, 15], [50, 15.0001], [50, 15.0002], [50, 15.0003]];
  assert.deepEqual(simplify(line, 1), [[50, 15], [50, 15.0003]]);
  const bend = [[50, 15], [50.001, 15.001], [50, 15.002]];
  assert.equal(simplify(bend, 1).length, 3);
});

test('třídění prvků OSM', () => {
  assert.equal(classify({ highway: 'primary' }), 'M');
  assert.equal(classify({ highway: 'tertiary_link' }), 'T');
  assert.equal(classify({ highway: 'residential' }), 'R');
  assert.equal(classify({ highway: 'track' }), 'f');
  assert.equal(classify({ railway: 'rail' }), 'r');
  assert.equal(classify({ railway: 'rail', service: 'yard' }), 'y');
  assert.equal(classify({ building: 'yes' }), 'b');
  assert.equal(classify({ landuse: 'farmland' }), 'Z');
  assert.equal(classify({ natural: 'water' }), 'A');
  assert.equal(classify({ highway: 'bus_stop' }), null);
  assert.equal(classify({ amenity: 'bench' }), null);
});

test('typy míst', () => {
  assert.equal(poiType({ amenity: 'school' }), 'skola');
  assert.equal(poiType({ amenity: 'kindergarten' }), 'skolka');
  assert.equal(poiType({ amenity: 'ice_cream' }), 'cukrarna');
  assert.equal(poiType({ amenity: 'fire_station' }), 'hasici');
  assert.equal(poiType({ leisure: 'park' }), 'park');
  assert.equal(poiType({ man_made: 'tower', 'tower:type': 'observation' }), 'rozhledna');
  assert.equal(poiType({ tourism: 'zoo' }), 'zoo');
  assert.equal(poiType({ leisure: 'garden', access: 'private' }), null);
  assert.equal(poiType({ railway: 'halt' }), 'nadrazi');
  assert.equal(poiType({ railway: 'station', public_transport: 'platform' }), null);
  assert.equal(poiType({ leisure: 'swimming_pool', access: 'private' }), null);
  assert.equal(poiType({ historic: 'castle' }), 'pamatka');
});

test('dlaždice: prvek přes hranici dlaždic patří do obou, přehled jen hlavní třídy', () => {
  const bbox = [49.9, 15.2, 50.0, 15.4];
  const road = { c: 'M', pts: [[49.905, 15.21], [49.905, 15.25]], tags: {} }; // přes hranici x (dlon 0,028)
  const house = { c: 'b', pts: [[49.905, 15.21], [49.9051, 15.21], [49.9051, 15.2102], [49.905, 15.2102]], tags: {} };
  const { overview, tiles } = buildTiles([road, house], bbox);
  assert.deepEqual([...tiles.keys()].sort(), ['0_0', '1_0']);
  assert.equal(tiles.get('0_0').l.b.length, 1);
  assert.equal(tiles.get('1_0').l.b, undefined);
  assert.equal(overview.l.M.length, 1);
  assert.equal(overview.l.b, undefined);
  assert.deepEqual(tileKeys([49.91, 15.23, 49.91, 15.23], { s: 49.9, w: 15.2 }), ['1_0']);
});

test('slučování zastávek stejného jména v okolí', () => {
  const st = mergeStops([
    { n: 'Kutná Hora,,Náměstí', lat: 49.95, lon: 15.27, d: ['bus'] },
    { n: 'Kutná Hora,,Náměstí', lat: 49.9502, lon: 15.2701, d: ['bus'] },
    { n: 'Kutná Hora,,Náměstí', lat: 49.97, lon: 15.27, d: ['bus'] }, // jiné místo stejného jména
    { n: 'Kutná Hora město', lat: 49.94986, lon: 15.27735, d: ['vlak'] },
  ]);
  assert.equal(st.length, 3);
  assert.equal(st[0][3], 'bus');
  assert.ok(hav([st[0][1], st[0][2]], [49.9501, 15.27005]) < 2);
});

test('přejezdy, mosty a tunely pro pohled z kabiny', async () => {
  const { prejezdTyp, mostTunel } = await import('../scripts/lib/mapdata.mjs');
  assert.equal(prejezdTyp({ railway: 'level_crossing', 'crossing:barrier': 'half' }), 'Z');
  assert.equal(prejezdTyp({ railway: 'level_crossing', 'crossing:barrier': 'no', 'crossing:light': 'yes' }), 'S');
  assert.equal(prejezdTyp({ railway: 'level_crossing', 'crossing:barrier': 'no', 'crossing:light': 'no' }), 'K');
  assert.equal(prejezdTyp({ railway: 'level_crossing' }), '?');
  assert.equal(prejezdTyp({ railway: 'crossing' }), null);            // přechod pro pěší přes koleje se nepočítá
  assert.equal(mostTunel({ bridge: 'viaduct' }), 'm');
  assert.equal(mostTunel({ bridge: 'no' }), null);
  assert.equal(mostTunel({ tunnel: 'yes' }), 't');
  assert.equal(mostTunel({ tunnel: 'culvert' }), null);
  assert.equal(mostTunel({ tunnel: 'building_passage' }), null);
});

test('budovy, nástupiště, zastávky, přístřešky a návěstidla pro kabinu', async () => {
  const m = await import('../scripts/lib/mapdata.mjs');
  assert.equal(m.budovaInfo({ building: 'house', 'building:levels': '2', 'roof:shape': 'gabled' }), 'd2g');
  assert.equal(m.budovaInfo({ building: 'apartments', 'building:levels': '8', 'roof:shape': 'flat' }), 'p8f');
  assert.equal(m.budovaInfo({ building: 'yes', amenity: 'place_of_worship' }), 'k');
  assert.equal(m.budovaInfo({ building: 'train_station' }), 'n');
  assert.equal(m.budovaInfo({ building: 'yes', 'building:levels': 'x' }), 'y');
  assert.equal(m.budovaInfo({ highway: 'service' }), '');
  assert.equal(m.jeNastupiste({ railway: 'platform' }), true);
  assert.equal(m.jeNastupiste({ public_transport: 'platform', bus: 'yes' }), false);
  assert.equal(m.busZastavka({ highway: 'bus_stop', shelter: 'yes', bench: 'yes' }), 'sb');
  assert.equal(m.busZastavka({ highway: 'bus_stop' }), '');
  assert.equal(m.busZastavka({ railway: 'platform' }), null);
  assert.equal(m.jePristresek({ amenity: 'shelter', shelter_type: 'picnic_shelter' }), false);
  assert.equal(m.jePristresek({ amenity: 'shelter', shelter_type: 'public_transport' }), true);
  assert.equal(m.jeNavestidlo({ railway: 'signal', 'railway:signal:main': 'CZ-DE:Hl' }), true);
  assert.equal(m.jeNavestidlo({ railway: 'signal', 'railway:signal:distant': 'x' }), false);
  const { tiles } = m.buildTiles([{ c: 'b', pts: [[50, 15], [50.0001, 15], [50.0001, 15.0001], [50, 15.0001]], tags: { building: 'house', 'building:levels': '2' } }], [49.9, 14.9, 50.1, 15.1]);
  const t = [...tiles.values()][0]; assert.deepEqual(t.bi, ['d2']); assert.equal(t.l.b.length, 1);
});
