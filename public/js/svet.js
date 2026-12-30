// Herní svět: načítání mapových dat (přehled + dlaždice), převod do Path2D a vykreslení.
import { decode, Proj, Znovu } from './geo.js';
import { C } from './styl.js';

const AREAS = new Set(['A', 'F', 'G', 'Z', 'P', 'I', 'U', 'L', 'b']);
const DETAIL_FROM = 0.18; // od tohoto měřítka (px na metr) se načítají detailní dlaždice
const MAX_TILES = 80;     // kolik dlaždic držet v paměti

export class Svet {
  constructor() { this.tiles = new Map(); this.loading = new Set(); this.znovu = new Znovu(); this.onChange = () => {}; }

  async init() {
    for (const base of ['/data/okres/', '/data/demo-kh/']) {
      try {
        const meta = await getJson(base + 'meta.json', CERSTVE);
        this.base = base; this.meta = meta; break;
      } catch { /* zkusit další zdroj */ }
    }
    if (!this.meta) throw new Error('Mapová data nejsou k dispozici.');
    const [ov, poi, st] = await Promise.all([getJson(this.base + 'prehled.json', CERSTVE), getJson(this.base + 'poi.json', CERSTVE), getJson(this.base + 'zastavky.json', CERSTVE)]);
    const b = this.meta.bbox;
    this.proj = new Proj((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
    this.bounds = { x0: this.proj.x(b[1]), x1: this.proj.x(b[3]), y0: this.proj.y(b[2]), y1: this.proj.y(b[0]) };
    // úvodní pohled a „celá mapa“: hlavní území (okresy Kutná Hora a Kolín s Chvaleticemi), ne celý pás k Roztokám u Jilemnice
    const j = [Math.max(b[0], 49.70), Math.max(b[1], 14.74), Math.min(b[2], 50.17), Math.min(b[3], 15.58)];
    this.jadro = { x0: this.proj.x(j[1]), x1: this.proj.x(j[3]), y0: this.proj.y(j[2]), y1: this.proj.y(j[0]) };
    this.overview = this.build(ov.l);
    this.lines = this.rawLines(ov.l); // pro ukázkový provoz
    const P = this.proj;
    this.poi = (poi.poi || []).map(([t, n, la, lo]) => ({ t, n, x: P.x(lo), y: P.y(la) }));
    this.obce = (poi.obce || []).map(([n, la, lo, k]) => ({ n, k, x: P.x(lo), y: P.y(la) }));
    this.stops = (st.st || []).map(([n, la, lo, d]) => ({ n, lat: la, lon: lo, d: String(d).split(','), x: P.x(lo), y: P.y(la) }));
    this.tileSet = new Set(this.meta.tiles);
    this.maska = maskaUzemi(this.rawLines(ov.l, ['H']).H, this.bounds);
  }

  // leží bod (světové souřadnice) na území s mapovým podkladem? Vozidla mimo něj se nekreslí.
  naMape(x, y) {
    const m = this.maska; if (!m) return true;
    const i = Math.floor((x - m.x0) / m.cell), j = Math.floor((y - m.y0) / m.cell);
    return i >= 0 && j >= 0 && i < m.w && j < m.h && m.d[j * m.w + i] === 1;
  }

  // Path2D pro každou třídu; budovy rozdělené podle barvy střechy
  build(l) {
    const out = {}, P = this.proj;
    for (const [c, arr] of Object.entries(l)) {
      const paths = c === 'b' ? C.strechy.map(() => new Path2D()) : [new Path2D()];
      arr.forEach((s, i) => {
        let pts; try { pts = decode(s); } catch { return; }
        if (pts.length < 2) return;
        const p = c === 'b' ? paths[(s.charCodeAt(1) + i) % paths.length] : paths[0];
        pts.forEach((q, k) => { const x = P.x(q[1]), y = P.y(q[0]); if (k) p.lineTo(x, y); else p.moveTo(x, y); });
        if (AREAS.has(c)) p.closePath();
      });
      out[c] = paths;
    }
    return out;
  }
  rawLines(l, tridy = ['r', 'M', 'T']) {
    const P = this.proj, o = Object.fromEntries(tridy.map(c => [c, []]));
    for (const c of Object.keys(o)) for (const s of l[c] || []) { try { o[c].push(decode(s).map(q => [P.x(q[1]), P.y(q[0])])); } catch { /* */ } }
    return o;
  }

  tileKeysIn(v) {
    const b = this.meta.bbox, T = this.meta.tile, keys = [];
    const [s, w] = this.proj.ll(v.x0, v.y1), [n, e] = this.proj.ll(v.x1, v.y0);
    const x0 = Math.floor((w - b[1]) / T.dlon), x1 = Math.floor((e - b[1]) / T.dlon), y0 = Math.floor((s - b[0]) / T.dlat), y1 = Math.floor((n - b[0]) / T.dlat);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x + '_' + y; if (this.tileSet.has(k)) keys.push(k); }
    return keys;
  }

  // načte chybějící dlaždice ve výřezu (jen při dostatečném přiblížení)
  want(v, scale) {
    if (scale < DETAIL_FROM) return [];
    const keys = this.tileKeysIn(v), have = [];
    for (const k of keys) {
      const t = this.tiles.get(k);
      if (t) { t.used = performance.now(); have.push(t); continue; }
      if (this.loading.has(k) || this.loading.size > 6 || !this.znovu.smi(k)) continue;
      this.loading.add(k);
      getJson(this.base + 't/' + k + '.json?v=' + encodeURIComponent(this.meta.vytvoreno || this.meta.v || '')).then(j => { this.znovu.ok(k); this.tiles.set(k, { p: this.build(j.l), used: performance.now() }); this.trim(); this.onChange(); })
        .catch(() => this.znovu.chyba(k)).finally(() => this.loading.delete(k));
    }
    return have;
  }
  trim() {
    if (this.tiles.size <= MAX_TILES) return;
    [...this.tiles.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, this.tiles.size - MAX_TILES).forEach(([k]) => this.tiles.delete(k));
  }

  /** Vykreslí mapu. ctx má nastavenou transformaci svět (m) → obrazovka; s = px na metr (CSS px). */
  draw(ctx, s, v, pat) {
    const layers = [this.overview, ...this.want(v, s).map(t => t.p)];
    const px = n => n / s;               // šířka n obrazových bodů ve světových jednotkách
    const wM = (m, lo, hi) => px(Math.max(lo, Math.min(hi, m * s)));
    const each = (c, fn) => { for (const L of layers) if (L[c]) for (const p of L[c]) fn(p, L); };
    const fill = (c, col, stroke, lw) => each(c, p => { ctx.fillStyle = col; ctx.fill(p); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = px(lw); ctx.stroke(p); } });
    const line = (c, col, w, dash) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash || []); each(c, p => ctx.stroke(p)); ctx.setLineDash([]); };
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    pat.les.setTransform(new DOMMatrix().scale(1 / s)); pat.pole.setTransform(new DOMMatrix().scale(1 / s));

    fill('Z', C.Z); each('Z', p => { ctx.fillStyle = pat.pole; ctx.fill(p); });
    fill('G', C.G); fill('L', C.L); fill('U', C.U); fill('I', C.I);
    fill('P', C.P, C.Pl, 1);
    fill('F', C.F); each('F', p => { ctx.fillStyle = pat.les; ctx.fill(p); }); line('F', C.Fl, px(1.2));
    fill('A', C.A, C.Al, 1.2);
    line('w', C.w, wM(6, 1.5, 7));
    if (s > 0.12) line('f', C.f, wM(1.5, 1, 2.5), [px(4), px(4)]);
    const roads = [['s', 4, 0.25], ['R', 7, 0.08], ['T', 9, 0], ['M', 12, 0]].filter(r => s > r[2]);
    for (const [c, m] of roads) line(c, C.okraj, wM(m, c === 'M' ? 2.5 : 1.6, 40) + px(s > 0.3 ? 2.5 : 1.2));
    for (const [c, m] of roads) line(c, C[c], wM(m, c === 'M' ? 2.5 : 1.6, 40));
    if (s > 0.3) line('y', C.prazce, px(1.2));
    if (s > 0.15) line('r', C.prazce, px(Math.min(9, Math.max(5, 4 * s * 2))), [px(1.6), px(4)]);
    line('r', C.koleje, px(s > 0.15 ? 1.8 : 1.6));
    if (s > 0.25) {
      const o = px(2), lw = px(0.8);
      ctx.save(); ctx.translate(o, o); each('b', p => { ctx.fillStyle = C.stin; ctx.fill(p); }); ctx.restore();
      ctx.save(); ctx.translate(0, px(1.2)); each('b', p => { ctx.fillStyle = C.zed; ctx.fill(p); }); ctx.restore();
      for (const L of layers) (L.b || []).forEach((p, i) => { ctx.fillStyle = C.strechy[i]; ctx.fill(p); if (s > 0.6) { ctx.strokeStyle = C.hneda; ctx.lineWidth = lw; ctx.stroke(p); } });
    }
    line('H', C.hranice, px(3), [px(10), px(7)]);
  }
}

