// Krajina podél trasy pro pohled z kabiny: les, pole, louky, voda a zástavba ze skutečných mapových dlaždic
// (OpenStreetMap), skutečné budovy a silnice, přejezdy (závory / světla / kříž), mosty a tunely (krajina.json).
// Data se čtou po úsecích trasy (200 m) a jen kolem právě jetého místa; mimo území s mapou vrací „nevím“ (null)
// a kabina pak kreslí obecnou krajinu jako dřív.
import { decode, Znovu } from './geo.js';

export const PLOCHY = ['A', 'L', 'I', 'U', 'P', 'F', 'G', 'Z'];   // pořadí přednosti při překryvu ploch
const CESTY = new Set(['M', 'T', 'R', 's', 'f', 'w', 'r', 'y']);
const USEK = 200, OKOLI = 260, MAX_DLAZDIC = 30;

// bod v mnohoúhelníku (sudo-liché pravidlo)
export function vPolygonu(x, y, pg) {
  let c = false;
  for (let i = 0, j = pg.length - 1; i < pg.length; j = i++) {
    const xi = pg[i][0], yi = pg[i][1], xj = pg[j][0], yj = pg[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// průsečík úseček a–b a c–d: parametr t na a–b, nebo null
export function prusecik(a, b, c, d) {
  const r = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]); if (!r) return null;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / r;
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / r;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}
export function vzdUsecky(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const u = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy);
}
// spojí navazující rozsahy [od, do] (např. most nebo tunel přes hranici úseků)
export function spojRozsahy(r, mezera = 12) {
  const a = r.map(x => x.slice()).sort((p, q) => p[0] - q[0]), out = [];
  for (const x of a) { const l = out[out.length - 1]; if (l && x[0] <= l[1] + mezera) l[1] = Math.max(l[1], x[1]); else out.push(x); }
  return out;
}
const hash = k => { let h = (k * 2654435761) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };

// rozbor dlaždice (pole zakódovaných čar podle třídy) do ploch, čar a budov ve světových metrech
export function rozeberDlazdici(l, P, bi = []) {
  const d = { plochy: {}, cary: [], budovy: [] };
  for (const [c, arr] of Object.entries(l || {})) {
    for (let i = 0; i < arr.length; i++) {
      let pts; try { pts = decode(arr[i]).map(q => [P.x(q[1]), P.y(q[0])]); } catch { continue; }
      if (pts.length < 2) continue;
      if (c === 'b') {
        let sx = 0, sy = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, A = 0;
        for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) { A += pts[j][0] * pts[k][1] - pts[k][0] * pts[j][1]; }
        for (const [x, y] of pts) { sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        d.budovy.push({ id: arr[i].slice(0, 12) + arr[i].length, x: sx / pts.length, y: sy / pts.length, plocha: Math.abs(A / 2), sirka: Math.max(x1 - x0, y1 - y0), pts, ccw: A > 0, info: bi[i] || '' });
      } else if (PLOCHY.includes(c)) {
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
        for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        (d.plochy[c] || (d.plochy[c] = [])).push({ pts, bb: [x0, y0, x1, y1] });
      } else if (CESTY.has(c)) {
        for (let k = 1; k < pts.length; k++) d.cary.push({ c, a: pts[k - 1], b: pts[k], id: c + arr[i].slice(0, 10) + arr[i].length + ':' + k });
      }
    }
  }
  return d;
}

