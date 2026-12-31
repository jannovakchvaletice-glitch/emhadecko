// emhadecko – vstup aplikace: mapa s jízdním řádem, hra, hra venku a „Já“.
import { Svet } from './svet.js';
import { Provoz } from './provoz.js';
import { vytvorMapu } from './mapa.js';
import { vytvorHru, ODZNAKY } from './hra.js';
import { vytvorVenku } from './venku.js';
import * as api from './api.js';
import * as U from './ulozeni.js';
import { POI, C } from './styl.js';
import { POJMY, pojem } from './pojmy.js';
import { pruvodceJizdenkou } from './jizdenky.js';
import { vytvorKabinu, KROKY, slovne } from './kabina.js';
import { vytvorVolnouJizdu } from './volna.js';
import { decode, bezVybezku } from './geo.js';
import { P as POCASI, hlidejPocasi } from './pocasi.js';
import { VERZE_APP } from './verze.js';
import { STYL, kategorie, stylVlaku, zapamatuj, neznamy, nastavNeelektro, nastavViceKolej, dopravceCesky } from './vlaky.js';
import { esc, jmeno, hhmm } from './cesta.js';

const $ = id => document.getElementById(id);
const svet = new Svet(), provoz = new Provoz(svet);
const mapa = vytvorMapu($('mapa'), svet, provoz);
provoz.onGps = n => {
  const el = $('gps-zprava'); if (!el) return;
  $('gps-zprava-text').textContent = `${n === 1 ? '1 vozidlo PID teď ukazuje' : n < 5 ? n + ' vozidla PID teď ukazují' : n + ' vozidel PID teď ukazuje'} skutečnou polohu. Poznáš je podle zeleného kroužku a štítku „GPS“.`;
  el.hidden = false; el.classList.remove('mizi');
  setTimeout(() => el.classList.add('mizi'), 7000); setTimeout(() => { el.hidden = true; }, 7700);
  el.onclick = () => { el.hidden = true; };
};

/* ---------- panel a záložky ---------- */
const panel = $('panel'), obsah = $('obsah');
let znacka = '', zalozka = 'mapa';
const ui = {
  otevri(html, po) { panel.classList.remove('nizky', 'stranka'); document.body.classList.remove('na-strance'); obsah.innerHTML = html; panel.hidden = false; panel.scrollTop = 0; znacka = ''; if (po) po(obsah); },
  // celostránkové zobrazení pro obrazovky, kde mapa není potřeba (Hrát – seznam úkolů, Já)
  naStranku() { panel.classList.add('stranka'); document.body.classList.add('na-strance'); },
  zavri() { panel.hidden = true; panel.classList.remove('stranka'); document.body.classList.remove('na-strance'); znacka = ''; },
  vyska: () => (panel.hidden ? 0 : panel.getBoundingClientRect().height) + 70,
  hlaska(t) { const h = $('hlaska'); h.textContent = t; h.hidden = false; clearTimeout(h._t); h._t = setTimeout(() => { h.hidden = true; }, 3500); },
  aktualni: () => znacka, oznac: z => { znacka = z; },
  prepni: z => prepni(z),
};
$('zavrit').onclick = () => { if (zalozka === 'mapa') { mapa.vybrano = null; mapa.trasy = []; aktTrasa = null; } ui.zavri(); };

const venku = vytvorVenku({ mapa, svet, ui });
let volna = null;   // volná jízda (založí se níž, až je kabina)
const hra = vytvorHru({ mapa, svet, ui, venku });   // hra „Jezdi sám“ (volna.js) je zatím odložená – bez vstupu v záložce Hrát

function prepni(z) {
  if (jizda) konecJizdy();
  if (volna && volna.bezi()) volna.stop();
  if (zalozka === 'hra' && z !== 'hra') hra.ukonci();
  zalozka = z;
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.z === z ? 'page' : 'false'));
  $('filtry').hidden = z !== 'mapa';
  if (z === 'mapa') { if (!venku.bezi()) { mapa.trasy = []; mapa.body = []; } mapa.vybrano = null; mapa.onTap = tapMapa; ui.zavri(); }
  else if (z === 'hra') { if (venku.bezi()) { ui.hlaska('Nejdřív dokonči nebo ukonči cestu venku.'); prepni('venku'); return; } hra.zobraz(); }
  else if (z === 'venku') { mapa.onTap = null; venku.zobraz(); }
  else if (z === 'ja') { mapa.onTap = tapJa; ja(); }
}
document.querySelectorAll('#nav button').forEach(b => b.onclick = () => prepni(b.dataset.z));

/* ---------- záložka Mapa: vozidla, jízdní řád zastávek, místa ---------- */
const DRUH = { vlak: 'Vlak', bus: 'Autobus', mhd: 'MHD' };
const odznak = (l, d) => `<span class="linka ${d}">${esc(l)}</span>`;
const zpTxt = z => z == null ? '<span class="sede">bez údaje o zpoždění</span>' : z >= 1 ? `<span class="pozde">+${z} min</span>` : '<span class="vcas">včas</span>';

function tapMapa(hit) {
  if (jizda) { if (!hit) return; konecJizdy(); }
  aktTrasa = null;
  if (!hit) { mapa.vybrano = null; mapa.trasy = []; ui.zavri(); return; }
  if (hit.typ === 'v') { mapa.vybrano = { v: hit.v }; infoVozidlo(hit.v, hit.q); }
  else if (hit.typ === 'z') { mapa.vybrano = { z: hit.z }; mapa.trasy = []; tabule(hit.z); }
  else if (hit.typ === 'p') { mapa.vybrano = { p: hit.p }; infoMisto(hit.p); }
  else if (hit.typ === 'm') { ui.otevri(`<h2>${esc(hit.m.ikona)} ${esc(hit.m.nazev)}</h2><p class="pozn">Tvoje místo – uložené jen v tomto zařízení.</p>`); }
}

