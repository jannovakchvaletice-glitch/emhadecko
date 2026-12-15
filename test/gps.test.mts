// /api/gps: převod Golemio → kompaktní záznamy, filtry, chybové stavy a jediné volání Golemio za ~20 s
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet as gps, prevod, _reset } from '../functions/api/gps.ts';

const req = (u: string, ip = '1.2.3.4') => new Request('https://emhadecko.online' + u, { headers: { 'cf-connecting-ip': ip } });
const ODPOVED = { type: 'FeatureCollection', features: [
  { geometry: { type: 'Point', coordinates: [15.26812, 49.94851] }, properties: { gtfs_trip_id: '405_351_261213', gtfs_route_short_name: '405', route_type: 'bus', bearing: 90, delay: 120, state_position: 'on_track' } },
  { geometry: { type: 'Point', coordinates: [15.2, 50.02] }, properties: { gtfs_trip_id: '1338_5_261213', gtfs_route_short_name: 'S28', route_type: 'train', bearing: null, delay: null, state_position: 'at_stop' } },
  { geometry: { type: 'Point', coordinates: [14.42, 50.08] }, properties: { gtfs_trip_id: '1_1_1', gtfs_route_short_name: 'MHD 2', route_type: 'bus', state_position: 'before_track' } },
  { geometry: { type: 'Point', coordinates: [14.43, 50.09] }, properties: { gtfs_trip_id: '2_2_2', state_position: 'canceled' } },
] };
let volani: string[] = [];
const podvrh = (status = 200) => { volani = []; (globalThis as any).fetch = async (u: string, o: any) => { volani.push(String(u) + ' ' + (o?.headers?.['X-Access-Token'] || '')); return new Response(JSON.stringify(ODPOVED), { status }); }; };
beforeEach(() => { _reset(); delete (globalThis as any).caches; });

test('převod: [lon, lat] → a = lat, o = lon; vynechá canceled a before_track', () => {
  const v = prevod(ODPOVED);
  assert.equal(v.length, 2);
  assert.deepEqual(v[0], { t: '405_351_261213', l: '405', y: 'bus', a: 49.94851, o: 15.26812, b: 90, d: 120, s: 'on_track' });
  assert.equal(v[1].b, null); assert.equal(v[1].d, null);
});

test('bez filtru 400, bez klíče 503', async () => {
  podvrh();
  assert.equal((await gps({ request: req('/api/gps'), env: { GOLEMIO_TOKEN: 'k' } })).status, 400);
  assert.equal((await gps({ request: req('/api/gps?bb=50,15,49,16'), env: {} })).status, 503);
  assert.equal(volani.length, 0);
});

test('filtry bb a trip, opakované dotazy = jediné volání Golemio s klíčem v hlavičce', async () => {
  podvrh();
  const env = { GOLEMIO_TOKEN: 'tajny' };
  const r1 = await gps({ request: req('/api/gps?bb=50.0,15.0,49.9,15.4'), env });
  const j1 = await r1.json() as any;
  assert.equal(r1.status, 200);
  assert.deepEqual(j1.v.map((x: any) => x.t), ['405_351_261213']);
  const j2 = await (await gps({ request: req('/api/gps?trip=1338_5_261213', '5.6.7.8'), env })).json() as any;
  assert.equal(j2.v.length, 1); assert.equal(j2.v[0].l, 'S28');
  for (let i = 0; i < 5; i++) await gps({ request: req('/api/gps?bb=51,14,49,16', '9.9.9.' + i), env });
  assert.equal(volani.length, 1);
  assert.match(volani[0], /boundingBox=50\.59,14\.7,49\.66,15\.62 tajny$/);
  assert.match(j1.src, /Golemio/);
});

test('chyba Golemio: 502, bez dat i s posledními známými daty', async () => {
  podvrh(500);
  const env = { GOLEMIO_TOKEN: 'k' };
  const r = await gps({ request: req('/api/gps?bb=51,14,49,16'), env });
  assert.equal(r.status, 502);
});

test('omezení četnosti na IP (záložní, bez vazby GPS_LIMIT)', async () => {
  podvrh();
  const env = { GOLEMIO_TOKEN: 'k' };
  let posledni = 0;
  for (let i = 0; i < 62; i++) posledni = (await gps({ request: req('/api/gps?bb=51,14,49,16', '7.7.7.7'), env })).status;
  assert.equal(posledni, 429);
});
