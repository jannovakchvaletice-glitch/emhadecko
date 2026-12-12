// Pěší trasa: odbočky se počítají z tvaru (Transitous vrací jen „CONTINUE“).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePesky, otockaZUhlu, pesiUrl } from '../lib/provoz.mts';

function enc(pts: [number, number][], pr = 6) {
  const f = 10 ** pr; let la = 0, lo = 0, s = '';
  const one = (v: number) => { let x = v < 0 ? ~(v << 1) : v << 1; let o = ''; while (x >= 32) { o += String.fromCharCode((32 | (x & 31)) + 63); x >>= 5; } return o + String.fromCharCode(x + 63); };
  for (const [a, b] of pts) { const A = Math.round(a * f), B = Math.round(b * f); s += one(A - la) + one(B - lo); la = A; lo = B; }
  return s;
}
const krok = (ulice: string, pts: [number, number][], m: number) => ({ streetName: ulice, distance: m, polyline: { points: enc(pts), precision: 6 } });

test('úhly odboček', () => {
  assert.equal(otockaZUhlu(5), 'rovne');
  assert.equal(otockaZUhlu(90), 'vpravo');
  assert.equal(otockaZUhlu(-90), 'vlevo');
  assert.equal(otockaZUhlu(270), 'vlevo');
  assert.equal(otockaZUhlu(40), 'mirne-vpravo');
  assert.equal(otockaZUhlu(-170), 'ostre-vlevo');
});

test('trasa ve tvaru L: na sever Sokolskou, pak doprava (na východ) Tylovou, pak doleva', () => {
  const A: [number, number] = [50, 15], B: [number, number] = [50.0009, 15], C: [number, number] = [50.0009, 15.0014], D: [number, number] = [50.0018, 15.0014];
  const raw = { direct: [{ duration: 300, legs: [{ mode: 'WALK', distance: 300, legGeometry: { points: enc([A, B, C, D]), precision: 6 }, steps: [
    krok('Sokolská', [A, [50.0005, 15]], 55), krok('Sokolská', [[50.0005, 15], B], 45),
    krok('Tylova', [B, C], 100), krok('', [C, D], 100),
  ] }] }] };
  const t = normalizePesky(raw)!;
  assert.equal(t.metru, 300); assert.equal(t.sekund, 300);
  assert.deepEqual(t.kroky.map(k => [k.ulice, k.otocka, k.metru]), [['Sokolská', 'start', 100], ['Tylova', 'vpravo', 100], ['', 'vlevo', 100]]);
  assert.equal(t.kroky[1].lat, 50.0009);
});

test('bez pěší trasy null; URL jen chůze', () => {
  assert.equal(normalizePesky({ direct: [] }), null);
  assert.match(pesiUrl([50, 15], [50.1, 15.1], 0), /directModes=WALK&transitModes=WALK/);
});