function stavVozidla(q) {
  const zdroj = q && q.gps ? '<dt>Poloha</dt><dd>GPS (PID / Golemio)</dd>' : '<dt>Poloha</dt><dd>odhad podle jízdního řádu</dd>';
  if (!q || !q.usek) return q && q.gps ? `<dl>${zdroj}${q.gpsZp != null ? `<dt>Zpoždění</dt><dd>${zpTxt(q.gpsZp)}</dd>` : ''}</dl>` : '<p class="pozn">Spoj teď nejede – dojel, nebo ještě nevyjel.</p>';
  const u = q.usek, d = q.dalsi, zp = q.gps && q.gpsZp != null ? q.gpsZp : u.zp;
  return `<dl>${q.stoji ? `<dt>Stojí v zastávce</dt><dd>${esc(jmeno(u.do))}</dd>${d ? `<dt>Odjíždí</dt><dd>${hhmm(d.odj)} do zastávky ${esc(jmeno(d.do))}</dd>` : ''}`
    : `<dt>Další zastávka</dt><dd>${esc(jmeno(u.do))} v ${hhmm(u.prij)}</dd><dt>Poslední zastávka</dt><dd>${esc(jmeno(u.z))}</dd>`}<dt>Zpoždění</dt><dd>${zpTxt(zp)}</dd>${zdroj}</dl>`;
}
function infoVozidlo(v, q) {
  if (provoz.ukazka) { ui.otevri(`<h2>${odznak(v.linka, v.druh)} ${DRUH[v.druh]}</h2><p class="pozn">Ukázkové vozidlo – živá data se nenačetla.</p>`); return; }
  if (v.jenGps) {
    ui.otevri(`<h2>${odznak(v.linka, v.druh)} ${DRUH[v.druh]}</h2><dl><dt>Poloha</dt><dd>GPS (PID / Golemio)</dd>${q && q.gpsZp != null ? `<dt>Zpoždění</dt><dd>${zpTxt(q.gpsZp)}</dd>` : ''}</dl>
      <p class="pozn">Tohle vozidlo opravdu jede tady – víme to z jeho GPS. Jeho spoj ale není v jízdních řádech hry, proto u něj neukážeme trasu a nedá se do něj nastoupit.</p>`);
    ui.oznac('vozidlo-' + v.id); return;
  }
  const nazev = v.nazev && v.nazev !== v.linka && !/^MHD/i.test(v.nazev) ? v.nazev : '';
  ui.otevri(`<h2>${odznak(v.linka, v.druh)} ${DRUH[v.druh]} ${esc(nazev)}</h2>${v.druh === 'vlak' ? `<p class="pozn" id="voz-druh">${esc(popisVlaku(v, q ? q.x : 0, q ? q.y : 0))}</p>` : ''}<div id="voz-stav">${stavVozidla(q)}</div>
    <div class="tlacitka"><button class="hlavni" data-a="svezt">🎟️ Svézt se</button><button class="druhe" data-a="ridit">🧑‍✈️ Řídit</button></div>
    <div id="trasa-spoje"><p class="pozn">Načítám celou trasu…</p></div>${pojem('zpozdeni')}`, el => { el.querySelector('[data-a=svezt]').onclick = () => svezt(v, 'svezt'); el.querySelector('[data-a=ridit]').onclick = () => svezt(v, 'ridit'); });
  ui.oznac('vozidlo-' + v.id);
  panel.classList.add('nizky'); // nižší panel, aby byla nad ním vidět trasa, kudy spoj pojede
  trasaSpoje(v.id, $('trasa-spoje'), null, v.id);
}
/* ---------- „Svézt se“: virtuální jízda skutečným spojem – mapa jede s vozidlem, hlásí zastávky ---------- */
let jizda = null;
// pohled z kabiny; v režimu Řídit hlásí pokyny řidiče nahlas
const kabina = vytvorKabinu({ svet, provoz, onPokyn: p => { if (jizda && jizda.rezim === 'ridit') rekniNahlas(slovne(p.rec)); } });
// volná jízda: hráč sám řídí autobus nebo vlak a vozí cestující (kabina sdílená s jízdou skutečným spojem)
volna = vytvorVolnouJizdu({ svet, mapa, ui, kabina });
// ovládání přímo v kabině: zpět na mapu, vystoupit (panel s jízdním řádem je v kabině schovaný)
const akceKabiny = {
  mapa: () => { if (!jizda) return; jizda.pohled = 'mapa'; kabina.stop(); mapa.pauza = false; najdiVozidlo(); vykresliJizdu(true); },
  konec: () => { rekniNahlas('Vystupuješ. Hezký den!'); konecJizdy(); ui.zavri(); },
};
function doKabiny() { if (!jizda) return; jizda.pohled = 'kabina'; ui.zavri(); mapa.pauza = true; kabina.start(jizda.v, jizda.t, jizda.rezim === 'ridit', akceKabiny); }
function rekniNahlas(t) {
  if (!U.data().nastaveni.hlas || !('speechSynthesis' in window)) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(slovne(t)); u.lang = 'cs-CZ'; speechSynthesis.speak(u); } catch { /* bez hlasu */ }
}
async function svezt(v, rezim = 'svezt') {
  if (venku.bezi()) { ui.hlaska('Teď jedeš naostro ve hře venku.'); return; }
  let t; try { t = await api.spoj(v.id); } catch (e) { ui.hlaska(e.message); return; }
  const P = svet.proj;
  jizda = { v, t, zs: t.zastavky.map(z => ({ ...z, x: P.x(z.lon), y: P.y(z.lat) })), dalsi: '', pauza: 0, timer: null, rezim, pohled: rezim === 'ridit' ? 'kabina' : 'mapa' };
  mapa.vybrano = { v }; mapa.sledovany = x => x.id === v.id;
  mapa.cam.s = Math.max(mapa.cam.s, 0.35);
  // mapa se s jízdou neposouvá (trhalo by to při velkém přiblížení); vozidlo hráče je zvýrazněné, ostatní jezdí dál.
  // Při nástupu, návratu z kabiny a tlačítkem „Najít“ se mapa na vozidlo jednou přesune.
  najdiVozidlo();
  rekniNahlas(rezim === 'ridit' ? `Jsi v kabině. ${DRUH[v.druh]} ${v.linka}, směr ${jmeno(t.smer)}. Sleduj, co dělá ${v.druh === 'vlak' ? 'strojvedoucí' : 'řidič'}.` : `Vítej na palubě. ${DRUH[v.druh]} ${v.linka}, směr ${jmeno(t.smer)}.`);
  if (jizda.pohled === 'kabina') doKabiny(); else vykresliJizdu(true);
  jizda.timer = setInterval(() => vykresliJizdu(false), 2000);
}
function najdiVozidlo() {
  if (!jizda) return;
  const q = mapa.polohy.find(x => x.v.id === jizda.v.id) || provoz.polohy(Date.now()).find(x => x.v.id === jizda.v.id);
  if (q) { mapa.cam.x = q.x; mapa.cam.y = q.y + (ui.vyska() - 70) / 2 / mapa.cam.s; }
}
function vykresliJizdu(prvni) {
  if (!jizda) return;
  const { v, t, zs } = jizda, q = mapa.polohy.find(x => x.v.id === v.id) || provoz.polohy(Date.now()).find(x => x.v.id === v.id);
  if (!q) { if (!prvni) { rekniNahlas('Konečná zastávka. Prosíme, vystupte.'); ui.otevri(`<h2>Konečná 🏁</h2><p class="smer">${odznak(v.linka, v.druh)} dojel do konečné. Díky za svezení!</p>`); konecJizdy(true); } return; }
  const u = q.usek, dalsi = q.stoji ? (q.dalsi ? q.dalsi.do : null) : u?.do;
  const iD = dalsi ? zs.findIndex(z => z.n === dalsi) : -1;
  if (dalsi && dalsi !== jizda.dalsi) { jizda.dalsi = dalsi; if (!prvni && jizda.rezim !== 'ridit') rekniNahlas(`Příští zastávka: ${jmeno(dalsi)}.`); }
  if (jizda.pohled === 'kabina') return;   // v kabině se panel neukazuje – příští zastávka je přímo v kabině
  const za = u && !q.stoji ? Math.max(0, Math.round((u.prij - Date.now()) / 60_000)) : null;
  // za oknem: obce a místa v okolí vozidla
  const okno = svet.obce.map(o => ({ o, d: Math.hypot(o.x - q.x, o.y - q.y) })).filter(x => x.d < 2500).sort((a, b) => a.d - b.d).slice(0, 3).map(x => x.o.n);
  const dalsiZs = iD >= 0 ? zs.slice(iD, iD + 6) : [];
  const ps = kabina.stav();
  const prepinac = `<div class="pohled-prepinac"><button data-p="mapa" class="${jizda.pohled === 'mapa' ? 'vybrano' : ''}">🗺️ Mapa</button><button data-p="kabina" class="${jizda.pohled === 'kabina' ? 'vybrano' : ''}">${v.druh === 'vlak' ? '🚆' : '🚌'} Z kabiny</button><button data-p="najit">📍 Najít</button></div>`;
  const kroky = jizda.rezim === 'ridit' ? `<ol class="kroky-ridice">${KROKY.slice(1).map((k, i) => `<li class="${ps && ps.krok === i + 1 ? 'ted' : ''}">${k}</li>`).join('')}</ol><p class="pozn">Pokyny podle skutečné polohy a jízdního řádu – ne na sekundu přesně.</p>` : '';
  const h = `${prepinac}<div class="led-tabule">${esc(v.linka)} ▸ ${esc(jmeno(t.smer))}</div>${kroky}
    <p class="smer">${q.stoji ? `Stojíme v zastávce <b>${esc(jmeno(u.do))}</b>` : `Příští zastávka: <b>${esc(jmeno(dalsi || ''))}</b>${za != null ? ` · za ${za || '<1'} min` : ''}`}${u && u.zp ? ` · <span class="pozde">+${u.zp} min</span>` : ''}</p>
    ${okno.length ? `<p class="pozn">Za oknem: ${okno.map(n => esc(n)).join(' · ')}</p>` : ''}
    ${dalsiZs.length ? `<ol class="zastavky-jizda">${dalsiZs.map((z, i) => `<li class="${i === 0 ? 'ted' : ''}">${esc(jmeno(z.n))}<small>${z.prij ? hhmm(z.prij) : ''}</small></li>`).join('')}</ol>` : ''}
    <button class="druhe" data-a="vystoupit">Vystoupit</button>`;
  if (prvni || ui.aktualni() !== 'jizda') {
    ui.otevri(`<h2>${jizda.rezim === 'ridit' ? '🧑‍✈️ Řídíš' : '🎟️ Jedeš'} ${odznak(v.linka, v.druh)}</h2><div id="jizda-obsah">${h}</div>`);
    ui.oznac('jizda'); panel.classList.add('nizky');
  } else { const o = $('jizda-obsah'); if (o && o.dataset.h !== h) { o.innerHTML = h; o.dataset.h = h; } }
}
function konecJizdy(nechatPanel) {
  if (!jizda) return;
  kabina.stop(); mapa.pauza = false;
  clearInterval(jizda.timer); jizda = null;
  mapa.onFrame = null; mapa.sledovany = null; mapa.vybrano = null; mapa.trasy = []; aktTrasa = null;
  if (!nechatPanel) panel.classList.remove('nizky');
}
$('zavrit').addEventListener('click', () => konecJizdy());
obsah.addEventListener('click', e => {
  const b = jizda && e.target.closest('[data-p]'); if (!b) return;
  if (b.dataset.p === 'najit') { najdiVozidlo(); return; }
  if (b.dataset.p === 'kabina') doKabiny(); else { const zKabiny = jizda.pohled === 'kabina'; jizda.pohled = 'mapa'; kabina.stop(); mapa.pauza = false; if (zKabiny) najdiVozidlo(); vykresliJizdu(false); }
});
obsah.addEventListener('click', e => { if (jizda && e.target.closest('[data-a=vystoupit]')) { rekniNahlas('Vystupuješ. Hezký den!'); konecJizdy(); ui.zavri(); } });

