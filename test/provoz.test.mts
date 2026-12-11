// Testy převodu živého provozu: node --experimental-strip-types --test test/provoz.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, druhOf, linkaOf, trainNum, tripsUrl, polohaSpoje } from '../lib/provoz.mts';

const now = Date.parse('2026-12-06T14:06:00Z');
const T = (hm: string) => `2026-12-06T${hm}:00Z`;
const iso = (min: number) => new Date(now + min * 60000).toISOString();
// skutečné tvary úseků z Transitous v5/map/trips (vzorek z 6. 12. 2026, okolí Kutné Hory)
const KH_SEDLEC = 'qe}oHqik|AEqBvDyFn@g@b@U~@i@p@m@n@_ALQJQTa@NYLUT_@FINUOTGHU^MTOXg@bAg@dAQ^S^MZM\\IXKZGXERG^CZE\\C^Af@A`@@d@@b@Db@Df@Fd@Jf@j@xClFzXvBzKPv@R~@T|@V~@Tt@h@bBNh@HV';
const SEDLEC_MESTO = 'ej|oHeki|AtChJ|A`FNd@N^Tv@Xv@\\z@Zx@n@`Bt@jBpAbDd@lA^v@`@t@b@z@t@fAxAvBpApBPZPZN\\Pb@Nf@P\\R`@PZRZVZf@j@l@l@|IrJ';
const seg = (id: string, name: string, mode: string, from: string, to: string, dep: string, arr: string, g = KH_SEDLEC, o: any = {}) => ({
  trips: [{ tripId: id, displayName: name }], mode, from: { name: from }, to: { name: to },
  departure: T(dep), arrival: T(arr), scheduledDeparture: T(dep), scheduledArrival: T(arr), realTime: true, polyline: g, ...o });

test('druh a linka', () => {
  assert.equal(druhOf('REGIONAL_RAIL', 'S28'), 'vlak');
  assert.equal(druhOf('BUS', 'MHD 1'), 'mhd');
  assert.equal(druhOf('BUS', '4'), 'mhd');      // MHD Kolín z dat JDF
  assert.equal(druhOf('BUS', '705'), 'bus');
  assert.equal(druhOf('COACH', '1'), 'bus');
  assert.equal(druhOf('BUS', '705'), 'bus');
  assert.equal(druhOf('COACH', 'FlixBus 167'), 'bus');
  assert.equal(linkaOf('S28 (Os 19217)'), 'S28');
  assert.equal(linkaOf('MHD 1'), '1');
});

test('číslo vlaku', () => {
  assert.equal(trainNum({ displayName: 'R9 (R 980)' }), '980');
  assert.equal(trainNum({ displayName: 'IC 114 Cracovia' }), '114');
  assert.equal(trainNum({ tripId: '20261206_15:05_cz-PID_1028_19217_251214', displayName: 'S28' }), '19217');
});

test('úseky téhož spoje tvoří jeden spoj; po skončení úseku vlak nezmizí', () => {
  const v = normalize([
    seg('r983', 'R9 (R 983)', 'REGIONAL_RAIL', 'Kutná Hora hlavní nádraží', 'Kutná Hora-Sedlec', '14:00', '14:07'),
    seg('r983', 'R9 (R 983)', 'REGIONAL_RAIL', 'Kutná Hora-Sedlec', 'Kutná Hora město', '14:08', '14:18', SEDLEC_MESTO),
  ], now);
  assert.equal(v.length, 1);
  assert.equal(v[0].useky.length, 2);
  const s = v[0];
  assert.equal(polohaSpoje(s, Date.parse(T('14:07')) + 30_000)?.stoji, true);  // stojí v zastávce mezi úseky
  assert.equal(polohaSpoje(s, Date.parse(T('14:10')))?.stoji, false);         // jede druhým úsekem
  assert.equal(polohaSpoje(s, Date.parse(T('13:59'))), null);                 // ještě nevyjel
  assert.equal(polohaSpoje(s, Date.parse(T('14:20'))), null);                 // už dojel
});

