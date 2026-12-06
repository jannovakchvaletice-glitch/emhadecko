// Testy převodu živého provozu: node --experimental-strip-types --test test/provoz.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, druhOf, trainNum, tripsUrl } from '../lib/provoz.mts';

const now = Date.parse('2026-12-07T07:00:00Z');
const iso = (min: number) => new Date(now + min * 60000).toISOString();
const seg = (o: any) => ({ mode: 'BUS', departure: iso(-2), arrival: iso(3), scheduledDeparture: iso(-2), scheduledArrival: iso(3), realTime: false,
  polyline: '_p~iF~ps|U_ulLnnqC', from: { name: 'Kutná Hora,Náměstí' }, to: { name: 'Čáslav,Nádraží' }, trips: [{ tripId: 'a', routeShortName: '381', headsign: 'Čáslav' }], ...o });

test('druh vozidla', () => {
  assert.equal(druhOf('REGIONAL_RAIL'), 'vlak');
  assert.equal(druhOf('TRAM'), 'mhd');
  assert.equal(druhOf('BUS', 'Kutná Hora,Náměstí', 'Kutná Hora,Sedlec'), 'mhd');
  assert.equal(druhOf('BUS', 'Kutná Hora,Náměstí', 'Čáslav,Nádraží'), 'bus');
});

test('číslo vlaku', () => {
  assert.equal(trainNum({ displayName: 'R9 (R 980)' }), '980');
  assert.equal(trainNum({ displayName: 'IC 114 Cracovia' }), '114');
  assert.equal(trainNum({ tripId: 'cz-PID_1_5012_x' }), '5012');
});

test('převod a filtr času', () => {
  const v = normalize([seg({}), seg({ trips: [{ tripId: 'b', routeShortName: '9' }], departure: iso(-20), arrival: iso(-10) })], now);
  assert.equal(v.length, 1);
  assert.equal(v[0].linka, '381');
  assert.equal(v[0].druh, 'bus');
  assert.equal(v[0].zpozdeni, 0);
  assert.equal(normalize({ chyba: 1 }, now).length, 0);
});

test('duplicity: stejný spoj ze dvou datových sad → jeden, přednost má reálný čas', () => {
  const a = seg({ trips: [{ tripId: 'cz-PID_1', routeShortName: '381' }] });
  const b = seg({ trips: [{ tripId: 'cz-CISJR_9', routeShortName: '381' }], realTime: true, departure: iso(1), scheduledDeparture: iso(-2) });
  const v = normalize([a, b], now);
  assert.equal(v.length, 1);
  assert.equal(v[0].rt, true);
  assert.equal(v[0].zpozdeni, 3);
  // jiný spoj téže linky o 4 min později (bez zpoždění) zůstane
  assert.equal(normalize([a, seg({ trips: [{ tripId: 'c', routeShortName: '381' }], departure: iso(2), scheduledDeparture: iso(2) })], now).length, 2);
});

test('vlaky podle čísla vlaku', () => {
  const t1 = seg({ mode: 'REGIONAL_RAIL', trips: [{ tripId: 'x', displayName: 'Os 5012', routeShortName: 'S?' }] });
  const t2 = seg({ mode: 'REGIONAL_RAIL', trips: [{ tripId: 'cz-PID_3_5012_1', routeShortName: 'S20' }] });
  assert.equal(normalize([t1, t2], now).length, 1);
});

test('URL dotazu', () => {
  const u = tripsUrl(now);
  assert.match(u, /^https:\/\/api\.transitous\.org\/api\/v5\/map\/trips\?zoom=14&min=49\.66,14\.98&max=50\.08,15\.62&startTime=/);
});

import { normalizeBoard, pickStop, inBbox } from '../lib/provoz.mts';

test('odjezdy: sloučení duplicit, zrušené a odjeté pryč, řazení podle času', () => {
  const st = (o: any) => ({ mode: 'BUS', realTime: false, headsign: 'Čáslav,Nádraží', routeShortName: '381', tripId: 't', agencyName: 'PID',
    place: { name: 'Kutná Hora,Náměstí', departure: iso(5), scheduledDeparture: iso(5), track: '' }, ...o });
  const b = normalizeBoard({ stopTimes: [
    st({}),
    st({ realTime: true, tripId: 'u', place: { name: 'Kutná Hora,Náměstí', departure: iso(7), scheduledDeparture: iso(5), track: 'B' } }),
    st({ routeShortName: '382', place: { name: 'x', departure: iso(3), scheduledDeparture: iso(3) } }),
    st({ routeShortName: '383', cancelled: true }),
    st({ routeShortName: '384', place: { name: 'x', departure: iso(-5), scheduledDeparture: iso(-5) } }),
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