// otevřený panel vozidla se obnovuje podle aktuální polohy (jinak by „další zastávka“ zastarala)
setInterval(() => {
  const v = mapa.vybrano && mapa.vybrano.v;
  if (zalozka !== 'mapa' || !v || panel.hidden || ui.aktualni() !== 'vozidlo-' + v.id) return;
  const q = mapa.polohy.find(x => x.v.id === v.id);
  const el = $('voz-stav'); if (el) { const h = stavVozidla(q); if (el.innerHTML !== h) el.innerHTML = h; }
  const tr = $('trasa-spoje'); if (tr && q && q.usek) tr.querySelectorAll('li').forEach(li => li.classList.toggle('ted', li.dataset.n === q.usek.do));
  if (q && aktTrasa && aktTrasa.id === v.id) rozdelTrasu([q.x, q.y]);
}, 2000);

// trasa vybraného spoje na mapě: ujetá část slabě, zbytek (kudy pojede) výrazně se šipkami
let aktTrasa = null;
function rozdelTrasu(odBodu) {
  const t = aktTrasa; if (!t) return;
  let k = 0;
  if (odBodu) { let bd = Infinity; t.pts.forEach(([x, y], i) => { const d = (x - odBodu[0]) ** 2 + (y - odBodu[1]) ** 2; if (d < bd) { bd = d; k = i; } }); }
  const ujeto = t.pts.slice(0, k + 1), zbyva = [...(odBodu ? [odBodu] : []), ...t.pts.slice(k + 1)];
  mapa.trasy = [
    ...(ujeto.length > 1 ? [{ pts: ujeto, barva: '#8f8170', sirka: 4, slaba: true }] : []),
    ...(zbyva.length > 1 ? [{ pts: zbyva, barva: t.barva, sirka: 7, sipky: true }] : []),
  ];
  return zbyva;
}

