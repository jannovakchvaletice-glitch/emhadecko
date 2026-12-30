// Mapa: kamera, vykreslení (podklad, obce, zastávky, místa, vozidla, trasy hry) a ovládání dotykem.
import { C, patterns, POI, POI_PORADI, iconPath } from './styl.js';
import { stylVlaku, jePID, PID_BUS } from './vlaky.js';
import { P as POCASI, vytvorSrazky } from './pocasi.js';
const srazkyMapa = vytvorSrazky();

const S_MIN = 0.008, S_MAX = 3;

export function vytvorMapu(cv, svet, provoz) {
  // plátna jsou vyměnitelná: když prohlížeč kreslení zablokuje (ztráta kontextu – u telefonů s málo pamětí
  // pro grafiku), mapa si založí nová plátna a přejde do úspornějšího režimu (nižší rozlišení, bez okraje)
  let ctx = cv.getContext('2d', { alpha: false });
  let base = document.createElement('canvas'), bctx = base.getContext('2d', { alpha: false });
  let usporne = false, ztraty = 0;
  try { usporne = sessionStorage.getItem('emh-mapa-usporne') === '1'; } catch { /* bez úložiště */ }
  const cam = { x: 0, y: 0, s: 0.05 };
  const filtr = { vlak: true, bus: true, mhd: true, mista: true };
  let W = 0, H = 0, dpr = 1, pat = patterns(bctx), baseKey = '', ver = 0, anim = null;
  // podklad se kreslí s okrajem navíc; při posunu/zoomu prstem se jen posune hotový obrázek a celý se překreslí, až se mapa zastaví
  let OKRAJ = 0, bc = null, pohyb = 0, posledni = 0;
  // když telefon (málo paměti, mnoho otevřených karet) zahodí obsah plátna, po obnovení vše nakreslit znovu
  const obnov = () => { pat = patterns(bctx); baseKey = ''; bc = null; };
  const hlidej = c => { c.addEventListener('contextrestored', obnov); c.addEventListener('contextlost', e => e.preventDefault()); };
  hlidej(cv); hlidej(base);
  const ztraceno = c => !!(c && c.isContextLost && c.isContextLost());
  function novaPlatna() {
    ztraty++; usporne = true;
    try { sessionStorage.setItem('emh-mapa-usporne', '1'); } catch { /* bez úložiště */ }
    const nove = document.createElement('canvas');
    for (const a of cv.attributes) nove.setAttribute(a.name, a.value);
    cv.replaceWith(nove); cv = nove; ctx = cv.getContext('2d', { alpha: false }); hlidej(cv); napoj(cv);
    base = document.createElement('canvas'); bctx = base.getContext('2d', { alpha: false }); hlidej(base);
    pat = patterns(bctx); W = 0; H = 0; bc = null; baseKey = '';
    resize(); clamp();
    console.warn('mapa: prohlížeč zahodil plátno, založeno nové (úsporný režim)', ztraty);
  }
  let chybaPodkladu = 0;
  const hitList = [];
  const M = {
    cam, filtr, svet, provoz,
    vybrano: null,          // {v}|{z}|{p} – zvýraznění na mapě
    trasy: [],              // [{pts:[[x,y]…], barva, sirka, carky}] – trasy hry ve světových souřadnicích
    body: [],               // [{x, y, typ:'start'|'cil'|'ja'|'mez'|'moje', text, barva}]
    ja: null,               // poloha hráče z tlačítka domečku {x, y, presnost} – jen v telefonu
    mojeMista: [],          // vlastní místa hráče [{x,y,nazev,ikona}]
    onTap: null,            // (hit, [wx, wy]) => true když klepnutí obsloužil
    onFrame: null,          // (now) => void – volá se každý snímek (např. hra venku)
    stav: '',
    pauza: false,
    get meritko() { return cam.s; },           // true = mapa se nekreslí (např. je přes ni pohled z kabiny)
  };
  svet.onChange = () => { ver++; };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, usporne ? 1.5 : 2);
    W = cv.clientWidth; H = cv.clientHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    OKRAJ = usporne ? 0 : Math.round(Math.max(W, H) * 0.15); baseKey = '';
  }
  const view = () => ({ x0: cam.x - W / 2 / cam.s, x1: cam.x + W / 2 / cam.s, y0: cam.y - H / 2 / cam.s, y1: cam.y + H / 2 / cam.s });
  const toScreen = (x, y) => [(x - cam.x) * cam.s + W / 2, (y - cam.y) * cam.s + H / 2];
  const toWorld = (sx, sy) => [(sx - W / 2) / cam.s + cam.x, (sy - H / 2) / cam.s + cam.y];
  M.toScreen = toScreen; M.toWorld = toWorld;
  function clamp() {
    const b = svet.bounds; if (!b) return;
    cam.s = Math.max(S_MIN, Math.min(S_MAX, cam.s));
    cam.x = Math.max(b.x0, Math.min(b.x1, cam.x)); cam.y = Math.max(b.y0, Math.min(b.y1, cam.y));
  }
  M.fit = () => {
    const b = svet.jadro || svet.bounds; anim = null; cam.x = (b.x0 + b.x1) / 2; cam.y = (b.y0 + b.y1) / 2;
    cam.s = Math.min(W / (b.x1 - b.x0), H / (b.y1 - b.y0)) * 0.95; clamp();
  };
  // plynulý přesun na bod / výřez; dole může být panel, proto lze posunout střed nahoru
  M.prelet = (x, y, s, dolu = 0) => {
    const tgt = { x, y: y + (dolu / 2) / (s || cam.s), s: s || cam.s };
    anim = { from: { ...cam }, to: tgt, t0: performance.now(), d: 600 };
  };
  M.ukazBody = (pts, dolu = 0) => {
    if (!pts.length) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = 80, avH = Math.max(160, H - dolu - 120);
    const s = Math.min(1.2, (W - pad * 2) / Math.max(200, x1 - x0), (avH - pad) / Math.max(200, y1 - y0));
    M.prelet((x0 + x1) / 2, (y0 + y1) / 2, s, dolu);
  };
  function zoomAt(f, sx, sy) {
    anim = null;
    const [wx, wy] = toWorld(sx, sy);
    cam.s = Math.max(S_MIN, Math.min(S_MAX, cam.s * f));
    cam.x = wx - (sx - W / 2) / cam.s; cam.y = wy - (sy - H / 2) / cam.s; clamp();
  }
  M.zoom = f => zoomAt(f, W / 2, H / 2);

  /* ---------- vykreslení ---------- */
  function podklad() {
    const bw = Math.round((W + 2 * OKRAJ) * dpr), bh = Math.round((H + 2 * OKRAJ) * dpr);
    if (base.width !== bw || base.height !== bh) { base.width = bw; base.height = bh; }
    bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.fillStyle = C.papir; bctx.fillRect(0, 0, base.width, base.height);
    bctx.setTransform(dpr * cam.s, 0, 0, dpr * cam.s, dpr * (OKRAJ + W / 2 - cam.x * cam.s), dpr * (OKRAJ + H / 2 - cam.y * cam.s));
    const v = view(), m = OKRAJ / cam.s;
    svet.draw(bctx, cam.s, { x0: v.x0 - m, x1: v.x1 + m, y0: v.y0 - m, y1: v.y1 + m }, pat);
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0); bctx.fillStyle = pat.papir; bctx.fillRect(0, 0, W + 2 * OKRAJ, H + 2 * OKRAJ);
    bc = { x: cam.x, y: cam.y, s: cam.s };
  }
  // hotový podklad posunutý/zvětšený podle aktuální kamery
  function podkladPosunuty() {
    const k = cam.s / bc.s;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = C.papir; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.setTransform(k, 0, 0, k, dpr * ((bc.x - cam.x) * cam.s + W / 2 - (OKRAJ + W / 2) * k), dpr * ((bc.y - cam.y) * cam.s + H / 2 - (OKRAJ + H / 2) * k));
    ctx.drawImage(base, 0, 0);
  }
  function frame(t) {
    requestAnimationFrame(frame);
    if (M.pauza) return;
    if ((ztraceno(ctx) || ztraceno(bctx)) && ztraty < 5) { novaPlatna(); return; }
    // velikost plátna hlídat i mimo událost resize (telefon může stránku rozvrhnout až později, např. při otevření na pozadí)
    if (cv.clientWidth !== W || cv.clientHeight !== H) {
      const prazdne = !W || !H; resize();
      if (prazdne && W && H && svet.proj) M.fit(); else clamp();
    }
    if (!W || !H) return;
    const hybe = anim || ptr.size > 0 || performance.now() - pohyb < 180;
    // v klidu stačí ~20 snímků za sekundu (vozidla jezdí pomalu), při posouvání plná rychlost
    if (!hybe && t - posledni < 48) return;
    posledni = t;
    const now = Date.now();
    if (anim) {
      const k = Math.min(1, (performance.now() - anim.t0) / anim.d), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      const ls = Math.log(anim.from.s) + (Math.log(anim.to.s) - Math.log(anim.from.s)) * e;
      cam.s = Math.exp(ls); cam.x = anim.from.x + (anim.to.x - anim.from.x) * e; cam.y = anim.from.y + (anim.to.y - anim.from.y) * e; clamp();
      if (k >= 1) anim = null;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (svet.proj) {
      const key = [cam.x, cam.y, cam.s, cv.width, cv.height, ver].join();
      if (key === baseKey) { ctx.drawImage(base, -OKRAJ * dpr, -OKRAJ * dpr); }
      else {
        const k = bc ? cam.s / bc.s : 0, dx = bc ? Math.abs(bc.x - cam.x) * cam.s : 1e9, dy = bc ? Math.abs(bc.y - cam.y) * cam.s : 1e9;
        if (hybe && bc && k > 0.7 && k < 1.45 && dx < OKRAJ * 0.9 && dy < OKRAJ * 0.9) podkladPosunuty();
        else {
          try { podklad(); baseKey = key; }
          catch (e) { if (chybaPodkladu++ < 3) console.warn('mapa: podklad', e); obnov(); }
          ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(base, -OKRAJ * dpr, -OKRAJ * dpr);
        }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hitList.length = 0;
      // počasí a noc podle skutečnosti: zasněžená krajina, v noci tmavší mapa (popisky a vozidla zůstávají čitelné)
      if (POCASI.druh === 'snih') { ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.fillRect(0, 0, W, H); }
      if (POCASI.noc) { ctx.fillStyle = 'rgba(16,24,64,.36)'; ctx.fillRect(0, 0, W, H); }
      drawTrasy(); drawObce(); drawZastavky(); if (filtr.mista) drawPoi(); drawMoje(); drawVozidla(now); drawBody();
      srazkyMapa(ctx, W, H, t || performance.now(), POCASI.vitr);
      if (M.onFrame) M.onFrame(now);
    } else { ctx.fillStyle = C.papir; ctx.fillRect(0, 0, cv.width, cv.height); }
  }

  function label(text, x, y, { size = 14, font = 'Nunito', weight = 800, bg = '#fffbf0', fg = C.ink, border = C.hneda, pad = 5 } = {}) {
    ctx.font = `${weight} ${size}px ${font}, system-ui, sans-serif`;
    const w = ctx.measureText(text).width + pad * 2, h = size + pad * 1.4;
    ctx.fillStyle = bg; ctx.strokeStyle = border; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 1);
    return w;
  }
  const inView = (sx, sy, m = 40) => sx > -m && sy > -m && sx < W + m && sy < H + m;
  const jmeno = n => String(n || '').replace(/,,/g, ', ').replace(/,(?=\S)/g, ', ');

  function drawTrasy() {
    for (const t of M.trasy) {
      if (!t.pts || t.pts.length < 2) continue;
      ctx.beginPath(); t.pts.forEach(([x, y], i) => { const [sx, sy] = toScreen(x, y); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,251,240,.95)'; ctx.lineWidth = (t.sirka || 6) + 5; ctx.setLineDash([]); ctx.stroke();
      ctx.globalAlpha = t.slaba ? 0.45 : 1;
      ctx.strokeStyle = t.barva || C.acc; ctx.lineWidth = t.sirka || 6; ctx.setLineDash(t.carky ? [2, 10] : []); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      if (t.sipky) sipky(t.pts);
    }
  }
  // šipky ve směru jízdy po trase, zhruba každých 90 px obrazovky
  function sipky(pts) {
    let zbyva = 45;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = C.hneda; ctx.lineWidth = 1.2;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = toScreen(...pts[i - 1]), [bx, by] = toScreen(...pts[i]);
      const d = Math.hypot(bx - ax, by - ay); if (!d) continue;
      let pos = zbyva;
      while (pos <= d) {
        const x = ax + (bx - ax) * pos / d, y = ay + (by - ay) * pos / d;
        if (inView(x, y, 10)) { ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(by - ay, bx - ax)); ctx.beginPath(); ctx.moveTo(5, 0); ctx.lineTo(-4, -4.5); ctx.lineTo(-2, 0); ctx.lineTo(-4, 4.5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
        pos += 90;
      }
      zbyva = pos - d;
    }
  }
  function drawObce() {
    const s = cam.s;
    for (const o of svet.obce) {
      const min = o.k === 'town' ? 0 : o.k === 'village' ? 0.02 : 0.12;
      if (s < min) continue;
      const [sx, sy] = toScreen(o.x, o.y); if (!inView(sx, sy)) continue;
      ctx.font = `400 ${o.k === 'town' ? 26 : o.k === 'village' ? 19 : 16}px "Patrick Hand", system-ui`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(251,243,223,.9)'; ctx.fillStyle = C.hneda;
      ctx.strokeText(o.n, sx, sy); ctx.fillText(o.n, sx, sy);
    }
  }
  function drawZastavky() {
    const s = cam.s;
    for (const z of svet.stops) {
      const vlak = z.d.includes('vlak');
      if (!vlak && s < 0.07 && !z.hra) continue;
      const [sx, sy] = toScreen(z.x, z.y); if (!inView(sx, sy)) continue;
      const sel = (M.vybrano && M.vybrano.z === z) || z.hra;
      if (vlak) {
        ctx.fillStyle = C.vlak; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(sx, sy, sel ? 9 : 7, 0, 7); ctx.fill(); ctx.stroke();
        if (s > 0.03 || sel) label(jmeno(z.n), sx, sy - 20, { size: 13, bg: sel ? '#ffe9a8' : '#fffbf0' });
      } else {
        const r = sel ? 10 : s < 0.2 ? 4 : 7;
        ctx.fillStyle = sel ? '#ffe9a8' : '#fffbf0'; ctx.strokeStyle = C.modra; ctx.lineWidth = sel ? 3.5 : s < 0.2 ? 2 : 2.5;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill(); ctx.stroke();
        if (r >= 7) { ctx.fillStyle = C.modra; ctx.font = `800 ${sel ? 11 : 9}px Nunito, system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('Z', sx, sy + 0.5); }
        if (s > 0.6 || sel) label(jmeno(z.n), sx, sy - 19, { size: 12, bg: sel ? '#ffe9a8' : '#fffbf0' });
      }
      hitList.push({ typ: 'z', z, sx, sy, r: 18 });
    }
  }
  function ikona(t, sx, sy, r = 11) {
    const def = POI[t]; if (!def) return;
    ctx.fillStyle = def[1]; ctx.strokeStyle = '#fffbf0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill(); ctx.stroke();
    const k = (r * 1.27) / 24;
    ctx.save(); ctx.translate(sx - 12 * k, sy - 12 * k); ctx.scale(k, k); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.6; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke(iconPath(t)); ctx.restore();
  }
  M.ikona = ikona;
  function textVedle(t, sx, sy) {
    ctx.font = '800 12px Nunito, system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,251,240,.95)'; ctx.fillStyle = C.ink;
    ctx.strokeText(t, sx + 15, sy); ctx.fillText(t, sx + 15, sy);
  }
  // místa: od středního přiblížení, menší ikony; aby se nepřekrývala, ukáže se v okolí jen to nejdůležitější
  let poiSerazena = null;
  function drawPoi() {
    const s = cam.s; if (s < 0.12) return;
    if (!poiSerazena || poiSerazena.zdroj !== svet.poi) {
      const rank = t => { const i = POI_PORADI.indexOf(t); return i < 0 ? 99 : i; };
      poiSerazena = Object.assign([...svet.poi].sort((a, b) => rank(a.t) - rank(b.t)), { zdroj: svet.poi });
    }
    const r = s < 0.3 ? 8 : 11, rozestup = s < 0.3 ? 22 : 26, obsazeno = new Set();
    for (const p of poiSerazena) {
      const [sx, sy] = toScreen(p.x, p.y); if (!inView(sx, sy)) continue;
      const gx = Math.floor(sx / rozestup), gy = Math.floor(sy / rozestup);
      if (obsazeno.has(gx + ',' + gy)) continue;
      obsazeno.add(gx + ',' + gy);
      ikona(p.t, sx, sy, r);
      if (s > 0.8) textVedle(p.n, sx, sy);
      hitList.push({ typ: 'p', p, sx, sy, r: r + 3 });
    }
  }
  function drawMoje() {
    for (const m of M.mojeMista) {
      const [sx, sy] = toScreen(m.x, m.y); if (!inView(sx, sy)) continue;
      ctx.fillStyle = '#ffe14d'; ctx.strokeStyle = C.hneda; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, 13, 0, 7); ctx.fill(); ctx.stroke();
      ctx.font = '16px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = C.ink; ctx.fillText(m.ikona || '★', sx, sy + 1);
      if (cam.s > 0.15) textVedle(m.nazev, sx + 2, sy);
      hitList.push({ typ: 'm', m, sx, sy, r: 16 });
    }
  }
  function drawBody() {
    for (const b of M.ja ? [...M.body, { ...M.ja, typ: 'ja' }] : M.body) {
      const [sx, sy] = toScreen(b.x, b.y); if (!inView(sx, sy, 200)) continue;
      if (b.typ === 'ja') {
        ctx.fillStyle = 'rgba(62,124,177,.2)'; ctx.beginPath(); ctx.arc(sx, sy, Math.max(14, (b.presnost || 0) * cam.s), 0, 7); ctx.fill();
        ctx.fillStyle = C.modra; ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(sx, sy, 9, 0, 7); ctx.fill(); ctx.stroke();
        continue;
      }
      const col = b.barva || (b.typ === 'start' ? '#2f8a4a' : b.typ === 'cil' ? C.acc : C.modra);
      ctx.fillStyle = col; ctx.strokeStyle = '#fffbf0'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(sx, sy - 22, 12, Math.PI * 0.75, Math.PI * 2.25); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '800 12px Nunito'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.znak || (b.typ === 'start' ? 'A' : b.typ === 'cil' ? 'B' : '•'), sx, sy - 22);
      if (b.text) label(b.text, sx, sy - 46, { size: 13, bg: '#fffbf0' });
    }
  }
  function svetla(predek) {
    // kužel světel před čelem vozidla (v noci)
    const g = ctx.createRadialGradient(predek, 0, 1, predek + 4, 0, 30);
    g.addColorStop(0, 'rgba(255,236,150,.85)'); g.addColorStop(1, 'rgba(255,236,150,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(predek, -4); ctx.lineTo(predek + 32, -13); ctx.lineTo(predek + 32, 13); ctx.lineTo(predek, 4); ctx.fill();
  }
  function vozidloTvar(k, x, y, a, sel, st) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    if (POCASI.noc) {
      const L = k === 'vlak' && st ? (st.celo === 'lok' ? 14 : 0) + st.vozu * (st.delka + 2) - 2 : k === 'vlak' ? 52 : 24;
      svetla(L / 2);
    }
    ctx.strokeStyle = sel ? '#ffe14d' : C.hneda; ctx.lineWidth = sel ? 3.5 : 2;
    if (k === 'vlak' && st) {
      // souprava podle druhu vlaku: počet vozů, barva dopravce, pruh, tvar čela (čelo míří ve směru jízdy)
      const lokW = st.celo === 'lok' ? 14 : 0, gap = 2, L = lokW + st.vozu * (st.delka + gap) - gap;
      let x0 = -L / 2;
      for (let i = 0; i < st.vozu; i++) {
        const prvni = i === 0, posl = i === st.vozu - 1 && !lokW, r = st.celo === 'spic' ? 8 : 6;
        const rad = st.vozu === 1 ? [r, r, r, r] : posl ? [3, r, r, 3] : prvni && st.celo !== 'lok' ? [r, 3, 3, r] : 3;
        ctx.fillStyle = st.barva; ctx.beginPath(); ctx.roundRect(x0, -6, st.delka, 12, rad); ctx.fill(); ctx.stroke();
        if (st.pruh) { ctx.fillStyle = st.pruh; ctx.fillRect(x0 + 2, 1.5, st.delka - 4, 2.5); }
        x0 += st.delka + gap;
      }
      if (lokW) { ctx.fillStyle = st.lok; ctx.beginPath(); ctx.roundRect(x0, -6, lokW, 12, [3, 6, 6, 3]); ctx.fill(); ctx.stroke(); }
      if (st.k === 'motorak') { ctx.fillStyle = 'rgba(160,160,160,.55)'; ctx.beginPath(); ctx.arc(-L / 2 - 5, -5, 3.5, 0, 7); ctx.arc(-L / 2 - 10, -8, 2.5, 0, 7); ctx.fill(); }
    } else if (k === 'vlak') {
      for (let i = 0; i < 3; i++) { ctx.fillStyle = i === 2 ? C.acc : C.vlak; ctx.beginPath(); ctx.roundRect(-27 + i * 18, -6, 16, 12, i === 2 ? [3, 6, 6, 3] : 3); ctx.fill(); ctx.stroke(); }
    } else {
      ctx.fillStyle = st ? st.barva : k === 'mhd' ? C.mhd : C.bus; ctx.beginPath(); ctx.roundRect(-12, -6.5, 24, 13, [3, 6, 6, 3]); ctx.fill(); ctx.stroke();
      if (st && st.pruh) { ctx.fillStyle = st.pruh; ctx.fillRect(-10, 1.5, 14, 2.5); }
      ctx.fillStyle = POCASI.noc ? '#ffe98a' : 'rgba(255,255,255,.75)'; ctx.fillRect(5, -4, 4, 8);
    }
    ctx.restore();
  }
  M.polohy = [];
  function drawVozidla(now) {
    const list = M.moje ? provoz.polohy(now).concat(M.moje(now)) : provoz.polohy(now); M.polohy = list;   // M.moje: vozidlo hráče ve volné jízdě
    let n = 0, nGps = 0;
    for (const q of list) {
      const sel = (M.vybrano && M.vybrano.v && M.vybrano.v.id === q.v.id) || (M.sledovany && M.sledovany(q.v));
      if (!filtr[q.v.druh] && !sel) continue;
      // vozidlo mimo území s mapovým podkladem se ukáže, až na mapu vjede (sledovaný spoj hry venku vždy)
      if (!sel && !svet.naMape(q.x, q.y)) continue;
      const [sx, sy] = toScreen(q.x, q.y); if (!inView(sx, sy)) continue; n++;
      const st = provoz.ukazka ? null : q.v.druh === 'vlak' ? stylVlaku(q.v, q.x, q.y) : q.v.druh === 'bus' && jePID(q.v) ? PID_BUS : null;
      ctx.save(); if (q.alfa != null) ctx.globalAlpha = q.alfa;   // zmizení a objevení při velké opravě polohy
      vozidloTvar(q.v.druh, sx, sy, q.a, sel, st);
      if (q.gps) { nGps++; ctx.save(); ctx.strokeStyle = '#1f9d55'; ctx.lineWidth = 2.5; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.arc(sx, sy, 17 + 2 * Math.sin(now / 300), 0, 7); ctx.stroke(); ctx.restore(); }
      if (cam.s > 0.025 || sel) {
        const zp = q.gps && q.gpsZp != null ? q.gpsZp : q.usek ? q.usek.zp : 0;
        label(q.gps ? q.v.linka + ' · GPS' : q.v.linka, sx, sy - 18, { size: 11, pad: 4, bg: st ? st.barva : q.v.druh === 'vlak' ? C.vlak : q.v.druh === 'mhd' ? C.mhd : C.bus, fg: st ? st.text : q.v.druh === 'bus' ? C.ink : '#fff', border: zp >= 3 ? '#c0392b' : C.hneda });
      }
      ctx.restore();
      hitList.push({ typ: 'v', v: q.v, q, sx, sy, r: 22 });
    }
    M.gpsVZaberu = nGps;
    M.stav = provoz.ukazka ? 'UKÁZKA – živá data se nenačetla' : `${provoz.stav} · ${n} vozidel v záběru` + (nGps ? ` · 📡 ${nGps} podle GPS` : '');
  }

  /* ---------- ovládání ---------- */
  const ptr = new Map(); let pinch = null, moved = 0, last = null;
  function napoj(el) {
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; last = [e.clientX, e.clientY]; anim = null; if (ptr.size === 2) pinch = pinchState(); });
    el.addEventListener('pointermove', e => {
    if (!ptr.has(e.pointerId)) return;
    const prev = ptr.get(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]);
    pohyb = performance.now();
    if (ptr.size === 1) { const dx = e.clientX - prev[0], dy = e.clientY - prev[1]; moved += Math.abs(dx) + Math.abs(dy); cam.x -= dx / cam.s; cam.y -= dy / cam.s; clamp(); }
    else if (ptr.size === 2 && pinch) { const n = pinchState(); zoomAt(n.d / pinch.d, n.cx, n.cy); cam.x -= (n.cx - pinch.cx) / cam.s; cam.y -= (n.cy - pinch.cy) / cam.s; clamp(); pinch = n; moved += 10; }
  });
    const up = e => {
    if (!ptr.has(e.pointerId)) return; ptr.delete(e.pointerId); if (ptr.size < 2) pinch = null;
    if (ptr.size === 0 && moved < 8 && last) tap(last[0], last[1]);
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => { e.preventDefault(); pohyb = performance.now(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
    el.addEventListener('dblclick', e => zoomAt(2, e.clientX, e.clientY));
  }
  napoj(cv);
  function pinchState() { const [a, b] = [...ptr.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; }
  function tap(x, y) {
    let best = null, bd = 1e9;
    // vozidla mají přednost před zastávkou a místem, u kterých zrovna stojí
    for (const h of hitList) { const d = Math.hypot(h.sx - x, h.sy - y) - (h.typ === 'v' ? 12 : 0); if (d < h.r && d < bd) { bd = d; best = h; } }
    if (M.onTap) M.onTap(best, toWorld(x, y));
  }

  addEventListener('resize', () => { resize(); clamp(); });
  addEventListener('pageshow', () => { resize(); clamp(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { resize(); clamp(); } });
  resize();
  M.start = () => { M.fit(); requestAnimationFrame(frame); };
  return M;
}
