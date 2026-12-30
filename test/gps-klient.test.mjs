import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Provoz, tripPID, linkaPID, promitni } from '../public/js/provoz.js';
import { route } from '../public/js/geo.js';

test('ID spoje PID a linka', () => {
  assert.equal(tripPID('20261213_11:00_cz-PID_405_351_261213'), '405_351_261213');
  assert.equal(tripPID('20261213_10:35_cz-JDF-merged_jdf:trip:169221:'), null);
  assert.equal(linkaPID('MHD 2'), '2'); assert.equal(linkaPID('S28'), 'S28');
});

test('GPS: párování podle ID, náhradně podle linky; stará GPS → odhad', () => {
  const svet = { proj: { x: lon => lon * 1000, y: lat => -lat * 1000 } };
  const P = new Provoz(svet), now = Date.now();
  const r = route([[0, 0], [1000, 0]]);
  const usek = { odj: now - 50_000, prij: now + 50_000, r, z: 'A', do: 'B', zp: 0 };
  const s1 = { id: 'x_cz-PID_1_2_3', linka: '405', druh: 'bus', useky: [usek] };
  const s2 = { id: 'jdf:9', linka: '2', druh: 'mhd', useky: [{ ...usek }] };
  P.list = [s1, s2];
  P.gps = new Map([
    ['1_2_3', { t: '1_2_3', l: '405', x: 800, y: 3, b: null, d: 180, s: 'on_track', tPrij: now }],
    ['7_7_7', { t: '7_7_7', l: 'MHD 2', x: 600, y: -5, b: 90, d: null, s: 'on_track', tPrij: now }],
  ]);
  P.parujGps();
  assert.equal(P.gpsPar.get(s1.id), '1_2_3');
  assert.equal(P.gpsPar.get(s2.id), '7_7_7');
  const q1 = P.poloha(s1, now);
  assert.ok(q1.gps); assert.equal(q1.gpsZp, 3);
  assert.ok(Math.abs(q1.x - 800) < 1 && Math.abs(q1.y) < 1);        // promítnuto na trasu
  const q1pozdeji = P.poloha(s1, now + 5000);
  assert.ok(q1pozdeji.x > q1.x);                                    // mezi aktualizacemi jede dál
  P.gps.get('1_2_3').tPrij = now - 120_000;
  assert.ok(!P.poloha(s1, now).gps);                                // starší než 90 s → odhad
  const pr = promitni(r, 500, 30); assert.equal(Math.round(pr.d), 500); assert.equal(Math.round(pr.vzd), 30);
});

test('plynulá poloha: nová GPS za vozidlem ho nevrátí, GPS před ním ho nechá dojet, směr podle trasy', () => {
  const svet = { proj: { x: lon => lon * 1000, y: lat => -lat * 1000 } };
  const P = new Provoz(svet), t0 = 1_000_000;
  const r = route([[0, 0], [2000, 0]]);
  const s = { id: 'x_cz-PID_1_2_3', linka: '405', druh: 'bus', useky: [{ odj: t0 - 100_000, prij: t0 + 100_000, r, z: 'A', do: 'B', zp: 0 }] };
  P.list = [s];
  P.gps = new Map([['1_2_3', { t: '1_2_3', l: '405', x: 1000, y: 0, b: 270, d: 0, s: 'on_track', tPrij: t0 }]]);   // GPS jede „pozpátku“ podle bearing
  P.parujGps();
  let q = P.poloha(s, t0); assert.ok(Math.abs(q.x - 1000) < 1);
  assert.ok(Math.abs(q.a) < 0.01);                                     // světla ve směru trasy (na východ), ne podle GPS
  const xs = [];
  P.gps.get('1_2_3').x = 900; P.gps.get('1_2_3').tPrij = t0 + 1000;  // nová GPS o 100 m zpět
  for (let t = t0 + 1000; t <= t0 + 15000; t += 500) xs.push(P.poloha(s, t).x);
  assert.ok(xs.every((x, i) => i === 0 || x >= xs[i - 1] - 1e-9));     // nikdy necouvá
  P.gps.get('1_2_3').x = 1500; P.gps.get('1_2_3').tPrij = t0 + 15000; // GPS o kus dál
  const a = P.poloha(s, t0 + 15500).x, b = P.poloha(s, t0 + 30000).x;
  assert.ok(b > a && b - a < 900 && a < 1500);                         // dojíždí plynule, neskočí
});

test('GPS vozidlo bez spoje v jízdních řádech se ukáže, čekající na další spoj ne', () => {
  const svet = { proj: { x: lon => lon * 1000, y: lat => -lat * 1000 } };
  const P = new Provoz(svet), t0 = 2_000_000;
  P.list = [];
  P.gps = new Map([
    ['2801_183_260905', { t: '2801_183_260905', l: '801', typ: 'bus', x: 100, y: -50, b: 90, d: 39, s: 'on_track', tPrij: t0 }],
    ['1781_1_1', { t: '1781_1_1', l: 'MHD 1', typ: 'bus', x: 0, y: 0, b: null, d: 0, s: 'at_stop', tPrij: t0 }],
    ['2801_1639_260725', { t: '2801_1639_260725', l: '801', typ: 'bus', x: 5, y: 5, b: 0, d: 0, s: 'before_track_delayed', tPrij: t0 }],
  ]);
  P.parujGps();
  const q = P.polohy(t0);
  assert.equal(q.length, 2);
  const b = q.find(x => x.v.linka === '801');
  assert.ok(b.v.jenGps && b.gps && b.v.druh === 'bus' && b.x === 100 && Math.abs(b.a) < 1e-9 && b.gpsZp === 1);
  assert.equal(q.find(x => x.v.linka === '1').v.druh, 'mhd');
  // nová poloha: přesun plynule během 15 s (interval GPS), ne skokem
  P.gps.set('2801_183_260905', { ...P.gps.get('2801_183_260905'), x: 400, tPrij: t0 + 15000 });
  const x1 = P.polohy(t0 + 15000).find(x => x.v.linka === '801').x, x2 = P.polohy(t0 + 22500).find(x => x.v.linka === '801').x, x3 = P.polohy(t0 + 30000).find(x => x.v.linka === '801').x;
  assert.ok(x1 === 100 && x2 > 200 && x2 < 300 && x3 === 400);
});
