// emhadecko – mapa okresu se živým provozem a jízdním řádem zastávek (etapa 1).
import { Svet } from './svet.js';
import { Provoz } from './provoz.js';
import { C, patterns, POI, iconPath } from './styl.js';

const $ = id => document.getElementById(id);
const cv = $('mapa'), ctx = cv.getContext('2d');
const svet = new Svet(), provoz = new Provoz(svet);
const cam = { x: 0, y: 0, s: 0.05 };           // střed (m) a měřítko (CSS px na metr)
const S_MIN = 0.008, S_MAX = 3;
const filtr = { vlak: true, bus: true, mhd: true, mista: true };
let W = 0, H = 0, dpr = 1, pat, vybrano = null;
// podklad mapy se kreslí do vlastního plátna jen při změně pohledu; každý snímek pak jen přidá vozidla a štítky
const base = document.createElement('canvas'), bctx = base.getContext('2d');
let baseKey = '', ver = 0;

/* ---------- velikost a kamera ---------- */
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  W = cv.clientWidth; H = cv.clientHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
}
const view = () => ({ x0: cam.x - W / 2 / cam.s, x1: cam.x + W / 2 / cam.s, y0: cam.y - H / 2 / cam.s, y1: cam.y + H / 2 / cam.s });
const toScreen = (x, y) => [(x - cam.x) * cam.s + W / 2, (y - cam.y) * cam.s + H / 2];
const toWorld = (sx, sy) => [(sx - W / 2) / cam.s + cam.x, (sy - H / 2) / cam.s + cam.y];
function clamp() {
  const b = svet.bounds; if (!b) return;
  cam.s = Math.max(S_MIN, Math.min(S_MAX, cam.s));
  cam.x = Math.max(b.x0, Math.min(b.x1, cam.x)); cam.y = Math.max(b.y0, Math.min(b.y1, cam.y));
}
function fit() {
  const b = svet.bounds; cam.x = (b.x0 + b.x1) / 2; cam.y = (b.y0 + b.y1) / 2;
  cam.s = Math.min(W / (b.x1 - b.x0), H / (b.y1 - b.y0)) * 0.95; clamp();
}
function zoomAt(f, sx, sy) {
  const [wx, wy] = toWorld(sx, sy);
  cam.s = Math.max(S_MIN, Math.min(S_MAX, cam.s * f));
  cam.x = wx - (sx - W / 2) / cam.s; cam.y = wy - (sy - H / 2) / cam.s; clamp();
}

/* ---------- vykreslení ---------- */
function frame() {
  const now = Date.now();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (svet.proj) {
    const key = [cam.x, cam.y, cam.s, cv.width, cv.height, ver].join();
    if (key !== baseKey) { podklad(); baseKey = key; }
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawObce(); drawZastavky(); if (filtr.mista) drawPoi(); drawVozidla(now);
  } else { ctx.fillStyle = C.papir; ctx.fillRect(0, 0, cv.width, cv.height); }
  requestAnimationFrame(frame);
}

function podklad() {
  if (base.width !== cv.width || base.height !== cv.height) { base.width = cv.width; base.height = cv.height; }
  bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.fillStyle = C.papir; bctx.fillRect(0, 0, base.width, base.height);
  bctx.setTransform(dpr * cam.s, 0, 0, dpr * cam.s, dpr * (W / 2 - cam.x * cam.s), dpr * (H / 2 - cam.y * cam.s));
  svet.draw(bctx, cam.s, view(), pat);
  bctx.setTransform(dpr, 0, 0, dpr, 0, 0); bctx.fillStyle = pat.papir; bctx.fillRect(0, 0, W, H);
}

function label(text, x, y, { size = 14, font = 'Nunito', weight = 800, bg = '#fffbf0', fg = C.ink, border = C.hneda, pad = 5 } = {}) {
  ctx.font = `${weight} ${size}px ${font}, system-ui, sans-serif`;
  const w = ctx.measureText(text).width + pad * 2, h = size + pad * 1.4;
  ctx.fillStyle = bg; ctx.strokeStyle = border; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 1);
  return w;
}
function inView(sx, sy, m = 40) { return sx > -m && sy > -m && sx < W + m && sy < H + m; }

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