// mřížka pro rychlé hledání bodů a úseček z krajina.json
function mriz(G = 60) {
  const m = new Map();
  const klic = (x, y) => Math.floor(x / G) + ',' + Math.floor(y / G);
  return {
    pridej(x, y, v) { const k = klic(x, y); let a = m.get(k); if (!a) m.set(k, a = []); a.push(v); },
    kolem(x, y) { const gx = Math.floor(x / G), gy = Math.floor(y / G), out = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = m.get((gx + i) + ',' + (gy + j)); if (a) out.push(...a); } return out; },
  };
}
export function pripravDoplnky(j, P) {
  const D = { prejezdy: mriz(), cary: mriz() };
  for (const [la, lo, t] of j.p || []) { const x = P.x(lo), y = P.y(la); D.prejezdy.pridej(x, y, { x, y, t }); }
  for (const k of ['mz', 'ms', 'tz', 'ts', 'mf', 'tf']) for (const s of j[k] || []) {
    let pts; try { pts = decode(s).map(q => [P.x(q[1]), P.y(q[0])]); } catch { continue; }
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], u = { k, a, b }, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 0; t <= L; t += 40) D.cary.pridej(a[0] + (b[0] - a[0]) * t / (L || 1), a[1] + (b[1] - a[1]) * t / (L || 1), u); D.cary.pridej(b[0], b[1], u); }
  }
  // nástupiště (čáry/plochy s číslem), zastávky autobusu, přístřešky a hlavní návěstidla
  D.nast = []; D.nastMriz = mriz(80);
  (j.np || []).forEach(([e, ref], i) => { let pts; try { pts = decode(e).map(q => [P.x(q[1]), P.y(q[0])]); } catch { return; } const n = { i, pts, ref }; D.nast.push(n); for (const q of pts) D.nastMriz.pridej(q[0], q[1], n); });
  D.bus = mriz(); for (const [la, lo, f] of j.bz || []) { const x = P.x(lo), y = P.y(la); D.bus.pridej(x, y, { x, y, f }); }
  D.pristr = mriz(); for (const [la, lo] of j.ps || []) { const x = P.x(lo), y = P.y(la); D.pristr.pridej(x, y, { x, y }); }
  D.navest = mriz(); for (const [la, lo] of j.nv || []) { const x = P.x(lo), y = P.y(la); D.navest.pridej(x, y, { x, y }); }
  return D;
}
// leží bod na mostě / v tunelu daného druhu (souběžně se směrem dir, je-li zadán)?
export function naCare(D, k, p, tol, dir) {
  if (!D) return false;
  for (const u of D.cary.kolem(p[0], p[1])) {
    if (u.k !== k || vzdUsecky(p, u.a, u.b) > tol) continue;
    if (dir) { const ex = u.b[0] - u.a[0], ey = u.b[1] - u.a[1], el = Math.hypot(ex, ey) || 1; if (Math.abs((ex * dir[0] + ey * dir[1]) / el) < 0.8) continue; }
    return true;
  }
  return false;
}

