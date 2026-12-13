// Pohled z kabiny („Svézt se → Z kabiny“) a režim „Řídit“: kreslená cesta před vozidlem v jednoduché perspektivě,
// skutečné příští zastávky a pokyny řidiče. Vozidlo jede samo podle skutečné polohy (Transitous) a jízdního řádu;
// rychlost a kroky v zastávce (otevřít / zavřít dveře) se odvozují z času, ne ze skutečných dveří.
import { decode } from './geo.js';
import { jmeno, hhmm, esc } from './cesta.js';
import { P as POCASI, vytvorSrazky } from './pocasi.js';
import { stylVlaku, jePID, PID_BUS, naViceKolej } from './vlaky.js';
const srazkyKabina = vytvorSrazky();

const KROKY = ['Jízda', 'Zastavení', 'Otevření dveří', 'Zavření dveří', 'Odjezd'];
export { KROKY };

// trasa spoje ve světových metrech, kumulativní délka a poloha zastávek na trase
export function pripravTrasu(t, P) {
  let raw = [];
  try { raw = decode(t.g, t.pr).map(q => [P.x(q[1]), P.y(q[0])]); } catch { /* bez tvaru */ }
  const pts = [];
  for (const p of raw) { const l = pts[pts.length - 1]; if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.5) pts.push(p); }
  bezOstnu(pts);
  const hladke = vyhladit(pts); pts.length = 0; pts.push(...hladke);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const T = { pts, cum, delka: cum[cum.length - 1] || 0 };
  T.zs = (t.zastavky || []).filter(z => Number.isFinite(z.lat)).map(z => ({ ...z, s: polohaNaTrase(T, P.x(z.lon), P.y(z.lat)).s }));
  return T;
}
// tvar trasy z jízdního řádu je lomený (v zatáčkách ostré zlomy) – převzorkovat po 4 m a vyhladit klouzavým
// průměrem (~30 m), aby koleje i silnice v kabině plynule zatáčely a nelámaly se
export function vyhladit(pts, krok = 4, okno = 4) {
  if (pts.length < 3) return pts.slice();
  const r = [pts[0]];
  let zbyva = krok;
  for (let i = 1; i < pts.length; i++) {
    let [ax, ay] = pts[i - 1]; const [bx, by] = pts[i]; let d = Math.hypot(bx - ax, by - ay);
    while (d >= zbyva) { const u = zbyva / d; ax += (bx - ax) * u; ay += (by - ay) * u; r.push([ax, ay]); d -= zbyva; zbyva = krok; }
    zbyva -= d;
  }
  const kon = pts[pts.length - 1], lr = r[r.length - 1];
  if (Math.hypot(kon[0] - lr[0], kon[1] - lr[1]) > 0.5) r.push(kon); else r[r.length - 1] = kon;
  return r.map((p, i) => {
    if (i < okno || i >= r.length - okno) return p;
    let sx = 0, sy = 0; for (let k = -okno; k <= okno; k++) { sx += r[i + k][0]; sy += r[i + k][1]; }
    return [sx / (2 * okno + 1), sy / (2 * okno + 1)];
  });
}
// tvar trasy u každé zastávky „odskočí“ ke sloupku vedle silnice a zpět – takové krátké ostny se vyhodí
export function bezOstnu(pts) {
  for (let zmena = true; zmena;) {
    zmena = false;
    for (let i = 1; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], [cx, cy] = pts[i + 1];
      const ux = bx - ax, uy = by - ay, vx = cx - bx, vy = cy - by, lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (lu < 40 && lv < 40 && lu * lv > 0 && (ux * vx + uy * vy) / (lu * lv) < -0.6) { pts.splice(i, 1); zmena = true; i--; }
    }
  }
  return pts;
}
export function bodNa(T, s) {
  s = Math.max(0, Math.min(T.delka, s));
  let lo = 0, hi = T.cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T.cum[m] <= s) lo = m; else hi = m; }
  const a = T.pts[lo], b = T.pts[hi] || a, seg = (T.cum[hi] - T.cum[lo]) || 1, f = (s - T.cum[lo]) / seg;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
// průmět bodu na trasu; s = vzdálenost od začátku trasy (volitelně hledá jen v okolí posledního úseku)
export function polohaNaTrase(T, x, y, kolem = -1) {
  const n = T.pts.length; let best = { s: 0, i: 0, d: Infinity };
  const od = kolem < 0 ? 0 : Math.max(0, kolem - 30), doI = kolem < 0 ? n - 1 : Math.min(n - 1, kolem + 120);
  for (let i = od; i < doI; i++) {
    const [ax, ay] = T.pts[i], [bx, by] = T.pts[i + 1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)), px = ax + dx * u, py = ay + dy * u;
    const d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { s: T.cum[i] + Math.sqrt(L2) * u, i, d };
  }
  if (kolem >= 0 && best.d > 300) return polohaNaTrase(T, x, y, -1);
  return best;
}

