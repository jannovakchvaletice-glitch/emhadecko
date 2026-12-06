// Postup hráče a vlastní místa – ukládá se jen v tomto zařízení (localStorage), na server se nic neposílá.
const KLIC = 'emhadecko:v1';
const vychozi = () => ({ body: 0, hvezdy: {}, zastavky: [], odznaky: [], mista: [], nastaveni: { hlas: true, rodic: true }, historie: [] });

let D = vychozi();
try { D = { ...vychozi(), ...JSON.parse(localStorage.getItem(KLIC) || '{}') }; } catch { /* soukromý režim apod. */ }
const uloz = () => { try { localStorage.setItem(KLIC, JSON.stringify(D)); } catch { /* plné úložiště */ } };

export const data = () => D;
export function pridejBody(n) { D.body += n; uloz(); }
export function hvezdy(ukol, n) { if ((D.hvezdy[ukol] || 0) < n) D.hvezdy[ukol] = n; uloz(); }
// vrací počet nových zastávek ve sbírce
export function sbirej(nazvy) {
  let nove = 0;
  for (const n of nazvy) if (n && !D.zastavky.includes(n)) { D.zastavky.push(n); nove++; }
  if (nove) uloz(); return nove;
}
// vrací nově získané odznaky
export function odznaky(ids) {
  const nove = ids.filter(i => !D.odznaky.includes(i));
  if (nove.length) { D.odznaky.push(...nove); uloz(); }
  return nove;
}
export function zaznam(z) { D.historie.unshift({ ...z, cas: Date.now() }); D.historie = D.historie.slice(0, 30); uloz(); }
export function nastav(k, v) { D.nastaveni[k] = v; uloz(); }

export function pridejMisto(m) { D.mista.push({ id: 'm' + Date.now().toString(36), ...m }); uloz(); }
export function smazMisto(id) { D.mista = D.mista.filter(m => m.id !== id); uloz(); }

// přenos postupu do jiného zařízení: text, který si hráč zkopíruje (nic se neposílá na server)
export const exportuj = () => btoa(unescape(encodeURIComponent(JSON.stringify(D))));
export function importuj(text) {
  const o = JSON.parse(decodeURIComponent(escape(atob(text.trim()))));
  if (typeof o !== 'object' || !o || !Array.isArray(o.zastavky)) throw new Error('Neplatný kód.');
  D = { ...vychozi(), ...o }; uloz();
}
export function smazVse() { D = vychozi(); uloz(); }