test('stejný vlak z PID a z celostátních dat se pozná podle čísla', () => {
  const v = normalize([
    seg('20261206_15:05_cz-PID_1028_19217_251214', 'S28', 'REGIONAL_RAIL', 'Kutná Hora hl.n.', 'Kutná Hora-Sedlec', '14:05', '14:10'),
    seg('20261206_15:05_cz-CZPTT_czptt:trip:14844', 'S28 (Os 19217)', 'REGIONAL_RAIL', 'Kutná Hora hlavní nádraží', 'Kutná Hora-Sedlec', '14:04', '14:09'),
  ], now);
  assert.equal(v.length, 1);
  assert.equal(v[0].nazev, 'S28 (Os 19217)');
  assert.equal(v[0].linka, 'S28');
});

test('stejný autobus ze dvou datových sad podle linky a polohy; jiný spoj téže linky zůstane', () => {
  const a = seg('pid-705', '705', 'BUS', 'Kutná Hora,Sedlec', 'Kutná Hora,město', '14:05', '14:10', SEDLEC_MESTO, { realTime: false });
  const b = seg('jdf-705', '705', 'BUS', 'Kutná Hora,,Sedlec', 'Kutná Hora,,měst.', '14:05', '14:10', SEDLEC_MESTO);
  const c = seg('pid-705b', '705', 'BUS', 'Kutná Hora,hl.n.', 'Kutná Hora,Sedlec', '14:04', '14:09');
  const v = normalize([a, b, c], now);
  assert.deepEqual(v.map(x => x.id).sort(), ['jdf-705', 'pid-705b']);
});

test('dva autobusy téže linky proti sobě nejsou duplicita', () => {
  const tam = seg('a-tam', '801', 'BUS', 'Kutná Hora,Sedlec', 'Kutná Hora,město', '14:05', '14:10', SEDLEC_MESTO);
  const zpet = seg('b-zpet', '801', 'BUS', 'Kutná Hora,město', 'Kutná Hora,Sedlec', '14:04', '14:09', SEDLEC_MESTO);
  assert.equal(normalize([tam, zpet], now).length, 2);
});

test('dlouhé dálkové úseky, spoje mimo okres a dávno dojeté se vynechají', () => {
  const v = normalize([
    seg('rj', 'RJ 244', 'HIGHSPEED_RAIL', 'Brno hl.n.', 'Praha-Holešovice', '13:46', '16:26'),
    seg('mimo', '9', 'BUS', 'Praha,A', 'Praha,B', '14:05', '14:08', '_p~iF~ps|U_ulLnnqC'),
    seg('stary', '801', 'BUS', 'A', 'B', '13:40', '13:50'),
    seg('mhd', 'MHD 1', 'BUS', 'Kutná Hora,A', 'Kutná Hora,B', '14:05', '14:08'),
  ], now);
  assert.deepEqual(v.map(x => x.id), ['mhd']);
  assert.equal(v[0].druh, 'mhd');
  assert.equal(normalize({ chyba: 1 }, now).length, 0);
});

test('URL dotazu', () => {
  const u = tripsUrl(now);
  assert.match(u, /^https:\/\/api\.transitous\.org\/api\/v5\/map\/trips\?zoom=14&min=49\.66,14\.7&max=50\.19,15\.62&startTime=/);
});

import { normalizeBoard, pickStop, inBbox } from '../lib/provoz.mts';