// celá trasa spoje: zastávky s časy a čára na mapě (od vozidla, resp. od zastávky, kudy pojede)
async function trasaSpoje(trip, el, odZastavky, vozidloId) {
  try {
    const t = await api.spoj(trip);
    if (vozidloId && t.druh === 'vlak') {
      zapamatuj(vozidloId, { cislo: t.cislo || '', dopravce: t.dopravce || '' });
      const d = $('voz-druh'), q = mapa.polohy.find(x => x.v.id === vozidloId);
      if (d && q) d.textContent = [popisVlaku(q.v, q.x, q.y), t.cislo].filter(Boolean).join(' · ');
    }
    if (!el.isConnected) return;
    const P = svet.proj; let pts = [];
    try { pts = bezVybezku(decode(t.g, t.pr).map(q => [P.x(q[1]), P.y(q[0])])); } catch { /* bez tvaru */ }
    aktTrasa = pts.length > 1 ? { id: vozidloId || trip, pts, barva: t.druh === 'vlak' ? C.vlak : t.druh === 'mhd' ? C.mhd : '#d99a1e' } : null;
    let od = null;
    if (vozidloId) { const q = mapa.polohy.find(x => x.v.id === vozidloId); if (q) od = [q.x, q.y]; }
    else if (odZastavky) { const z = t.zastavky.find(s => s.n === odZastavky); if (z && Number.isFinite(z.lat)) od = [P.x(z.lon), P.y(z.lat)]; }
    const zbyva = aktTrasa ? rozdelTrasu(od) : (mapa.trasy = [], null);
    // přiblížení mapy se nemění (hráč si ho nastavil sám); jen když je vozidlo schované pod panelem, mapa se posune
    if (od) { const [, sy] = mapa.toScreen(od[0], od[1]), pan = innerHeight - ui.vyska(); if (sy > pan - 30 || sy < 120) mapa.prelet(od[0], od[1], mapa.cam.s, ui.vyska() - 120); }
    const now = Date.now();
    el.innerHTML = `<p class="smer">směr <b>${esc(jmeno(t.smer))}</b></p><ol class="zastavky-jizda">${t.zastavky.map(s => {
      const cas = s.odj || s.prij, minula = cas && cas < now - 60_000, zde = odZastavky && s.n === odZastavky;
      return `<li data-n="${esc(s.n)}" class="${minula ? 'hotovo' : ''} ${zde ? 'ted' : ''}">${esc(jmeno(s.n))}<small>${cas ? hhmm(cas) : ''}${s.zp ? ` <span class="pozde">+${s.zp}</span>` : ''}</small></li>`;
    }).join('')}</ol>`;
    return t;
  } catch (e) { if (el.isConnected) el.innerHTML = `<p class="pozn">${esc(e.message)}</p>`; return null; }
}

