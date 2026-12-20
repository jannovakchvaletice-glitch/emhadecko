// Volná jízda: hráč sám řídí autobus po skutečných silnicích nebo vlak po skutečných kolejích (mapová data OSM),
// na křižovatkách a výhybkách volí směr šipkami, staví na skutečných zastávkách a vozí cestující do jejich cíle.
// Bez časového tlaku: za každého dovezeného cestujícího je hvězdička.
import { decode } from './geo.js';
import { jmeno } from './cesta.js';

/* ---------- graf silnic / kolejí ---------- */
const klic = p => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);   // 0,5 m
const delka = pts => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; };

// Z čar (pole bodů v metrech) postaví graf: uzly v křižovatkách a koncích, hrany mezi nimi.
// Konec čáry, který se nedotýká jiné čáry (zjednodušením se ztratil společný bod), se připojí k čáře do `prichyt` m.
export function postavGraf(cary, prichyt = 6) {
  const L = cary.filter(c => c.length >= 2).map(c => c.map(p => [p[0], p[1]]));
  // 1) přichycení volných konců na nejbližší bod jiné čáry (vloží se tam nový bod)
  const pocet = new Map(); for (const c of L) for (const p of c) pocet.set(klic(p), (pocet.get(klic(p)) || 0) + 1);
  for (let i = 0; i < L.length; i++) for (const kon of [0, L[i].length - 1]) {
    const p = L[i][kon]; if (pocet.get(klic(p)) > 1) continue;
    let nej = null;
    for (let j = 0; j < L.length; j++) { if (j === i) continue; const c = L[j];
      for (let k = 1; k < c.length; k++) { const a = c[k - 1], b = c[k], dx = b[0] - a[0], dy = b[1] - a[1], LL = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / LL)), q = [a[0] + dx * u, a[1] + dy * u], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < prichyt && (!nej || d < nej.d)) nej = { d, j, k, q, u }; } }
    if (!nej) continue;
    const c = L[nej.j];
    if (nej.u <= 0.001) nej.q = c[nej.k - 1]; else if (nej.u >= 0.999) nej.q = c[nej.k]; else c.splice(nej.k, 0, nej.q);
    L[i][kon] = nej.q.slice(); pocet.set(klic(nej.q), (pocet.get(klic(nej.q)) || 0) + 2);
  }
  // 2) uzly: konce čar a body sdílené více čarami
  const uziti = new Map(); for (const c of L) { const vid = new Set(); for (const p of c) { const k = klic(p); if (vid.has(k)) continue; vid.add(k); uziti.set(k, (uziti.get(k) || 0) + 1); } }
  const uzly = new Map(), hrany = [];
  const uzel = p => { const k = klic(p); let u = uzly.get(k); if (!u) uzly.set(k, u = { k, p, hrany: [] }); return u; };
  for (const c of L) {
    let start = 0;
    for (let i = 1; i < c.length; i++) {
      if (i === c.length - 1 || uziti.get(klic(c[i])) > 1) {
        const pts = c.slice(start, i + 1); const len = delka(pts);
        if (len > 0.5) { const a = uzel(pts[0]), b = uzel(pts[pts.length - 1]); const h = { id: hrany.length, a, b, pts, len }; hrany.push(h); a.hrany.push(h); if (b !== a) b.hrany.push(h); }
        start = i;
      }
    }
  }
  return { uzly, hrany };
}
// bod a směr na hraně ve vzdálenosti d od začátku ve směru dir (+1 a→b, -1 b→a)
export function naHrane(h, dir, d) {
  const pts = dir > 0 ? h.pts : [...h.pts].reverse();
  let z = Math.max(0, Math.min(h.len, d));
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (z <= l || i === pts.length - 1) { const t = l ? Math.min(1, z / l) : 0; return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: Math.atan2(b[1] - a[1], b[0] - a[0]) }; } z -= l; }
  return { x: pts[0][0], y: pts[0][1], a: 0 };
}
const koncovyUzel = (h, dir) => dir > 0 ? h.b : h.a;
// směr hrany na jejím začátku (od uzlu u)
function smerOd(h, u) { const pts = h.a === u ? h.pts : [...h.pts].reverse(); const k = Math.min(pts.length - 1, 1); let i = k; while (i < pts.length - 1 && Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]) < 8) i++; return Math.atan2(pts[i][1] - pts[0][1], pts[i][0] - pts[0][0]); }
const rozdilUhlu = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
// možnosti pokračování v uzlu na konci hrany: seřazené zleva doprava, s úhlem odbočení (− vlevo, + vpravo v souřadnicích s osou y na jih)
export function moznosti(h, dir) {
  const u = koncovyUzel(h, dir), prich = naHrane(h, dir, h.len - 0.01).a;
  let m = u.hrany.filter(x => x !== h || h.a === h.b).map(x => ({ h: x, dir: x.a === u ? 1 : -1, uhel: rozdilUhlu(prich, smerOd(x, u)) }));
  m = m.filter(x => Math.abs(x.uhel) < Math.PI * 0.8);   // bez otáčení na místě
  return m.sort((p, q) => p.uhel - q.uhel);
}
export function rovne(m) { return m.reduce((a, x) => !a || Math.abs(x.uhel) < Math.abs(a.uhel) ? x : a, null); }

