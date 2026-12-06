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