test('odjezdy: sloučení duplicit, zrušené a odjeté pryč, řazení podle času', () => {
  const st = (o: any) => ({ mode: 'BUS', realTime: false, headsign: 'Čáslav,Nádraží', displayName: '381', tripId: 't', agencyName: 'PID',
    place: { name: 'Kutná Hora,Náměstí', departure: iso(5), scheduledDeparture: iso(5), track: '' }, ...o });
  const b = normalizeBoard({ stopTimes: [
    st({}),
    st({ realTime: true, tripId: 'u', place: { name: 'Kutná Hora,Náměstí', departure: iso(7), scheduledDeparture: iso(5), track: 'B' } }),
    st({ displayName: '382', place: { name: 'x', departure: iso(3), scheduledDeparture: iso(3) } }),
    st({ displayName: '383', cancelled: true }),
    st({ displayName: '384', place: { name: 'x', departure: iso(-5), scheduledDeparture: iso(-5) } }),
  ] }, now);
  assert.deepEqual(b.map(x => x.linka), ['382', '381']);
  assert.equal(b[1].rt, true);
  assert.equal(b[1].zpozdeni, 2);
  assert.equal(b[1].nastupiste, 'B');
});

test('párování zastávky: nejbližší do 300 m', () => {
  assert.deepEqual(pickStop([{ id: 'a', name: 'A', lat: 49.95, lon: 15.27 }, { id: 'b', name: 'B', lat: 49.9501, lon: 15.2701 }], 49.95012, 15.27012), { id: 'b', name: 'B' });
  assert.equal(pickStop([{ id: 'a', name: 'A', lat: 49.96, lon: 15.27 }], 49.95, 15.27), null);
  assert.equal(inBbox(49.95, 15.27), true);
  assert.equal(inBbox(50.08, 14.42), false);
});

import { normalizeTrip, normalizePlan, planUrl } from '../lib/provoz.mts';

test('trasa spoje', () => {
  const p = (n: string, a?: string, d?: string) => ({ name: n, lat: 49.9, lon: 15.3, arrival: a, departure: d, scheduledDeparture: d, scheduledArrival: a });
  const t = normalizeTrip({ legs: [{ mode: 'REGIONAL_RAIL', displayName: 'S28 (Os 19208)', headsign: 'Kutná Hora hlavní nádraží', realTime: false,
    from: p('Zruč nad Sázavou', undefined, T('06:00')), intermediateStops: [p('Chabeřice', T('06:05'), T('06:06'))], to: p('Kutná Hora hlavní nádraží', T('06:50')),
    legGeometry: { points: 'abc', precision: 6 } }] })!;
  assert.equal(t.linka, 'S28');
  assert.equal(t.zastavky.length, 3);
  assert.equal(t.zastavky[2].odj, null);
  assert.equal(t.pr, 6);
  assert.equal(normalizeTrip({ legs: [] }), null);
});

test('vyhledání spojení', () => {
  const it = { startTime: T('06:38'), endTime: T('07:08'), transfers: 0, legs: [
    { mode: 'WALK', from: { name: 'START', lat: 49.95, lon: 15.27 }, to: { name: 'Kutná Hora,městské nádraží', lat: 49.95, lon: 15.27 }, startTime: T('06:38'), endTime: T('06:42'), distance: 255, legGeometry: { points: '', precision: 6 } },
    { mode: 'BUS', displayName: '705', headsign: 'Čáslav,obchodní centrum', tripId: 'x', from: { name: 'Kutná Hora,městské nádraží' }, to: { name: 'Čáslav,u mostu' }, startTime: T('06:42'), endTime: T('07:03'), scheduledStartTime: T('06:42'), intermediateStops: [{}, {}, {}], legGeometry: { points: 'y', precision: 6 } },
    { mode: 'WALK', from: { name: 'Čáslav,u mostu' }, to: { name: 'END' }, startTime: T('07:03'), endTime: T('07:08'), distance: 340, legGeometry: { points: '', precision: 6 } },
  ] };
  const s = normalizePlan({ itineraries: [it, { ...it, legs: [it.legs[0]] }] });
  assert.equal(s.length, 1);
  assert.equal(s[0].useky[1].linka, '705');
  assert.equal(s[0].useky[1].zastavek, 4);
  assert.equal(s[0].useky[0].metru, 255);
  assert.match(planUrl([49.95, 15.27], [49.91, 15.39], now, true), /arriveBy=true/);
});
