// Provoz na mapě: skutečné polohy vlaků a autobusů z /api/vozidla (Transitous přes sdílenou cache serveru).
// Server posílá celé spoje rozdělené na úseky mezi zastávkami; poloha se dopočítává podle času:
// během úseku vozidlo jede, mezi úseky stojí v zastávce, před prvním a po posledním úseku se nekreslí.
// Když živá data nejsou k dispozici, jede viditelně označený ukázkový provoz.
import { decode, route, along } from './geo.js';

const OBNOVA = 30_000;
// skutečné GPS polohy vozidel PID přes náš server (/api/gps → Golemio, Operátor ICT); klient Golemio nikdy nevolá přímo
const GPS_OBNOVA = 15_000, GPS_STARI = 90_000, GPS_PAROVANI_M = 2500, GPS_NA_TRASE_M = 150;
const GPS_OBLAST = '50.59,14.70,49.66,15.62';   // sever, západ, jih, východ – oblast hry (stejná adresa pro všechny → mezipaměť)
export const tripPID = id => { const m = /PID_(\d+_\d+_\d+)/.exec(String(id || '')); return m ? m[1] : null; };
export const linkaPID = l => String(l || '').replace(/^MHD\s*/i, '').trim();

export class Provoz {
  constructor(svet) { this.svet = svet; this.list = []; this.stav = 'načítám'; this.cas = 0; this.onChange = () => {}; this.cache = new Map(); this.gps = new Map(); this.gpsPar = new Map(); this.gpsVypnuto = 0; this.gpsOznameno = false; this.onGps = () => {}; }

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
        if (st && st.x === x && st.y === y) { nove.set(g.t, st); continue; }   // stejná poloha – nechat původní čas
        // plynulý přechod: odkud vozidlo naposledy ukazovala mapa
        nove.set(g.t, { ...g, x, y, tPrij: prijato, z: st && st.zobr ? { ...st.zobr, t: prijato } : null });
      }
      this.gps = nove;
      this.parujGps();
    } catch { /* GPS nedostupné – zůstává odhad */ }
  }
  parujGps() {
    const now = Date.now(), par = new Map(), obsazeno = new Set();
    for (const s of this.list) { const t = tripPID(s.id); if (t && this.gps.has(t)) { par.set(s.id, t); obsazeno.add(t); } }
    // náhradní párování: stejná linka a nejbližší vozidlo do 2,5 km od odhadu
    const volne = [...this.gps.values()].filter(g => !obsazeno.has(g.t));
    for (const s of this.list) {
      if (par.has(s.id) || !volne.length) continue;
      const p = poloha(s, now); if (!p) continue;
      let nej = null, dmin = GPS_PAROVANI_M;
      for (const g of volne) { if (obsazeno.has(g.t) || linkaPID(g.l) !== linkaPID(s.linka)) continue; const d = Math.hypot(g.x - p.x, g.y - p.y); if (d < dmin) { dmin = d; nej = g; } }
      if (nej) { par.set(s.id, nej.t); obsazeno.add(nej.t); }
    }
    this.gpsPar = par;
    if (par.size && !this.gpsOznameno) { this.gpsOznameno = true; try { this.onGps(par.size); } catch { /* */ } }
  }
  // poloha podle GPS: promítnout na trasu spoje a mezi aktualizacemi posouvat rychlostí úseku; jinak null (odhad)
  gpsPoloha(s, t) {
    const tr = this.gpsPar.get(s.id), g = tr && this.gps.get(tr);
    if (!g || t - g.tPrij > GPS_STARI) return null;
    let nej = null;
    for (let i = 0; i < s.useky.length; i++) {
      const u = s.useky[i], pr = promitni(u.r, g.x, g.y);
      if (pr && (!nej || pr.vzd < nej.vzd)) nej = { ...pr, i, u };
    }
    let x = g.x, y = g.y, a = g.b != null ? (g.b - 90) * Math.PI / 180 : null, usek = null, dalsi = null, stoji = g.s === 'at_stop';
    if (nej && nej.vzd < GPS_NA_TRASE_M) {
      const u = nej.u, rych = u.r.total / Math.max(1, (u.prij - u.odj));
      const d = stoji ? nej.d : Math.min(u.r.total, nej.d + rych * Math.max(0, t - g.tPrij));
      const p = along(u.r, d); x = p.x; y = p.y;
      if (a == null) a = smerNa(u.r, d) ?? p.a;
      usek = u; dalsi = stoji ? (s.useky[nej.i + 1] || null) : u;
      if (!stoji && d >= u.r.total - 1) { stoji = true; dalsi = s.useky[nej.i + 1] || null; }
    }
    // plynulý přechod z poslední zobrazené polohy (1,5 s), aby vozidlo neskákalo
    if (g.z && t - g.z.t < 1500) { const k = (t - g.z.t) / 1500; x = g.z.x + (x - g.z.x) * k; y = g.z.y + (y - g.z.y) * k; }
    g.zobr = { x, y };
    return { x, y, ...(a != null ? { a } : {}), usek, dalsi, stoji, gps: true, gpsZp: g.d != null ? Math.round(g.d / 60) : null };
  }
  // výsledná poloha: GPS, pokud je čerstvá; jinak odhad z jízdního řádu
  poloha(s, t) {
    const odhad = this.ukazka ? demoPos(s, t) : poloha(s, t);
    if (this.ukazka) return odhad;
    const g = this.gpsPoloha(s, t);
    if (!g) return odhad;
    return { ...(odhad || {}), ...g, usek: g.usek || (odhad && odhad.usek), dalsi: g.dalsi ?? (odhad && odhad.dalsi) };
  }

  // trasa úseku v metrech; stejná polyline se nepřevádí znovu
  trasa(g) {
    let r = this.cache.get(g);
    if (!r) {
      const P = this.svet.proj; let pts = [];
      try { pts = decode(g).map(q => [P.x(q[1]), P.y(q[0])]); } catch { /* poškozená trasa */ }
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
      this.list = nove;
      for (const k of this.cache.keys()) if (!used.has(k)) this.cache.delete(k);
      if (this.gps.size) this.parujGps();
      this.stav = j.stare ? 'starší data' : 'živě'; this.cas = j.t; this.ukazka = false;
    } catch {
      if (!this.ukazka) { this.list = demo(this.svet); this.ukazka = true; }
      this.stav = 'ukázka';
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
    return out;
  }
  // poloha jednoho spoje (kabina) – bez přepočtu všech vozidel v každém snímku
  polohaSpoje(id, t = Date.now()) {
    const s = this.list.find(x => x.id === id); if (!s) return null;
    const p = this.poloha(s, t);
    return p ? { v: s, ...p } : null;
  }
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