const hitList = [];
function drawZastavky() {
  hitList.length = 0;
  const s = cam.s;
  for (const z of svet.stops) {
    const vlak = z.d.includes('vlak');
    if (!vlak && s < 0.22) continue;
    const [sx, sy] = toScreen(z.x, z.y); if (!inView(sx, sy)) continue;
    const sel = vybrano && vybrano.z === z;
    if (vlak) {
      ctx.fillStyle = C.vlak; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(sx, sy, sel ? 9 : 7, 0, 7); ctx.fill(); ctx.stroke();
      if (s > 0.03) label(z.n.replace(/,,/g, ', '), sx, sy - 20, { size: 13, bg: sel ? '#ffe9a8' : '#fffbf0' });
    } else {
      ctx.fillStyle = '#fffbf0'; ctx.strokeStyle = C.modra; ctx.lineWidth = sel ? 3.5 : 2.5;
      ctx.beginPath(); ctx.arc(sx, sy, sel ? 9 : 7, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.modra; ctx.font = '800 9px Nunito, system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('Z', sx, sy + 0.5);
      if (s > 0.9 || sel) label(jmeno(z.n), sx, sy - 18, { size: 12 });
    }
    hitList.push({ typ: 'z', z, sx, sy, r: 16 });
  }
}
const jmeno = n => n.replace(/,,/g, ', ');

function drawPoi() {
  const s = cam.s; if (s < 0.3) return;
  for (const p of svet.poi) {
    const [sx, sy] = toScreen(p.x, p.y); if (!inView(sx, sy)) continue;
    const def = POI[p.t]; if (!def) continue;
    ctx.fillStyle = def[1]; ctx.strokeStyle = '#fffbf0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx, sy, 11, 0, 7); ctx.fill(); ctx.stroke();
    ctx.save(); ctx.translate(sx - 7, sy - 7); ctx.scale(14 / 24, 14 / 24); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.6; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke(iconPath(p.t)); ctx.restore();
    if (s > 0.8) { ctx.font = '800 12px Nunito, system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,251,240,.95)'; ctx.fillStyle = C.ink; ctx.strokeText(p.n, sx + 15, sy); ctx.fillText(p.n, sx + 15, sy); }
    hitList.push({ typ: 'p', p, sx, sy, r: 14 });
  }
}

function vozidloTvar(k, x, y, a, sel) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.strokeStyle = sel ? '#ffe14d' : C.hneda; ctx.lineWidth = sel ? 3.5 : 2;
  if (k === 'vlak') {
    for (let i = 0; i < 3; i++) { ctx.fillStyle = i === 2 ? C.acc : C.vlak; ctx.beginPath(); ctx.roundRect(-27 + i * 18, -6, 16, 12, i === 2 ? [3, 6, 6, 3] : 3); ctx.fill(); ctx.stroke(); }
  } else {
    ctx.fillStyle = k === 'mhd' ? C.mhd : C.bus; ctx.beginPath(); ctx.roundRect(-12, -6.5, 24, 13, [3, 6, 6, 3]); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(5, -4, 4, 8);
  }
  ctx.restore();
}
function drawVozidla(now) {
  const list = provoz.polohy(now);
  const kresli = [];
  for (const q of list) {
    if (!filtr[q.v.druh]) continue;
    const [sx, sy] = toScreen(q.x, q.y); if (!inView(sx, sy)) continue;
    kresli.push({ ...q, sx, sy });
  }
  for (const q of kresli) {
    const sel = vybrano && vybrano.v && vybrano.v.id === q.v.id;
    vozidloTvar(q.v.druh, q.sx, q.sy, q.a, sel);
    if (cam.s > 0.025 || sel) {
      const zp = q.usek ? q.usek.zp : 0;
      label(q.v.linka, q.sx, q.sy - 18, { size: 11, pad: 4, bg: q.v.druh === 'vlak' ? C.vlak : q.v.druh === 'mhd' ? C.mhd : C.bus, fg: q.v.druh === 'bus' ? C.ink : '#fff', border: zp >= 3 ? '#c0392b' : C.hneda });
    }
    hitList.push({ typ: 'v', v: q.v, sx: q.sx, sy: q.sy, r: 22 });
  }
  $('pocet').textContent = provoz.ukazka ? 'UKÁZKA – živá data se nenačetla' : `${provoz.stav} · ${kresli.length} vozidel v záběru`;
  if (vybrano && vybrano.v) infoVozidlo(vybrano.v, list.find(q => q.v.id === vybrano.v.id));
}