/* ---------- vozidlo ---------- */
export function vytvorVozidlo(graf, h, dir, d, druh) {
  const V = { graf, h, dir, d, v: 0, druh, volba: null, plyn: false, brzda: false, konecCesty: false, ujeto: 0 };
  const VMAX = druh === 'vlak' ? 80 / 3.6 : 50 / 3.6, ZRYCH = druh === 'vlak' ? 0.6 : 1.4, BRZD = druh === 'vlak' ? 1.2 : 3.0;
  V.krok = dt => {   // dt v sekundách
    if (V.plyn && !V.brzda) V.v = Math.min(VMAX, V.v + ZRYCH * dt);
    else if (V.brzda) V.v = Math.max(0, V.v - BRZD * dt);
    else V.v = Math.max(0, V.v - 0.15 * dt);
    let zbyva = V.v * dt; V.ujeto += zbyva;
    while (zbyva > 0) {
      const k = V.h.len - V.d;
      if (zbyva < k) { V.d += zbyva; break; }
      zbyva -= k;
      const m = moznosti(V.h, V.dir);
      const dalsi = (V.volba && m.find(x => x.h === V.volba.h && x.dir === V.volba.dir)) || rovne(m);
      if (!dalsi) { V.d = V.h.len; V.v = 0; V.konecCesty = true; break; }   // slepá cesta: stát, nabídne se otočení
      V.h = dalsi.h; V.dir = dalsi.dir; V.d = 0; V.volba = null; V.konecCesty = false;
    }
  };
  V.poloha = () => naHrane(V.h, V.dir, V.d);
  V.otocit = () => { V.dir = -V.dir; V.d = V.h.len - V.d; V.v = 0; V.konecCesty = false; V.volba = null; };
  // cesta dopředu podle zvolené odbočky a dál rovně: body a vzdálenost k nejbližšímu uzlu s volbou
  V.vpred = (n = 1500) => {
    const body = []; let h = V.h, dir = V.dir, d = V.d, ujeto = 0, prvni = true, kVolbe = null, volbaMoz = null, hranyId = [];
    for (let g = 0; g < 200 && ujeto < n; g++) {
      const pts = dir > 0 ? h.pts : [...h.pts].reverse(); let acc = 0;
      for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (acc + l > d) { if (!body.length) { const t = Math.max(0, (d - acc) / (l || 1)); body.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } body.push(b); } acc += l; }
      ujeto += h.len - d; hranyId.push(h.id * dir);
      const m = moznosti(h, dir);
      if (m.length > 1 && kVolbe == null) { kVolbe = ujeto; volbaMoz = m; }
      const dalsi = (prvni && V.volba && m.find(x => x.h === V.volba.h && x.dir === V.volba.dir)) || rovne(m);
      if (!dalsi) break; h = dalsi.h; dir = dalsi.dir; d = 0; prvni = false;
    }
    return { body, kVolbe, moznosti: volbaMoz, klic: hranyId.join(',') };
  };
  return V;
}
// nejbližší místo na grafu k bodu: hrana, směr podle úhlu a vzdálenost od začátku
export function umisti(graf, x, y, uhel = null) {
  let nej = null;
  for (const h of graf.hrany) { let acc = 0;
    for (let i = 1; i < h.pts.length; i++) { const a = h.pts[i - 1], b = h.pts[i], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (l * l))), d = Math.hypot(x - a[0] - dx * u, y - a[1] - dy * u);
      if (!nej || d < nej.vzd) nej = { h, vzd: d, dOd: acc + u * l, smer: Math.atan2(dy, dx) }; acc += l; } }
  if (!nej) return null;
  const dir = uhel == null || Math.abs(rozdilUhlu(nej.smer, uhel)) < Math.PI / 2 ? 1 : -1;
  return { h: nej.h, dir, d: dir > 0 ? nej.dOd : nej.h.len - nej.dOd, vzd: nej.vzd };
}

