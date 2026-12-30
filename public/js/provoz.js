// Provoz na mapě: skutečné polohy vlaků a autobusů z /api/vozidla (Transitous přes sdílenou cache serveru).
// Server posílá celé spoje rozdělené na úseky mezi zastávkami; poloha se dopočítává podle času:
// během úseku vozidlo jede, mezi úseky stojí v zastávce, před prvním a po posledním úseku se nekreslí.
// Když živá data nejsou k dispozici, jede viditelně označený ukázkový provoz.
import { decode, route, along, bezVybezku } from './geo.js';

const OBNOVA = 30_000, VYPADEK = 5 * 60_000;   // po výpadku delším než 5 min ukázkový provoz
// skutečné GPS polohy vozidel PID přes náš server (/api/gps → Golemio, Operátor ICT); klient Golemio nikdy nevolá přímo
const GPS_OBNOVA = 15_000, GPS_STARI = 90_000, GPS_PAROVANI_M = 2500, GPS_NA_TRASE_M = 150;
const GPS_STOJI = 25_000, GPS_STOJI_MAX = 5 * 60_000;   // stejná poloha déle než 25 s = stojí; nejvýš 5 min, pak raději odhad
const KLOUZANI = 15_000, KLOUZANI_M = 750, PROLNUTI = 500;   // přesun mezi dvěma polohami GPS; zmizení a objevení při velkém rozdílu (2× 500 ms)
const GPS_OBLAST = '50.59,14.70,49.66,15.62';   // sever, západ, jih, východ – oblast hry (stejná adresa pro všechny → mezipaměť)
export const tripPID = id => { const m = /PID_(\d+_\d+_\d+)/.exec(String(id || '')); return m ? m[1] : null; };
export const linkaPID = l => String(l || '').replace(/^MHD\s*/i, '').trim();

// poloha GPS platí 90 s od poslední změny; potvrzeně stojící vozidlo déle
const platna = (g, t) => t - g.tPrij <= GPS_STARI || (g.klid && t - g.potvr <= GPS_STARI && t - g.tPrij <= GPS_STOJI_MAX);

export class Provoz {
  constructor(svet) { this.svet = svet; this.list = []; this.stav = 'načítám'; this.cas = 0; this.onChange = () => {}; this.cache = new Map(); this.gps = new Map(); this.gpsPar = new Map(); this.gpsVypnuto = 0; this.gpsOznameno = false; this.hladke = new Map(); this.gpsSamo = new Map(); this.videt = new Map(); this.onGps = () => {}; }

  start() {
    const go = () => { if (document.visibilityState === 'visible') this.nacti(); };
    go(); setInterval(go, OBNOVA);
    document.addEventListener('visibilitychange', go);
    const gps = () => { if (document.visibilityState === 'visible' && Date.now() > this.gpsVypnuto) this.nactiGps(); };
    gps(); setInterval(gps, GPS_OBNOVA);
    document.addEventListener('visibilitychange', gps);
  }