export function vytvorKrajinu(svet, nacti = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })) {
  const dlazdice = new Map(), nacita = new Set(), znovu = new Znovu();
  let verze = 0;   // zvýší se, když se dodatečně stáhne chybějící část; rozpočítaná krajina trasy se pak přepočítá
  let doplnky, doplnkyStav = 'nic';
  const P = () => svet.proj;
  function klicBodu(x, y) {
    const [la, lo] = P().ll(x, y), b = svet.meta.bbox, T = svet.meta.tile;
    return Math.floor((lo - b[1]) / T.dlon) + '_' + Math.floor((la - b[0]) / T.dlat);
  }
  // dlaždice: objekt, null (na tomto místě mapa není) nebo undefined (ještě se načítá)
  function dlazdice_(k) {
    if (!svet.tileSet || !svet.tileSet.has(k)) return null;
    const t = dlazdice.get(k); if (t) { t.pouzito = Date.now(); if (!t.chybi) return t; }
    if (!nacita.has(k) && nacita.size < 6 && znovu.smi(k)) {
      nacita.add(k);
      nacti(svet.base + 't/' + k + '.json?v=' + encodeURIComponent(svet.meta.vytvoreno || svet.meta.v || ''))
        .then(j => { if (znovu.ok(k)) verze++; dlazdice.set(k, { ...rozeberDlazdici(j.l, P(), j.bi), pouzito: Date.now() }); uklid(); })
        .catch(() => { znovu.chyba(k); dlazdice.set(k, { plochy: {}, cary: [], budovy: [], chybi: true, pouzito: Date.now() }); })   // zatím prázdná, stáhne se znovu
        .finally(() => nacita.delete(k));
    }
    return t;
  }
  function uklid() {
    if (dlazdice.size <= MAX_DLAZDIC) return;
    [...dlazdice.entries()].sort((a, b) => a[1].pouzito - b[1].pouzito).slice(0, dlazdice.size - MAX_DLAZDIC).forEach(([k]) => dlazdice.delete(k));
  }
  function nactiDoplnky() {
    if ((doplnkyStav !== 'nic' && doplnkyStav !== 'chybi') || !svet.base || !znovu.smi('doplnky')) return;
    if (doplnkyStav === 'nic') doplnkyStav = 'nacita'; else if (nacita.has('doplnky')) return;
    nacita.add('doplnky');
    nacti(svet.base + 'krajina.json?v=' + encodeURIComponent(svet.meta.vytvoreno || '')).then(j => { doplnky = pripravDoplnky(j, P()); doplnkyStav = 'ok'; if (znovu.ok('doplnky')) verze++; })
      .catch(() => { doplnkyStav = 'chybi'; znovu.chyba('doplnky'); }).finally(() => nacita.delete('doplnky'));
  }
  // třída plochy v bodě: písmeno, '-' (nic zvláštního), null (mimo mapu), undefined (data se načítají)
  function tridaBodu(x, y) {
    if (!svet.meta) return null;
    const t = dlazdice_(klicBodu(x, y)); if (!t) return t;
    for (const c of PLOCHY) for (const p of t.plochy[c] || []) { const b = p.bb; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (vPolygonu(x, y, p.pts)) return c; }
    return '-';
  }

  // krajina pro jednu trasu (T: {pts, cum, delka}); bodNa(T, s) → [x, y]
  function trasa(T, vlak, bodNa) {
    nactiDoplnky();
    const pasy = new Map(), useky = new Map(), videno = new Set();
    let mojeVerze = verze;
    const obnov = () => { nactiDoplnky(); if (mojeVerze !== verze) { mojeVerze = verze; pasy.clear(); useky.clear(); videno.clear(); } };
    const smer = w => { const a = bodNa(T, w - 3), b = bodNa(T, w + 3); const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
    // bod vedle trasy: o > 0 vpravo ve směru jízdy
    const vedle = (w, o) => { const p = bodNa(T, w), [fx, fy] = smer(w); return [p[0] - fy * o, p[1] + fx * o]; };
    function trida(w, o) {
      if (mojeVerze !== verze) obnov();
      const k = w + '|' + o; if (pasy.has(k)) return pasy.get(k);
      const [x, y] = vedle(w, o), c = tridaBodu(x, y);
      if (c !== undefined) { if (pasy.size > 20000) pasy.clear(); pasy.set(k, c); }
      return c;
    }
    function usek(i) {
      if (useky.has(i)) return useky.get(i);
      const w0 = i * USEK, w1 = Math.min(T.delka, w0 + USEK); if (w0 > T.delka || w0 < 0) return null;
      const vz = []; for (let w = w0; w <= w1; w += 5) vz.push({ w, p: bodNa(T, w) });
      // potřebné dlaždice (bez nich se úsek nepočítá – zkusí se v dalším snímku znovu)
      const klice = new Set(); for (const { p } of vz) for (const dx of [-OKOLI, 0, OKOLI]) for (const dy of [-OKOLI, 0, OKOLI]) klice.add(klicBodu(p[0] + dx, p[1] + dy));
      const tiles = []; let chybi = false;
      for (const k of klice) { const t = dlazdice_(k); if (t === undefined) chybi = true; else if (t) tiles.push(t); }
      if (chybi || doplnkyStav === 'nacita') return null;
      const U = { znamo: tiles.length > 0, budovy: [], stromy: [], cesty: [], krizeni: [], most: [], tunel: [], nastupiste: [], navestidla: [], pristresky: [], busZast: [] };
      if (!U.znamo) { useky.set(i, U); return U; }
      const blizko = (p, max) => { let d = 1e9; for (const v of vz) { const e = Math.hypot(v.p[0] - p[0], v.p[1] - p[1]); if (e < d) d = e; } return d < max ? d : -1; };
      // silnice, cesty, vodní toky (a koleje u autobusu) do 250 m od trasy
      for (const t of tiles) for (const s of t.cary) {
        if (videno.has(s.id)) continue;
        const m = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]; if (blizko(m, 250) < 0 && blizko(s.a, 250) < 0) continue;
        videno.add(s.id); U.cesty.push(s);
      }
      // budovy do 150 m od trasy (ne přímo na ní)
      for (const t of tiles) for (const b of t.budovy) {
        if (videno.has('b' + b.id)) continue;
        const d = blizko([b.x, b.y], 150); if (d < 0) continue; videno.add('b' + b.id);
        if (d > (vlak ? 6 : 8)) U.budovy.push(b);
      }
      // místní souřadnice bodu vůči trase úseku: w (vzdálenost podél trasy), o (vpravo +)
      const jA = Math.max(1, lowerIdx(T.cum, w0 - 600)), jB = Math.min(T.pts.length - 1, lowerIdx(T.cum, w1 + 600) + 1);
      const naTrasu = q => {   // kolmý průmět na trasu v okolí úseku → { w, o }
        let nej = null;
        for (let k = jA; k <= jB; k++) { const a = T.pts[k - 1], b = T.pts[k], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
          const u = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (L * L))), px = a[0] + dx * u, py = a[1] + dy * u, d = Math.hypot(q[0] - px, q[1] - py);
          if (!nej || d < nej.d) nej = { d, w: T.cum[k - 1] + u * L, o: (-(q[0] - px) * dy + (q[1] - py) * dx) / L }; }
        return nej && nej.d < 60 ? { w: nej.w, o: nej.o } : null; };
      if (doplnky && doplnky.nast) {
        // nástupiště podél trasy (jen u vlaku): rozsah w a vzdálenost hran od osy koleje
        if (vlak) for (const v of vz.filter((_, k) => k % 4 === 0)) for (const n of doplnky.nastMriz.kolem(v.p[0], v.p[1])) {
          if (videno.has('n' + n.i)) continue;
          const pr = n.pts.map(naTrasu).filter(Boolean); if (pr.length < 2) continue;
          const os = pr.map(q => q.o), om = os.reduce((a, b) => a + b, 0) / os.length; if (Math.abs(om) > 60 || Math.abs(om) < 1.5) continue;
          videno.add('n' + n.i);
          const ws = pr.map(q => q.w), str = Math.sign(om), blizko = Math.min(...os.map(o => Math.abs(o))), daleko = Math.max(...os.map(o => Math.abs(o)));
          // plocha nástupiště: skutečné hrany; čára (jen hrana) → šířka 3 m směrem od naší koleje
          const o1 = str * Math.max(1.75, blizko), o2 = str * Math.max(Math.abs(o1) + (daleko - blizko < 2 ? 3 : 0), daleko);
          U.nastupiste.push({ w0: Math.min(...ws), w1: Math.max(...ws), o1, o2, ref: n.ref });
        }
        for (const v of vz.filter((_, k) => k % 3 === 0)) {
          if (vlak) for (const q of doplnky.navest.kolem(v.p[0], v.p[1])) { const t = naTrasu([q.x, q.y]); const id = 's' + Math.round(q.x) + ':' + Math.round(q.y); if (t && t.o > 1.5 && t.o < 6 && !videno.has(id)) { videno.add(id); U.navestidla.push(t); } }
          for (const q of doplnky.pristr.kolem(v.p[0], v.p[1])) { const t = naTrasu([q.x, q.y]); const id = 'p' + Math.round(q.x) + ':' + Math.round(q.y); if (t && Math.abs(t.o) > 2 && Math.abs(t.o) < 16 && !videno.has(id)) { videno.add(id); U.pristresky.push(t); } }
          if (!vlak) for (const q of doplnky.bus.kolem(v.p[0], v.p[1])) { const t = naTrasu([q.x, q.y]); const id = 'z' + Math.round(q.x) + ':' + Math.round(q.y); if (t && Math.abs(t.o) < 14 && !videno.has(id)) { videno.add(id); U.busZast.push({ ...t, f: q.f }); } }
        }
      }
      // koleje stanice: naše vlastní kolej (leží na trase) se nekreslí podruhé
      if (vlak) for (const s of U.cesty) if (s.c === 'r' || s.c === 'y') { const t = naTrasu([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]); s.vlastni = !!t && Math.abs(t.o) < 2.2; }
      // ulice ve městě: chodníky u silnic v zástavbě
      for (const s of U.cesty) if (/^[RTs]$/.test(s.c)) { const c = tridaBodu((s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2); s.mesto = c === 'L' || c === 'U' || c === 'P'; }
      // stromy: v lese hustě, na loukách, v zahradách a parcích řídce (poloha stromu je náhodná, plocha skutečná)
      for (const { w } of vz) for (const str of [-1, 1]) for (let r = 0; r < 3; r++) {
        const h = hash(w * 13 + (str + 1) * 7 + r * 1013), o = str * (7 + h * h * 150), c = trida(Math.round(w), Math.round(o));
        const h2 = hash(w * 31 + r * 97 + (str + 1) * 3);
        if (c === 'F' ? h2 < 0.75 : c === 'G' || c === 'P' ? h2 < 0.06 : c === 'L' || c === '-' ? h2 < 0.03 : false) {
          const p = vedle(w, o); U.stromy.push({ x: p[0], y: p[1], jehl: c === 'F' && hash(w + r * 7 + str) < 0.55, h: h2 });
        }
      }
      // křížení trasy s cestami a vodou + zabezpečení přejezdu (krajina.json)
      const krizi = vlak ? new Set(['M', 'T', 'R', 's', 'f', 'w']) : new Set(['r', 'w']);
      const iA = Math.max(0, lowerIdx(T.cum, w0) - 1), iB = Math.min(T.pts.length - 1, lowerIdx(T.cum, w1) + 1);
      let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
      for (let k = iA; k <= iB; k++) { const [x, y] = T.pts[k]; bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y); }
      const zkouseno = new Set();
      for (const t of tiles) for (const s of t.cary) {
        if (!krizi.has(s.c) || zkouseno.has(s.id)) continue; zkouseno.add(s.id);
        if (Math.max(s.a[0], s.b[0]) < bx0 || Math.min(s.a[0], s.b[0]) > bx1 || Math.max(s.a[1], s.b[1]) < by0 || Math.min(s.a[1], s.b[1]) > by1) continue;
        for (let k = iA + 1; k <= iB; k++) {
          const t = prusecik(T.pts[k - 1], T.pts[k], s.a, s.b); if (t == null) continue;
          const w = T.cum[k - 1] + t * (T.cum[k] - T.cum[k - 1]); if (w < w0 || w >= w1) continue;
          const p = [T.pts[k - 1][0] + (T.pts[k][0] - T.pts[k - 1][0]) * t, T.pts[k - 1][1] + (T.pts[k][1] - T.pts[k - 1][1]) * t];
          const dl = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) || 1, d = [(s.b[0] - s.a[0]) / dl, (s.b[1] - s.a[1]) / dl];
          U.krizeni.push({ w, c: s.c, p, d, id: s.id, typ: typKrizeni(s.c, p, vlak) });
        }
      }
      U.krizeni.sort((a, b) => a.w - b.w);
      U.krizeni = U.krizeni.filter((k, j, a) => !a.slice(0, j).some(q => q.c === k.c && Math.abs(q.w - k.w) < 15));
      // jeden přejezd = jedny značky: k témuž přejezdu se přiřadí jen hlavní z blízkých cest (silnice před polní cestou)
      const PORADI = 'MTRsfr';
      U.krizeni = U.krizeni.filter(k => !(k.typ && k.typ.startsWith('prejezd') && U.krizeni.some(q => q !== k && q.typ && q.typ.startsWith('prejezd') && Math.abs(q.w - k.w) < 25 && PORADI.indexOf(q.c) < PORADI.indexOf(k.c))));
      // trasa na mostě / v tunelu (souvislé úseky)
      for (const druh of ['most', 'tunel']) {
        const k = (druh === 'most' ? 'm' : 't') + (vlak ? 'z' : 's'); let beh = null;
        for (const { w, p } of vz) {
          if (naCare(doplnky, k, p, 4, smer(w))) { if (!beh) U[druh].push(beh = [w, w]); beh[1] = w; } else beh = null;
        }
      }
      useky.set(i, U); return U;
    }
    function typKrizeni(c, p, vlak) {
      if (!doplnky) return c === 'w' ? 'voda' : null;
      if (c === 'w') return naCare(doplnky, vlak ? 'tz' : 'ts', p, 6) ? null : 'voda';
      if (naCare(doplnky, vlak ? 'mz' : 'ms', p, 7)) return 'pod';     // jedeme po mostě nad cestou / tratí
      if (naCare(doplnky, vlak ? 'ms' : 'mz', p, 7)) return 'nad';     // most nad námi
      if (naCare(doplnky, vlak ? 'tz' : 'ts', p, 7) || naCare(doplnky, vlak ? 'ts' : 'tz', p, 7)) return null;
      if (c === 'f' && naCare(doplnky, 'mf', p, 8)) return 'lavka';                   // lávka pro pěší nad námi
      if (c === 'f' && naCare(doplnky, 'tf', p, 8)) return 'podchod';                 // podchod pod námi
      let best = null, bd = 25; for (const q of doplnky.prejezdy.kolem(p[0], p[1])) { const d = Math.hypot(q.x - p[0], q.y - p[1]); if (d < bd) { bd = d; best = q; } }
      return best ? 'prejezd' + best.t : null;                         // bez záznamu o přejezdu nic nevymýšlíme
    }
    return {
      trida,
      vedle,
      // úseky trasy v rozsahu [s0, s1]; nenačtené zatím vynechá (kabina tam kreslí obecnou krajinu)
      useky(s0, s1) { obnov(); const out = []; for (let i = Math.floor(Math.max(0, s0) / USEK); i * USEK <= Math.min(T.delka, s1); i++) { const u = usek(i); out.push(u); } return out; },
      zname(w) { const u = useky.get(Math.floor(w / USEK)); return !!(u && u.znamo); },
      doplnky: () => doplnkyStav,
    };
  }
  return { trasa, tridaBodu };
}
function lowerIdx(cum, s) { let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; } return lo; }