// „Pojedu tímhle spojem“: hráč vybere zastávku, kde vystoupí, a hra venku ho tímhle spojem provede
function vyberVystup(t, o, z) {
  const iz = t.zastavky.findIndex(s => s.n === o.zastavka);
  const dalsi = t.zastavky.map((s, i) => ({ s, i })).filter(({ i }) => i > (iz < 0 ? 0 : iz));
  if (!dalsi.length) { ui.hlaska('Tenhle spoj už dál nejede.'); return; }
  ui.otevri(`<h2>${odznak(o.linka, o.druh)} Kde vystoupíš?</h2><p class="smer">Nastupuješ: <b>${esc(jmeno(o.zastavka || z.n))}</b> v ${hhmm(o.cas)}</p>
    <div class="volby">${dalsi.map(({ s, i }) => `<button data-v="${i}"><span class="cas">${hhmm(s.prij || s.odj)}</span><b>${esc(jmeno(s.n))}</b></button>`).join('')}</div>
    <button class="druhe" data-a="zpet">Zpět</button>`, el => {
    el.querySelector('[data-a=zpet]').onclick = () => tabule(z);
    el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => {
      const a = t.zastavky[iz < 0 ? 0 : iz], c = t.zastavky[+b.dataset.v];
      ui.otevri(`<h2>Pojedeš ${odznak(o.linka, o.druh)}</h2>
        <ol class="cesta"><li><b>${hhmm(o.cas)}</b> nastoupíš: ${esc(jmeno(a.n))}</li><li><b>${hhmm(c.prij || c.odj)}</b> vystoupíš: ${esc(jmeno(c.n))}</li></ol>
        <p class="tip">Hra venku tě dovede na zastávku, ohlásí příjezd spoje a upozorní tě, kdy vystoupit. Nezapomeň na jízdenku.</p>
        <button class="hlavni" data-a="jedu">Jedu! (hra venku)</button><button class="druhe" data-a="zpet">Vybrat jinou zastávku</button>`, el2 => {
        el2.querySelector('[data-a=zpet]').onclick = () => vyberVystup(t, o, z);
        el2.querySelector('[data-a=jedu]').onclick = () => {
          const P = svet.proj, usek = { pesky: false, z: a.n, do: c.n, zLat: a.lat, zLon: a.lon, doLat: c.lat, doLon: c.lon, odj: o.cas, prij: c.prij || c.odj,
            zp: o.zpozdeni ?? null, linka: o.linka, nazev: o.linka, druh: o.druh, smer: o.smer, trip: o.trip, nast: o.nastupiste || '', g: '', pr: 6 };
          mapa.trasy = []; aktTrasa = null;
          venku.jedSpojem({ odj: o.cas, prij: usek.prij, prestupy: 0, useky: [usek] }, { x: P.x(c.lon), y: P.y(c.lat), n: c.n });
        };
      });
    });
  });
}

function infoMisto(p) {
  ui.otevri(`<h2>${esc(jmeno(p.n))}</h2><p class="smer">${esc(POI[p.t]?.[0] || '')}</p>
    <button class="druhe" data-a="venku">Jet sem naostro (hra venku)</button>`, el => el.querySelector('[data-a=venku]').onclick = () => venku.zCile(p));
}

async function tabule(z) {
  ui.otevri(`<h2>${esc(jmeno(z.n))}</h2><p class="smer">Odjezdy</p><p class="pozn">Načítám…</p>`);
  try {
    const j = await api.odjezdy(z);
    if (!mapa.vybrano || mapa.vybrano.z !== z) return;
    const rows = j.odjezdy.map((o, i) => `<tr data-i="${i}" class="klik"><td>${odznak(o.linka, o.druh)}</td><td class="sm">${esc(jmeno(o.smer))}${o.nastupiste ? `<small>nástupiště ${esc(o.nastupiste)}</small>` : ''}</td>
      <td class="cas">${hhmm(o.plan)}${o.zpozdeni ? `<small class="pozde">+${o.zpozdeni}</small>` : ''}<small class="za">${zaMin(o.cas)}</small></td></tr>`).join('');
    ui.otevri(`<h2>${esc(jmeno(z.n))}</h2><p class="smer">Odjezdy v ${hhmm(j.t)} · klepni na spoj</p>
      ${rows ? `<table class="tab"><tbody>${rows}</tbody></table>` : '<p class="pozn">V nejbližší době odsud nic nejede.</p>'}
      ${pojem('nastupiste')}`, el => el.querySelectorAll('tr[data-i]').forEach(r => r.onclick = () => {
      const o = j.odjezdy[+r.dataset.i];
      ui.otevri(`<h2>${odznak(o.linka, o.druh)} směr ${esc(jmeno(o.smer))}</h2><p class="smer">Odjezd ze zastávky ${esc(jmeno(z.n))} v ${hhmm(o.cas)}${o.nastupiste ? `, nástupiště ${esc(o.nastupiste)}` : ''}</p>
        <button class="hlavni" data-a="pojedu" hidden>🚌 Pojedu tímhle spojem</button>
        <div id="trasa-spoje"><p class="pozn">Načítám trasu…</p></div><button class="druhe" data-a="zpet">Zpět na odjezdy</button>`, el2 => el2.querySelector('[data-a=zpet]').onclick = () => { mapa.trasy = []; aktTrasa = null; tabule(z); });
      panel.classList.add('nizky');
      trasaSpoje(o.trip, $('trasa-spoje'), o.zastavka).then(t => {
        const b = obsah.querySelector('[data-a=pojedu]'); if (!t || !b || o.cas < Date.now() - 60_000) return;
        b.hidden = false; b.onclick = () => vyberVystup(t, o, z);
      });
    }));
  } catch (e) {
    if (mapa.vybrano && mapa.vybrano.z === z) ui.otevri(`<h2>${esc(jmeno(z.n))}</h2><p class="pozn">${esc(e.message)} Zkus to za chvíli.</p>`);
  }
}
const zaMin = ms => { const m = Math.round((ms - Date.now()) / 60000); return m <= 0 ? 'teď' : m < 60 ? `za ${m} min` : ''; };