  // GPS polohy PID: převod do souřadnic mapy, napárování na spoje (podle ID spoje, jinak linka + nejbližší vozidlo)
  async nactiGps() {
    try {
      const r = await fetch('/api/gps?bb=' + GPS_OBLAST, { headers: { Accept: 'application/json' } });
      if (r.status === 503 || r.status === 404) { this.gpsVypnuto = Date.now() + 10 * 60_000; return; }   // na serveru není nastaveno
      const j = await r.json().catch(() => null);
      if (!j || !Array.isArray(j.v)) return;
      const P = this.svet.proj, prijato = Date.now(), nove = new Map();
      for (const g of j.v) {
        const st = this.gps.get(g.t), x = P.x(g.o), y = P.y(g.a);
        // stejná poloha – nechat původní čas; čerstvá odpověď ji potvrzuje (vozidlo stojí), starší data ze serveru ne
        if (st && st.x === x && st.y === y) { nove.set(g.t, j.stare ? st : { ...st, d: g.d, s: g.s, potvr: prijato, klid: prijato - st.tPrij >= GPS_STOJI }); continue; }
        nove.set(g.t, { ...g, typ: g.y, x, y, tPrij: prijato });
      }
      this.gps = nove;
      this.parujGps();
    } catch { /* GPS nedostupné – zůstává odhad */ }
  }
  parujGps() {
    const now = Date.now(), par = new Map(), obsazeno = new Set();
    for (const s of this.list) { const t = tripPID(s.id); if (t && this.gps.has(t)) { par.set(s.id, t); obsazeno.add(t); } }
    // náhradní párování: vozidlo, které spoji patřilo dosud, zůstává (jinak by poloha přeskakovala mezi vozidly linky)
    for (const s of this.list) {
      if (par.has(s.id)) continue;
      const t = this.gpsPar.get(s.id), g = t && !obsazeno.has(t) && this.gps.get(t), p = g && linkaPID(g.l) === linkaPID(s.linka) && poloha(s, now);
      if (p && Math.hypot(g.x - p.x, g.y - p.y) < 2 * GPS_PAROVANI_M) { par.set(s.id, t); obsazeno.add(t); }
    }
    // jinak stejná linka a nejbližší vozidlo do 2,5 km od odhadu
    const volne = [...this.gps.values()].filter(g => !obsazeno.has(g.t));
    for (const s of this.list) {
      if (par.has(s.id) || !volne.length) continue;
      const p = poloha(s, now); if (!p) continue;
      let nej = null, dmin = GPS_PAROVANI_M;
      for (const g of volne) {
        if (obsazeno.has(g.t) || linkaPID(g.l) !== linkaPID(s.linka)) continue;
        // opačný směr téže linky nepárovat: směr jízdy podle GPS musí souhlasit se směrem trasy
        if (g.b != null && p.a != null) { const r = Math.abs(((g.b - 90) * Math.PI / 180 - p.a + 3 * Math.PI) % (2 * Math.PI) - Math.PI); if (r > Math.PI * 0.55) continue; }
        const d = Math.hypot(g.x - p.x, g.y - p.y); if (d < dmin) { dmin = d; nej = g; }
      }
      if (nej) { par.set(s.id, nej.t); obsazeno.add(nej.t); }
    }
    this.gpsPar = par;
    if (par.size && !this.gpsOznameno) { this.gpsOznameno = true; try { this.onGps(par.size); } catch { /* */ } }
  }
  // Cíl polohy spoje jako vzdálenost D podél celé trasy spoje (součet úseků): z GPS, nebo z jízdního řádu.
  // Zobrazená poloha k cíli plynule dojíždí (viz poloha), takže vozidlo nikdy necouvá ani neskáče.
  cil(s, t) {
    const U = s.useky, cum = [0]; for (const u of U) cum.push(cum[cum.length - 1] + u.r.total);
    let odh = null;
    if (!(t < U[0].odj || t > U[U.length - 1].prij + 60_000)) for (let i = 0; i < U.length; i++) {
      const u = U[i];
      if (t >= u.odj && t <= u.prij) { const dur = (u.prij - u.odj) || 1; odh = { D: cum[i] + (t - u.odj) / dur * u.r.total, i, rych: u.r.total / dur, stoji: false }; break; }
      if (t > u.prij && (i === U.length - 1 || t < U[i + 1].odj)) { odh = { D: cum[i + 1], i, rych: 0, stoji: true, dalsi: U[i + 1] || null }; break; }
    }
    const tr = this.gpsPar.get(s.id), g = tr && this.gps.get(tr);
    if (g && platna(g, t)) {
      // úsek trasy, na který GPS padá; při více možnostech ten nejblíž dosavadní poloze (smyčky, zpáteční jízda po téže silnici)
      const ref = this.hladke.get(s.id)?.D ?? odh?.D;
      let nej = null;
      for (let i = 0; i < U.length; i++) {
        const pr = promitni(U[i].r, g.x, g.y); if (!pr || pr.vzd >= GPS_NA_TRASE_M) continue;
        const D = cum[i] + pr.d, skore = ref != null ? Math.abs(D - ref) : pr.vzd;
        if (!nej || skore < nej.skore) nej = { D, i, skore };
      }
      const gpsZp = g.d != null ? Math.round(g.d / 60) : null;
      if (nej) {
        const u = U[nej.i], rych = u.r.total / Math.max(1, u.prij - u.odj), stoji = g.s === 'at_stop';
        const D = stoji || g.klid ? nej.D : Math.min(cum[nej.i + 1], nej.D + rych * Math.max(0, t - g.tPrij));
        const naKonci = !stoji && D >= cum[nej.i + 1] - 1;
        return { D, i: nej.i, rych: stoji || g.klid || naKonci ? 0 : rych, stoji: stoji || naKonci, dalsi: stoji || naKonci ? U[nej.i + 1] || null : u, gps: true, gpsZp, cum };
      }
      // GPS mimo trasu spoje (objížďka): ukázat skutečnou polohu se směrem podle GPS
      return { mimo: { ...this.klouzej(g, t), ...(g.b != null ? { a: (g.b - 90) * Math.PI / 180 } : {}), usek: odh ? U[odh.i] : null, dalsi: odh ? (odh.dalsi ?? U[odh.i]) : null, stoji: g.s === 'at_stop', gps: true, gpsZp } };
    }
    return odh && { ...odh, cum };
  }
  // výsledná poloha: k cíli (GPS nebo jízdní řád) se dojíždí plynule – vpřed nanejvýš o něco rychleji,
  // když je vozidlo pozadu; když je napřed, zpomalí a počká. Velký rozdíl (jiná data) se srovná skokem.
  poloha(s, t) {
    if (this.ukazka) return demoPos(s, t);
    const c = this.cil(s, t);
    if (!c) { this.hladke.delete(s.id); return null; }
    if (c.mimo) { this.hladke.delete(s.id); return c.mimo; }
    let st = this.hladke.get(s.id);
    const e0 = st ? c.D - st.D : 0;
    // srovnat skokem jen výjimečně: dlouho nepočítáno, cíl o víc než 1,5 km vpředu, nebo vozidlo stojí napřed déle než minutu
    const zdroj = c.gps ? 'gps' : 'odhad';
    // první GPS poloha opraví odhad hned, liší-li se hodně (zpožděný vlak nemá minutu čekat na trati podle jízdního řádu);
    // malý rozdíl vozidlo plynule dojede. Velké srovnání mapa ukáže jako zmizení a objevení (viz prolni)
    if (!st || t - st.t > 10_000 || e0 > 1500 || (st.zdroj === 'odhad' && zdroj === 'gps' && (e0 > 400 || e0 < -150)) || (e0 < -150 && t - (st.ceka || t) > 60_000)) st = { D: c.D, t };
    else if (t > st.t) {
      const dt = t - st.t, e = e0, zakl = c.rych;                  // m/ms
      let D;
      // pozadu: dohánět jen mírně rychleji než podle jízdního řádu (žádné prudké zrychlení v kabině)
      if (e >= 0) D = Math.min(c.D, st.D + Math.min(zakl + e / 8000 + 0.002, zakl * 1.6 + 0.004) * dt);
      else D = st.D + Math.max(0, zakl * (1 + e / 150)) * dt;      // napřed: zpomalit, od 150 m stát a počkat
      st = { D, t, ceka: e < -150 ? (st.ceka || t) : 0 };
    }
    st.zdroj = zdroj;
    this.hladke.set(s.id, st);
    const U = s.useky, cum = c.cum;
    let k = 0; while (k < U.length - 1 && st.D > cum[k + 1]) k++;
    const d = Math.max(0, Math.min(U[k].r.total, st.D - cum[k])), p = along(U[k].r, d); if (!p) return null;
    const uh = smerNa(U[k].r, d), dojel = c.stoji && st.D >= c.D - 1;
    return { x: p.x, y: p.y, a: uh ?? p.a, usek: dojel ? U[c.i] : U[k], dalsi: dojel ? c.dalsi : U[k], stoji: dojel,
      ...(c.gps ? { gps: true, gpsZp: c.gpsZp } : {}) };
  }

