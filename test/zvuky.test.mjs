import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rozestupCvaku, vytvorZvuky } from '../public/js/zvuky.js';

test('cvakání kolejnic podle rychlosti; bez Web Audio nic nespadne', () => {
  assert.equal(rozestupCvaku(25), 1);            // 90 km/h → jedno „ta-dam“ za sekundu (kolejnice 25 m)
  assert.equal(rozestupCvaku(0), Infinity);
  const z = vytvorZvuky();
  z.start(true); z.aktualizuj({ v: 20, most: true }); z.stop();   // v Node není AudioContext – jen se nic nestane
});