// pokyn řidiče podle polohy na trase a času (čistá funkce – testovatelná)
// Vozidlo jede samo, proto pokyny popisují, co řidič dělá (nic se neklikání).
// faze = co se hlásí nahlas: hlásí se jen při změně fáze, ne při každé změně vzdálenosti.
// rychl = rychlost v m/s; u rychlého vlaku se zastávka ohlásí dřív.
export const slovne = t => String(t).replace(/(\d+(?:,\d+)?)\s?km\b/g, '$1 kilometru').replace(/(\d+)\s?m\b/g, (_, n) => `${n} ${+n === 1 ? 'metr' : +n < 5 ? 'metry' : 'metrů'}`);
export function pokynRidice({ vlak, s, stoji, prij, odj, zs, delka, now, rychl = 0 }) {
  const dalsi = zs.find(z => z.s > s + 3), posledni = [...zs].reverse().find(z => z.s <= s + 3);
  const naKonecne = delka - s < 40 || (!dalsi && delka - s < 60);
  const p = (faze, krok, ikona, text, detail, rec) => ({ faze, krok, ikona, text, detail, rec: rec === undefined ? `${text}. ${detail}` : rec });
  if (naKonecne) return p('konec', 1, '🏁', 'Konečná', 'Všichni cestující vystupují.');
  if (stoji) {
    const tA = prij || now, tD = odj || tA + 30_000, dwell = Math.max(10_000, tD - tA);
    const jmenoZ = posledni ? jmeno(posledni.n) : 'zastávka';
    const zast = 'stoji:' + (posledni ? posledni.s : '');
    if (now - tA < dwell * 0.3) return p(zast + ':dvere', 2, '🚪', 'Dveře se otevírají', vlak ? `${jmenoZ} – cestující si otevírají dveře tlačítkem.` : `${jmenoZ} – nejdřív vystupují, pak nastupují.`);
    if (tD - now < Math.max(8_000, dwell * 0.25)) return p(zast + ':zavrit', 3, '🚪', 'Dveře se zavírají', vlak ? 'Výpravčí dává pokyn k odjezdu.' : 'Řidič kontroluje, že nikdo nestojí ve dveřích.');
    return p(zast + ':dvere', 2, '👥', 'Nástup a výstup', vlak ? 'Cestující nastupují. Odjezd podle jízdního řádu.' : 'Cestující nastupují a ukazují jízdenky.', '');
  }
  if (posledni && s - posledni.s < 90 && s > 5) return p('odjezd:' + posledni.s, 4, vlak ? '🟢' : '↩️', 'Odjezd', vlak ? 'Návěstidlo ukazuje volno, vlak se rozjíždí.' : 'Řidič dává blinkr vlevo, rozhlédne se a odjíždí.', '');
  const d = dalsi ? dalsi.s - s : Infinity;
  // brzdná vzdálenost podle rychlosti: ohlášení ~30 s předem, zastavení ~10 s předem
  const pred = Math.max(vlak ? 500 : 400, rychl * 30), zast = Math.max(150, rychl * 10);
  if (dalsi && d <= zast) return p('zastav:' + dalsi.s, 1, '🛑', `Zastavujeme: ${jmeno(dalsi.n)}`, vlak ? 'Vlak zastavuje u nástupiště.' : 'Autobus zastavuje těsně u obrubníku.', `Zastávka ${jmeno(dalsi.n)}.`);
  if (dalsi && d <= pred) {
    const km = d >= 1000 ? (d / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(d / 50) * 50 + ' m';
    return p('blizi:' + dalsi.s, 0, '⚠️', `Za ${km} zastávka`, vlak ? `${jmeno(dalsi.n)} – vlak začíná brzdit.` : `${jmeno(dalsi.n)} – řidič zpomaluje a dává blinkr vpravo.`, `Příští zastávka ${jmeno(dalsi.n)}.`);
  }
  return p('jizda', 0, vlak ? '🚦' : '➡️', vlak ? 'Návěstidlo: volno' : 'Jedeme po trase', dalsi ? `Příští zastávka ${jmeno(dalsi.n)} za ${d >= 1000 ? (d / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(d / 10) * 10 + ' m'}.` : 'Jede se podle jízdního řádu.', '');
}

// deterministická „náhoda“ pro stromy a domy podél trati (stejné místo = stejný strom)
const hash = k => { let h = (k * 2654435761) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };

export function vytvorKabinu({ svet, provoz, onPokyn }) {
  let obal = null, cv = null, ctx = null, pokynEl = null, dalsiEl = null, raf = 0, J = null, W = 0, H = 0, dpr = 1, akce = {};

  function vytvor() {
    obal = document.createElement('div'); obal.id = 'kabina';
    obal.innerHTML = `<canvas aria-label="Pohled z kabiny"></canvas>
      <div class="kabina-horni"><div class="kabina-pokyn" hidden></div>
        <div class="kabina-radek"><div class="kabina-dalsi"></div><div class="kabina-ovl"><button data-k="mapa" aria-label="Zpět na mapu">🗺️</button><button data-k="konec">Vystoupit</button></div></div>
        <p class="kabina-pozn">Jede samo podle skutečné polohy a jízdního řádu.</p></div>`;
    document.body.appendChild(obal);
    cv = obal.querySelector('canvas'); ctx = cv.getContext('2d'); pokynEl = obal.querySelector('.kabina-pokyn'); dalsiEl = obal.querySelector('.kabina-dalsi');
    obal.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; if (b.dataset.k === 'mapa' && akce.mapa) akce.mapa(); if (b.dataset.k === 'konec' && akce.konec) akce.konec(); });
  }
  function start(v, t, ridit, a = {}) {
    akce = a;
    if (!obal) vytvor();
    J = { v, T: pripravTrasu(t, svet.proj), vlak: v.druh === 'vlak', ridit, s: null, i: -1, rychl: 0, sPosl: null, tPosl: 0, smer: null, pokyn: null, t };
    obal.hidden = false; document.body.classList.add('v-kabine');
    pokynEl.hidden = !ridit;
    cancelAnimationFrame(raf); raf = requestAnimationFrame(snimek);
  }
  function stop() { J = null; cancelAnimationFrame(raf); if (obal) obal.hidden = true; document.body.classList.remove('v-kabine'); }
  const stav = () => (J && J.pokyn) || null;

  function rozmer() {
    const nav = document.getElementById('nav');
    const spodek = nav ? nav.getBoundingClientRect().top : innerHeight;
    const w = innerWidth, h = Math.max(160, spodek);
    obal.style.height = h + 'px';
    dpr = Math.min(devicePixelRatio || 1, 2);
    if (w !== W || h !== H) { W = w; H = h; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
  }

  function snimek() {
    raf = requestAnimationFrame(snimek);
    if (!J) return;
    rozmer();
    const now = Date.now(), q = provoz.polohaSpoje ? provoz.polohaSpoje(J.v.id, now) : provoz.polohy(now).find(x => x.v.id === J.v.id);
    if (q && J.T.pts.length > 1) {
      const r = polohaNaTrase(J.T, q.x, q.y, J.i); J.i = r.i;
      if (J.s == null || Math.abs(r.s - J.s) > 400) J.s = r.s; else J.s += (r.s - J.s) * 0.2;
      if (J.sPosl == null) { J.sPosl = r.s; J.tPosl = now; }
      else if (now - J.tPosl > 500) { const v = (r.s - J.sPosl) / ((now - J.tPosl) / 1000); J.rychl = J.rychl * 0.7 + Math.max(0, Math.min(45, v)) * 0.3; J.sPosl = r.s; J.tPosl = now; }
      if (q.stoji) J.rychl *= 0.9;
      J.q = q;
    }
    if (J.s == null) { kresliPrazdno(); return; }
    const p = pokynRidice({ vlak: J.vlak, s: J.s, stoji: !!(J.q && J.q.stoji), prij: J.q && J.q.usek && J.q.usek.prij, odj: J.q && J.q.dalsi && J.q.dalsi.odj, zs: J.T.zs, delka: J.T.delka, now, rychl: J.rychl });
    if (!J.pokyn || J.pokyn.text !== p.text || J.pokyn.detail !== p.detail) {
      const novaFaze = !J.pokyn || J.pokyn.faze !== p.faze; J.pokyn = p;
      if (J.ridit) { pokynEl.innerHTML = `<span class="ik">${p.ikona}</span><div><b>${esc(p.text)}</b><small>${esc(p.detail)}</small></div>`; if (novaFaze && p.rec && onPokyn) onPokyn(p); }
    }
    kresli();
    const d = J.dalsi, vzdal = d ? (d.d >= 1000 ? (d.d / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(d.d / 10) * 10 + ' m') : '';
    const txt = d ? `<small>Příští zastávka${d.prij ? ' · ' + hhmm(d.prij) : ''} · ${vzdal}</small>${esc(jmeno(d.n))}` : '<small>Konečná</small>🏁 Všichni vystupují';
    if (dalsiEl.dataset.t !== txt) { dalsiEl.innerHTML = txt; dalsiEl.dataset.t = txt; }
  }

  function kresliPrazdno() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#cfe9fb'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#4a3628'; ctx.font = '800 16px Nunito, system-ui'; ctx.textAlign = 'center'; ctx.fillText('Čekám, až se spoj rozjede…', W / 2, H / 2);
  }

  function kresli() {
    const T = J.T, s = J.s, vlak = J.vlak;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const palubka = Math.max(120, Math.min(200, H * 0.3)), hor = Math.round((H - palubka) * 0.4), F = W * 0.95, z0 = 2.6, vyska = vlak ? 3.2 : 2.6, py = H - palubka;
    // směr jízdy (plynule)
    const a = bodNa(T, s), a0 = bodNa(T, s - 10), b = bodNa(T, s + 25);
    let fx = b[0] - a0[0], fy = b[1] - a0[1]; const fl = Math.hypot(fx, fy) || 1; fx /= fl; fy /= fl;
    const stoji = !!(J.q && J.q.stoji);
    if (J.smer && stoji) { fx = J.smer[0]; fy = J.smer[1]; }            // v zastávce se kabina neotáčí
    else if (J.smer) { fx = J.smer[0] * 0.85 + fx * 0.15; fy = J.smer[1] * 0.85 + fy * 0.15; const l = Math.hypot(fx, fy) || 1; fx /= l; fy /= l; }
    J.smer = [fx, fy];
    // zatáčka před vozidlem → natočení volantu
    const c1 = bodNa(T, s + 40), c2 = bodNa(T, s + 70); let gx = c2[0] - c1[0], gy = c2[1] - c1[1]; const gl = Math.hypot(gx, gy) || 1; gx /= gl; gy /= gl;
    const zatacka = Math.atan2(fx * gy - fy * gx, fx * gx + fy * gy);
    J.volant = (J.volant || 0) * 0.85 + Math.max(-1.6, Math.min(1.6, zatacka * 2.2)) * 0.15;
    const rx = -fy, ry = fx;
    const lok = ([wx, wy]) => { const dx = wx - a[0], dy = wy - a[1]; return [dx * rx + dy * ry, dx * fx + dy * fy]; };
    const proj = (x, z, y = 0) => [W / 2 + x * F / (z + z0), hor + (vyska - y) * F / (z + z0)];
    const meritko = z => F / (z + z0);
    // obloha, kopce, země
    const noc = POCASI.noc, snih = POCASI.druh === 'snih';
    ctx.fillStyle = noc ? '#1d2748' : POCASI.druh === 'jasno' ? '#cfe9fb' : '#dfe6ee'; ctx.fillRect(0, 0, W, hor + 2);
    if (noc) { ctx.fillStyle = 'rgba(255,255,255,.8)'; for (let i = 0; i < 40; i++) { const hx = (i * 97.3) % W, hy = (i * 53.7) % (hor - 10); ctx.fillRect(hx, hy, 1.5, 1.5); } }
    ctx.fillStyle = snih ? '#e8eef2' : '#b9d8a3';
    ctx.beginPath(); ctx.moveTo(0, hor + 1);
    for (let x = 0; x <= W; x += 20) ctx.lineTo(x, hor - 6 - 8 * Math.sin((x + s * 0.02) / 60) - 5 * Math.sin((x - s * 0.01) / 23));
    ctx.lineTo(W, hor + 1); ctx.fill();
    ctx.fillStyle = snih ? (vlak ? '#eef3f5' : '#f2f2ee') : vlak ? '#b7d39a' : '#e9dfc0'; ctx.fillRect(0, hor, W, H - hor);
    // body trasy před vozidlem
    const S = [];
    // cesta před vozidlem; když se trasa stáčí zpět (smyčka u nádraží, otočka), dál se nekreslí
    // body jsou ukotvené ke krajině (násobky kroku od začátku trasy), takže se mezi snímky neposouvají a nic nebliká
    let maxZ = 0, konec = false;
    const pridej = w => { if (konec || w > T.delka) return; const [x, z] = lok(bodNa(T, w)); if (z < maxZ - 4) { konec = true; return; } maxZ = Math.max(maxZ, z); if (z > 0.25) S.push([x, z, w]); };
    pridej(s + 0.5);
    for (const [d0, d1, krok] of [[0.5, 12, 1], [12, 150, 3], [150, 500, 9], [500, 1400, 18]]) {
      for (let w = Math.ceil((s + d0) / krok) * krok; w < s + d1 && !konec; w += krok) pridej(w);
    }
    // silnice / kolejový svršek jako pás
    const pas = (sirka, barva, okraj) => {
      if (S.length < 2) return;
      const L = [], R = [];
      for (let i = 0; i < S.length; i++) {
        const p = S[i], q2 = S[Math.min(S.length - 1, i + 1)], p0 = S[Math.max(0, i - 1)];
        let dx = q2[0] - p0[0], dz = q2[1] - p0[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        L.push(proj(p[0] - dz * sirka / 2, p[1] + dx * sirka / 2)); R.push(proj(p[0] + dz * sirka / 2, p[1] - dx * sirka / 2));
      }
      // po jednotlivých dílech (od nejvzdálenějšího), aby se pás v zatáčce nezkroutil do velké plochy
      ctx.fillStyle = barva;
      for (let i = L.length - 1; i > 0; i--) {
        ctx.beginPath(); ctx.moveTo(L[i - 1][0], L[i - 1][1]); ctx.lineTo(L[i][0], L[i][1]); ctx.lineTo(R[i][0], R[i][1]); ctx.lineTo(R[i - 1][0], R[i - 1][1]); ctx.closePath(); ctx.fill();
      }
      if (okraj) {
        ctx.strokeStyle = okraj; ctx.lineWidth = 1.5;
        for (const E of [L, R]) { ctx.beginPath(); E.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); }
      }
    };
    const cara = (x0, barva, sirkaPx, carky) => {
      ctx.strokeStyle = barva; ctx.lineCap = 'round';
      for (let i = 1; i < S.length; i++) {
        const [xa, za, sa] = S[i - 1], [xb, zb] = S[i];
        if (carky && Math.floor(sa / 6) % 2) continue;
        const pa = proj(xa + x0, za), pb = proj(xb + x0, zb);
        ctx.lineWidth = Math.max(0.6, sirkaPx * meritko(za) / 40); ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke();
      }
    };
    // body posunuté vlevo/vpravo od trasy (o < 0 = vlevo); jezdí se vpravo
    const posun = o => S.map((p, i) => {
      const q2 = S[Math.min(S.length - 1, i + 1)], p0 = S[Math.max(0, i - 1)];
      let dx = q2[0] - p0[0], dz = q2[1] - p0[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      return [p[0] + dz * o, p[1] - dx * o, p[2]];   // (dz, −dx) = směr vpravo od směru jízdy
    });
    const usekPasu = (A, B, barva, maska) => {
      ctx.fillStyle = barva;
      for (let i = A.length - 1; i > 0; i--) {
        if (maska && !(maska[i] && maska[i - 1])) continue;
        const a1 = proj(A[i - 1][0], A[i - 1][1]), a2 = proj(A[i][0], A[i][1]), b2 = proj(B[i][0], B[i][1]), b1 = proj(B[i - 1][0], B[i - 1][1]);
        ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.lineTo(b2[0], b2[1]); ctx.lineTo(b1[0], b1[1]); ctx.closePath(); ctx.fill();
      }
    };
    const kolejnice = (A, maska) => {
      ctx.strokeStyle = '#6b7385'; ctx.lineCap = 'round';
      for (let i = 1; i < A.length; i++) {
        if (maska && !(maska[i] && maska[i - 1])) continue;
        const pa = proj(A[i - 1][0], A[i - 1][1]), pb = proj(A[i][0], A[i][1]);
        ctx.lineWidth = Math.max(0.6, 6 * meritko(A[i - 1][1]) / 40); ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke();
      }
    };
    const VLEVO_KOLEJ = -4.5, VLEVO_PRUH = -3.6;
    // vedlejší kolej vlevo: kde OpenStreetMap ukazuje souběžnou kolej (dvoukolejka) a ve stanicích (míjení na jednokolejce)
    // mimo území s mapovými daty (např. Kolín – Praha za hranicí okresu) počet kolejí neznáme: hlavní tratě z oblasti
    // jsou dvoukolejné, proto tam vedlejší kolej kreslíme
    const vedle = vlak ? S.map(([, , w]) => { const p = bodNa(T, w); return naViceKolej(p[0], p[1]) || !svet.naMape(p[0], p[1]) || T.zs.some(zz => Math.abs(zz.s - w) < 170); }) : null;
    if (vlak) {
      if (vedle.some(Boolean)) {
        usekPasu(posun(VLEVO_KOLEJ - 2.1), posun(VLEVO_KOLEJ + 2.1), '#c9c0ae', vedle);
        kolejnice(posun(VLEVO_KOLEJ - 0.72), vedle); kolejnice(posun(VLEVO_KOLEJ + 0.72), vedle);
      }
      pas(4.2, '#c9c0ae', '#a99f8c');
      // pražce a kolejnice kolmo/souběžně se směrem trati (ne jen posunuté do strany), aby se v zatáčce nelámaly
      const pl = posun(-1.3), pp = posun(1.3);
      ctx.strokeStyle = '#8a6f52';
      S.forEach(([, z, sw], i) => { if (z > 140 || Math.abs(sw / 3 - Math.round(sw / 3)) > 0.01) return; const l = proj(pl[i][0], pl[i][1]), r = proj(pp[i][0], pp[i][1]); ctx.lineWidth = Math.max(1, meritko(z) * 0.22); ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(r[0], r[1]); ctx.stroke(); });
      kolejnice(posun(-0.72)); kolejnice(posun(0.72));
    } else {
      // silnice: jedeme v pravém pruhu, střed silnice (přerušovaná čára) je vlevo od nás
      usekPasu(posun(-1.8 - 3.75), posun(-1.8 + 3.75), '#fffbf0');
      { const st = posun(-1.8); ctx.strokeStyle = '#d9cfb3'; ctx.lineCap = 'round';
        for (let i = 1; i < st.length; i++) { if (Math.floor(st[i - 1][2] / 6) % 2) continue; const pa = proj(st[i - 1][0], st[i - 1][1]), pb = proj(st[i][0], st[i][1]); ctx.lineWidth = Math.max(0.6, 5 * meritko(st[i - 1][1]) / 40); ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke(); } }
      pas(0.8, 'rgba(217,154,30,.55)');   // trasa linky
    }
    // objekty podél trasy: stromy, domy, zastávky – seřazené od nejvzdálenějších; nic nesmí stát na silnici/kolejích
    const naCeste = (x, z, okraj) => {
      for (let i = 1; i < S.length; i++) {
        const [ax, az] = S[i - 1], [bx, bz] = S[i]; if (Math.min(az, bz) - okraj > z || Math.max(az, bz) + okraj < z) continue;
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        if (Math.hypot(x - ax - dx * u, z - az - dz * u) < okraj) return true;
      }
      return false;
    };
    const obj = [];
    const k0 = Math.floor((s - 20) / 30), k1 = Math.floor((s + 900) / 30);
    for (let k = k0; k <= k1; k++) {
      const sw = k * 30; if (sw < 0 || sw > T.delka) continue;
      const h1 = hash(k), h2 = hash(k + 7919), h3 = hash(k + 104729);
      if (h3 < 0.25) continue;
      const pa = bodNa(T, sw), pb = bodNa(T, sw + 5); let nx = -(pb[1] - pa[1]), ny = pb[0] - pa[0]; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      const strana = h1 < 0.5 ? -1 : 1, odst = (vlak ? 9 : 10) + h2 * 22;
      const [x, z] = lok([pa[0] + nx * strana * odst, pa[1] + ny * strana * odst]);
      if (z > 1 && !naCeste(x, z, vlak ? 7.5 : 8)) obj.push({ typ: h3 < 0.72 ? 'strom' : 'dum', x, z, h: h2 });
    }
    const dalsi = T.zs.find(zz => zz.s > s + 3);
    J.dalsi = dalsi ? { n: dalsi.n, prij: dalsi.prij, d: dalsi.s - s } : null;
    for (const zz of T.zs) {
      if (zz.s < s - 5 || zz.s > s + 1500) continue;
      const pa = bodNa(T, zz.s), pb = bodNa(T, zz.s + 5); let nx = -(pb[1] - pa[1]), ny = pb[0] - pa[0]; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      const [x, z] = lok([pa[0] + nx * (vlak ? 3.2 : 5), pa[1] + ny * (vlak ? 3.2 : 5)]);
      if (z > 0.8) obj.push({ typ: 'zastavka', x, z, n: zz.n, prij: zz.prij, dalsi: zz === dalsi });
    }
    // protijedoucí vlaky a autobusy (a vlaky stojící ve stanici na vedlejší koleji)
    const tNyni = Date.now();
    if (!J.okoli || tNyni - J.okoliT > 300) { J.okoli = provoz.polohy(tNyni); J.okoliT = tNyni; }
    const vlevo = posun(vlak ? VLEVO_KOLEJ : VLEVO_PRUH);
    for (const q of J.okoli) {
      if (q.v.id === J.v.id || (q.v.druh === 'vlak') !== vlak) continue;
      const [x, z] = lok([q.x, q.y]); if (z < 6 || z > 1400) continue;
      let i = 0, best = 1e9; for (let k = 0; k < S.length; k++) { const d = Math.abs(S[k][1] - z); if (d < best) { best = d; i = k; } }
      if (best > 30 || Math.abs(x - S[i][0]) > (vlak ? 22 : 14)) continue;           // není na naší trati / silnici
      const proti = Math.cos(q.a) * fx + Math.sin(q.a) * fy < -0.3;
      if (!proti && !q.stoji) continue;                                                    // stejným směrem před námi nekreslíme
      if (vlak && !vedle[i]) continue;                                                     // jednokolejka mimo stanici: potkáme se až ve stanici
      const st = vlak ? stylVlaku(q.v, q.x, q.y) : q.v.druh === 'bus' && jePID(q.v) ? { ...PID_BUS, celo: 'tupe' } : { barva: q.v.druh === 'mhd' ? '#3e7cb1' : '#f2b134', pruh: null, text: '#4a3628', celo: 'tupe' };
      obj.push({ typ: 'proti', x: vlevo[i][0], z: vlevo[i][1], q, st, ceka: !!q.stoji });
    }
    obj.sort((p, q) => q.z - p.z);
    for (const o of obj) {
      const m = meritko(o.z), [sx, sy] = proj(o.x, o.z);
      if (sx < -80 || sx > W + 80) continue;
      if (o.typ === 'proti') {
        celoVozidla(o, m, sx, sy);
      } else if (o.typ === 'strom') {
        ctx.fillStyle = '#8a6f52'; ctx.fillRect(sx - 0.25 * m, sy - 2.2 * m, 0.5 * m, 2.2 * m);
        ctx.fillStyle = o.h < 0.5 ? '#8fc27a' : '#6fae5c'; ctx.strokeStyle = '#4a8a3a'; ctx.lineWidth = Math.max(0.5, m * 0.08);
        ctx.beginPath(); ctx.arc(sx, sy - 3.4 * m, 1.9 * m, 0, 7); ctx.fill(); ctx.stroke();
      } else if (o.typ === 'dum') {
        const w = 6 * m, hh = 4 * m;
        ctx.fillStyle = o.h < 0.5 ? '#e9a07a' : '#f0d9a8'; ctx.strokeStyle = '#6b4f3a'; ctx.lineWidth = Math.max(0.5, m * 0.1);
        ctx.fillRect(sx - w / 2, sy - hh, w, hh); ctx.strokeRect(sx - w / 2, sy - hh, w, hh);
        ctx.fillStyle = '#c2693a'; ctx.beginPath(); ctx.moveTo(sx - w / 2 - m * 0.4, sy - hh); ctx.lineTo(sx, sy - hh - 2.6 * m); ctx.lineTo(sx + w / 2 + m * 0.4, sy - hh); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#dff1ff'; ctx.fillRect(sx - w * 0.3, sy - hh * 0.7, w * 0.18, hh * 0.3); ctx.fillRect(sx + w * 0.12, sy - hh * 0.7, w * 0.18, hh * 0.3);
      } else {
        // zastávka: nástupiště / sloupek se značkou a cedulka s názvem
        if (vlak) { ctx.fillStyle = '#bdb4a2'; const l = proj(o.x - 1, o.z, 0), r = proj(o.x + 2.5, o.z, 0); ctx.fillRect(l[0], l[1] - 0.6 * m, r[0] - l[0], 0.6 * m); }
        ctx.fillStyle = '#6b7385'; ctx.fillRect(sx - 0.07 * m, sy - 3 * m, 0.14 * m, 3 * m);
        ctx.fillStyle = vlak ? '#2f5d9e' : '#ffd84d'; ctx.strokeStyle = vlak ? '#fff' : '#2f8a4a'; ctx.lineWidth = Math.max(1, 0.12 * m);
        ctx.beginPath(); if (vlak) ctx.rect(sx - 0.6 * m, sy - 3.6 * m, 1.2 * m, 0.7 * m); else ctx.arc(sx, sy - 3.2 * m, 0.45 * m, 0, 7); ctx.fill(); ctx.stroke();
        if (m > 2.2 || o.dalsi) {
          const fs = Math.max(10, Math.min(16, m * 0.9)); ctx.font = `800 ${fs}px Nunito, system-ui`;
          const text = jmeno(o.n) + (o.prij ? ' · ' + hhmm(o.prij) : ''), tw = ctx.measureText(text).width + 12, ty = sy - 3.6 * m - fs - 6;
          ctx.fillStyle = o.dalsi ? '#ffd84d' : '#fffbf0'; ctx.strokeStyle = '#6b4f3a'; ctx.lineWidth = 1.5;
          const tx = Math.max(4, Math.min(W - tw - 4, sx - tw / 2));
          ctx.beginPath(); ctx.roundRect(tx, ty, tw, fs + 8, 6); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#4a3628'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, tx + 6, ty + (fs + 8) / 2 + 1);
        }
      }
    }
    // noc: ztmavit krajinu, světla vozidla svítí na cestu před ním
    if (noc) {
      ctx.fillStyle = 'rgba(10,16,40,.55)'; ctx.fillRect(0, 0, W, py);
      const g = ctx.createRadialGradient(W / 2, py, 10, W / 2, py - (py - hor) * 0.4, (py - hor) * 0.9);
      g.addColorStop(0, 'rgba(255,240,180,.55)'); g.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(W * 0.08, py); ctx.lineTo(W * 0.42, hor + 4); ctx.lineTo(W * 0.58, hor + 4); ctx.lineTo(W * 0.92, py); ctx.fill();
    }
    srazkyKabina(ctx, W, py, performance.now(), POCASI.vitr);
    // palubní deska: volant, blinkry, dveře, tachometr, displej s linkou
    palubniDeska(py, palubka);
  }

  // protijedoucí vozidlo zepředu: barvy podle druhu vlaku a dopravce, v noci rozsvícená světla
  function celoVozidla(o, m, sx, sy) {
    // o něco větší než skutečnost, aby bylo protijedoucí vozidlo vidět už z dálky
    const vl = J.vlak, w = Math.max(9, (vl ? 3.0 : 2.55) * m * 1.4), h = w * (vl ? 1.3 : 1.22), st = o.st;
    const r = st.celo === 'spic' ? w * 0.45 : w * 0.18;
    ctx.lineWidth = Math.max(0.8, m * 0.08); ctx.strokeStyle = '#4a3628';
    ctx.fillStyle = st.celo === 'lok' && st.lok ? st.lok : st.barva;
    ctx.beginPath(); ctx.roundRect(sx - w / 2, sy - h, w, h, [r, r, w * 0.06, w * 0.06]); ctx.fill(); ctx.stroke();
    ctx.fillStyle = POCASI.noc && !vl ? '#ffe98a' : '#dff3ff';
    ctx.beginPath(); ctx.roundRect(sx - w * 0.36, sy - h * 0.82, w * 0.72, h * 0.26, w * 0.05); ctx.fill(); ctx.stroke();
    if (st.pruh) { ctx.fillStyle = st.pruh; ctx.fillRect(sx - w / 2, sy - h * 0.42, w, h * 0.08); }
    for (const k of [-1, 1]) {
      const lx = sx + k * w * 0.3, ly = sy - h * 0.18;
      if (POCASI.noc) { const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, w * 0.5); g.addColorStop(0, 'rgba(255,246,190,.9)'); g.addColorStop(1, 'rgba(255,246,190,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, w * 0.5, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#fff6c2'; ctx.beginPath(); ctx.arc(lx, ly, Math.max(1, w * 0.08), 0, 7); ctx.fill(); ctx.stroke();
    }
    if (m > 0.45) {
      const fs = Math.max(10, Math.min(15, m * 0.8 + 6)); ctx.font = `800 ${fs}px Nunito, system-ui`;
      const text = o.q.v.linka + (o.ceka ? ' · čeká' : ''), tw = ctx.measureText(text).width + 10, ty = sy - h - fs - 10;
      ctx.fillStyle = '#fffbf0'; ctx.strokeStyle = '#6b4f3a'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(sx - tw / 2, ty, tw, fs + 6, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#4a3628'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, sx, ty + (fs + 6) / 2 + 1);
    }
  }
  function palubniDeska(py, ph) {
    const vlak = J.vlak, p = J.pokyn || {}, blik = Math.floor(Date.now() / 450) % 2 === 0, stoji = !!(J.q && J.q.stoji);
    ctx.fillStyle = '#4a3628'; ctx.beginPath(); ctx.moveTo(0, py + 16); ctx.quadraticCurveTo(W / 2, py - 14, W, py + 16); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    const cy = py + ph * 0.58, R = Math.min(ph * 0.42, W * 0.17);
    // tachometr (vlevo)
    const tx = W * 0.15, kmh = Math.round(J.rychl * 3.6);
    ctx.strokeStyle = '#9a8a7a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(tx, cy, R * 0.72, Math.PI * 0.8, Math.PI * 2.2); ctx.stroke();
    const uh = Math.PI * 0.8 + Math.min(1, kmh / (vlak ? 120 : 80)) * Math.PI * 1.4;
    ctx.strokeStyle = '#ffd84d'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(tx, cy); ctx.lineTo(tx + Math.cos(uh) * R * 0.62, cy + Math.sin(uh) * R * 0.62); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(R * 0.32)}px Nunito, system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(kmh, tx, cy + R * 0.28); ctx.font = `700 ${Math.max(9, Math.round(R * 0.18))}px Nunito, system-ui`; ctx.fillText('km/h', tx, cy + R * 0.52);
    // volant / jízdní páka (uprostřed)
    const vx = W * 0.5;
    if (!vlak) {
      ctx.save(); ctx.translate(vx, cy + R * 0.35); ctx.rotate(J.volant || 0);
      ctx.strokeStyle = '#2b2b2b'; ctx.lineWidth = Math.max(8, R * 0.2); ctx.beginPath(); ctx.arc(0, 0, R * 1.05, 0, 7); ctx.stroke();
      ctx.strokeStyle = '#9a8a7a'; ctx.lineWidth = Math.max(3, R * 0.07); ctx.beginPath(); ctx.arc(0, 0, R * 1.05, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke();
      ctx.strokeStyle = '#2b2b2b'; ctx.lineWidth = Math.max(6, R * 0.14); ctx.beginPath(); ctx.moveTo(-R * 1.0, 0); ctx.lineTo(R * 1.0, 0); ctx.moveTo(0, 0); ctx.lineTo(0, R * 1.0); ctx.stroke();
      ctx.fillStyle = '#3a3a3a'; ctx.beginPath(); ctx.arc(0, 0, R * 0.3, 0, 7); ctx.fill();
      ctx.restore();
    } else {
      // jízdní a brzdová páka vlaku
      const tah = stoji ? 0.9 : Math.min(1, kmh / 90);
      ctx.fillStyle = '#2b2b2b'; ctx.beginPath(); ctx.roundRect(vx - R * 0.25, cy - R * 0.7, R * 0.5, R * 1.4, 8); ctx.fill();
      ctx.fillStyle = stoji ? '#d9653b' : '#4aa35a'; ctx.beginPath(); ctx.arc(vx, cy + R * 0.6 - tah * R * 1.2, R * 0.22, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.max(9, Math.round(R * 0.18))}px Nunito, system-ui`; ctx.fillText(stoji ? 'BRZDA' : 'JÍZDA', vx, cy + R * 0.95);
    }
    // blinkry (autobus) / návěstidlo (vlak)
    // blinkr jen krátce jako ve skutečnosti: vpravo posledních ~120 m před zastavením, vlevo ~6 s po rozjezdu
    if (J.stalo && !stoji) J.rozjezd = Date.now();
    J.stalo = stoji;
    const doZast = J.dalsi ? J.dalsi.d : Infinity;
    const doprava = !vlak && !stoji && doZast <= 120, doleva = !vlak && !stoji && J.rozjezd && Date.now() - J.rozjezd < 6000;
    const sip = (x, y, smer, svit) => { ctx.fillStyle = svit ? '#4aff6a' : '#5d4a3a'; ctx.beginPath(); ctx.moveTo(x + smer * 11, y); ctx.lineTo(x - smer * 3, y - 9); ctx.lineTo(x - smer * 3, y - 4); ctx.lineTo(x - smer * 11, y - 4); ctx.lineTo(x - smer * 11, y + 4); ctx.lineTo(x - smer * 3, y + 4); ctx.lineTo(x - smer * 3, y + 9); ctx.closePath(); ctx.fill(); };
    if (!vlak) { sip(vx - R * 1.45, py + 26, -1, doleva && blik); sip(vx + R * 1.45, py + 26, 1, doprava && blik); }
    else {
      const volno = !stoji || p.krok === 4;
      ctx.fillStyle = '#2b2b2b'; ctx.beginPath(); ctx.roundRect(vx + R * 1.1, py + 14, 22, 36, 5); ctx.fill();
      ctx.fillStyle = volno ? '#4aff6a' : '#5d4a3a'; ctx.beginPath(); ctx.arc(vx + R * 1.1 + 11, py + 24, 6, 0, 7); ctx.fill();
      ctx.fillStyle = !volno ? '#ff5a4a' : '#5d4a3a'; ctx.beginPath(); ctx.arc(vx + R * 1.1 + 11, py + 40, 6, 0, 7); ctx.fill();
    }
    // dveře (vpravo): otevřené během kroku „Otevřít dveře / Nástup a výstup“
    const dx = W * 0.85, otevreno = stoji && p.krok === 2, zaviraji = stoji && p.krok === 3 && blik;
    ctx.fillStyle = '#2b2b2b'; ctx.beginPath(); ctx.roundRect(dx - R * 0.6, cy - R * 0.55, R * 1.2, R * 0.95, 8); ctx.fill();
    const kridlo = otevreno ? R * 0.12 : R * 0.27;
    ctx.fillStyle = otevreno ? '#4aff6a' : zaviraji ? '#ffd84d' : '#9a8a7a';
    ctx.fillRect(dx - R * 0.02 - kridlo - R * 0.15 * (otevreno ? 1 : 0), cy - R * 0.45, kridlo, R * 0.72);
    ctx.fillRect(dx + R * 0.02 + R * 0.15 * (otevreno ? 1 : 0), cy - R * 0.45, kridlo, R * 0.72);
    ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.max(9, Math.round(R * 0.18))}px Nunito, system-ui`; ctx.fillText(otevreno ? 'OTEVŘENO' : 'DVEŘE', dx, cy + R * 0.6);
    // displej: linka + zpoždění
    const zp = J.q && J.q.usek ? J.q.usek.zp : null;
    ctx.fillStyle = '#2b2b2b'; const lw = Math.min(200, W * 0.5); ctx.beginPath(); ctx.roundRect(W / 2 - lw / 2, H - 26, lw, 20, 5); ctx.fill();
    ctx.fillStyle = zp >= 1 ? '#ff9a7a' : '#ffd84d'; ctx.font = '800 12px Nunito, system-ui';
    ctx.fillText(`${J.v.linka} · ${zp >= 1 ? `zpoždění +${zp} min` : zp === 0 ? 'jede včas' : 'podle jízdního řádu'}`, W / 2, H - 16);
  }

  return { start, stop, stav, bezi: () => !!J };
}
