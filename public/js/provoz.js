// Provoz na mapě: skutečné polohy vlaků a autobusů z /api/vozidla (Transitous přes sdílenou cache serveru).
// Když živá data nejsou k dispozici, jede viditelně označený ukázkový provoz.
import { decode, route, along } from './geo.js';

const OBNOVA = 30_000;

export class Provoz {
  constructor(svet) { this.svet = svet; this.list = []; this.stav = 'načítám'; this.cas = 0; this.timer = 0; this.onChange = () => {}; }

  start() {
    const go = () => { if (document.visibilityState === 'visible') this.nacti(); };
    go(); this.timer = setInterval(go, OBNOVA);
    document.addEventListener('visibilitychange', go);
  }

  async nacti() {
    try {
      const r = await fetch('/api/vozidla', { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const P = this.svet.proj, prev = new Map(this.list.map(v => [v.id + '|' + v.odj, v]));
      this.list = (j.v || []).map(v => {
        const old = prev.get(v.id + '|' + v.odj);
        if (old && old.g === v.g) return { ...old, ...v, r: old.r };
        let pts; try { pts = decode(v.g).map(q => [P.x(q[1]), P.y(q[0])]); } catch { pts = []; }
        return { ...v, r: route(pts) };
      }).filter(v => v.r.c.length > 1);
      this.stav = j.stare ? 'starší' : 'živě'; this.cas = j.t; this.ukazka = false;
    } catch {
      if (!this.ukazka) { this.list = demo(this.svet); this.ukazka = true; }
      this.stav = 'ukázka';
    }
    this.onChange();
  }

  // polohy vozidel v čase t
  polohy(t) {
    const out = [];
    for (const v of this.list) {
      if (this.ukazka) { const p = demoPos(v, t); if (p) out.push({ v, ...p }); continue; }
      if (t > v.prij + 30_000) continue;
      const f = t <= v.odj ? 0 : t >= v.prij ? 1 : (t - v.odj) / ((v.prij - v.odj) || 1);
      const p = along(v.r, f * v.r.total); if (p) out.push({ v, ...p, stoji: f === 0 || f === 1 });
    }
    return out;
  }
}

/* ---------- ukázkový provoz: vozidla jezdí tam a zpět po skutečných kolejích a silnicích ---------- */
function demo(svet) {
  const L = svet.lines, out = [];
  const longest = (arr, n) => arr.map(c => route(c)).filter(r => r.total > 800).sort((a, b) => b.total - a.total).slice(0, n);
  longest(L.r, 4).forEach((r, i) => out.push({ id: 'u-v' + i, linka: 'Os', nazev: 'Ukázkový vlak', druh: 'vlak', smer: 'ukázka', r, rych: 16, faze: i * 0.31, zpozdeni: i % 2 ? 0 : 3 }));
  longest([...L.M, ...L.T], 8).forEach((r, i) => out.push({ id: 'u-b' + i, linka: String.fromCharCode(65 + i), nazev: 'Ukázkový autobus', druh: i % 3 ? 'bus' : 'mhd', smer: 'ukázka', r, rych: 9, faze: i * 0.17, zpozdeni: i % 4 ? 0 : 2 }));
  return out;
}
function demoPos(v, t) {
  const T = (v.r.total / v.rych) * 1000, ph = ((t / T + v.faze) % 2 + 2) % 2;
  const d = ph < 1 ? ph * v.r.total : (2 - ph) * v.r.total, p = along(v.r, d);
  return p && { ...p, a: ph < 1 ? p.a : p.a + Math.PI };
}