  // trasa úseku v metrech; stejná polyline se nepřevádí znovu
  trasa(g) {
    let r = this.cache.get(g);
    if (!r) {
      const P = this.svet.proj; let pts = [];
      try { pts = bezVybezku(decode(g).map(q => [P.x(q[1]), P.y(q[0])])); } catch { /* poškozená trasa */ }
      this.cache.set(g, r = route(pts));
    }
    return r;
  }

  async nacti() {
    try {
      const r = await fetch('/api/vozidla', { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const used = new Set(), now = Date.now();
      const nove = (j.v || []).filter(s => s.useky && s.useky.length).map(s => {
        for (const u of s.useky) { u.r = this.trasa(u.g); used.add(u.g); }
        return s;
      });
      // spoj, který v nové odpovědi chybí (výpadek zdroje, jiná kopie z jiné datové sady), ještě chvíli podržíme,
      // pokud podle svých časů pořád jede – aby vozidla na mapě neblikala
      const ids = new Set(nove.map(s => s.id));
      for (const s of this.ukazka ? [] : this.list) {
        if (ids.has(s.id) || (s.chybi || 0) >= 2 || !poloha(s, now)) continue;
        const blizko = nove.some(n => n.linka === s.linka && n.druh === s.druh && (() => { const a = poloha(n, now), b = poloha(s, now); return a && b && Math.hypot(a.x - b.x, a.y - b.y) < 700; })());
        if (blizko) continue;
        s.chybi = (s.chybi || 0) + 1; nove.push(s); for (const u of s.useky) used.add(u.g);
      }
      // server odebírá projeté úseky (a někdy je zase přidá): dosavadní vzdálenost přepočítat na nový začátek trasy
      const stare = new Map(this.ukazka ? [] : this.list.map(s => [s.id, s]));
      for (const s of nove) {
        const st = this.hladke.get(s.id), a = stare.get(s.id); if (!st || !a || a === s) continue;
        const p = posunZacatku(a.useky, s.useky);
        if (p == null) this.hladke.delete(s.id); else st.D += p;
      }
      this.list = nove;
      for (const k of this.cache.keys()) if (!used.has(k)) this.cache.delete(k);
      if (this.gps.size) this.parujGps();
      this.stav = j.stare ? 'starší data' : 'živě'; this.cas = j.t; this.ukazka = false; this.nacteno = Date.now();
    } catch {
      // krátký výpadek: vozidla jedou dál podle posledních dat (jinak by se rozjetá jízda ukončila falešnou konečnou)
      if (!this.ukazka && this.nacteno && Date.now() - this.nacteno < VYPADEK) this.stav = 'starší data';
      else {
        if (!this.ukazka) { this.list = demo(this.svet); this.ukazka = true; }
        this.stav = 'ukázka';
      }
    }
    this.onChange();
  }

  // polohy vozidel v čase t
  polohy(t) {
    const out = [];
    for (const s of this.list) {
      const p = this.poloha(s, t);
      if (p) out.push({ v: s, ...p });
    }
    if (this.ukazka) return out;
    out.push(...this.gpsBezSpoje(t));
    return this.prolni(out, t);
  }
  // velká oprava polohy: vozidlo na starém místě zmizí a na novém se objeví (alfa 1 → 0 → 1), nikdy neskočí
  prolni(out, t) {
    const dal = new Map();
    const res = out.map(q => {
      const z = this.videt.get(q.v.id), dt = z ? t - z.t : 0;
      let pr = z && dt < 2000 ? z.pr : null, u = q;
      if (z && !pr && dt > 0 && dt < 2000 && Math.hypot(q.x - z.q.x, q.y - z.q.y) > 30 + 0.06 * dt) pr = { t0: t, q: z.q };
      if (pr) {
        const k = (t - pr.t0) / PROLNUTI;
        if (k < 1) u = { ...pr.q, v: q.v, alfa: 1 - k };
        else if (k < 2) u = { ...q, alfa: k - 1 };
        else pr = null;
      }
      dal.set(q.v.id, { t, q, pr });
      return u;
    });
    this.videt = dal;
    return res;
  }
  // plynulý přesun z minulé polohy GPS na novou (vozidla bez trasy); velký rozdíl řeší prolni
  klouzej(g, t) {
    let z = this.gpsSamo.get(g.t);
    if (!z || z.x !== g.x || z.y !== g.y) {
      const od = z && Math.hypot(z.ted.x - g.x, z.ted.y - g.y) <= KLOUZANI_M ? z.ted : { x: g.x, y: g.y };
      z = { x: g.x, y: g.y, od, t0: t, ted: od }; this.gpsSamo.set(g.t, z);
    }
    const k = Math.min(1, (t - z.t0) / KLOUZANI);
    return z.ted = { x: z.od.x + (g.x - z.od.x) * k, y: z.od.y + (g.y - z.od.y) * k };
  }
  // vozidla PID s GPS, ke kterým v jízdních řádech hry není spoj: ukázat ve skutečné poloze (bez trasy, bez nastoupení).
  // Vozidlo, které teprve čeká na začátek dalšího spoje (before_track), se nekreslí – jede ještě předchozí spoj.
  gpsBezSpoje(t) {
    const out = [], par = new Set(this.gpsPar.values());
    for (const g of this.gps.values()) {
      if (par.has(g.t) || !platna(g, t) || /^before_track|^canceled/.test(g.s || '')) continue;
      const mhd = /^MHD/i.test(g.l || ''), druh = g.typ === 'train' ? 'vlak' : g.typ === 'bus' ? (mhd ? 'mhd' : 'bus') : null;   // typ = druh vozidla z Golemia (y je souřadnice)
      if (!druh) continue;
      const { x, y } = this.klouzej(g, t);
      const v = { id: 'gps:' + g.t, linka: mhd ? linkaPID(g.l) : g.l, nazev: '', druh, jenGps: true };
      out.push({ v, x, y, ...(g.b != null ? { a: (g.b - 90) * Math.PI / 180 } : {}), stoji: g.s === 'at_stop', usek: null, dalsi: null, gps: true, gpsZp: g.d != null ? Math.round(g.d / 60) : null });
    }
    if (this.gpsSamo.size > 400) this.gpsSamo.clear();
    return out;
  }
  // poloha jednoho spoje (kabina) – bez přepočtu všech vozidel v každém snímku
  polohaSpoje(id, t = Date.now()) {
    const s = this.list.find(x => x.id === id); if (!s) return null;
    const p = this.poloha(s, t);
    return p ? { v: s, ...p } : null;
  }
}

// o kolik metrů se liší začátek trasy téhož spoje ve dvou po sobě jdoucích odpovědích (podle společného úseku)
export function posunZacatku(a, b) {
  let nej = null, ca = 0;
  for (const u of a) {
    let cb = 0;
    for (const w of b) {
      const dt = Math.abs(u.odj - w.odj);
      if (u.z === w.z && u.do === w.do && (!nej || dt < nej.dt)) nej = { dt, posun: cb - ca };
      cb += w.r.total;
    }
    ca += u.r.total;
  }
  return nej && nej.posun;
}

// nejbližší bod trasy k bodu (x, y): vzdálenost od trasy a poloha d podél ní
export function promitni(r, x, y) {
  const c = r.c; if (!c || c.length < 2) return null;
  let best = null;
  for (let i = 1; i < c.length; i++) {
    const [ax, ay] = c[i - 1], [bx, by] = c[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), px = ax + u * dx, py = ay + u * dy, v = Math.hypot(x - px, y - py);
    if (!best || v < best.vzd) best = { vzd: v, d: r.cum[i - 1] + u * Math.sqrt(L) };
  }
  return best;
}

// směr vozidla z delšího kusu trasy: konec úseku vede často kolmo od silnice ke sloupku zastávky
// (souřadnice zastávky leží vedle silnice) – ten krátký kousek se pro natočení vynechá
const OKRAJ = 12;
export function smerNa(r, d) {
  const T = r.total; if (!(T > 2 * OKRAJ + 6)) return null;
  let a = Math.max(OKRAJ, d - 15), b = Math.min(T - OKRAJ, d + 15);
  if (b - a < 12) { if (b >= T - OKRAJ) a = Math.max(0, b - 25); else b = Math.min(T, a + 25); }
  const p = along(r, a), q = along(r, b);
  return p && q && (p.x !== q.x || p.y !== q.y) ? Math.atan2(q.y - p.y, q.x - p.x) : null;
}

function poloha(s, t) {
  const u = s.useky;
  if (t < u[0].odj || t > u[u.length - 1].prij + 60_000) return null;
  for (let i = 0; i < u.length; i++) {
    const a = u[i];
    if (t >= a.odj && t <= a.prij) {
      const d = (t - a.odj) / ((a.prij - a.odj) || 1) * a.r.total, p = along(a.r, d), uh = smerNa(a.r, d);
      return p && { ...p, ...(uh != null ? { a: uh } : {}), usek: a, dalsi: a, stoji: false };
    }
    if (t > a.prij && (i === u.length - 1 || t < u[i + 1].odj)) {
      const p = along(a.r, a.r.total), uh = smerNa(a.r, a.r.total);
      return p && { ...p, ...(uh != null ? { a: uh } : {}), usek: a, dalsi: u[i + 1] || null, stoji: true };
    }
  }
  return null;
}

/* ---------- ukázkový provoz: vozidla jezdí tam a zpět po skutečných kolejích a silnicích ---------- */
function demo(svet) {
  const L = svet.lines, out = [];
  const longest = (arr, n) => arr.map(c => route(c)).filter(r => r.total > 800).sort((a, b) => b.total - a.total).slice(0, n);
  longest(L.r, 4).forEach((r, i) => out.push({ id: 'u-v' + i, linka: 'Os', nazev: 'Ukázkový vlak', druh: 'vlak', r, rych: 16, faze: i * 0.31 }));
  longest([...L.M, ...L.T], 8).forEach((r, i) => out.push({ id: 'u-b' + i, linka: String.fromCharCode(65 + i), nazev: 'Ukázkový autobus', druh: i % 3 ? 'bus' : 'mhd', r, rych: 9, faze: i * 0.17 }));
  return out;
}
function demoPos(v, t) {
  const T = (v.r.total / v.rych) * 1000, ph = ((t / T + v.faze) % 2 + 2) % 2;
  const d = ph < 1 ? ph * v.r.total : (2 - ph) * v.r.total, p = along(v.r, d);
  return p && { ...p, a: ph < 1 ? p.a : p.a + Math.PI };
}