/* ---------- cestující ---------- */
// zastávky v okolí dostanou čekající cestující s cílem na jiné zastávce téhož druhu 0,8–5 km daleko
export function vytvorCestujici(zastavky, nahoda = Math.random) {
  const C = { cekaji: new Map(), veze: [], dovezeno: 0, kapacita: 40 };
  C.dopln = (x, y, t) => {
    for (const z of zastavky) {
      const d = Math.hypot(z.x - x, z.y - y); if (d > 2500) continue;
      const c = C.cekaji.get(z.id); if (c && (c.lidi.length || t - c.t < 180_000)) continue;
      const cile = zastavky.filter(q => q !== z && Math.hypot(q.x - z.x, q.y - z.y) > 800 && Math.hypot(q.x - z.x, q.y - z.y) < 5000);
      const n = cile.length ? 1 + Math.floor(nahoda() * 4) : 0;   // na každé zastávce aspoň jeden
      C.cekaji.set(z.id, { t, lidi: Array.from({ length: n }, () => ({ cil: cile[Math.floor(nahoda() * cile.length)].id, ikona: ['👧', '👦', '👩', '👨', '👵', '👴', '🧑'][Math.floor(nahoda() * 7)] })) });
    }
  };
  // otevřené dveře na zastávce z: vystoupí ti, kdo sem jedou, a nastoupí čekající
  C.dvere = (z, t) => {
    const ven = C.veze.filter(p => p.cil === z.id); C.veze = C.veze.filter(p => p.cil !== z.id); C.dovezeno += ven.length;
    const c = C.cekaji.get(z.id), dovnitr = c ? c.lidi.splice(0, Math.max(0, C.kapacita - C.veze.length)) : [];
    C.veze.push(...dovnitr); if (c) c.t = t;
    return { ven, dovnitr };
  };
  return C;
}

/* ---------- celá hra: načtení dat, ovládání, mapa, kabina ---------- */
const enc = (pts) => { let out = '', pl = 0, po = 0; const e = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [la, lo] of pts) { const a = Math.round(la * 1e5), b = Math.round(lo * 1e5); out += e(a - pl) + e(b - po); pl = a; po = b; } return out; };
const TRIDY = { bus: ['M', 'T', 'R', 's'], vlak: ['r', 'y'] };
const BODY_KLIC = 'emhadecko-volna';