/* ---------- záložka Já: body, odznaky, sbírka, moje místa, nastavení, pojmy ---------- */
const IKONY = ['🏠', '👵', '🏫', '⚽', '🎵', '🧒', '🏥', '🛒', '⭐'];
let pridavam = null;
function tapJa(hit, w) {
  if (!pridavam) return;
  const [lat, lon] = svet.proj.ll(w[0], w[1]);
  pridavam = { lat, lon, x: w[0], y: w[1] };
  mapa.body = [{ x: w[0], y: w[1], typ: 'moje', znak: '★', barva: '#d9a12c' }];
  formularMista();
}
function formularMista() {
  ui.otevri(`<h2>Nové místo</h2>${pridavam.lat ? '<p class="smer">Místo je označené na mapě. Klepnutím ho můžeš posunout.</p>' : '<p class="smer">Klepni do mapy, kde místo je.</p>'}
    <label class="hledat">Název <input id="m-nazev" maxlength="24" placeholder="Domov, Babička, Škola…"></label>
    <div class="ikony">${IKONY.map((i, k) => `<button data-ik="${k}" class="${k === 0 ? 'vybrana' : ''}">${i}</button>`).join('')}</div>
    <button class="hlavni" data-a="ulozit" ${pridavam.lat ? '' : 'disabled'}>Uložit místo</button><button class="druhe" data-a="zrusit">Zrušit</button>
    <p class="pozn">Místo se uloží jen v tomto zařízení. Nikam se neposílá.</p>`, el => {
    let ik = IKONY[0];
    el.querySelectorAll('[data-ik]').forEach(b => b.onclick = () => { ik = IKONY[+b.dataset.ik]; el.querySelectorAll('[data-ik]').forEach(x => x.classList.toggle('vybrana', x === b)); });
    el.querySelector('[data-a=ulozit]').onclick = () => {
      const n = el.querySelector('#m-nazev').value.trim(); if (!n) { ui.hlaska('Napiš název místa.'); return; }
      U.pridejMisto({ nazev: n, ikona: ik, lat: +pridavam.lat.toFixed(5), lon: +pridavam.lon.toFixed(5) });
      pridavam = null; mapa.body = []; obnovMista(); ja();
    };
    el.querySelector('[data-a=zrusit]').onclick = () => { pridavam = null; mapa.body = []; ja(); };
  });
}
function obnovMista() { mapa.mojeMista = U.data().mista.map(m => ({ ...m, x: svet.proj.x(m.lon), y: svet.proj.y(m.lat) })); }

