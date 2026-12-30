// Geometrie: dekódování polyline, vzdálenosti, místní projekce do metrů a pohyb po trase.
export const RAD = Math.PI / 180;

export function decode(s, pr = 5) {
  const f = 10 ** pr, pts = []; let i = 0, la = 0, lo = 0;
  while (i < s.length) {
    for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const v = r & 1 ? ~(r >> 1) : r >> 1; if (k) lo += v; else la += v; }
    pts.push([la / f, lo / f]);
  }
  return pts;
}

export function hav(a, b) {
  const dLat = (b[0] - a[0]) * RAD, dLon = (b[1] - a[1]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(s));
}

// Místní rovinná projekce: x na východ, y na jih, v metrech od středu území.
export class Proj {
  constructor(lat0, lon0) { this.lat0 = lat0; this.lon0 = lon0; this.kx = Math.cos(lat0 * RAD) * 111320; this.ky = 111320; }
  x(lon) { return (lon - this.lon0) * this.kx; }
  y(lat) { return (this.lat0 - lat) * this.ky; }
  xy(p) { return [this.x(p[1]), this.y(p[0])]; }
  ll(x, y) { return [this.lat0 - y / this.ky, this.lon0 + x / this.kx]; }
}

// trasa v metrech s kumulativní délkou
export function route(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { c: pts, cum, total: cum[cum.length - 1] };
}

// bod ve vzdálenosti d od začátku trasy a směr jízdy (radiány)
export function along(r, d) {
  const c = r.c, cum = r.cum;
  if (c.length < 2) return c.length ? { x: c[0][0], y: c[0][1], a: 0 } : null;
  d = Math.max(0, Math.min(r.total, d));
  let lo = 1, hi = c.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < d) lo = m + 1; else hi = m; }
  const i = lo, sl = (cum[i] - cum[i - 1]) || 1, t = (d - cum[i - 1]) / sl, a = c[i - 1], b = c[i];
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

// Odstraní „výběžky“ trasy: kus, kam tvar spoje zajede a hned se po vlastní stopě vrátí (otočka o ~180°,
// typicky kolej do vlečky nebo slepá větev ve tvaru od zdroje jízdních řádů). Body jsou v metrech [x, y].
export function bezVybezku(pts, uhel = 150, sraz = 30, okno = 60) {
  let p = pts.slice(), zmena = true, kolo = 0;
  const vzd = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  while (zmena && kolo++ < 20) {
    zmena = false;
    for (let i = 1; i < p.length - 1; i++) {
      const u = [p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]], v = [p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]];
      const lu = Math.hypot(...u), lv = Math.hypot(...v); if (!lu || !lv) continue;
      if (Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)))) * 180 / Math.PI < uhel) continue;
      // základ výběžku: nejvzdálenější dvojice bodů před a za otočkou, které se k sobě vracejí (do `sraz` m)
      let nej = null;
      for (let a = i - 1; a >= Math.max(0, i - okno); a--) {
        let bb = -1, bd = Infinity;
        for (let b = i + 1; b <= Math.min(p.length - 1, i + okno); b++) { const d = vzd(p[a], p[b]); if (d < bd) { bd = d; bb = b; } }
        if (bd <= sraz) nej = [a, bb]; else if (nej) break;
      }
      if (!nej) continue;
      p = p.slice(0, nej[0] + 1).concat(p.slice(nej[1]));
      zmena = true; break;
    }
  }
  return p;
}

// Opakování nepovedeného stažení: 3 s, 6 s, 12 s … nejvýš po minutě (společné pro mapu a krajinu v kabině)
export class Znovu {
  constructor() { this.m = new Map(); }
  smi(k) { const z = this.m.get(k); return !z || Date.now() >= z.t; }
  chyba(k) { const n = (this.m.get(k)?.n || 0) + 1; this.m.set(k, { n, t: Date.now() + Math.min(60_000, 1500 * 2 ** n) }); }
  ok(k) { return this.m.delete(k); }   // true = předtím se nepovedlo
}