export function vytvorVolnouJizdu({ svet, mapa, ui, kabina, onKonec }) {
  let J = null, obal = null, raf = 0, posl = 0, mapaPosluchac = false;
  const nactiDlazdici = k => fetch(svet.base + 't/' + k + '.json?v=' + encodeURIComponent(svet.meta.vytvoreno || '')).then(r => r.ok ? r.json() : { l: {} }).catch(() => ({ l: {} }));
  async function graf(x, y, druh, R = 3000) {
    const keys = svet.tileKeysIn({ x0: x - R, x1: x + R, y0: y - R, y1: y + R }).filter(k => svet.tileSet.has(k));
    const P = svet.proj, cary = new Map();
    for (const j of await Promise.all(keys.map(nactiDlazdici))) for (const c of TRIDY[druh]) for (const e of (j.l || {})[c] || []) if (!cary.has(e)) { try { cary.set(e, decode(e).map(q => [P.x(q[1]), P.y(q[0])])); } catch { /* */ } }
    const G = postavGraf([...cary.values()]); G.stred = [x, y]; G.R = R; return G;
  }
  function zastavkyGrafu(G, druh) {
    const out = [];
    for (const s of svet.stops) {
      if (!s.d.includes(druh) || Math.hypot(s.x - G.stred[0], s.y - G.stred[1]) > G.R) continue;
      const m = umisti(G, s.x, s.y); if (!m || m.vzd > (druh === 'vlak' ? 80 : 45)) continue;
      out.push({ id: s.n + '|' + Math.round(s.x) + '|' + Math.round(s.y), n: s.n, x: s.x, y: s.y });
    }
    return out;
  }
  function body() { try { return JSON.parse(localStorage.getItem(BODY_KLIC) || '{}'); } catch { return {}; } }
  function ulozBody(b) { try { localStorage.setItem(BODY_KLIC, JSON.stringify(b)); } catch { /* */ } }

  async function start(druh) {
    stop();
    ui.zavri(); ui.hlaska(druh === 'vlak' ? 'Připravuji koleje…' : 'Připravuji silnice…');
    // začíná se u zastávky (nádraží) nejblíž středu mapy
    const c0 = mapa.cam, zac = svet.stops.filter(q => q.d.includes(druh)).reduce((a, q) => !a || Math.hypot(q.x - c0.x, q.y - c0.y) < Math.hypot(a.x - c0.x, a.y - c0.y) ? q : a, null);
    const c = zac ? { x: zac.x, y: zac.y } : { x: c0.x, y: c0.y }, G = await graf(c.x, c.y, druh);
    if (!G.hrany.length) { ui.hlaska('Tady na mapě nejsou ' + (druh === 'vlak' ? 'koleje' : 'silnice') + '. Posuň mapu jinam.'); return; }
    // start: nejbližší zastávka k místu na mapě (stojí se u ní), jinak nejbližší místo na cestě
    const Z = zastavkyGrafu(G, druh);
    const z0 = Z.reduce((a, z) => !a || Math.hypot(z.x - c.x, z.y - c.y) < Math.hypot(a.x - c.x, a.y - c.y) ? z : a, null);
    const m = z0 ? umisti(G, z0.x, z0.y) : umisti(G, c.x, c.y);
    J = { druh, G, Z, V: vytvorVozidlo(G, m.h, m.dir, m.d, druh), C: vytvorCestujici(Z), pohled: 'mapa', sleduj: true, dvereOtevreny: false, uZast: null, planKlic: '', b: body() };
    J.C.kapacita = druh === 'vlak' ? 120 : 40;
    J.C.dopln(c.x, c.y, Date.now());
    vytvorOvladani();
    mapa.moje = now => J ? [{ v: { id: 'moje', linka: druh === 'vlak' ? 'Já' : 'Já', druh, nazev: '' }, ...J.V.poloha(), ja: true }] : [];
    mapa.sledovany = v => v.id === 'moje';
    mapa.cam.s = Math.max(mapa.cam.s, 0.9);   // přiblížit na úroveň ulic
    posl = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(smycka);
    ui.hlaska(z0 ? `Stojíš na zastávce ${jmeno(z0.n)}. Otevři dveře 🚪 a nabírej cestující!` : 'Rozjeď se plynem ⏩.');
  }
  function stop() {
    cancelAnimationFrame(raf); if (obal) obal.remove(); obal = null;
    if (J && J.pohled === 'kabina') kabina.stop();
    if (J) { mapa.moje = null; mapa.sledovany = null; mapa.body = []; mapa.onTap = J.tapPred || null; }
    J = null;
  }
  async function smycka(t) {
    if (!J) return;
    let dt = Math.min(0.5, (t - posl) / 1000); posl = t;
    if (!J.dvereOtevreny) while (dt > 0) { const k = Math.min(0.05, dt); J.V.krok(k); dt -= k; }   // i při pomalém vykreslování jede vozidlo správnou rychlostí
    const p = J.V.poloha();
    // mapa jede s vozidlem (plynule, bez dohánění), dokud s ní hráč nepohne
    if (J.pohled === 'mapa' && J.sleduj) { mapa.cam.x = p.x; mapa.cam.y = p.y; }
    // u zastávky?
    const prah = J.druh === 'vlak' ? 110 : 30;
    J.uZast = J.V.v < 0.4 ? J.Z.reduce((a, z) => { const d = Math.hypot(z.x - p.x, z.y - p.y); return d < prah && (!a || d < a.d) ? { z, d } : a; }, null)?.z || null : null;
    // dočtení grafu, když se vozidlo blíží k okraji načteného území
    if (!J.nacita && Math.hypot(p.x - J.G.stred[0], p.y - J.G.stred[1]) > J.G.R - 1200) {
      J.nacita = true; const druh = J.druh;
      graf(p.x, p.y, druh).then(G => { if (!J || !G.hrany.length) return; const q = J.V.poloha(); const m = umisti(G, q.x, q.y, q.a); if (!m || m.vzd > 5) { J.nacita = false; return; }
        J.G = G; J.V.graf = G; J.V.h = m.h; J.V.dir = m.dir; J.V.d = m.d; J.Z = zastavkyGrafu(G, druh); J.C.dopln(q.x, q.y, Date.now()); J.nacita = false; J.planKlic = ''; });
    }
    if (t - (J.tUi || 0) > 250) { J.tUi = t; aktualizujOvladani(); znackyNaMape(); }
    if (J.pohled === 'kabina') obnovKabinu();
    raf = requestAnimationFrame(smycka);
  }
  /* --- mapa: čekající cestující a cíle vezených --- */
  function znackyNaMape() {
    const cile = new Set(J.C.veze.map(q => q.cil)), out = [];
    for (const z of J.Z) {
      const c = J.C.cekaji.get(z.id), n = c ? c.lidi.length : 0;
      if (cile.has(z.id)) out.push({ x: z.x, y: z.y, typ: 'cil', znak: '🏁', barva: '#2f8a4a', text: `${jmeno(z.n)} · vystoupí ${J.C.veze.filter(q => q.cil === z.id).length}` });
      else if (n) { const p = J.V.poloha(), blizko = Math.hypot(z.x - p.x, z.y - p.y) < 700; out.push({ x: z.x, y: z.y, typ: 'moje', znak: String(n), barva: '#d9653b', text: blizko ? `${jmeno(z.n)} · čeká ${n}` : null }); }
    }
    mapa.body = out;
  }
  /* --- kabina: trasa před vozidlem podle zvolených odboček --- */
  function obnovKabinu() {
    const vp = J.V.vpred(2000);
    if (vp.klic !== J.planKlic || !kabina.bezi()) {
      J.planKlic = vp.klic;
      const P = svet.proj, pts = vp.body.map(([x, y]) => P.ll(x, y));
      if (pts.length < 2) return;
      // zastávky na plánované trase (do 30 m od ní)
      const zs = J.Z.filter(z => vp.body.some(b => Math.hypot(b[0] - z.x, b[1] - z.y) < (J.druh === 'vlak' ? 60 : 30))).map(z => { const [lat, lon] = P.ll(z.x, z.y); return { n: z.n, lat, lon, prij: null, odj: null, zp: null }; });
      const t = { g: enc(pts), pr: 5, zastavky: zs, linka: 'Já', druh: J.druh };
      kabina.start({ id: 'moje', druh: J.druh, linka: J.druh === 'vlak' ? 'Já' : 'Já', nazev: '' }, t, false, { mapa: () => prepniPohled('mapa'), konec: () => konec(), poloha: () => ({ ...J.V.poloha(), stoji: J.V.v < 0.3, usek: null, dalsi: null }), pozn: 'Řídíš sám – plyn, brzda a šipky na křižovatkách.' });
    }
  }
  function prepniPohled(p) {
    if (!J) return; J.pohled = p;
    if (p === 'kabina') { J.planKlic = ''; obnovKabinu(); } else { kabina.stop(); mapa.pauza = false; J.sleduj = true; }
    aktualizujOvladani();
  }
  function konec() {
    const n = J ? J.C.dovezeno : 0;
    if (J && n) { const b = body(); b.hvezdy = (b.hvezdy || 0) + n; b.nejvic = Math.max(b.nejvic || 0, n); ulozBody(b); }
    stop(); ui.hlaska(n ? `Konec jízdy. Dovezl jsi ${n} ${n === 1 ? 'cestujícího' : n < 5 ? 'cestující' : 'cestujících'} – ⭐ ${n}!` : 'Konec jízdy.');
    if (onKonec) onKonec();
  }
  /* --- ovládání (stejné na mapě i v kabině) --- */
  function vytvorOvladani() {
    obal = document.createElement('div'); obal.id = 'volna';
    obal.innerHTML = `<div class="volna-horni"><span class="volna-info"></span><button data-v="pohled"></button><button data-v="konec">Konec</button></div>
      <div class="volna-sipky"></div><div class="volna-zast"></div>
      <div class="volna-spodek"><button data-v="brzda" class="velke">🛑<small>Brzda</small></button><button data-v="dvere" class="velke">🚪<small>Dveře</small></button><button data-v="plyn" class="velke">⏩<small>Plyn</small></button></div>`;
    document.body.appendChild(obal);
    const drz = (b, k) => { const on = e => { e.preventDefault(); J && (J.V[k] = true); b.classList.add('drzi'); }, off = () => { J && (J.V[k] = false); b.classList.remove('drzi'); };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off); };
    drz(obal.querySelector('[data-v=plyn]'), 'plyn'); drz(obal.querySelector('[data-v=brzda]'), 'brzda');
    obal.addEventListener('click', e => {
      const b = e.target.closest('[data-v],[data-s]'); if (!b || !J) return;
      if (b.dataset.v === 'konec') konec();
      else if (b.dataset.v === 'pohled') prepniPohled(J.pohled === 'mapa' ? 'kabina' : 'mapa');
      else if (b.dataset.v === 'dvere') dvere();
      else if (b.dataset.v === 'otocit') { J.V.otocit(); J.planKlic = ''; }
      else if (b.dataset.v === 'najit') { J.sleduj = true; }
      else if (b.dataset.s != null) { const m = J.vp && J.vp.moznosti; if (m) { J.V.volba = m[+b.dataset.s]; J.planKlic = ''; } }
      aktualizujOvladani();
    });
    J.tapPred = mapa.onTap; mapa.onTap = () => true;
    if (!mapaPosluchac) { mapaPosluchac = true; document.getElementById('mapa').addEventListener('pointerdown', () => { if (J) J.sleduj = false; }); }
  }
  function dvere() {
    if (!J) return;
    if (J.dvereOtevreny) { J.dvereOtevreny = false; if (kabina.dvere) kabina.dvere(false); return; }
    if (!J.uZast) { ui.hlaska(J.V.v > 0.4 ? 'Nejdřív zastav.' : 'Dveře se otevírají jen na zastávce.'); return; }
    J.dvereOtevreny = true; if (kabina.dvere) kabina.dvere(true);
    const { ven, dovnitr } = J.C.dvere(J.uZast, Date.now());
    const zprava = [ven.length ? `Vystoupilo ${ven.length} ${ven.map(p => p.ikona).join('')} · ⭐ +${ven.length}` : '', dovnitr.length ? `Nastoupilo ${dovnitr.length} ${dovnitr.map(p => p.ikona).join('')}` : ''].filter(Boolean).join(' · ');
    ui.hlaska(`${jmeno(J.uZast.n)}: ${zprava || 'nikdo nečeká'}${dovnitr.length ? '. Kam jedou, ukazují 🏁 na mapě.' : ''}`);
    J.C.dopln(J.uZast.x, J.uZast.y, Date.now());
  }
  function aktualizujOvladani() {
    if (!J || !obal) return;
    const V = J.V, kmh = Math.round(V.v * 3.6);
    obal.querySelector('.volna-info').textContent = `${kmh} km/h · 👥 ${J.C.veze.length} · ⭐ ${J.C.dovezeno}`;
    obal.querySelector('[data-v=pohled]').textContent = J.pohled === 'mapa' ? (J.druh === 'vlak' ? '🚆 Kabina' : '🚌 Kabina') : '🗺️ Mapa';
    obal.classList.toggle('v-kabine', J.pohled === 'kabina');
    const d = obal.querySelector('[data-v=dvere]'); d.disabled = !J.uZast && !J.dvereOtevreny; d.classList.toggle('otevreno', J.dvereOtevreny);
    d.querySelector('small').textContent = J.dvereOtevreny ? 'Zavřít' : 'Dveře';
    // šipky před křižovatkou / výhybkou
    J.vp = V.vpred(400);
    const sip = obal.querySelector('.volna-sipky'), m = J.vp.moznosti;
    let h = '';
    if (V.konecCesty) h = `<span class="pozn">Dál to nejde.</span><button data-v="otocit">↩️ Otočit</button>`;
    else if (m && J.vp.kVolbe < 300) {
      const vyb = V.volba || rovne(m);
      h = `<span class="pozn">${J.druh === 'vlak' ? 'Výhybka' : 'Křižovatka'} za ${Math.max(0, Math.round(J.vp.kVolbe / 10) * 10)} m</span>` + m.map((x, i) => {
        const a = x.uhel * 180 / Math.PI, s = a < -60 ? '⬅️' : a < -15 ? '↖️' : a <= 15 ? '⬆️' : a <= 60 ? '↗️' : '➡️';
        return `<button data-s="${i}" class="${vyb && x.h === vyb.h && x.dir === vyb.dir ? 'vybrano' : ''}">${s}</button>`; }).join('');
    }
    if (!J.sleduj && J.pohled === 'mapa') h += `<button data-v="najit">📍 Najít</button>`;
    if (sip.dataset.h !== h) { sip.innerHTML = h; sip.dataset.h = h; }
    const zs = obal.querySelector('.volna-zast'); const zt = J.uZast ? `🚏 ${jmeno(J.uZast.n)}${J.C.cekaji.get(J.uZast.id)?.lidi.length ? ` · čeká ${J.C.cekaji.get(J.uZast.id).lidi.length}` : ''}${J.C.veze.some(q => q.cil === J.uZast.id) ? ' · tady někdo vystupuje' : ''}` : '';
    if (zs.textContent !== zt) zs.textContent = zt;
    zs.hidden = !zt;
  }
  return { start, stop, bezi: () => !!J };
}
