// Hra venku: skutečná cesta s živým vedením.
// Na zastávku → čekej → přijíždí → jedeš → vystupuj → (přestup | do cíle) → hotovo.
// Poloha hráče (GPS) zůstává jen v zařízení; na server jde jen zastávka, spoj a cíl (veřejné místo nebo nejbližší zastávka).
import * as api from './api.js';
import * as U from './ulozeni.js';
import { decode } from './geo.js';
import { C } from './styl.js';
import { pojem } from './pojmy.js';
import { chuzeMin, vzd, nejblizsi, hhmm, esc, jmeno } from './cesta.js';

const DRUH = { vlak: 'vlak', bus: 'autobus', mhd: 'autobus MHD' };
const BLIZKO = 40;          // m – jsi u cíle / na zastávce
const SMERY = ['sever', 'severovýchod', 'východ', 'jihovýchod', 'jih', 'jihozápad', 'západ', 'severozápad'];

export function vytvorVenku({ mapa, svet, ui }) {
  let G = null;            // běžící cesta
  let gpsWatch = null, ja = null, wake = null;

  const P = () => svet.proj;
  const odznak = (l, d) => `<span class="linka ${d}">${esc(l)}</span>`;
  const bodXY = (lat, lon) => ({ x: P().x(lon), y: P().y(lat) });

  /* ---------- hlas, vibrace, displej ---------- */
  function rekni(t) {
    if (!U.data().nastaveni.hlas || !('speechSynthesis' in window)) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'cs-CZ'; u.rate = 1; speechSynthesis.speak(u); } catch { /* bez hlasu */ }
  }
  const vibruj = p => { try { navigator.vibrate && navigator.vibrate(p); } catch { /* */ } };
  async function drzDisplej() {
    try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { /* nepodporováno */ }
  }
  document.addEventListener('visibilitychange', () => { if (G && document.visibilityState === 'visible') drzDisplej(); });

  /* ---------- GPS ---------- */
  function sleduj() {
    if (gpsWatch != null || !('geolocation' in navigator)) return;
    gpsWatch = navigator.geolocation.watchPosition(p => {
      const { latitude: lat, longitude: lon, accuracy } = p.coords;
      ja = { ...bodXY(lat, lon), lat, lon, presnost: accuracy, t: Date.now() };
      mapa.body = mapa.body.filter(b => b.typ !== 'ja'); mapa.body.push({ ...ja, typ: 'ja' });
      if (G) krok();
    }, () => { ja = null; }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }
  function nesleduj() { if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; }
  const polohaJednou = () => new Promise((ok, ko) => {
    if (!('geolocation' in navigator)) return ko(new Error('Tohle zařízení neumí zjistit polohu.'));
    navigator.geolocation.getCurrentPosition(p => ok(p.coords), () => ko(new Error('Polohu se nepodařilo zjistit. Povol ji prosím v prohlížeči.')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
  });

  /* ---------- úvod: kam pojedeš ---------- */
  function zobraz(cil) {
    if (G) { obrazovka(); return; }
    const D = U.data();
    const mista = D.mista;
    ui.otevri(`<h2>Jedeme ven!</h2>
      <p>Hra tě dovede na zastávku, řekne ti, kdy přijede tvůj spoj, a upozorní tě, kdy vystoupit.</p>
      ${D.nastaveni.rodic ? '<p class="zadani"><b>Poprvé jeď s dospělým.</b> Dívej se kolem sebe, ne do telefonu – co dál, ti řeknu nahlas.</p>' : ''}
      <h3>Kam pojedeš?</h3>
      ${cil ? `<div class="volby"><button data-cil="hra"><b>${esc(jmeno(cil.n))}</b><small>cíl z úkolu</small></button></div>` : ''}
      ${mista.length ? `<div class="volby">${mista.map((m, i) => `<button data-m="${i}"><span class="emoji">${esc(m.ikona)}</span><b>${esc(m.nazev)}</b><small>moje místo</small></button>`).join('')}</div>` : ''}
      <label class="hledat">Najít místo nebo zastávku <input id="hledat" type="search" placeholder="např. Kino, Čáslav, nádraží…" autocomplete="off"></label>
      <div class="volby" id="nalez"></div>
      <p class="pozn">Tvoje poloha zůstává jen v telefonu. Na server se posílá jen zastávka a cíl.</p>`, el => {
      const hc = el.querySelector('[data-cil=hra]'); if (hc) hc.onclick = () => planuj(cil);
      el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { const m = mista[+b.dataset.m]; planuj({ ...bodXY(m.lat, m.lon), n: m.nazev, vlastni: true }); });
      const inp = el.querySelector('#hledat'), out = el.querySelector('#nalez');
      inp.oninput = () => {
        const q = inp.value.trim().toLowerCase(); if (q.length < 2) { out.innerHTML = ''; return; }
        const hit = [...svet.poi.map(p => ({ x: p.x, y: p.y, n: p.n, t: p.t })), ...svet.stops.map(s => ({ x: s.x, y: s.y, n: s.n, t: 'zastavka' }))]
          .filter(p => p.n.toLowerCase().includes(q)).slice(0, 8);
        out.innerHTML = hit.map((p, i) => `<button data-h="${i}"><b>${esc(jmeno(p.n))}</b><small>${p.t === 'zastavka' ? 'zastávka' : 'místo'}</small></button>`).join('') || '<p class="pozn">Nic jsem nenašel.</p>';
        out.querySelectorAll('[data-h]').forEach(b => b.onclick = () => planuj(hit[+b.dataset.h]));
      };
    });
  }

  /* ---------- najdi spojení ---------- */
  async function planuj(cil) {
    ui.otevri(`<h2>Hledám spojení…</h2><p class="smer">Zjišťuji, kde jsi (poloha zůstává jen v telefonu).</p>`);
    let c;
    try { c = await polohaJednou(); } catch (e) { ui.otevri(`<h2>Kde jsi?</h2><p class="pozn">${esc(e.message)}</p><button class="druhe" data-a="z">Zpět</button>`, el => el.querySelector('[data-a=z]').onclick = () => zobraz()); return; }
    const me = { ...bodXY(c.latitude, c.longitude), lat: c.latitude, lon: c.longitude };
    if (!svet.bounds || me.x < svet.bounds.x0 - 3000 || me.x > svet.bounds.x1 + 3000 || me.y < svet.bounds.y0 - 3000 || me.y > svet.bounds.y1 + 3000) {
      ui.otevri(`<h2>Jsi mimo mapu</h2><p class="pozn">Hra venku zatím funguje jen v okresech Kutná Hora a Kolín.</p><button class="druhe" data-a="z">Zpět</button>`, el => el.querySelector('[data-a=z]').onclick = () => zobraz()); return;
    }
    const okoli = nejblizsi(svet, me, 1, 1500);
    if (!okoli.length) { ui.otevri(`<h2>Žádná zastávka poblíž</h2><p class="pozn">Do 1,5 km od tebe není žádná zastávka.</p>`); return; }
    const start = okoli[0].z, chuze = chuzeMin(okoli[0].d);
    const cilVer = cil.vlastni ? nejblizsi(svet, cil, 1, 3000)[0]?.z : (() => { const [lat, lon] = P().ll(cil.x, cil.y); return { lat, lon }; })();
    if (!cilVer) { ui.otevri(`<h2>U cíle není zastávka</h2><p class="pozn">Do 3 km od cíle není žádná zastávka.</p>`); return; }
    let r;
    try { r = await api.plan(start, cilVer, Date.now() + chuze * 60_000); } catch (e) { ui.otevri(`<h2>Spojení nenalezeno</h2><p class="pozn">${esc(e.message)}</p><button class="druhe" data-a="z">Zpět</button>`, el => el.querySelector('[data-a=z]').onclick = () => zobraz()); return; }
    const moznosti = r.spojeni.filter(s => s.odj >= Date.now() - 60_000).slice(0, 4);
    if (!moznosti.length) { ui.otevri(`<h2>Teď nic nejede</h2><p class="pozn">V nejbližší době se tam veřejnou dopravou nedostaneš.</p>`); return; }
    ui.otevri(`<h2>Kam: ${esc(jmeno(cil.n))}</h2><p class="smer">Nejbližší zastávka: ${esc(jmeno(start.n))} (${chuze} min pěšky). Vyber spojení:</p>
      <div class="volby">${moznosti.map((s, i) => `<button data-i="${i}"><span class="cas">${hhmm(s.useky.find(u => !u.pesky).odj)}</span><b>${s.useky.filter(u => !u.pesky).map(u => odznak(u.linka, u.druh)).join(' → ')}</b><small>v cíli ${hhmm(s.prij)}${s.prestupy ? `, ${s.prestupy}× přestup` : ''}</small></button>`).join('')}</div>
      <button class="druhe" data-a="z">Zpět</button>`, el => {
      el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => zacni(moznosti[+b.dataset.i], cil, me));
      el.querySelector('[data-a=z]').onclick = () => zobraz();
    });
  }

  /* ---------- průběh cesty ---------- */
  function zacni(spojeni, cil, me) {
    const useky = spojeni.useky.map(u => ({ ...u, z: u.z, zXY: bodXY(u.zLat, u.zLon), doXY: bodXY(u.doLat, u.doLon) }));
    const jizdy = useky.filter(u => !u.pesky);
    G = { cil: { ...cil }, jizdy, i: 0, faze: 'nazast', hlaseno: {}, spojeni, vsechny: useky };
    mapa.trasy = useky.filter(u => u.g).map(u => {
      let pts = []; try { pts = decode(u.g, u.pr).map(q => [P().x(q[1]), P().y(q[0])]); } catch { /* */ }
      return { pts, barva: u.pesky ? C.modra : u.druh === 'vlak' ? C.vlak : u.druh === 'mhd' ? C.mhd : '#d99a1e', sirka: u.pesky ? 5 : 7, carky: u.pesky };
    });
    mapa.body = [{ ...G.cil, typ: 'cil', text: jmeno(cil.n) }, ...(ja ? [{ ...ja, typ: 'ja' }] : [])];
    mapa.sledovany = v => G && G.jizdy[G.i] && (v.id === G.jizdy[G.i].trip || (G.vozidlo && v.id === G.vozidlo));
    let posl = 0;
    mapa.onFrame = now => { if (G && (G.faze === 'cekej' || (G.faze === 'jedes' && now - posl > 2000))) { posl = now; aktualizujCas(); } };
    sleduj(); drzDisplej();
    if (me) ja = ja || me;
    G.timer = setInterval(obnovRealny, 30_000);
    rekni(`Jdeme na zastávku ${jmeno(jizdy[0].z)}.`);
    krok(true);
  }

  function ukonci(hotovo) {
    clearInterval(G && G.timer); G = null; nesleduj();
    mapa.sledovany = null; mapa.onFrame = null; mapa.trasy = []; mapa.body = [];
    try { wake && wake.release(); } catch { /* */ } wake = null;
    if (!hotovo) zobraz();
  }

  const smer = (a, b) => { const deg = (Math.atan2(b.x - a.x, a.y - b.y) * 180 / Math.PI + 360) % 360; return { deg, slovo: SMERY[Math.round(deg / 45) % 8] }; };
  const jizda = () => G.jizdy[G.i];

  // aktuální údaje o odjezdu (zpoždění, nástupiště) z tabule odjezdů
  async function obnovRealny() {
    if (!G) return;
    const j = jizda(); if (!j || (G.faze !== 'nazast' && G.faze !== 'cekej')) return;
    try {
      const t = await api.odjezdy({ lat: j.zLat, lon: j.zLon });
      const o = t.odjezdy.find(x => x.trip === j.trip) || t.odjezdy.find(x => x.linka === j.linka && Math.abs(x.plan - (j.odj - (j.zp || 0) * 60_000)) < 3 * 60_000);
      if (o) { j.odj = o.cas; j.zp = o.zpozdeni; j.nast = o.nastupiste || j.nast; G.vozidlo = null; }
    } catch { /* necháme plánovaný čas */ }
  }

  function aktualizujCas() {
    const j = jizda(); if (!j) return;
    if (G.faze === 'cekej') {
      const el = document.getElementById('odpocet'); if (!el) return;
      const s = Math.round((j.odj - Date.now()) / 1000);
      el.textContent = s > 90 ? `${Math.round(s / 60)} min` : s > 0 ? `${s} s` : 'teď';
      // přijíždí: do odjezdu zbývá málo, nebo je vozidlo blízko zastávky
      const v = mapa.polohy.find(q => mapa.sledovany && mapa.sledovany(q.v));
      const blizko = v && Math.hypot(v.x - j.zXY.x, v.y - j.zXY.y) < 400;
      if (!G.hlaseno['prijizdi' + G.i] && (s <= 90 || blizko)) { G.hlaseno['prijizdi' + G.i] = 1; G.faze = 'prijizdi'; obrazovka(); }
    } else if (G.faze === 'jedes') {
      krok();
    }
  }

  // hlavní krok podle polohy a času
  function krok(prekresli) {
    if (!G) return;
    const j = jizda(), now = Date.now();
    if (G.faze === 'nazast' && j) {
      const d = ja ? vzd(ja, j.zXY) : null;
      if (d != null && d < Math.max(BLIZKO, Math.min(80, (ja.presnost || 0)))) { G.faze = 'cekej'; rekni(`Jsi na zastávce. Počkej tady na ${DRUH[j.druh]} ${j.linka}.`); vibruj(200); obrazovka(); obnovRealny(); return; }
    } else if (G.faze === 'jedes' && j) {
      const zb = zbyva();
      const casove = !j.zastavky && now > j.prij - 90_000;
      if ((zb <= 1 || casove) && !G.hlaseno['vystup' + G.i] && (now > (G.odjelZ || 0) + 20_000)) {
        G.hlaseno['vystup' + G.i] = 1; G.faze = 'vystupuj'; vibruj([400, 200, 400, 200, 400]);
        rekni(`Příští zastávka je tvoje. ${jmeno(j.do)}. Připrav se k výstupu.`); obrazovka(); return;
      }
    } else if (G.faze === 'vystupuj' && j) {
      const d = ja ? vzd(ja, j.doXY) : null;
      if ((d != null && d < 80) || now > j.prij + 60_000) { dalsiUsek(); return; }
    } else if (G.faze === 'docile') {
      const d = ja ? vzd(ja, G.cil) : null;
      if (d != null && d < BLIZKO * 1.5) { hotovo(); return; }
    }
    if (prekresli || G.faze === 'nazast' || G.faze === 'docile' || G.faze === 'jedes') obrazovka(true);
  }

  // kolik zastávek zbývá do výstupu: podle polohy (nejbližší zastávka na trase) a podle času
  function zbyva() {
    const j = jizda(); if (!j.zastavky) return 99;
    const zs = j.zastavky, now = Date.now(), zp = (j.zp || 0) * 60_000;
    let iCas = 0; zs.forEach((s, i) => { if ((s.odj || s.prij || 0) + zp <= now) iCas = i; });
    let iGps = -1;
    if (ja && (ja.presnost || 999) < 150) { let bd = 1e9; zs.forEach((s, i) => { const d = vzd(ja, s); if (d < bd) { bd = d; iGps = i; } }); if (bd > 600) iGps = -1; }
    const i = Math.max(iCas, iGps);
    if (i !== G.posledniI) { G.posledniI = i; G.odjelZ = now; }
    return zs.length - 1 - i;
  }

  async function nastoupil() {
    const j = jizda(); G.faze = 'jedes'; G.odjelZ = Date.now();
    try {
      const t = await api.spoj(j.trip);
      const zs = t.zastavky.map(s => ({ ...s, ...bodXY(s.lat, s.lon) }));
      const iz = idxBlizko(zs, j.zXY), ik = idxBlizko(zs, j.doXY, iz + 1);
      j.zastavky = zs.slice(iz, ik + 1);
    } catch { j.zastavky = null; }
    rekni(`Jedeš. Vystupuješ v zastávce ${jmeno(j.do)}.`);
    obrazovka();
  }
  function idxBlizko(zs, b, od = 0) { let bi = od, bd = 1e12; for (let i = od; i < zs.length; i++) { const d = vzd(zs[i], b); if (d < bd) { bd = d; bi = i; } } return bi; }

  function dalsiUsek() {
    const j = jizda();
    U.sbirej([j.z, j.do]);
    G.i++;
    if (G.i < G.jizdy.length) { G.faze = 'nazast'; rekni(`Přestup. Teď jdi na zastávku ${jmeno(jizda().z)}.`); }
    else { G.faze = 'docile'; rekni(`Vystoupil jsi. Teď dojdi do cíle, ${jmeno(G.cil.n)}.`); }
    obrazovka();
  }

  function hotovo() {
    const nove = U.odznaky(['venku']); U.pridejBody(50);
    rekni('Jsi v cíli. Výborně!'); vibruj([200, 100, 200]);
    const cil = G.cil;
    ukonci(true);
    ui.otevri(`<h2>Jsi v cíli! 🎉</h2><p class="hvezdy">★★★</p><p class="smer">+50 bodů za cestu naostro – ${esc(jmeno(cil.n))}.</p>
      ${nove.length ? '<p class="odznak-novy">Nový odznak: Cestovatel naostro</p>' : ''}<button class="hlavni" data-a="ok">Hotovo</button>`, el => el.querySelector('[data-a=ok]').onclick = () => zobraz());
  }

  /* ---------- obrazovky ---------- */
  function obrazovka(jenAktualizace) {
    if (!G) return;
    const j = jizda(), f = G.faze;
    const kroky = ['nazast', 'cekej', 'prijizdi', 'jedes', 'vystupuj'];
    const k = f === 'docile' ? 5 : kroky.indexOf(f);
    const tecky = [0, 1, 2, 3, 4].map(i => `<span class="tecka ${i < k ? 'hotovo' : i === k ? 'ted' : ''}"></span>`).join('');
    const hlava = `<div class="venku-hlava">${tecky}<button class="mala" data-a="hlas">${U.data().nastaveni.hlas ? '🔊' : '🔇'}</button><button class="mala" data-a="konec">Ukončit</button></div>`;
    let h = '';
    if (f === 'nazast') {
      const d = ja ? vzd(ja, j.zXY) : null, s = ja ? smer(ja, j.zXY) : null;
      h = `<div class="velka"><div class="sipka" style="transform:rotate(${s ? s.deg : 0}deg)">↑</div><div><h2>Jdi na zastávku</h2><p class="smer"><b>${esc(jmeno(j.z))}</b></p>
        <p>${d != null ? `Ještě <b>${Math.round(d)} m</b> směrem na ${s.slovo} · asi ${chuzeMin(d)} min` : 'Čekám na polohu…'}</p></div></div>
        <p class="smer">Spoj ${odznak(j.linka, j.druh)} odjíždí v <b>${hhmm(j.odj)}</b>${j.nast ? `, nástupiště ${esc(j.nast)}` : ''}.</p>
        <p class="tip">Dívej se kolem sebe, ne do telefonu. Přecházej jen na přechodu.</p>
        <button class="druhe" data-a="jsem">Už jsem na zastávce</button>`;
    } else if (f === 'cekej') {
      h = `<div class="velka"><svg class="maskot" viewBox="0 0 80 80" aria-hidden="true"><use href="#maskot"/></svg><div><h2>Jsi na zastávce. Počkej tady.</h2>
        <p class="smer">${j.nast ? `Stoupni si k nástupišti ${esc(j.nast)}, kousek od kraje.` : 'Stoupni si kousek od kraje chodníku.'}</p></div></div>
        <div class="odjezd">${odznak(j.linka, j.druh)} <span>směr <b>${esc(jmeno(j.smer))}</b></span><span class="velky-cas" id="odpocet">…</span></div>
        <p class="smer">${j.zp ? `<span class="pozde">zpoždění ${j.zp} min</span>` : j.zp === 0 ? '<span class="vcas">jede včas</span>' : ''} · odjezd ${hhmm(j.odj)}</p>
        ${pojem(j.zp ? 'zpozdeni' : 'nastupiste')}`;
    } else if (f === 'prijizdi') {
      vibruj([300, 150, 300]);
      rekni(`Přijíždí tvůj ${DRUH[j.druh]}. Linka ${j.linka}, směr ${jmeno(j.smer)}. Zkontroluj číslo a směr.`);
      h = `<div class="prijezd-scena" aria-hidden="true"><div class="vuz ${j.druh}"><span>${esc(j.linka)} · ${esc(jmeno(j.smer)).slice(0, 18)}</span></div><div class="sloupek">Z</div></div>
        <h2>Přijíždí tvůj ${DRUH[j.druh]}!</h2><p>Než nastoupíš, zkontroluj:</p>
        <ul class="kontrola"><li>číslo linky <b>${odznak(j.linka, j.druh)}</b></li><li>směr <b>${esc(jmeno(j.smer))}</b></li></ul>
        <button class="hlavni" data-a="nastoupil">Nastoupil(a) jsem</button><button class="druhe" data-a="ujel">Ujel mi – najdi jiné spojení</button>`;
    } else if (f === 'jedes') {
      const zs = j.zastavky, zb = zbyva();
      h = `<h2>Jedeš: ${odznak(j.linka, j.druh)}</h2><p class="smer">Vystupuješ v zastávce <b>${esc(jmeno(j.do))}</b>${zs ? ` – ještě <b>${zb}</b> ${zb === 1 ? 'zastávka' : zb > 1 && zb < 5 ? 'zastávky' : 'zastávek'}` : ''} · příjezd ${hhmm(j.prij)}</p>
        ${zs ? `<ol class="zastavky-jizda">${zs.map((s, i) => `<li class="${i < zs.length - 1 - zb ? 'hotovo' : i === zs.length - 1 - zb ? 'ted' : ''} ${i === zs.length - 1 ? 'vystup' : ''}">${esc(jmeno(s.n))}<small>${s.prij ? hhmm(s.prij) : ''}</small></li>`).join('')}</ol>` : ''}
        <p class="tip">Sedni si, nebo se pevně drž. Před výstupem tě upozorním.</p>
        <button class="druhe" data-a="vystoupil">Už jsem vystoupil(a)</button>`;
    } else if (f === 'vystupuj') {
      h = `<div class="vystup-alarm"><h2>Příští zastávka je tvoje!</h2><p><b>${esc(jmeno(j.do))}</b></p><p>Zmáčkni tlačítko STOP a připrav se u dveří. Vystup, až vozidlo zastaví.</p></div>
        ${pojem('zastavka_na_znameni')}<button class="hlavni" data-a="vystoupil">Vystoupil(a) jsem</button>`;
    } else if (f === 'docile') {
      const d = ja ? vzd(ja, G.cil) : null, s = ja ? smer(ja, G.cil) : null;
      h = `<div class="velka"><div class="sipka" style="transform:rotate(${s ? s.deg : 0}deg)">↑</div><div><h2>Dojdi do cíle</h2><p class="smer"><b>${esc(jmeno(G.cil.n))}</b></p>
        <p>${d != null ? `Ještě <b>${Math.round(d)} m</b> směrem na ${s.slovo}` : 'Čekám na polohu…'}</p></div></div>
        <button class="druhe" data-a="cil">Už jsem v cíli</button>`;
    }
    if (jenAktualizace && ui.aktualni() === 'venku-' + f) {
      if (h === G.posledniH) return;
      const o = document.getElementById('venku-obsah'); if (o) { G.posledniH = h; o.innerHTML = h; vazby(o); return; }
    }
    G.posledniH = h;
    ui.otevri(hlava + `<div id="venku-obsah">${h}</div>`, el => { vazby(el); ui.oznac('venku-' + f); });
    if (ja && (f === 'nazast' || f === 'docile' || f === 'jedes')) mapa.ukazBody([[ja.x, ja.y], f === 'docile' ? [G.cil.x, G.cil.y] : f === 'jedes' ? [j.doXY.x, j.doXY.y] : [j.zXY.x, j.zXY.y]], ui.vyska());
    if (f === 'cekej') aktualizujCas();
  }

  function vazby(el) {
    const on = (a, fn) => el.querySelectorAll(`[data-a=${a}]`).forEach(b => b.onclick = fn);
    on('konec', () => { if (confirmKonec()) ukonci(); });
    on('hlas', () => { U.nastav('hlas', !U.data().nastaveni.hlas); obrazovka(); });
    on('jsem', () => { G.faze = 'cekej'; obnovRealny(); obrazovka(); });
    on('nastoupil', nastoupil);
    on('ujel', () => { const c = G.cil; ukonci(true); planuj(c); });
    on('vystoupil', dalsiUsek);
    on('cil', hotovo);
  }
  const confirmKonec = () => true;

  return { zobraz, zCile: c => { ui.prepni('venku'); zobraz(c); }, bezi: () => !!G };
}
