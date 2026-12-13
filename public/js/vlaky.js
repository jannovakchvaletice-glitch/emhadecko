// Druhy vlaků: kategorie z čísla vlaku (Os, Sp, R, Ex, rj, RJ, LE…) a vzhled na mapě.
// Typ vozidla v datech není – motorák se odhaduje: osobní/spěšný vlak na neelektrizované trati (OpenStreetMap).

export const STYL = {
  motorak:  { nazev: 'Motorový vůz (osobní)', vozu: 1, delka: 22, barva: '#f5c400', pruh: '#2e8b57', celo: 'tupe', text: '#2c2c2c' },
  osobni:   { nazev: 'Osobní vlak',           vozu: 2, delka: 16, barva: '#8e5db8', pruh: null,      celo: 'tupe', text: '#fff', sberac: true },
  spesny:   { nazev: 'Spěšný vlak',           vozu: 3, delka: 15, barva: '#8e5db8', pruh: '#fff6d8', celo: 'tupe', text: '#fff', sberac: true },
  rychlik:  { nazev: 'Rychlík',               vozu: 4, delka: 14, barva: '#2f5d8c', pruh: null,      celo: 'lok',  text: '#fff', lok: '#d9653b' },
  expres:   { nazev: 'Expres',                vozu: 6, delka: 13, barva: '#c43b3b', pruh: '#fff',    celo: 'spic', text: '#fff' },
  regiojet: { nazev: 'RegioJet',              vozu: 5, delka: 14, barva: '#f5c400', pruh: '#2c2c2c', celo: 'spic', text: '#2c2c2c' },
  arriva:   { nazev: 'Arriva',                vozu: 3, delka: 15, barva: '#1f5e3a', pruh: null,      celo: 'spic', text: '#fff' },
  leo:      { nazev: 'Leo Express',           vozu: 4, delka: 15, barva: '#2c2c2c', pruh: '#e2b23a', celo: 'spic', text: '#fff' },
};

const DOPRAVCI = [[/regiojet/i, 'RegioJet'], [/leo\s*express/i, 'Leo Express'], [/arriva/i, 'Arriva'], [/[čc]esk[ée]\s*dr[áa]hy|ceske drahy/i, 'České dráhy'], [/oebb|öbb/i, 'ÖBB'], [/deutsche bahn/i, 'Deutsche Bahn'], [/gw\s*train/i, 'GW Train Regio']];
export const dopravceCesky = a => { for (const [re, n] of DOPRAVCI) if (re.test(a || '')) return n; return ''; };

// kategorie z názvu spoje („S27 (Os 15915)“, „R 889“, „RJ 1015“, „LE 1255“, „rj 251“) a čísla vlaku
export function kategorie({ nazev = '', linka = '', cislo = '', dopravce = '' } = {}) {
  const t = `${cislo} ${nazev} ${linka}`.trim(), d = dopravceCesky(dopravce);
  if (d === 'RegioJet' || /(^|[\s(])RJ\s?\d/.test(t)) return 'regiojet';
  if (d === 'Leo Express' || /(^|[\s(])LE\s?\d/.test(t)) return 'leo';
  if (d === 'Arriva') return 'arriva';
  if (/(^|[\s(])(rj|RJX|railjet)\s?\d/i.test(t) || /(^|[\s(])(EC|IC|EN|Ex|ES|SC|AEx|NJ)\s?\d/.test(t)) return 'expres';
  if (/(^|[\s(])(R|Rx)\s\d/.test(t) || /^R\d+$/.test(linka)) return 'rychlik';
  if (/(^|[\s(])Sp\s?\d/.test(t)) return 'spesny';
  return 'osobni';
}

/* ---------- mřížka úseček tratí: neelektrizované tratě (motorák), více kolejí vedle sebe (protijedoucí vlaky) ---------- */
const MRIZ = 400; // m
function vytvorMriz() {
  let mriz = null;
  return {
    get pripraveno() { return !!mriz; },
    nastav(useky) { // useky: [[[x,y],…], …] ve světových metrech
      mriz = new Map();
      for (const l of useky) for (let i = 1; i < l.length; i++) {
        const a = l[i - 1], b = l[i];
        for (const [x, y] of [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]) {
          const k = Math.floor(x / MRIZ) + ',' + Math.floor(y / MRIZ);
          let s = mriz.get(k); if (!s) mriz.set(k, s = []); s.push([a, b]);
        }
      }
    },
    blizko(x, y, tol) {
      if (!mriz) return false;
      const gx = Math.floor(x / MRIZ), gy = Math.floor(y / MRIZ);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const s = mriz.get((gx + i) + ',' + (gy + j)); if (!s) continue;
        for (const [a, b] of s) if (vzdUsek([x, y], a, b) < tol) return true;
      }
      return false;
    },
  };
}
function vzdUsek(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const u = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy);
}
const neelektro = vytvorMriz(), vicekolej = vytvorMriz();
export const nastavNeelektro = u => neelektro.nastav(u);
export const naNeelektro = (x, y, tol = 40) => neelektro.blizko(x, y, tol);
export const nastavViceKolej = u => vicekolej.nastav(u);
export const naViceKolej = (x, y, tol = 12) => vicekolej.blizko(x, y, tol);

// podrobnosti spoje z jízdního řádu (číslo vlaku, dopravce) – doplní se, když hráč na vlak ťukne
const zname = new Map();
export const zapamatuj = (id, info) => { if (id && info) zname.set(id, info); };

// výsledný styl vozidla; rozhodnutí o motoráku se pamatuje, aby vlak „neblikal“ mezi styly na výhybkách
const motorakPamet = new Map();
export function stylVlaku(v, x, y) {
  const z = zname.get(v.id) || {};
  let k = kategorie({ nazev: v.nazev, linka: v.linka, cislo: z.cislo, dopravce: z.dopravce });
  if (k === 'osobni' || k === 'spesny') {
    let m = motorakPamet.get(v.id);
    if (m === undefined && neelektro.pripraveno) { m = naNeelektro(x, y); motorakPamet.set(v.id, m); }
    if (m) k = 'motorak';
  }
  return { k, ...STYL[k], dopravce: dopravceCesky(z.dopravce) };
}

// které vlaky v záběru ještě nemají číslo vlaku a dopravce (dopravce poznáme jen z detailu spoje)
export const neznamy = id => !zname.has(id);

// autobusy Pražské integrované dopravy (PID): červené s černým pruhem
export const jePID = v => /(^|_)cz-PID_/.test(String(v && v.id || ''));
export const PID_BUS = { barva: '#d62d2d', pruh: '#2c2c2c', text: '#fff' };