/* ---------- ovládání: posun, zoom, klepnutí ---------- */
const ptr = new Map(); let pinch = null, moved = 0, last = null;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; last = [e.clientX, e.clientY]; if (ptr.size === 2) pinch = pinchState(); });
cv.addEventListener('pointermove', e => {
  if (!ptr.has(e.pointerId)) return;
  const prev = ptr.get(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptr.size === 1) { const dx = e.clientX - prev[0], dy = e.clientY - prev[1]; moved += Math.abs(dx) + Math.abs(dy); cam.x -= dx / cam.s; cam.y -= dy / cam.s; clamp(); }
  else if (ptr.size === 2 && pinch) { const n = pinchState(); zoomAt(n.d / pinch.d, n.cx, n.cy); cam.x -= (n.cx - pinch.cx) / cam.s; cam.y -= (n.cy - pinch.cy) / cam.s; clamp(); pinch = n; moved += 10; }
});
const up = e => {
  if (!ptr.has(e.pointerId)) return; ptr.delete(e.pointerId); if (ptr.size < 2) pinch = null;
  if (ptr.size === 0 && moved < 8 && last) tap(last[0], last[1]);
};
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
function pinchState() { const [a, b] = [...ptr.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; }
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
cv.addEventListener('dblclick', e => zoomAt(2, e.clientX, e.clientY));
$('plus').onclick = () => zoomAt(1.6, W / 2, H / 2);
$('minus').onclick = () => zoomAt(1 / 1.6, W / 2, H / 2);
$('cely').onclick = () => fit();
for (const k of Object.keys(filtr)) { const b = $('f-' + k); b.onclick = () => { filtr[k] = !filtr[k]; b.setAttribute('aria-pressed', filtr[k]); }; }

function tap(x, y) {
  let best = null, bd = 1e9;
  for (const h of hitList) { const d = Math.hypot(h.sx - x, h.sy - y); if (d < h.r && d < bd) { bd = d; best = h; } }
  if (!best) { zavri(); return; }
  if (best.typ === 'v') { vybrano = { v: best.v }; }
  else if (best.typ === 'z') { vybrano = { z: best.z }; tabule(best.z); }
  else { vybrano = { p: best.p }; infoMisto(best.p); }
}

/* ---------- informační panel ---------- */
const panel = $('panel'), obsah = $('obsah');
function otevri(html) { obsah.innerHTML = html; panel.hidden = false; }
function zavri() { vybrano = null; panel.hidden = true; }
$('zavrit').onclick = zavri;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const hhmm = ms => new Date(ms).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
const DRUH = { vlak: 'Vlak', bus: 'Autobus', mhd: 'MHD' };
const zpTxt = z => z == null ? '<span class="sede">bez údaje o zpoždění</span>' : z >= 1 ? `<span class="pozde">+${z} min</span>` : '<span class="vcas">včas</span>';
const odznak = (l, d) => `<span class="linka ${d}">${esc(l)}</span>`;

let infoKey = '';
function infoVozidlo(v, q) {
  if (!q) { otevri(`<h2>${odznak(v.linka, v.druh)} ${esc(DRUH[v.druh])}</h2><p class="pozn">Spoj už dojel nebo zatím nevyjel.</p>`); infoKey = ''; return; }
  const u = q.usek, d = q.dalsi;
  const key = v.id + q.stoji + (u && u.prij) + (d && d.odj) + provoz.stav; if (key === infoKey && !panel.hidden) return; infoKey = key;
  const nazev = v.nazev && v.nazev !== v.linka && !/^MHD/i.test(v.nazev) ? v.nazev : '';
  otevri(`<h2>${odznak(v.linka, v.druh)} ${esc(DRUH[v.druh])} ${esc(nazev)}</h2>
    ${provoz.ukazka ? '<p class="pozn">Ukázkové vozidlo – živá data se nenačetla.</p>' : `
    <dl>${q.stoji
      ? `<dt>Teď stojí v zastávce</dt><dd>${esc(jmeno(u.do))}</dd>${d ? `<dt>Odjíždí</dt><dd>${hhmm(d.odj)} do zastávky ${esc(jmeno(d.do))}</dd>` : ''}`
      : `<dt>Jede</dt><dd>${esc(jmeno(u.z))} → ${esc(jmeno(u.do))}</dd><dt>Příjezd do zastávky ${esc(jmeno(u.do))}</dt><dd>${hhmm(u.prij)}</dd>`}
    <dt>Zpoždění</dt><dd>${zpTxt(u.zp)}</dd></dl>`}
    <p class="tip"><b>Víš, co je zpoždění?</b> Spoj jede později, než je napsáno v jízdním řádu.</p>`);
}
function infoMisto(p) {
  infoKey = '';
  otevri(`<h2>${esc(p.n)}</h2><p class="smer">${esc(POI[p.t]?.[0] || '')}</p><p class="pozn">Brzy odsud půjde naplánovat cesta.</p>`);
}
async function tabule(z) {
  infoKey = '';
  otevri(`<h2>${esc(jmeno(z.n))}</h2><p class="smer">Jízdní řád – odjezdy</p><p class="pozn">Načítám…</p>`);
  try {
    const r = await fetch(`/api/odjezdy?lat=${z.lat}&lon=${z.lon}`); const j = await r.json();
    if (!vybrano || vybrano.z !== z) return;
    if (!r.ok) throw new Error(j.chyba || 'chyba');
    const rows = j.odjezdy.map(o => `<tr><td>${odznak(o.linka, o.druh)}</td><td class="sm">${esc(jmeno(o.smer))}${o.nastupiste ? `<small>nástupiště ${esc(o.nastupiste)}</small>` : ''}</td>
      <td class="cas">${hhmm(o.plan)}${o.zpozdeni ? `<small class="pozde">+${o.zpozdeni}</small>` : ''}</td><td class="za">${zaMin(o.cas)}</td></tr>`).join('');
    otevri(`<h2>${esc(jmeno(z.n))}</h2><p class="smer">Jízdní řád – odjezdy · ${hhmm(j.t)}</p>
      ${rows ? `<table class="tab"><tbody>${rows}</tbody></table>` : '<p class="pozn">V nejbližší době odsud nic nejede.</p>'}
      <p class="tip"><b>Víš, co je nástupiště?</b> Místo na zastávce nebo nádraží, odkud spoj odjíždí.</p>`);
  } catch (e) {
    if (vybrano && vybrano.z === z) otevri(`<h2>${esc(jmeno(z.n))}</h2><p class="pozn">Jízdní řád teď nejde načíst. Zkus to za chvíli.</p>`);
  }
}
const zaMin = ms => { const m = Math.round((ms - Date.now()) / 60000); return m <= 0 ? 'teď' : m < 60 ? `za ${m} min` : ''; };

/* ---------- start ---------- */
async function start() {
  resize(); pat = patterns(bctx);
  svet.onChange = () => { ver++; };
  addEventListener('resize', () => { resize(); clamp(); });
  try { await svet.init(); } catch (e) { $('pocet').textContent = 'Mapová data se nenačetla.'; return; }
  if (svet.meta.ukazka) $('data').hidden = false;
  fit(); requestAnimationFrame(frame);
  provoz.start();
  document.fonts?.load('400 20px "Patrick Hand"');
}
window.emhadecko = { svet, provoz, cam }; // pro ladění v konzoli
start();
