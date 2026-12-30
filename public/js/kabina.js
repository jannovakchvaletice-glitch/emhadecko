// Pohled z kabiny („Svézt se → Z kabiny“) a režim „Řídit“: kreslená cesta před vozidlem v jednoduché perspektivě,
// skutečné příští zastávky a pokyny řidiče. Vozidlo jede samo podle skutečné polohy (Transitous) a jízdního řádu;
// rychlost a kroky v zastávce (otevřít / zavřít dveře) se odvozují z času, ne ze skutečných dveří.
import { decode, bezVybezku } from './geo.js';
import { jmeno, hhmm, esc } from './cesta.js';
import { P as POCASI, vytvorSrazky } from './pocasi.js';
import { stylVlaku, jePID, PID_BUS, naViceKolej } from './vlaky.js';
import { vytvorKrajinu, spojRozsahy } from './krajina.js';
import { vytvorZvuky } from './zvuky.js';
const srazkyKabina = vytvorSrazky();

const KROKY = ['Jízda', 'Zastavení', 'Otevření dveří', 'Zavření dveří', 'Odjezd'];
export { KROKY };

// trasa spoje ve světových metrech, kumulativní délka a poloha zastávek na trase
export function pripravTrasu(t, P) {
  let raw = [];
  try { raw = bezVybezku(decode(t.g, t.pr).map(q => [P.x(q[1]), P.y(q[0])])); } catch { /* bez tvaru */ }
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
  const krajina = vytvorKrajinu(svet), zvuky = vytvorZvuky();

  function vytvor() {
    obal = document.createElement('div'); obal.id = 'kabina';
    obal.innerHTML = `<canvas aria-label="Pohled z kabiny"></canvas>
      <div class="kabina-horni"><div class="kabina-pokyn" hidden></div>
        <div class="kabina-radek"><div class="kabina-dalsi"></div><div class="kabina-ovl"><button data-k="zvuk" aria-label="Zvuky zapnout nebo vypnout">${zvuky.zapnuto() ? '🔊' : '🔇'}</button><button data-k="mapa" aria-label="Zpět na mapu">🗺️</button><button data-k="konec">Vystoupit</button></div></div>
        <p class="kabina-pozn">Jede samo podle skutečné polohy a jízdního řádu.</p></div>
      <div class="kabina-konec" hidden><b class="kk-nadpis"></b><p class="kk-text"></p><div class="kk-tl"><button data-k="mapa">🗺️ Zpět na mapu</button><button data-k="konec" class="hlavni">Vystoupit</button></div></div>`;
    document.body.appendChild(obal);
    cv = obal.querySelector('canvas'); ctx = cv.getContext('2d'); pokynEl = obal.querySelector('.kabina-pokyn'); dalsiEl = obal.querySelector('.kabina-dalsi');
    obal.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; if (b.dataset.k === 'zvuk') { b.textContent = zvuky.prepni() ? '🔊' : '🔇'; if (J && zvuky.zapnuto()) zvuky.start(J.vlak); } if (b.dataset.k === 'mapa' && akce.mapa) akce.mapa(); if (b.dataset.k === 'konec' && akce.konec) akce.konec(); });
  }
  function start(v, t, ridit, a = {}) {
    if (obal) { const kk = obal.querySelector('.kabina-konec'); if (kk) kk.hidden = true; }
    akce = a;
    if (!obal) vytvor();
    J = { v, T: pripravTrasu(t, svet.proj), vlak: v.druh === 'vlak', ridit, s: null, i: -1, rychl: 0, sPosl: null, tPosl: 0, smer: null, pokyn: null, t };
    J.K = krajina.trasa(J.T, J.vlak, bodNa);
    obal.hidden = false; document.body.classList.add('v-kabine');
    pokynEl.hidden = !ridit;
    const pz = obal.querySelector('.kabina-pozn'); if (pz) pz.textContent = a.pozn || 'Jede samo podle skutečné polohy a jízdního řádu.';
    obal.classList.toggle('volna', !!a.poloha);
    zvuky.start(J.vlak);
    cancelAnimationFrame(raf); raf = requestAnimationFrame(snimek);
  }
  function stop() { zvuky.stop(); J = null; cancelAnimationFrame(raf); if (obal) obal.hidden = true; document.body.classList.remove('v-kabine'); }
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
    const now = Date.now(), q = akce.poloha ? akce.poloha(now) : provoz.polohaSpoje ? provoz.polohaSpoje(J.v.id, now) : provoz.polohy(now).find(x => x.v.id === J.v.id);
    if (q && J.T.pts.length > 1) {
      const r = polohaNaTrase(J.T, q.x, q.y, J.i); J.i = r.i;
      // kabina jede jen dopředu: malý návrat polohy (nepřesnost promítnutí) se nepřenese, velký rozdíl se srovná
      if (J.s == null || r.s - J.s > 1500 || J.s - r.s > 1500) J.s = r.s; else if (r.s > J.s) J.s += (r.s - J.s) * 0.2;
      if (J.sPosl == null) { J.sPosl = r.s; J.tPosl = now; }
      else if (now - J.tPosl > 500) { const v = (r.s - J.sPosl) / ((now - J.tPosl) / 1000); J.rychl = J.rychl * 0.7 + Math.max(0, Math.min(45, v)) * 0.3; J.sPosl = r.s; J.tPosl = now; }
      if (q.stoji) J.rychl *= 0.9;
      J.q = q;
    }
    if (J.s == null) { kresliPrazdno(); return; }
    // konečná: spoj dojel do cílové stanice (stojí u konce trasy, nebo už jeho poloha není) → nabídnout vystoupení
    const konecna = J.T.zs[J.T.zs.length - 1], dojel = J.s >= J.T.delka - 120 && (!q || q.stoji || J.rychl < 0.5) && konecna && konecna.s >= J.T.delka - 200;
    if (dojel !== !!J.dojel) {
      J.dojel = dojel; const kk = obal.querySelector('.kabina-konec'); kk.hidden = !dojel;
      if (dojel) { kk.querySelector('.kk-nadpis').textContent = '🏁 Konečná: ' + jmeno(konecna.n); kk.querySelector('.kk-text').textContent = (J.vlak ? 'Vlak' : 'Autobus') + ' dojel do cílové zastávky. Děkujeme za jízdu – můžeš vystoupit.'; }
    }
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
    // u konce trasy (konečná) zůstane kamera kus před ním, aby byl vidět celý konec nástupiště a koleje za ním
    const T = J.T, s = T.delka > 300 ? Math.min(J.s, T.delka - 120) : J.s, vlak = J.vlak;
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
    F_ = meritko; lok_ = lok;
    // obloha, kopce, země
    const noc = POCASI.noc, snih = POCASI.druh === 'snih';
    ctx.fillStyle = noc ? '#1d2748' : POCASI.druh === 'jasno' ? '#cfe9fb' : '#dfe6ee'; ctx.fillRect(0, 0, W, hor + 2);
    if (noc) { ctx.fillStyle = 'rgba(255,255,255,.8)'; for (let i = 0; i < 40; i++) { const hx = (i * 97.3) % W, hy = (i * 53.7) % (hor - 10); ctx.fillRect(hx, hy, 1.5, 1.5); } }
    ctx.fillStyle = snih ? '#e8eef2' : '#b9d8a3';
    ctx.beginPath(); ctx.moveTo(0, hor + 1);
    for (let x = 0; x <= W; x += 20) ctx.lineTo(x, hor - 6 - 8 * Math.sin((x + s * 0.02) / 60) - 5 * Math.sin((x - s * 0.01) / 23));
    ctx.lineTo(W, hor + 1); ctx.fill();
    ctx.fillStyle = snih ? (vlak ? '#eef3f5' : '#f2f2ee') : vlak ? '#b7d39a' : '#e9dfc0'; ctx.fillRect(0, hor, W, H - hor);
    // skutečná krajina podél trasy (úseky po 200 m; nenačtené se doplní v dalších snímcích)
    const US = J.K.useky(s - 60, s + 1500).filter(Boolean);
    const TUNELY = spojRozsahy(US.flatMap(u => u.tunel)), MOSTY = spojRozsahy(US.flatMap(u => u.most));
    const vyjezd = TUNELY.find(([t0, t1]) => s >= t0 - 2 && s <= t1 + 2), vTunelu = !!vyjezd;
    J.tunely = TUNELY; J.mosty = MOSTY;
    if (vTunelu) { ctx.fillStyle = '#3a332d'; ctx.fillRect(0, 0, W, H); }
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
    if (!vTunelu) kresliKrajinu(S, posun, proj, lok, US, vlak, snih);
    const VLEVO_KOLEJ = -4.5, VLEVO_PRUH = -3.6;
    // vedlejší kolej vlevo: kde OpenStreetMap ukazuje souběžnou kolej (dvoukolejka) a ve stanicích (míjení na jednokolejce)
    // mimo území s mapovými daty (např. Kolín – Praha za hranicí okresu) počet kolejí neznáme: hlavní tratě z oblasti
    // jsou dvoukolejné, proto tam vedlejší kolej kreslíme
    // obecná druhá kolej jen tam, kde neznáme skutečné koleje z mapy (jinak je kreslí krajina)
    const vedle = vlak ? S.map(([, , w]) => { if (J.K.zname(w)) return false; const p = bodNa(T, w); return naViceKolej(p[0], p[1]) || !svet.naMape(p[0], p[1]) || T.zs.some(zz => Math.abs(zz.s - w) < 170); }) : null;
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
      prejezdovePanely(US, s, proj, lok, true);
      kolejnice(posun(-0.72)); kolejnice(posun(0.72));
    } else {
      // silnice: jedeme v pravém pruhu, střed silnice (přerušovaná čára) je vlevo od nás
      usekPasu(posun(-1.8 - 3.75), posun(-1.8 + 3.75), '#fffbf0');
      { const st = posun(-1.8); ctx.strokeStyle = '#d9cfb3'; ctx.lineCap = 'round';
        for (let i = 1; i < st.length; i++) { if (Math.floor(st[i - 1][2] / 6) % 2) continue; const pa = proj(st[i - 1][0], st[i - 1][1]), pb = proj(st[i][0], st[i][1]); ctx.lineWidth = Math.max(0.6, 5 * meritko(st[i - 1][1]) / 40); ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke(); } }
      pas(0.8, 'rgba(217,154,30,.55)');   // trasa linky
      prejezdovePanely(US, s, proj, lok, false);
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
      const sw = k * 30; if (sw < 0 || sw > T.delka || J.K.zname(sw) || vTunelu) continue;
      const h1 = hash(k), h2 = hash(k + 7919), h3 = hash(k + 104729);
      if (h3 < 0.25) continue;
      const pa = bodNa(T, sw), pb = bodNa(T, sw + 5); let nx = -(pb[1] - pa[1]), ny = pb[0] - pa[0]; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      const strana = h1 < 0.5 ? -1 : 1, odst = (vlak ? 9 : 10) + h2 * 22;
      const [x, z] = lok([pa[0] + nx * strana * odst, pa[1] + ny * strana * odst]);
      if (z > 1 && !naCeste(x, z, vlak ? 7.5 : 8)) obj.push({ typ: h3 < 0.72 ? 'strom' : 'dum', x, z, h: h2 });
    }
    if (!vTunelu) skutecneObjekty(obj, US, s, lok, naCeste, vlak);
    else if (vyjezd && vyjezd[1] - s < 1400) { const [x, z] = lok(bodNa(T, vyjezd[1])); if (z > 1) obj.push({ typ: 'vyjezd', x, z }); }
    const dalsi = T.zs.find(zz => zz.s > J.s + 3);
    J.dalsi = dalsi ? { n: dalsi.n, prij: dalsi.prij, d: dalsi.s - J.s } : null;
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
      if ((sx < -80 || sx > W + 80) && !o.siroky) continue;   // široké objekty (nástupiště, budovy, lávky) se ořezávají samy
      if (o.typ === 'proti') {
        celoVozidla(o, m, sx, sy);
      } else if (kresliObjekt(o, m, sx, sy, proj)) {
        // skutečné objekty krajiny (budovy, jehličnany, přejezdy, mosty, tunely)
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
    if (!vTunelu) zabradliMostu(US, s, proj, lok, vlak);
    upozorneni(US, s, hor, vlak);
    zvukKrajiny(US, s, vTunelu, vlak);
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

  /* ---------- skutečná krajina (krajina.js) ---------- */
  const BARVY = { F: '#6fae5c', Z: '#dccb8e', G: '#b9d8a3', '-': '#bfd9a4', L: '#cfdcae', P: '#a7d38e', A: '#7fb8e0', I: '#c9c4bb', U: '#d6cdbd' };
  const BARVY_SNIH = { F: '#cfdcd2', Z: '#f1f3f2', G: '#eef3f3', '-': '#eef3f3', L: '#e9eeec', P: '#e6efe9', A: '#a9c9e0', I: '#dcdcd8', U: '#e3e1db' };
  const PASY = [[0, 12], [12, 35], [35, 90], [90, 220]];
  const CESTA = { M: [8, '#a9a39a'], T: [7, '#b3ada3'], R: [5.5, '#bcb6ac'], s: [4, '#c8c1b4'], f: [2.4, '#cdb48a'], w: [4, '#6fa8d8'], r: [3.6, '#c9c0ae'], y: [3.4, '#c4baa6'] };
  // pásy krajiny po obou stranách trasy podle skutečných ploch (les, pole, louka, zástavba, voda)
  function kresliKrajinu(S, posun, proj, lok, US, vlak, snih) {
    if (S.length < 2 || !US.length) return;
    const B = snih ? BARVY_SNIH : BARVY, cesty = new Map();
    for (const str of [-1, 1]) for (const [o0, o1] of PASY) {
      const A = posun(str * o0), Bp = posun(str * o1), om = Math.round(str * (o0 + o1) / 2);
      for (let i = S.length - 1; i > 0; i--) {
        const c = J.K.trida(Math.round(S[i][2]), om); if (c == null) continue;
        const a1 = A[i - 1], a2 = A[i], b2 = Bp[i], b1 = Bp[i - 1];
        if (a1[1] < 0.4 || b1[1] < 0.4 || a2[1] < 0.4 || b2[1] < 0.4) continue;
        // ve vnitřku ostré zatáčky by se pás překroutil – takový díl vynechat
        if ((b2[1] - b1[1]) * (S[i][1] - S[i - 1][1]) + (b2[0] - b1[0]) * (S[i][0] - S[i - 1][0]) <= 0) continue;
        const col = B[c] || B['-']; let p = cesty.get(col); if (!p) cesty.set(col, p = new Path2D());
        const q1 = proj(a1[0], a1[1]), q2 = proj(a2[0], a2[1]), q3 = proj(b2[0], b2[1]), q4 = proj(b1[0], b1[1]);
        p.moveTo(q1[0], q1[1]); p.lineTo(q2[0], q2[1]); p.lineTo(q3[0], q3[1]); p.lineTo(q4[0], q4[1]); p.closePath();
      }
    }
    for (const [col, p] of cesty) { ctx.fillStyle = col; ctx.fill(p); }
    // silnice, polní cesty, potoky (a koleje u autobusu) ve skutečné poloze
    // vlastní silnice ve městě: chodníky po obou stranách
    if (!vlak) { const ch = new Path2D(); for (const [oa, ob] of [[1.95, 4.4], [-5.55, -8.0]]) { const A = posun(oa), Bp = posun(ob);
        for (let i = S.length - 1; i > 0; i--) { const c = J.K.trida(Math.round(S[i][2]), 12); if (c !== 'L' && c !== 'U') continue; const q = [A[i - 1], A[i], Bp[i], Bp[i - 1]]; if (q.some(v => v[1] < 0.4)) continue;
          const r = q.map(v => proj(v[0], v[1])); ch.moveTo(r[0][0], r[0][1]); ch.lineTo(r[1][0], r[1][1]); ch.lineTo(r[2][0], r[2][1]); ch.lineTo(r[3][0], r[3][1]); ch.closePath(); } }
      ctx.fillStyle = snih ? '#f4f4f0' : '#d8d2c6'; ctx.fill(ch); }
    const nad = new Set(US.flatMap(u => u.krizeni.filter(k => k.typ === 'nad').map(k => k.id)));
    const pasyC = new Map();
    for (const u of US) for (const sg of u.cesty) {
      if (nad.has(sg.id) || sg.vlastni) continue;
      const [x1, z1] = lok(sg.a), [x2, z2] = lok(sg.b);
      if ((z1 < 0.5 && z2 < 0.5) || (z1 > 1500 && z2 > 1500)) continue;
      let A = [x1, z1], Bq = [x2, z2];
      if (A[1] < 0.5) { const t = (0.5 - A[1]) / (Bq[1] - A[1]); A = [A[0] + (Bq[0] - A[0]) * t, 0.5]; }
      if (Bq[1] < 0.5) { const t = (0.5 - Bq[1]) / (A[1] - Bq[1]); Bq = [Bq[0] + (A[0] - Bq[0]) * t, 0.5]; }
      const [sir0, col0] = CESTA[sg.c] || CESTA.s, col = snih && sg.c !== 'w' ? '#e4e2dc' : col0;
      for (const [sir, cc] of sg.mesto ? [[sir0 + 4.4, snih ? '#f4f4f0' : '#d8d2c6'], [sir0, col]] : [[sir0, col]]) {
      const dx = Bq[0] - A[0], dz = Bq[1] - A[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * sir / 2, nz = dx / l * sir / 2;
      let p = pasyC.get(cc); if (!p) pasyC.set(cc, p = new Path2D());
      const q1 = proj(A[0] + nx, A[1] + nz), q2 = proj(Bq[0] + nx, Bq[1] + nz), q3 = proj(Bq[0] - nx, Bq[1] - nz), q4 = proj(A[0] - nx, A[1] - nz);
      p.moveTo(q1[0], q1[1]); p.lineTo(q2[0], q2[1]); p.lineTo(q3[0], q3[1]); p.lineTo(q4[0], q4[1]); p.closePath();
      }
    }
    { const cp = pasyC.get(snih ? '#f4f4f0' : '#d8d2c6'); if (cp) { ctx.fillStyle = snih ? '#f4f4f0' : '#d8d2c6'; ctx.fill(cp); pasyC.delete(snih ? '#f4f4f0' : '#d8d2c6'); } }
    // koleje stanice a souběžné tratě: dvě kolejnice na každé koleji
    const kol = new Path2D();
    for (const u of US) for (const sg of u.cesty) {
      if ((sg.c !== 'r' && sg.c !== 'y') || sg.vlastni) continue;
      const [x1, z1] = lok(sg.a), [x2, z2] = lok(sg.b); if (z1 < 1 && z2 < 1) continue; if (z1 > 900 && z2 > 900) continue;
      let A = [x1, z1], Bq = [x2, z2];
      if (A[1] < 1) { const t = (1 - A[1]) / (Bq[1] - A[1]); A = [A[0] + (Bq[0] - A[0]) * t, 1]; }
      if (Bq[1] < 1) { const t = (1 - Bq[1]) / (A[1] - Bq[1]); Bq = [Bq[0] + (A[0] - Bq[0]) * t, 1]; }
      const dx = Bq[0] - A[0], dz = Bq[1] - A[1], l = Math.hypot(dx, dz) || 1;
      for (const o of [-0.72, 0.72]) { const nx = -dz / l, nz = dx / l, w = 0.07;
        const q = [[A[0] + nx * (o - w), A[1] + nz * (o - w)], [Bq[0] + nx * (o - w), Bq[1] + nz * (o - w)], [Bq[0] + nx * (o + w), Bq[1] + nz * (o + w)], [A[0] + nx * (o + w), A[1] + nz * (o + w)]].map(v => proj(v[0], v[1]));
        kol.moveTo(q[0][0], q[0][1]); kol.lineTo(q[1][0], q[1][1]); kol.lineTo(q[2][0], q[2][1]); kol.lineTo(q[3][0], q[3][1]); kol.closePath(); }
    }
    for (const c of ['w', 'f', 's', 'y', 'r', 'R', 'T', 'M']) { const [, col0] = CESTA[c]; const col = snih && c !== 'w' ? '#e4e2dc' : col0; const p = pasyC.get(col); if (p) { ctx.fillStyle = col; ctx.fill(p); pasyC.delete(col); } }
    ctx.fillStyle = '#6b7385'; ctx.fill(kol);
  }
  // přejezd: pryžové panely mezi kolejnicemi (vlak) / koleje přes silnici (autobus)
  function prejezdovePanely(US, s, proj, lok, vlak) {
    for (const u of US) for (const k of u.krizeni) {
      if (!k.typ || !k.typ.startsWith('prejezd') || k.w < s - 5 || k.w > s + 900) continue;
      if (vlak) {
        const c = [J.K.vedle(k.w - 3, -2.1), J.K.vedle(k.w - 3, 2.1), J.K.vedle(k.w + 3, 2.1), J.K.vedle(k.w + 3, -2.1)].map(lok);
        if (c.some(q => q[1] < 0.5)) continue;
        ctx.fillStyle = '#7d7a76'; ctx.beginPath(); c.forEach((q, i) => { const r = proj(q[0], q[1]); i ? ctx.lineTo(r[0], r[1]) : ctx.moveTo(r[0], r[1]); }); ctx.closePath(); ctx.fill();
      } else {
        const nx = -k.d[1], ny = k.d[0];   // kolmice ke kolejím
        for (const o of [-0.72, 0.72]) {
          const a = lok([k.p[0] + nx * o - k.d[0] * 9, k.p[1] + ny * o - k.d[1] * 9]), b = lok([k.p[0] + nx * o + k.d[0] * 9, k.p[1] + ny * o + k.d[1] * 9]);
          if (a[1] < 0.5 || b[1] < 0.5) continue;
          const pa = proj(a[0], a[1]), pb = proj(b[0], b[1]); ctx.strokeStyle = '#6b7385'; ctx.lineWidth = Math.max(0.8, 5 * F_(a[1]) / 40);
          ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke();
        }
      }
    }
  }
  let F_ = () => 1, lok_ = q => q;
  // budovy, stromy, přejezdy, mosty nad tratí a vjezdy do tunelů jako objekty seřazené podle vzdálenosti
  function skutecneObjekty(obj, US, s, lok, naCeste, vlak) {
    const vlakBlizko = p => (J.okoli || []).some(q => q.v.druh === 'vlak' && Math.hypot(q.x - p[0], q.y - p[1]) < 700);
    for (const u of US) {
      for (const b of u.budovy) {
        const [x, z] = lok([b.x, b.y]); if (z < -30 || z > 800 || b.plocha < 12) continue;
        // malé a vzdálené domy stranou (za první řadou ulice je stejně nevidět) se nekreslí
        if (z > 0 && Math.sqrt(b.plocha) * F_(z) < 2.5) continue;
        if (z > 200 && Math.abs(x) > 60 + z * 0.12) continue;
        const pts = b.pts.map(lok); if (pts.every(q => q[1] < 0.8)) continue;
        obj.push({ typ: 'budova3d', x, z, siroky: true, pts, b });
      }
      for (const t of u.stromy) {
        const [x, z] = lok([t.x, t.y]); if (z < 1 || z > 800 || (z > 350 && t.h > 0.4) || naCeste(x, z, vlak ? 5 : 6)) continue;
        obj.push({ typ: t.jehl ? 'smrk' : 'strom', x, z, h: t.h });
      }
      // nástupiště podél skutečné koleje s lampami, cedulemi s názvem a číslem
      for (const n of u.nastupiste) if (n.w1 > s - 5 && n.w0 < s + 900) pridejNastupiste(obj, n, s, lok);
      // zastávka bez nástupiště v datech: obecné nástupiště vpravo (100 m)
      if (vlak && u.znamo) for (const zz of J.T.zs) if (zz.s > s - 60 && zz.s < s + 900 && J.K.useky(zz.s, zz.s)[0] === u && !US.some(q => q.nastupiste.some(n => zz.s >= n.w0 - 40 && zz.s <= n.w1 + 40))) pridejNastupiste(obj, { w0: zz.s - 50, w1: zz.s + 50, o1: 2.1, o2: 5.0, ref: '' }, s, lok);
      for (const g of u.navestidla) if (g.w > s + 2 && g.w < s + 900) { const [x, z] = lok(J.K.vedle(g.w, g.o)); if (z > 1) obj.push({ typ: 'navestidlo', x, z, w: g.w }); }
      for (const p of u.pristresky) if (p.w > s - 5 && p.w < s + 600) pridejPristresek(obj, p.w, p.o, lok);
      for (const b of u.busZast) if (b.w > s + 1 && b.w < s + 600) { const o = b.o > 0 ? Math.max(b.o, 3) : Math.min(b.o, -6.6); const [x, z] = lok(J.K.vedle(b.w, o)); if (z > 1) obj.push({ typ: 'oznacnik', x, z }); if (b.f.includes('s')) pridejPristresek(obj, b.w + 3, o + Math.sign(o) * 1.6, lok, 2.4); }
      if (!vlak) for (let w = Math.ceil(s / 30) * 30; w < s + 400; w += 30) { const c = J.K.trida(w, 9); if (c === 'L' || c === 'U') { const [x, z] = lok(J.K.vedle(w, 4.4)); if (z > 1) obj.push({ typ: 'lampa', x, z }); } }
      for (const k of u.krizeni) {
        if (!k.typ || k.w < s - 10 || k.w > s + 1000) continue;
        if (k.typ === 'lavka') { const body = []; for (let t = -14; t <= 14; t += 4) body.push(lok([k.p[0] + k.d[0] * t, k.p[1] + k.d[1] * t])); const z = lok(k.p)[1]; if (z > 2 && body.every(q => q[1] > 0.5)) obj.push({ typ: 'lavka', x: lok(k.p)[0], z, siroky: true, body }); continue; }
        if (k.typ === 'podchod') { const n = u.nastupiste.find(q => k.w >= q.w0 && k.w <= q.w1); if (n) { const [x, z] = lok(J.K.vedle(k.w, (n.o1 + n.o2) / 2)); if (z > 1) obj.push({ typ: 'podchod', x, z, w: k.w, o: (n.o1 + n.o2) / 2 }); } continue; }
        if (k.typ.startsWith('prejezd')) {
          const t = k.typ.slice(7), sv = t === 'Z' || t === 'S', zav = t === 'Z';   // neznámé zabezpečení: jen výstražný kříž (ten má každý přejezd)
          if (vlak) {
            // výstražníky vpravo před přejezdem a vlevo za ním; závory přes silnici po obou stranách trati
            for (const [dw, o] of [[-5, 3.6], [5, -3.6]]) { const [x, z] = lok(J.K.vedle(k.w + dw, o)); if (z > 0.8) obj.push({ typ: 'vystraznik', x, z, sv, blik: true }); }
            if (zav) for (const str of [-1, 1]) {
              const nx = -k.d[1], ny = k.d[0], c = [k.p[0] + k.d[0] * 0, k.p[1]];
              // závora stojí na silnici ~6 m od osy trati a přehrazuje ji napříč
              const sx = J.K.vedle(k.w, str * 6.5), A = lok([sx[0] + nx * 3.2, sx[1] + ny * 3.2]), B = lok([sx[0] - nx * 3.2, sx[1] - ny * 3.2]);
              void c; if (A[1] > 0.8 && B[1] > 0.8) obj.push({ typ: 'zavora', x: A[0], z: Math.min(A[1], B[1]), A, B, dole: true });
            }
          } else {
            const dole = zav && vlakBlizko(k.p);
            const [x, z] = lok(J.K.vedle(k.w - 8, 3.2)); if (z > 0.8) obj.push({ typ: 'vystraznik', x, z, sv, blik: dole || (sv && vlakBlizko(k.p)) });
            if (zav) { const A = lok(J.K.vedle(k.w - 7, 2.6)), B = lok(J.K.vedle(k.w - 7, -1.8)); if (A[1] > 0.8 && B[1] > 0.8) obj.push({ typ: 'zavora', x: A[0], z: A[1], A, B, dole }); }
          }
        } else if (k.typ === 'nad') {
          const body = []; for (let t = -45; t <= 45; t += 9) body.push(lok([k.p[0] + k.d[0] * t, k.p[1] + k.d[1] * t]));
          const z = lok(k.p)[1]; if (z > 2 && body.every(q => q[1] > 0.5)) obj.push({ typ: 'nadjezd', x: lok(k.p)[0], z, siroky: true, body, pilire: [lok([k.p[0] + k.d[0] * 7, k.p[1] + k.d[1] * 7]), lok([k.p[0] - k.d[0] * 7, k.p[1] - k.d[1] * 7])] });
        }
      }
    }
    for (const [t0] of J.tunely) if (t0 > s + 2 && t0 < s + 1400) { const [x, z] = lok(bodNa(J.T, t0)); if (z > 2) obj.push({ typ: 'portal', x, z }); }
  }
  function pridejNastupiste(obj, n, s, lok) {
    const om = (n.o1 + n.o2) / 2, w0 = Math.max(n.w0, s + 0.6), w1 = Math.min(n.w1, s + 900); if (w1 <= w0) return;
    const z = lok(J.K.vedle(w1, om))[1];
    obj.push({ typ: 'nastupiste3d', z, x: 0, siroky: true, n, w0, w1 });
    for (let w = Math.ceil(n.w0 / 25) * 25 + 10; w < n.w1; w += 25) if (w > s + 1 && w < s + 600) { const [x, zz] = lok(J.K.vedle(w, om)); if (zz > 1) obj.push({ typ: 'lampa', x, z: zz, y0: 0.55 }); }
    const nazev = jmeno((J.T.zs.reduce((a, q) => !a || Math.abs(q.s - (n.w0 + n.w1) / 2) < Math.abs(a.s - (n.w0 + n.w1) / 2) ? q : a, null) || {}).n || '');
    for (const w of [n.w0 + 10, n.w1 - 10]) if (w > s + 1 && w < s + 500 && n.w1 - n.w0 > 30) { const [x, zz] = lok(J.K.vedle(w, n.o2 - Math.sign(om) * 0.7)); if (zz > 1) obj.push({ typ: 'cedule', x, z: zz, text: nazev, ref: n.ref }); }
  }
  function pridejPristresek(obj, w, o, lok, delka = 6) {
    const c = [J.K.vedle(w - delka / 2, o - 1), J.K.vedle(w + delka / 2, o - 1), J.K.vedle(w + delka / 2, o + 1), J.K.vedle(w - delka / 2, o + 1)].map(lok);
    if (c.some(q => q[1] < 0.8)) return;
    obj.push({ typ: 'pristresek', z: Math.max(...c.map(q => q[1])), x: c[0][0], siroky: true, c });
  }
  // budova ze skutečného půdorysu: stěny přivrácené ke kameře, okna po patrech, střecha podle druhu
  const FASADY = ['#f0d9a8', '#f2e6c9', '#e9b48f', '#fff1d6', '#dfe4d6', '#e8d2b0', '#f3d1c4'];
  function kresliBudovu(o, proj, meritko) {
    if (Math.sqrt(o.b.plocha) * meritko(Math.max(1, o.z)) < 2.5) return;   // menší než pár pixelů
    const b = o.b, info = b.info || '', druh = info[0] || '', lv = parseInt(info.slice(1), 10), str0 = info.replace(/^[a-z]\d*/, '');
    const h0 = Math.abs((b.x * 7.31 + b.y * 3.17) % 1);
    const hala = druh === 'h' || (!druh && b.plocha > 1500), garaz = druh === 'g' || (b.plocha < 40 && !druh);
    const patra = lv || (druh === 'p' ? 5 : druh === 'k' ? 4 : druh === 'n' ? 2 : hala ? 0 : garaz ? 1 : b.plocha > 600 ? 3 : b.plocha > 250 ? 2 : 1 + (h0 > 0.6 ? 1 : 0));
    const h = hala ? 7 + h0 * 3 : garaz ? 2.6 : patra * 3 + 0.6;
    const plocha = str0 === 'f' || hala || garaz || (druh === 'p' && patra >= 5 && !str0), sv = POCASI.druh === 'snih';
    const fasada = druh === 'n' ? '#e8c98f' : druh === 'k' ? '#efe3c8' : hala ? '#d5d1c8' : garaz ? '#cfc8bc' : FASADY[Math.floor(h0 * 70) % FASADY.length];
    const krytina = sv ? '#eef2f4' : plocha ? '#9a958c' : druh === 'k' ? '#3f6b5a' : h0 < 0.18 ? '#6f6258' : '#b5582f';
    const pts = o.pts, n = pts.length; let A = 0; for (let j = 0; j < n; j++) { const a = pts[j], c = pts[(j + 1) % n]; A += a[0] * c[1] - c[0] * a[1]; }
    const ccw = A > 0, cx = pts.reduce((a, q) => a + q[0], 0) / n, cz = pts.reduce((a, q) => a + q[1], 0) / n;
    const svetlo = k => 0.78 + 0.22 * k, odstin = (hex, k) => { const v = parseInt(hex.slice(1), 16); return `rgb(${Math.min(255, Math.round(((v >> 16) & 255) * k))},${Math.min(255, Math.round(((v >> 8) & 255) * k))},${Math.min(255, Math.round((v & 255) * k))})`; };
    const Z0 = 0.8, orez = (a, c) => { if (a[1] >= Z0) return a; const t = (Z0 - a[1]) / (c[1] - a[1]); return [a[0] + (c[0] - a[0]) * t, Z0]; };
    const steny = [];
    for (let j = 0; j < n; j++) { const a = pts[j], c = pts[(j + 1) % n]; if (a[1] < Z0 && c[1] < Z0) continue; let nx = c[1] - a[1], nz = -(c[0] - a[0]); if (!ccw) { nx = -nx; nz = -nz; }
      if (nx * ((a[0] + c[0]) / 2) + nz * ((a[1] + c[1]) / 2 + 2.6) >= 0) continue; steny.push({ a: orez(a, c), c: orez(c, a), k: svetlo(-nx / (Math.hypot(nx, nz) || 1)), mz: (a[1] + c[1]) / 2 }); }
    steny.sort((p, q) => q.mz - p.mz);
    ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(107,79,58,.55)';
    for (const w of steny) {
      const p1 = proj(w.a[0], w.a[1], 0), p2 = proj(w.c[0], w.c[1], 0), p3 = proj(w.c[0], w.c[1], h), p4 = proj(w.a[0], w.a[1], h);
      ctx.fillStyle = odstin(fasada, w.k); ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p4[0], p4[1]); ctx.closePath(); ctx.fill(); if (w.mz < 250) ctx.stroke();
      const L = Math.hypot(w.c[0] - w.a[0], w.c[1] - w.a[1]), ok = Math.floor(L / 3.2), mm = meritko(Math.min(w.a[1], w.c[1]));
      if (!hala && !garaz && mm > 1.8 && ok > 0) {   // okna jen u bližších domů, všechna okna stěny jednou výplní
        const okna = new Path2D();
        for (let pp = 0; pp < patra; pp++) for (let k = 0; k < ok; k++) { const t0 = (k + 0.3) / ok, t1 = (k + 0.65) / ok, y0 = pp * 3 + 1, y1 = y0 + 1.4;
          const P = (t, y) => proj(w.a[0] + (w.c[0] - w.a[0]) * t, w.a[1] + (w.c[1] - w.a[1]) * t, y), c1 = P(t0, y0), c2 = P(t1, y0), c3 = P(t1, y1), c4 = P(t0, y1);
          okna.moveTo(c1[0], c1[1]); okna.lineTo(c2[0], c2[1]); okna.lineTo(c3[0], c3[1]); okna.lineTo(c4[0], c4[1]); okna.closePath(); }
        ctx.fillStyle = POCASI.noc ? '#ffe98a' : druh === 'n' ? '#8fb6d8' : '#cfe6f5'; ctx.fill(okna); }
    }
    // střecha: plochá, nebo valbová/sedlová (stažená ke středu)
    const daleko = meritko(cz) < 1.2;   // vzdálené domy: střecha jen jednou plochou
    const vys = plocha ? 0.4 : Math.min(5, 1.5 + Math.sqrt(b.plocha) * 0.18), ins = plocha || daleko ? 0.97 : 0.42;
    const hr = pts.map(q => [cx + (q[0] - cx) * (1 - ins), cz + (q[1] - cz) * (1 - ins)]);
    if (pts.every(q => q[1] > Z0) && hr.every(q => q[1] > Z0)) {
      if (!daleko) for (let j = 0; j < n; j++) { const a = pts[j], c = pts[(j + 1) % n], d = hr[(j + 1) % n], e = hr[j]; let nx = c[1] - a[1]; if (!ccw) nx = -nx;
        ctx.fillStyle = odstin(krytina, svetlo(-nx / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1))); ctx.beginPath();
        [proj(a[0], a[1], h), proj(c[0], c[1], h), proj(d[0], d[1], h + vys), proj(e[0], e[1], h + vys)].forEach((r, i) => i ? ctx.lineTo(r[0], r[1]) : ctx.moveTo(r[0], r[1])); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = odstin(krytina, daleko ? 0.85 : 0.92); ctx.beginPath(); hr.forEach((q, i) => { const r = proj(q[0], q[1], h + vys); i ? ctx.lineTo(r[0], r[1]) : ctx.moveTo(r[0], r[1]); }); ctx.closePath(); ctx.fill();
    }
    if (druh === 'k' && cz > 4) {   // věž kostela
      const t = pts.reduce((a, q) => q[1] < a[1] ? q : a, pts[0]), m = meritko(t[1]), b0 = proj(t[0] - 2.4, t[1], 0), b1 = proj(t[0] + 2.4, t[1], 0), t1 = proj(t[0] + 2.4, t[1], h + 16), t0 = proj(t[0] - 2.4, t[1], h + 16), sp = proj(t[0], t[1], h + 28);
      ctx.fillStyle = '#efe3c8'; ctx.strokeStyle = '#6b4f3a'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(b0[0], b0[1]); ctx.lineTo(b1[0], b1[1]); ctx.lineTo(t1[0], t1[1]); ctx.lineTo(t0[0], t0[1]); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = sv ? '#eef2f4' : '#3f6b5a'; ctx.beginPath(); ctx.moveTo(t0[0], t0[1]); ctx.lineTo(t1[0], t1[1]); ctx.lineTo(sp[0], sp[1]); ctx.closePath(); ctx.fill(); ctx.stroke();
      const hd = proj(t[0], t[1], h + 12); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hd[0], hd[1], Math.max(1, 1.1 * m), 0, 7); ctx.fill(); ctx.stroke();
    }
    if (druh === 'n' && cz > 3) {   // nádražní budova: modrá tabule s názvem stanice
      const zast = J.T.zs.reduce((a, q) => { const d = Math.hypot(bodNa(J.T, q.s)[0] - b.x, bodNa(J.T, q.s)[1] - b.y); return !a || d < a.d ? { d, n: q.n } : a; }, null);
      if (zast && zast.d < 300) { const r = proj(cx, Math.min(...pts.map(q => q[1]).filter(v => v > Z0)), h + 0.3), m = meritko(cz), fs = Math.max(9, Math.min(15, m * 1.2)); ctx.font = `800 ${fs}px Nunito, system-ui`;
        const tx = jmeno(zast.n), tw = ctx.measureText(tx).width + 12; ctx.fillStyle = '#2f5d9e'; ctx.fillRect(r[0] - tw / 2, r[1] - fs - 6, tw, fs + 6); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(tx, r[0], r[1] - fs / 2 - 3); }
    }
  }
  function kresliObjekt(o, m, sx, sy, proj) {
    const t = o.typ;
    if (t === 'budova3d') { kresliBudovu(o, proj, F_); return true; }
    if (t === 'nastupiste3d') {
      const n = o.n, om = (n.o1 + n.o2) / 2, sm = Math.sign(om), pod = [];
      const pas = (oa, ob, y, col) => { const A = [], B = []; for (let w = o.w0; w <= o.w1; w += Math.max(2, (w - J.s) / 12)) { const a = lok_(J.K.vedle(w, oa)), b = lok_(J.K.vedle(w, ob)); if (a[1] < 0.8 || b[1] < 0.8) continue; A.push(proj(a[0], a[1], y)); B.push(proj(b[0], b[1], y)); }
        if (A.length < 2) return; ctx.fillStyle = col; ctx.beginPath(); A.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); for (let i = B.length - 1; i >= 0; i--) ctx.lineTo(B[i][0], B[i][1]); ctx.closePath(); ctx.fill(); };
      void pod; const snih = POCASI.druh === 'snih';
      // svislá hrana u koleje, plocha nástupiště, bílá hrana a žlutý hmatový pás
      const A = [], B = []; for (let w = o.w0; w <= o.w1; w += Math.max(2, (w - J.s) / 12)) { const a = lok_(J.K.vedle(w, n.o1)); if (a[1] < 0.8) continue; A.push(proj(a[0], a[1], 0)); B.push(proj(a[0], a[1], 0.55)); }
      if (A.length > 1) { ctx.fillStyle = '#9b958a'; ctx.beginPath(); A.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); for (let i = B.length - 1; i >= 0; i--) ctx.lineTo(B[i][0], B[i][1]); ctx.closePath(); ctx.fill(); }
      pas(n.o1, n.o2, 0.55, snih ? '#eceeee' : '#b9b3a8'); pas(n.o1, n.o1 + sm * 0.25, 0.56, '#fffbf0'); pas(n.o1 + sm * 0.8, n.o1 + sm * 1.2, 0.56, '#f2c94c');
      return true;
    }
    if (t === 'lampa') { const y0 = o.y0 || 0, a = proj(o.x, o.z, y0), b = proj(o.x, o.z, y0 + 6); ctx.strokeStyle = '#59606f'; ctx.lineWidth = Math.max(1, 0.12 * m); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(b[0] + 0.8 * m, b[1] - 0.2 * m); ctx.stroke();
      ctx.fillStyle = POCASI.noc ? '#fff3a0' : '#fff6c8'; ctx.beginPath(); ctx.arc(b[0] + 0.9 * m, b[1], Math.max(1, 0.25 * m), 0, 7); ctx.fill();
      if (POCASI.noc) { ctx.fillStyle = 'rgba(255,240,170,.25)'; ctx.beginPath(); ctx.arc(b[0] + 0.9 * m, b[1], Math.max(3, 1.6 * m), 0, 7); ctx.fill(); } return true; }
    if (t === 'cedule') {   // modrá tabule s názvem stanice (a číslem nástupiště)
      const a = proj(o.x, o.z, 0.55), tt = proj(o.x, o.z, 3.0), w = 3.2 * m; ctx.strokeStyle = '#59606f'; ctx.lineWidth = Math.max(1, 0.12 * m);
      ctx.beginPath(); ctx.moveTo(a[0] - w * 0.35, a[1]); ctx.lineTo(a[0] - w * 0.35, tt[1]); ctx.moveTo(a[0] + w * 0.35, a[1]); ctx.lineTo(a[0] + w * 0.35, tt[1]); ctx.stroke();
      ctx.fillStyle = '#2f5d9e'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, 0.08 * m); ctx.fillRect(tt[0] - w / 2, tt[1] - 0.8 * m, w, 0.8 * m); ctx.strokeRect(tt[0] - w / 2, tt[1] - 0.8 * m, w, 0.8 * m);
      if (m > 4) { ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.max(7, 0.36 * m)}px Nunito, system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.text + (o.ref ? '  · ' + o.ref : ''), tt[0], tt[1] - 0.4 * m); }
      return true; }
    if (t === 'pristresek') { const c = o.c.map(q => proj(q[0], q[1], 0)), r = o.c.map(q => proj(q[0], q[1], 2.7));
      ctx.strokeStyle = '#4f5866'; ctx.lineWidth = Math.max(1, 0.15 * F_(o.c[0][1])); for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(c[i][0], c[i][1]); ctx.lineTo(r[i][0], r[i][1]); ctx.stroke(); }
      ctx.fillStyle = 'rgba(190,220,240,.45)'; ctx.beginPath(); [c[2], c[3], r[3], r[2]].forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.closePath(); ctx.fill();
      ctx.fillStyle = POCASI.druh === 'snih' ? '#eef2f4' : '#7e95ad'; ctx.beginPath(); r.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.closePath(); ctx.fill(); ctx.stroke();
      const l1 = proj((o.c[2][0] + o.c[3][0]) / 2 * 0.6 + (o.c[0][0] + o.c[1][0]) / 2 * 0.4, (o.c[2][1] + o.c[3][1]) / 2 * 0.6 + (o.c[0][1] + o.c[1][1]) / 2 * 0.4, 0.5); ctx.fillStyle = '#8a6f52'; ctx.fillRect(l1[0] - 1.2 * F_(o.z), l1[1] - 0.15 * F_(o.z), 2.4 * F_(o.z), Math.max(1, 0.25 * F_(o.z)));
      return true; }
    if (t === 'oznacnik') { ctx.fillStyle = '#6b7385'; ctx.fillRect(sx - 0.07 * m, sy - 3 * m, 0.14 * m, 3 * m); ctx.fillStyle = '#ffd84d'; ctx.strokeStyle = '#2f8a4a'; ctx.lineWidth = Math.max(1, 0.12 * m); ctx.beginPath(); ctx.arc(sx, sy - 3.2 * m, 0.45 * m, 0, 7); ctx.fill(); ctx.stroke(); return true; }
    if (t === 'navestidlo') {   // hlavní návěstidlo: zelená Volno, před zastávkou žlutá Výstraha
      const zast = J.T.zs.find(q => q.s > o.w - 5 && q.s < o.w + 1500), zluta = !!zast;
      ctx.strokeStyle = '#59606f'; ctx.lineWidth = Math.max(1.2, 0.2 * m); ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx, sy - 5.6 * m); ctx.stroke();
      ctx.fillStyle = '#2b2b2b'; ctx.beginPath(); ctx.roundRect(sx - 0.55 * m, sy - 8.4 * m, 1.1 * m, 2.8 * m, 0.4 * m); ctx.fill();
      for (const [k, on, col] of [[0, zluta, '#ffd84d'], [1, !zluta, '#4aff6a'], [2, false, '#ff5a4a']]) { ctx.fillStyle = on ? col : '#3a3a3a'; ctx.beginPath(); ctx.arc(sx, sy - (7.9 - k * 0.9) * m, Math.max(1, 0.3 * m), 0, 7); ctx.fill(); }
      ctx.fillStyle = '#fff'; ctx.fillRect(sx - 0.6 * m, sy - 5.2 * m, 1.2 * m, 0.9 * m); ctx.strokeStyle = '#c0392b'; ctx.lineWidth = Math.max(1, 0.16 * m); for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(sx - 0.6 * m, sy - (4.4 + k * 0.3) * m); ctx.lineTo(sx + 0.6 * m, sy - (4.7 + k * 0.3) * m); ctx.stroke(); }
      return true; }
    if (t === 'lavka') { const hor = o.body.map(q => proj(q[0], q[1], 7.2)), dol = o.body.map(q => proj(q[0], q[1], 6.4)), zab = o.body.map(q => proj(q[0], q[1], 8.3));
      ctx.fillStyle = '#8fa3b5'; ctx.strokeStyle = '#4f5866'; ctx.lineWidth = 1; ctx.beginPath(); hor.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); for (let i = dol.length - 1; i >= 0; i--) ctx.lineTo(dol[i][0], dol[i][1]); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); zab.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.stroke(); for (let i = 0; i < zab.length; i++) { ctx.beginPath(); ctx.moveTo(hor[i][0], hor[i][1]); ctx.lineTo(zab[i][0], zab[i][1]); ctx.stroke(); }
      return true; }
    if (t === 'podchod') { const c = [J.K.vedle(o.w - 4, o.o - 1.1), J.K.vedle(o.w + 4, o.o - 1.1), J.K.vedle(o.w + 4, o.o + 1.1), J.K.vedle(o.w - 4, o.o + 1.1)].map(lok_); if (c.some(q => q[1] < 0.8)) return true;
      ctx.fillStyle = '#5c564f'; ctx.beginPath(); c.forEach((q, i) => { const r = proj(q[0], q[1], 0.56); i ? ctx.lineTo(r[0], r[1]) : ctx.moveTo(r[0], r[1]); }); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3d6e9e'; ctx.lineWidth = Math.max(1, 0.12 * m); for (const [i, j] of [[0, 1], [3, 2]]) { const a = proj(c[i][0], c[i][1], 1.6), b = proj(c[j][0], c[j][1], 1.6); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
      const tb = proj(o.x, o.z, 2.5); ctx.fillStyle = '#2f5d9e'; ctx.fillRect(tb[0] - 0.9 * m, tb[1] - 0.5 * m, 1.8 * m, 0.5 * m); if (m > 3) { ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.max(7, 0.3 * m)}px Nunito, system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('⇩ k vlakům', tb[0], tb[1] - 0.25 * m); }
      return true; }
    if (t === 'budova' || t === 'hala') {
      const w = o.sir * m, hh = o.vys * m;
      ctx.lineWidth = Math.max(0.5, m * 0.1); ctx.strokeStyle = '#6b4f3a';
      ctx.fillStyle = t === 'hala' ? '#d5d1c8' : ['#f0d9a8', '#e9a07a', '#fff1d6', '#d9c7e8', '#cfe3d0'][Math.floor(o.h * 50) % 5];
      ctx.fillRect(sx - w / 2, sy - hh, w, hh); ctx.strokeRect(sx - w / 2, sy - hh, w, hh);
      if (t === 'hala') { ctx.fillStyle = '#9a958c'; ctx.fillRect(sx - w / 2 - m * 0.2, sy - hh - m * 0.5, w + m * 0.4, m * 0.5); }
      else { ctx.fillStyle = o.h < 0.15 ? '#7a6a5a' : '#c2693a'; ctx.beginPath(); ctx.moveTo(sx - w / 2 - m * 0.4, sy - hh); ctx.lineTo(sx, sy - hh - Math.min(w * 0.45, 3.2 * m)); ctx.lineTo(sx + w / 2 + m * 0.4, sy - hh); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      if (m > 0.6) { ctx.fillStyle = POCASI.noc ? '#ffe98a' : '#dff1ff'; const rady = Math.max(1, Math.floor(o.vys / 3)), sl = Math.max(1, Math.floor(o.sir / 4));
        for (let r = 0; r < rady; r++) for (let c = 0; c < sl; c++) ctx.fillRect(sx - w / 2 + (c + 0.3) * w / sl, sy - hh + (r * 3 + 1) * m, w / sl * 0.4, 1.2 * m); }
      return true;
    }
    if (t === 'smrk') {
      ctx.fillStyle = '#7a5a40'; ctx.fillRect(sx - 0.2 * m, sy - 1.2 * m, 0.4 * m, 1.2 * m);
      ctx.fillStyle = POCASI.druh === 'snih' ? '#5d8a6a' : o.h < 0.3 ? '#3f7d4a' : '#4c8f55'; ctx.strokeStyle = '#2f5e38'; ctx.lineWidth = Math.max(0.5, m * 0.08);
      const vy = 7 + o.h * 4; ctx.beginPath(); ctx.moveTo(sx, sy - vy * m); ctx.lineTo(sx + 1.9 * m, sy - m); ctx.lineTo(sx - 1.9 * m, sy - m); ctx.closePath(); ctx.fill(); ctx.stroke();
      if (POCASI.druh === 'snih') { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(sx, sy - vy * m); ctx.lineTo(sx + 0.7 * m, sy - (vy - 2) * m); ctx.lineTo(sx - 0.7 * m, sy - (vy - 2) * m); ctx.fill(); }
      return true;
    }
    if (t === 'vystraznik') {
      ctx.fillStyle = '#6b7385'; ctx.fillRect(sx - 0.08 * m, sy - 3.4 * m, 0.16 * m, 3.4 * m);
      ctx.save(); ctx.translate(sx, sy - 3.4 * m); ctx.lineCap = 'round';
      for (const rot of [0.6, -0.6]) { ctx.rotate(rot); ctx.strokeStyle = '#c0392b'; ctx.lineWidth = Math.max(1.5, 0.42 * m); ctx.beginPath(); ctx.moveTo(-0.9 * m, 0); ctx.lineTo(0.9 * m, 0); ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(0.8, 0.26 * m); ctx.stroke(); ctx.rotate(-rot); }
      ctx.restore();
      if (o.sv) {
        const b = Math.floor(Date.now() / 500) % 2, sviti = o.blik;
        ctx.fillStyle = '#2b2b2b'; ctx.fillRect(sx - 0.75 * m, sy - 2.45 * m, 1.5 * m, 0.55 * m);
        for (const [k, on] of [[-1, sviti && b === 0], [1, sviti && b === 1]]) {
          const lx = sx + k * 0.42 * m, ly = sy - 2.17 * m;
          if (on) { ctx.fillStyle = 'rgba(255,59,47,.3)'; ctx.beginPath(); ctx.arc(lx, ly, 0.7 * m, 0, 7); ctx.fill(); }
          ctx.fillStyle = on ? '#ff3b2f' : '#5a1f1a'; ctx.beginPath(); ctx.arc(lx, ly, Math.max(1, 0.22 * m), 0, 7); ctx.fill();
        }
        if (!sviti && !J.vlak) { ctx.fillStyle = '#e8e8e8'; ctx.beginPath(); ctx.arc(sx, sy - 1.75 * m, Math.max(1, 0.18 * m), 0, 7); ctx.fill(); }   // přerušované bílé světlo: volno
      }
      return true;
    }
    if (t === 'zavora') {
      const a = proj(o.A[0], o.A[1]), b = proj(o.B[0], o.B[1]), ma = F_(o.A[1]);
      ctx.fillStyle = '#6b7385'; ctx.fillRect(a[0] - 0.12 * ma, a[1] - 1.2 * ma, 0.24 * ma, 1.2 * ma);
      const top = [a[0], a[1] - 1.0 * ma], end = o.dole ? (() => { const e = proj(o.B[0], o.B[1], 1.0); return e; })() : [a[0], a[1] - 5 * ma];
      void b; const n = 8;
      for (let i = 0; i < n; i++) { ctx.strokeStyle = i % 2 ? '#fff' : '#d63a2f'; ctx.lineWidth = Math.max(1.2, 0.18 * ma); ctx.beginPath(); ctx.moveTo(top[0] + (end[0] - top[0]) * i / n, top[1] + (end[1] - top[1]) * i / n); ctx.lineTo(top[0] + (end[0] - top[0]) * (i + 1) / n, top[1] + (end[1] - top[1]) * (i + 1) / n); ctx.stroke(); }
      return true;
    }
    if (t === 'nadjezd') {
      const hor = o.body.map(q => proj(q[0], q[1], 6.6)), dol = o.body.map(q => proj(q[0], q[1], 5.4));
      for (const p of o.pilire) { const a = proj(p[0], p[1], 0), b = proj(p[0], p[1], 5.4), mm = F_(p[1]); ctx.fillStyle = '#9a958c'; ctx.fillRect(a[0] - 0.5 * mm, b[1], mm, a[1] - b[1]); }
      ctx.fillStyle = '#b8b2a8'; ctx.strokeStyle = '#6b6560'; ctx.lineWidth = 1.2; ctx.beginPath();
      hor.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); for (let i = dol.length - 1; i >= 0; i--) ctx.lineTo(dol[i][0], dol[i][1]); ctx.closePath(); ctx.fill(); ctx.stroke();
      return true;
    }
    if (t === 'portal') {
      // kopec s kamenným portálem tunelu
      const k = proj(o.x - 45, o.z, 0), k2 = proj(o.x + 45, o.z, 0), vr = proj(o.x, o.z, 22);
      ctx.fillStyle = POCASI.druh === 'snih' ? '#e3eae6' : '#7fae6a'; ctx.beginPath(); ctx.moveTo(k[0], k[1]); ctx.quadraticCurveTo(sx, vr[1] - 10 * m, k2[0], k2[1]); ctx.closePath(); ctx.fill();
      const w = 7.5 * m, h = 7 * m;
      ctx.fillStyle = '#a39a8c'; ctx.beginPath(); ctx.roundRect(sx - w * 0.75, sy - h * 1.15, w * 1.5, h * 1.15, [w * 0.75, w * 0.75, 0, 0]); ctx.fill();
      ctx.fillStyle = '#1f1b18'; ctx.beginPath(); ctx.roundRect(sx - w / 2, sy - h, w, h, [w / 2, w / 2, 0, 0]); ctx.fill();
      return true;
    }
    if (t === 'vyjezd') {
      const w = 7.5 * m, h = 7 * m;
      ctx.fillStyle = POCASI.noc ? '#2a3558' : '#e8f4fd'; ctx.beginPath(); ctx.roundRect(sx - w / 2, sy - h, w, h, [w / 2, w / 2, 0, 0]); ctx.fill();
      return true;
    }
    return false;
  }
  // zábradlí na mostech (podle OSM) a u potoků pod tratí / silnicí
  function zabradliMostu(US, s, proj, lok, vlak) {
    const useky = spojRozsahy(J.mosty.map(([a, b]) => [a - 3, b + 3]).concat(US.flatMap(u => u.krizeni.filter(k => k.typ === 'voda' || k.typ === 'pod').map(k => [k.w - 7, k.w + 7]))));
    const o = vlak ? 2.7 : 3.2, oL = vlak ? -2.7 : -6.2;
    for (const [a, b] of useky) {
      if (b < s + 1 || a > s + 900) continue;
      for (const str of [oL, o]) {
        let pred = null;
        for (let w = Math.max(a, s + 1); w <= b; w += 2) {
          const [x, z] = lok(J.K.vedle(w, str)); if (z < 0.6) { pred = null; continue; }
          const p0 = proj(x, z, 0), p1 = proj(x, z, 1.1), mm = F_(z);
          ctx.strokeStyle = '#5a6270'; ctx.lineWidth = Math.max(1, mm * 0.12); ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
          if (pred) { ctx.lineWidth = Math.max(1, mm * 0.16); ctx.beginPath(); ctx.moveTo(pred[0], pred[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke(); }
          pred = p1;
        }
      }
    }
  }
  // zvuky podle toho, kde vozidlo právě jede (most, tunel, přejezd) a co dělá (rychlost, dveře)
  function zvukKrajiny(US, s, vTunelu, vlak) {
    const most = J.mosty.some(([a, b]) => s >= a - 2 && s <= b + 2) || US.some(u => u.krizeni.some(k => (k.typ === 'voda' || k.typ === 'pod') && Math.abs(k.w - s) < 8));
    let prejezd = null;
    for (const u of US) for (const k of u.krizeni) {
      if (!k.typ || !k.typ.startsWith('prejezd')) continue;
      const d = k.w - s; if (d < -30 || d > 300 || (prejezd && Math.abs(prejezd.d) < Math.abs(d))) continue;
      const t = k.typ.slice(7), svetla = t === 'Z' || t === 'S';
      const blik = svetla && (vlak || (J.okoli || []).some(q => q.v.druh === 'vlak' && Math.hypot(q.x - k.p[0], q.y - k.p[1]) < 700));
      prejezd = { d, blik, id: k.id + ':' + Math.round(k.w) };
    }
    zvuky.aktualizuj({ v: J.rychl || 0, most, tunel: vTunelu, prejezd, krok: !akce.poloha && J.q && J.q.stoji && J.pokyn ? J.pokyn.krok : -1, stoji: !!(J.q && J.q.stoji) });
  }
  // bublina: přejezd nebo tunel před námi
  function upozorneni(US, s, hor, vlak) {
    let txt = null, best = 450;
    for (const u of US) {
      for (const k of u.krizeni) if (k.typ && k.typ.startsWith('prejezd') && k.w - s > 5 && k.w - s < best) { best = k.w - s; txt = vlak ? `Přejezd za ${Math.round(best / 10) * 10} m` : `Železniční přejezd za ${Math.round(best / 10) * 10} m – pozor!`; }
    }
    for (const [t0] of J.tunely) if (t0 - s > 5 && t0 - s < best) { best = t0 - s; txt = `Tunel za ${Math.round(best / 10) * 10} m`; }
    if (!txt) return;
    ctx.font = '800 14px Nunito, system-ui'; const tw = ctx.measureText(txt).width + 22, y = Math.max(8, hor - 40);
    ctx.fillStyle = '#ffd84d'; ctx.strokeStyle = '#6b4f3a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, y, tw, 28, 14); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4a3628'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, W / 2, y + 15);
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
      ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.max(9, Math.round(R * 0.18))}px Nunito, system-ui`; ctx.fillText(stoji ? 'BRZDA' : 'JÍZDA', vx, cy - R * 0.84)   /* nad pákou; pod ní by popisek zakryl displej */;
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
    ctx.fillText(akce.poloha ? 'Volná jízda · řídíš sám' : `${J.v.linka} · ${zp >= 1 ? `zpoždění +${zp} min` : zp === 0 ? 'jede včas' : 'podle jízdního řádu'}`, W / 2, H - 16);
  }

  return { start, stop, stav, bezi: () => !!J, dvere: otevrit => zvuky.dvere && zvuky.dvere(otevrit) };
}
