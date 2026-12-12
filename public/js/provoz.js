// Provoz na mapě: skutečné polohy vlaků a autobusů z /api/vozidla (Transitous přes sdílenou cache serveru).
// Server posílá celé spoje rozdělené na úseky mezi zastávkami; poloha se dopočítává podle času:
// během úseku vozidlo jede, mezi úseky stojí v zastávce, před prvním a po posledním úseku se nekreslí.
// Když živá data nejsou k dispozici, jede viditelně označený ukázkový provoz.
import { decode, route, along } from './geo.js';

const OBNOVA = 30_000;

export class Provoz {
  constructor(svet) { this.svet = svet; this.list = []; this.stav = 'načítám'; this.cas = 0; this.onChange = () => {}; this.cache = new Map(); }

  start() {
    const go = () => { if (document.visibilityState === 'visible') this.nacti(); };
    go(); setInterval(go, OBNOVA);
    document.addEventListener('visibilitychange', go);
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
      const p = this.ukazka ? demoPos(s, t) : poloha(s, t);
      if (p) out.push({ v: s, ...p });
    }
    return out;
  }
  // poloha jednoho spoje (kabina) – bez přepočtu všech vozidel v každém snímku
  polohaSpoje(id, t = Date.now()) {
    const s = this.list.find(x => x.id === id); if (!s) return null;
    const p = this.ukazka ? demoPos(s, t) : poloha(s, t);
    return p ? { v: s, ...p } : null;
  }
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