function ja() {
  const D = U.data();
  ui.otevri(`<h2>Já</h2><p class="smer">${D.body} bodů · ${Object.keys(D.hvezdy).length} splněných úkolů</p>
    ${(() => {
      const vse = Object.entries(ODZNAKY), mam = vse.filter(([k]) => D.odznaky.includes(k)), zbyva = vse.filter(([k]) => !D.odznaky.includes(k));
      const karta = ([k, [n, p]], ok) => `<div class="odznak ${ok ? 'mam' : ''}"><span>${ok ? '🏅' : '🔒'}</span>${esc(n)}<small>${esc(p)}</small></div>`;
      return `<h3>Odznaky <small>${mam.length} z ${vse.length}</small></h3>
        ${mam.length ? `<div class="odznaky">${mam.map(o => karta(o, true)).join('')}</div>` : '<p class="pozn">Zatím žádný – splň první úkol ve hře.</p>'}
        ${zbyva.length ? `<details><summary>Odznaky k získání (${zbyva.length})</summary><div class="odznaky">${zbyva.map(o => karta(o, false)).join('')}</div></details>` : ''}`;
    })()}
    <h3>Moje místa</h3>${D.mista.length ? `<div class="volby">${D.mista.map(m => `<div class="misto"><span class="emoji">${esc(m.ikona)}</span><b>${esc(m.nazev)}</b><button class="mala" data-del="${m.id}">Smazat</button></div>`).join('')}</div>` : '<p class="pozn">Zatím žádná. Přidej si domov, babičku, školu…</p>'}
    <button class="druhe" data-a="pridat">+ Přidat místo</button>
    <h3>Sbírka zastávek (${D.zastavky.length})</h3><p class="pozn">${D.zastavky.length ? D.zastavky.map(n => esc(jmeno(n))).join(' · ') : 'Zastávky sbíráš tím, že na nich ve hře nastoupíš nebo vystoupíš.'}</p>
    <h3>Nastavení</h3>
    <label class="prepinac"><input type="checkbox" id="n-hlas" ${D.nastaveni.hlas ? 'checked' : ''}> Mluvené pokyny ve hře venku</label>
    <label class="prepinac"><input type="checkbox" id="n-rodic" ${D.nastaveni.rodic ? 'checked' : ''}> Připomínat, ať jedu s dospělým</label>
    <h3>Jízdenky 🎫</h3>${pruvodceJizdenkou()}
    <h3>Slovníček</h3>${Object.values(POJMY).map(([n, t]) => `<details><summary>${esc(n)}</summary><p>${esc(t)}</p></details>`).join('')}
    <h3>Přenos do jiného zařízení</h3><p class="pozn">Postup je uložený jen tady. Kód si zkopíruj a vlož v jiném zařízení.</p>
    <button class="druhe" data-a="export">Zobrazit kód</button><button class="druhe" data-a="import">Vložit kód</button>
    <h3>O hře</h3><p class="pozn"><a href="/">Úvodní stránka – informace pro rodiče a bezpečnost dat</a>. emhadecko je otevřený projekt bez reklam a nákupů. Jízdní řády a polohy vozidel: <a href="https://transitous.org/" target="_blank" rel="noopener">Transitous</a> (<a href="https://transitous.org/sources/" target="_blank" rel="noopener">zdroje dat</a>). Mapa © přispěvatelé <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>. Kontakt: <a href="mailto:emhadecko@gmail.com">emhadecko@gmail.com</a>. <a href="https://github.com/jannovakchvaletice-glitch/emhadecko" target="_blank" rel="noopener">Zdrojový kód</a>.</p>
    <button class="druhe nebezpecne" data-a="smazat">Smazat všechen postup</button><p class="pozn"><a href="/vyvoj/">Vývoj a novinky</a> · <a href="https://www.instagram.com/emhadecko_/" target="_blank" rel="noopener">Instagram</a></p>`, el => {
    el.querySelector('[data-a=pridat]').onclick = () => { pridavam = {}; formularMista(); };
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { U.smazMisto(b.dataset.del); obnovMista(); ja(); });
    el.querySelector('#n-hlas').onchange = e => U.nastav('hlas', e.target.checked);
    el.querySelector('#n-rodic').onchange = e => U.nastav('rodic', e.target.checked);
    el.querySelector('[data-a=export]').onclick = () => ui.otevri(`<h2>Kód postupu</h2><textarea readonly class="kod">${esc(U.exportuj())}</textarea><button class="druhe" data-a="z">Zpět</button>`, e2 => { e2.querySelector('textarea').select(); e2.querySelector('[data-a=z]').onclick = ja; });
    el.querySelector('[data-a=import]').onclick = () => ui.otevri(`<h2>Vložit kód</h2><textarea class="kod" id="kod"></textarea><button class="hlavni" data-a="ok">Načíst</button><button class="druhe" data-a="z">Zpět</button>`, e2 => {
      e2.querySelector('[data-a=ok]').onclick = () => { try { U.importuj(e2.querySelector('#kod').value); obnovMista(); ui.hlaska('Postup načten.'); ja(); } catch { ui.hlaska('Kód není platný.'); } };
      e2.querySelector('[data-a=z]').onclick = ja;
    });
    el.querySelector('[data-a=smazat]').onclick = () => ui.otevri(`<h2>Opravdu smazat?</h2><p>Smažou se body, odznaky, sbírka i tvoje místa. Nejde to vrátit.</p><button class="druhe nebezpecne" data-a="ano">Ano, smazat</button><button class="hlavni" data-a="ne">Ne</button>`, e2 => {
      e2.querySelector('[data-a=ano]').onclick = () => { U.smazVse(); obnovMista(); ja(); };
      e2.querySelector('[data-a=ne]').onclick = ja;
    });
  });
  ui.naStranku();
}

