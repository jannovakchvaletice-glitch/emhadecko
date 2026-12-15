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