// maska území z hranic okresů (uzavřené prstence) v mřížce ~200 m, o jednu buňku rozšířená:
// po řádcích se spočítají průsečíky s hranicí a vyplní se úseky mezi nimi (pravidlo sudé–liché)
const BUNKA = 200;
export function maskaUzemi(prstence, b) {
  if (!prstence || !prstence.length || !b) return null;
  const x0 = b.x0 - 2000, y0 = b.y0 - 2000, w = Math.ceil((b.x1 - b.x0 + 4000) / BUNKA), h = Math.ceil((b.y1 - b.y0 + 4000) / BUNKA);
  const raw = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const y = y0 + (j + 0.5) * BUNKA, xs = [];
    for (const r of prstence) for (let k = 0; k < r.length - 1; k++) {
      const [ax, ay] = r[k], [bx, by] = r[k + 1];
      if ((ay <= y) !== (by <= y)) xs.push(ax + (y - ay) / (by - ay) * (bx - ax));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.floor((xs[k] - x0) / BUNKA)), i1 = Math.min(w - 1, Math.floor((xs[k + 1] - x0) / BUNKA));
      raw.fill(1, j * w + i0, j * w + i1 + 1);
    }
  }
  const d = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (raw[j * w + i]) { for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = j + dj, ii = i + di; if (jj >= 0 && ii >= 0 && jj < h && ii < w) d[jj * w + ii] = 1; } }
  }
  return { x0, y0, w, h, cell: BUNKA, d };
}

// meta, přehled, místa a zastávky vždy ověřit na serveru (při beze změny jen krátká odpověď 304), aby se nová data
// – třeba přidaný okres – projevila hned a ne až po vypršení mezipaměti prohlížeče
const CERSTVE = { cache: 'no-cache' };
async function getJson(url, opt) { const r = await fetch(url, opt); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }
