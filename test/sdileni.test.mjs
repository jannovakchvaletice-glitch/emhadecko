// Sdílení s rodičem: šifrování v telefonu, klíč jen v odkazu za #.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novy, sifruj, desifruj, zOdkazu } from '../public/js/sdileni.js';

test('šifrování tam a zpět, jiný klíč nepřečte', async () => {
  const s = novy(), zprava = { faze: 'jedes', ja: { lat: 49.95, lon: 15.27 } };
  assert.match(s.id, /^[0-9a-f]{32}$/); assert.equal(s.klic.length, 43);
  const d = await sifruj(s, zprava);
  assert.match(d, /^[A-Za-z0-9_-]+$/); assert.ok(!d.includes('49.95'));
  assert.deepEqual(await desifruj(s, d), zprava);
  await assert.rejects(desifruj({ ...s, klic: novy().klic }, d));
});

test('odkaz pro rodiče: id a klíč jen za #', () => {
  const s = novy();
  assert.deepEqual(zOdkazu(`#${s.id}.${s.klic}`), { id: s.id, klic: s.klic });
  assert.equal(zOdkazu('#nic'), null);
});
