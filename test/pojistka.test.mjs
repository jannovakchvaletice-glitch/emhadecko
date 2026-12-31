// Pojistka proti smíšené verzi: když se soubory aplikace nesejdou, stránka se sama načte znovu, ale nikdy ne dokola
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const cesta = p => new URL('../public/' + p, import.meta.url), cti = p => readFileSync(cesta(p), 'utf8');
// jedno načtení stránky; pamet = sessionStorage (přežije nové načtení)
function stranka(pamet, { online = true, bezUloziste = false, cas = 1_000_000 } = {}) {
  const S = { posl: {}, casovace: [], reload: 0, prvky: [] };
  const prvek = () => { const e = { style: {}, children: [], append(...x) { e.children.push(...x); }, setAttribute() {}, remove() { S.prvky = S.prvky.filter(q => q !== e); } }; return e; };
  const w = { addEventListener: (t, f) => (S.posl[t] ||= []).push(f), navigator: { onLine: online }, Date: { now: () => cas }, setTimeout: (f, ms) => S.casovace.push({ f, ms }),
    location: { origin: 'https://x.cz', reload: () => S.reload++ },
    document: { createElement: prvek, body: { append: e => S.prvky.push(e) } },
    get sessionStorage() { if (bezUloziste) throw new Error('zakázáno'); return { getItem: k => pamet[k] ?? null, setItem: (k, v) => { pamet[k] = String(v); }, removeItem: k => { delete pamet[k]; } }; } };
  w.window = w; S.w = w; S.udalost = (t, e = {}) => (S.posl[t] || []).forEach(f => f(e));
  S.chyba = (o = {}) => S.udalost('error', { target: w, message: 'SyntaxError', filename: 'https://x.cz/js/svet.js', ...o });
  new Function('w', 'with (w) {' + cti('js/pojistka.js') + '}')(w); return S;
}

test('nesourodé soubory: načte znovu, prodlevy rostou a po čtyřech pokusech skončí tlačítkem', () => {
  const pamet = {}, prodlevy = [];
  for (let i = 0; i < 4; i++) { const S = stranka(pamet); S.chyba(); S.chyba(); assert.equal(S.casovace.length, 1); prodlevy.push(S.casovace[0].ms); S.casovace[0].f(); assert.equal(S.reload, 1); assert.equal(S.prvky.length, 1); }
  assert.ok(prodlevy.every((p, i) => p >= 2000 && (!i || p > prodlevy[i - 1])));
  const S = stranka(pamet); S.chyba(); assert.equal(S.casovace.length, 0); assert.equal(S.reload, 0);
  S.prvky[0].children.at(-1).onclick(); assert.equal(S.reload, 1);
});
test('chybějící soubor modulu také spustí nové načtení', () => {
  const S = stranka({}); S.chyba({ target: { tagName: 'SCRIPT', type: 'module' }, message: undefined, filename: undefined }); assert.equal(S.casovace.length, 1);
});
test('běžící hra se kvůli chybě nikdy nenačte znovu; úspěch vynuluje pokusy', () => {
  const pamet = {}; let S = stranka(pamet); S.chyba(); assert.ok(Object.keys(pamet).length);
  S = stranka(pamet); S.w.emhBezi = true; S.udalost('load'); assert.deepEqual(pamet, {});
  S.chyba(); assert.equal(S.casovace.length, 0); assert.equal(S.prvky.length, 0);
});
test('cizí skript ani obrázek pojistku nespustí', () => {
  const S = stranka({}); S.chyba({ filename: 'https://jiny.cz/a.js' }); S.chyba({ target: { tagName: 'IMG' }, filename: undefined }); assert.equal(S.casovace.length, 0);
});
test('bez signálu čeká na připojení; bez úložiště nenačítá samo', () => {
  let S = stranka({}, { online: false }); S.chyba(); assert.equal(S.casovace.length, 0); S.udalost('online'); assert.equal(S.reload, 1);
  S = stranka({}, { bezUloziste: true }); S.chyba(); assert.equal(S.casovace.length, 0); assert.equal(S.prvky.length, 1);
});
test('pojistka je zapojená před aplikací, v mezipaměti a aplikace hlásí spuštění', () => {
  for (const [h, j] of [['hra', 'app'], ['rodic', 'rodic']]) {
    const s = cti(h + '/index.html'), a = s.indexOf('<script src="/js/pojistka.js"></script>'); assert.ok(a > 0 && a < s.indexOf('type="module"'), h);
    assert.match(cti(`js/${j}.js`), /window\.emhBezi = true/);
  }
  assert.ok(existsSync(cesta('js/pojistka.js')) && cti('sw.js').includes("'/js/pojistka.js'"));
});