/* ---------- ovládání mapy a stav ---------- */
for (const k of Object.keys(mapa.filtr)) { const b = $('f-' + k); b.onclick = () => { mapa.filtr[k] = !mapa.filtr[k]; b.setAttribute('aria-pressed', mapa.filtr[k]); }; }
$('plus').onclick = () => mapa.zoom(1.6);
$('minus').onclick = () => mapa.zoom(1 / 1.6);
// domeček: přesun na moji polohu (zjistí ji jen telefon, nikam se neposílá); další klepnutí u mé polohy = celá mapa
let uMe = false;
$('cely').onclick = () => {
  if (uMe) { uMe = false; mapa.fit(); return; }
  if (!('geolocation' in navigator)) { ui.hlaska('Tohle zařízení neumí zjistit polohu.'); mapa.fit(); return; }
  ui.hlaska('Hledám, kde jsi…');
  navigator.geolocation.getCurrentPosition(p => {
    const { latitude: lat, longitude: lon, accuracy } = p.coords, P = svet.proj, x = P.x(lon), y = P.y(lat);
    if (!svet.naMape(x, y)) { mapa.ja = null; uMe = false; ui.hlaska('Jsi mimo mapu hry – ukazuji celou mapu.'); mapa.fit(); return; }
    mapa.ja = { x, y, presnost: accuracy }; uMe = true;
    mapa.prelet(x, y, Math.max(mapa.cam.s, 0.6));
    $('hlaska').hidden = true;
  }, () => { ui.hlaska('Polohu se nepodařilo zjistit. Povol ji v prohlížeči.'); mapa.fit(); },
  { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
};
// jakmile hráč s mapou pohne, další klepnutí na domeček zase hledá polohu
$('mapa').addEventListener('pointerdown', () => { uMe = false; });
setInterval(() => { $('pocet').textContent = (mapa.stav || 'načítám…') + (POCASI.nacteno ? ` · ${POCASI.ikona} ${POCASI.teplota} °C` : ''); }, 1000);
// hlášení o načítání mapy a spojů (zmizí, jakmile je vše načteno)
{
  const box = $('nacitani'), txt = $('nacitani-text'); let od = 0;
  setInterval(() => {
    let t = '';
    if (!svet.proj) t = 'Načítám mapu…';
    else if (svet.loading.size) t = 'Načítám ulice a domy…';
    else if (provoz.stav === 'načítám') t = 'Načítám vlaky a autobusy…';
    if (t) { if (!od) od = Date.now(); }
    else od = 0;
    // krátké načtení (pod 0,3 s) nezobrazovat, ať hlášení neblikne
    const ukaz = !!t && Date.now() - od > 300 && !document.body.classList.contains('na-strance');
    if (ukaz) txt.textContent = t;
    box.hidden = !ukaz;
  }, 200);
}

// neelektrizované tratě z mapových dat → odhad motoráku na mapě
async function nactiNeelektro() {
  const P = svet.proj, v = '?v=' + encodeURIComponent(svet.meta.vytvoreno || '');
  const nacti = async (soubor, nastav) => {
    try { const r = await fetch(svet.base + soubor + v); if (!r.ok) return; const j = await r.json(); nastav(j.l.map(e => decode(e).map(([la, lo]) => [P.x(lo), P.y(la)]))); } catch { /* bez těchto dat */ }
  };
  // neelektrizované tratě → motoráky na mapě; více kolejí vedle sebe → protijedoucí vlaky v kabině
  await Promise.all([nacti('neelektro.json', nastavNeelektro), nacti('vicekolej.json', nastavViceKolej)]);
}
// číslo vlaku a dopravce (barva soupravy) se dozví z detailu spoje – postupně pro vlaky v záběru, šetrně
let doplneno = 0;
async function doplnVlaky() {
  if (document.hidden || doplneno >= 60 || provoz.ukazka) return;
  const q = (mapa.polohy || []).find(q => q.v.druh === 'vlak' && neznamy(q.v.id) && (() => { const [x, y] = mapa.toScreen(q.x, q.y); return x > -50 && y > -50 && x < innerWidth + 50 && y < innerHeight + 50; })());
  if (!q) return;
  doplneno++; zapamatuj(q.v.id, { cislo: '', dopravce: '' });
  try { const t = await api.spoj(q.v.id); zapamatuj(q.v.id, { cislo: t.cislo || '', dopravce: t.dopravce || '' }); } catch { /* zkusí se příště při ťuknutí */ }
}
function popisVlaku(v, x, y) {
  const st = stylVlaku(v, x, y);
  return [st.nazev, st.dopravce].filter(Boolean).join(' · ');
}

async function start() {
  try { await svet.init(); } catch { $('pocet').textContent = 'Mapová data se nenačetla.'; return; }
  if (svet.meta.ukazka) $('data').hidden = false;
  obnovMista();
  mapa.start(); prepni('mapa');
  provoz.start();
  nactiNeelektro();
  hlidejPocasi();
  setInterval(doplnVlaky, 2500);
  document.fonts?.load('400 20px "Patrick Hand"');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  hlidejAktualizace();
}
/* ---------- aktualizace nainstalované aplikace ----------
 * Aplikace z plochy telefonu zůstává dlouho otevřená na pozadí, takže by novou verzi nenačetla.
 * Proto při každém návratu do aplikace (a jednou za 10 min) zkontroluje číslo verze na serveru;
 * je-li novější, nabídne aktualizaci (nebo ji provede sama, když zrovna nikdo nejede). */
const novejsi = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function aktualizovat() {
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) await reg.update(); } catch { /* bez service workeru */ }
  // mezipaměť se nemaže: service worker bere aplikaci vždy nejdřív ze sítě a mezipaměť sám přepíše; bez signálu je to jediná kopie
  location.reload();
}
let nabidnuto = false;
async function zkontrolujVerzi() {
  if (nabidnuto || !navigator.onLine) return;
  try {
    const j = await fetch('/vyvoj/zmeny.json', { cache: 'no-store' }).then(r => r.json());
    const nova = j.verze && j.verze[0] && j.verze[0].verze;
    if (!nova || !novejsi(nova, VERZE_APP)) return;
    // nikdo nejede → rovnou načíst novou verzi (nejvýš jednou za 10 min, aby se při chybě mezipaměti nenačítala dokola)
    let posl = 0; try { posl = +sessionStorage.getItem('emh-aktualizace') || 0; } catch { /* bez úložiště */ }
    if (!jizda && !venku.bezi() && Date.now() - posl > 10 * 60_000) { try { sessionStorage.setItem('emh-aktualizace', Date.now()); } catch { /* */ } aktualizovat(); return; }
    nabidnuto = true;
    const b = document.createElement('div'); b.className = 'aktualizace';
    b.innerHTML = `<span>Je tu nová verze ${esc(nova)}.</span><button class="hlavni">Aktualizovat</button>`;
    b.querySelector('button').onclick = aktualizovat;
    document.body.appendChild(b);
  } catch { /* zkusí se příště */ }
}
// klepnutí na logo vlevo nahoře obnoví stránku (načte i případnou novou verzi); během jízdy se nejdřív zeptá
function obnovStranku() {
  if (jizda || venku.bezi()) {
    ui.otevri(`<h2>Obnovit stránku?</h2><p>Probíhající jízda se ukončí.</p><div class="tlacitka"><button class="hlavni" data-a="ano">Obnovit</button><button class="druhe" data-a="ne">Zpět</button></div>`, el => {
      el.querySelector('[data-a=ano]').onclick = aktualizovat; el.querySelector('[data-a=ne]').onclick = () => ui.zavri();
    });
    return;
  }
  aktualizovat();
}
{ const h = $('hlava'); h.addEventListener('click', obnovStranku); h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); obnovStranku(); } }); }
function hlidejAktualizace() {
  zkontrolujVerzi();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) zkontrolujVerzi(); });
  setInterval(zkontrolujVerzi, 10 * 60_000);
}
window.emhadecko = { svet, provoz, mapa, cam: mapa.cam }; // pro ladění v konzoli
window.emhBezi = true;   // všechny soubory se sešly (viz pojistka.js)
start();
