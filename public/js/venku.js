// Hra venku: skutečná cesta s živým vedením.
// Na zastávku → čekej → přijíždí → jedeš → vystupuj → (přestup | do cíle) → hotovo.
// Poloha hráče (GPS) zůstává jen v zařízení; na server jde jen zastávka, spoj a cíl (veřejné místo nebo nejbližší zastávka).
import * as SD from './sdileni.js';
import qrcode from './vendor/qrcode.mjs';
import { jizdenkaTip, jizdenkaKontrola } from './jizdenky.js';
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
  // upozornění telefonu (i se zamčenou obrazovkou), jen když stránka není na očích – jinak stačí hlas a vibrace.
  // Nic se neposílá na server: oznámení vytváří přímo telefon.
  async function oznam(titulek, text, tag) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
      const r = await navigator.serviceWorker?.ready;
      if (r) r.showNotification(titulek, { body: text, tag: 'emhadecko-' + tag, renotify: true, icon: '/icon-192.png', badge: '/icon-192.png', vibrate: [300, 150, 300] });
      else new Notification(titulek, { body: text, tag: 'emhadecko-' + tag });
    } catch { /* oznámení nepodporována */ }
  }
  function povolOznameni() {
    try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* */ }
  }
  async function drzDisplej() {
    try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { /* nepodporováno */ }
  }
  /* ---------- připomínky: dítě odešlo z aplikace během cesty ---------- */
  // Stránka na pozadí běží jen omezeně (hlavně iPhone ji brzy uspí), proto: upozornění hned při odchodu,
  // pak opakovaně, dokud to telefon dovolí, a po návratu krátké shrnutí, kde dítě je a co ho čeká.
  let pripom = null, odesel = 0;
  function textPripominky() {
    if (!G) return 'Zkontroluj cestu.';
    const j = jizda();
    if (G.faze === 'pesky') return 'Jdeš pěšky do cíle. Otevři mapku a zkontroluj, kudy dál.';
    if (G.faze === 'nazast' && j) return `Jdeš na zastávku ${jmeno(j.z)}. Spoj ${j.linka} jede v ${hhmm(j.odj)}.`;
    if ((G.faze === 'cekej' || G.faze === 'prijizdi') && j) return `Čekáš na ${DRUH[j.druh]} ${j.linka}, odjezd v ${hhmm(j.odj)}. Otevři aplikaci, ať víš, kdy přijede.`;
    if ((G.faze === 'jedes' || G.faze === 'vystupuj') && j) { const m = Math.round((j.prij - Date.now()) / 60_000); return `Vystupuješ v zastávce ${jmeno(j.do)}${m > 0 ? ` za ${m} min` : ' už teď'}. Podívej se, kde jsi.`; }
    if (G.faze === 'docile') return `Dojdi do cíle, ${jmeno(G.cil.n)}. Podívej se na mapku.`;
    return 'Zkontroluj cestu – kde jsi? Podívej se na mapku.';
  }
  const TITULKY = ['Zkontroluj cestu!', 'Kde jsi? Podívej se na mapku', 'Hlídej, kdy vystoupit', 'Jsi pořád na trase?'];
  document.addEventListener('visibilitychange', () => {
    if (!G) return;
    if (document.visibilityState === 'hidden') {
      odesel = Date.now(); sdilej(true);
      oznam('Hra tě pořád vede', textPripominky(), 'pripominka');
      clearInterval(pripom); let n = 0;
      pripom = setInterval(() => {
        if (!G || document.visibilityState === 'visible') { clearInterval(pripom); return; }
        const j = jizda(), m = j ? (j.prij - Date.now()) / 60_000 : 99;
        if (G.faze === 'jedes' && m < 4 && !G.hlaseno['pr-vystup' + G.i]) { G.hlaseno['pr-vystup' + G.i] = 1; oznam('Za chvíli vystupuješ!', textPripominky(), 'pripominka'); return; }
        oznam(TITULKY[++n % TITULKY.length], textPripominky(), 'pripominka');
      }, 90_000);
    } else {
      clearInterval(pripom); drzDisplej(); sdilej(true);
      if (odesel && Date.now() - odesel > 20_000) rekni('Vítej zpátky. ' + textPripominky());
      odesel = 0;
    }
  });

  /* ---------- sdílení cesty s rodičem (šifrovaně, jen během cesty) ---------- */
  let sdil = SD.ulozene(), posledniSdileni = 0, posledniFaze = '';
  function stavProRodice(faze) {
    const j = G && jizda(), [clat, clon] = G ? P().ll(G.cil.x, G.cil.y) : [0, 0];
    return {
      t: Date.now(), faze: faze || (G ? G.faze : 'konec'), otevreno: document.visibilityState === 'visible',
      cil: G ? { n: jmeno(G.cil.n), lat: +clat.toFixed(5), lon: +clon.toFixed(5) } : null,
      ja: ja ? { lat: +ja.lat.toFixed(5), lon: +ja.lon.toFixed(5), p: Math.round(ja.presnost || 0), t: ja.t } : null,
      spoj: j ? { linka: j.linka, druh: j.druh, smer: j.smer, z: j.z, do: j.do, odj: j.odj, prij: j.prij, zp: j.zp ?? null, trip: j.trip } : null,
      pesky: G && G.pesky ? { zbyva: Math.round((stavPesky() || { zbyva: G.pesky.delka }).zbyva) } : null,
    };
  }
  function sdilej(hned, faze, konec) {
    if (!sdil) return;
    const f = faze || (G && G.faze) || '';
    if (!hned && f === posledniFaze && Date.now() - posledniSdileni < 20_000) return;
    posledniSdileni = Date.now(); posledniFaze = f;
    SD.posli(sdil, stavProRodice(faze), konec).catch(() => {});
  }
  function konecSdileni(faze) {
    if (!sdil) return;
    sdilej(true, faze, true);
    sdil = null; SD.zapomen();
  }
  function ukazSdileni() {
    if (!sdil) { sdil = SD.novy(); SD.uloz(sdil); }
    sdilej(true);
    const url = SD.odkaz(sdil);
    let svg = '';
    try { const q = qrcode(0, 'M'); q.addData(url); q.make(); svg = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); } catch { /* bez QR */ }
    ui.otevri(`<h2>👪 Sdílet cestu s rodičem</h2>
      <p class="smer">Ať rodič naskenuje tenhle kód svým telefonem (fotoaparátem).</p>
      <div class="qr-sdileni">${svg}</div>
      <button class="druhe" data-a="odkaz">Poslat odkaz rodiči</button>
      <p class="tip">Rodič uvidí, kde jsi a jakým spojem jedeš – <b>jen během téhle cesty</b>. Poloha je zašifrovaná, server ji nepřečte a po cestě se smaže. Kód a odkaz dej jen rodičům.</p>
      <button class="hlavni" data-a="zpet">Pokračovat v cestě</button><button class="druhe" data-a="stop">Přestat sdílet</button>`, el => {
      el.querySelector('[data-a=zpet]').onclick = () => obrazovka();
      el.querySelector('[data-a=stop]').onclick = () => { const s = sdil; sdil = null; SD.zapomen(); if (s) SD.smaz(s); ui.hlaska('Sdílení s rodičem je vypnuté.'); obrazovka(); };
      el.querySelector('[data-a=odkaz]').onclick = async () => {
        try { if (navigator.share) { await navigator.share({ title: 'emhadecko – kde je dítě', url }); return; } } catch { return; }
        try { await navigator.clipboard.writeText(url); ui.hlaska('Odkaz je zkopírovaný – pošli ho rodiči.'); } catch { ui.hlaska(url); }
      };
    });
    ui.oznac('venku-sdileni');
  }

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
      <p class="pozn">Tvoje přesná poloha zůstává jen v telefonu.</p>`, el => {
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
    if (!svet.bounds || !svet.naMape(me.x, me.y)) {
      ui.otevri(`<h2>Jsi mimo mapu</h2><p class="pozn">Hra venku zatím funguje jen v okresech Kutná Hora a Kolín a v Chvaleticích a Kojicích.</p><button class="druhe" data-a="z">Zpět</button>`, el => el.querySelector('[data-a=z]').onclick = () => zobraz()); return;
    }
    const dCil = vzd(me, cil);
    if (dCil < 150) { ui.otevri(`<h2>Už jsi skoro tam</h2><p class="pozn">Cíl je od tebe jen ${Math.round(dCil)} m. Rozhlédni se kolem sebe.</p><button class="druhe" data-a="z">Zpět</button>`, el => el.querySelector('[data-a=z]').onclick = () => zobraz()); return; }
    const okoli = nejblizsi(svet, me, 1, 1500);
    if (!okoli.length) { nabidniPesky(cil, me, 'Do 1,5 km od tebe není žádná zastávka.'); return; }
    const start = okoli[0].z, chuze = chuzeMin(okoli[0].d);
    const cilVer = cil.vlastni ? nejblizsi(svet, cil, 1, 3000)[0]?.z : (() => { const [lat, lon] = P().ll(cil.x, cil.y); return { lat, lon }; })();
    if (!cilVer) { nabidniPesky(cil, me, 'U cíle není žádná zastávka.'); return; }
    let r;
    try { r = await api.plan(start, cilVer, Date.now() + chuze * 60_000); } catch (e) { nabidniPesky(cil, me, e.message); return; }
    const moznosti = r.spojeni.filter(s => s.odj >= Date.now() - 60_000).slice(0, 4);
    if (!moznosti.length) { nabidniPesky(cil, me, 'V nejbližší době tam nic nejede.'); return; }
    // pěšky jako možnost, když je cíl blízko (odhad ze vzdušné vzdálenosti, skutečná trasa se najde po výběru)
    const pesMin = chuzeMin(dCil * 1.3), prvniPrij = Math.min(...moznosti.map(s => s.prij));
    const pesOk = dCil <= 2500, pesLepsi = pesOk && Date.now() + pesMin * 60_000 <= prvniPrij;
    const pesBtn = pesOk ? `<button data-a="pesky" class="${pesLepsi ? 'doporuceno' : ''}"><span class="cas">🚶</span><b>Pěšky${pesLepsi ? ' – nejrychleji' : ''}</b><small>asi ${pesMin} min, bez jízdenky</small></button>` : '';
    ui.otevri(`<h2>Kam: ${esc(jmeno(cil.n))}</h2><p class="smer">Nejbližší zastávka: ${esc(jmeno(start.n))} (${chuze} min pěšky). Vyber spojení:</p>
      <div class="volby">${pesLepsi ? pesBtn : ''}${moznosti.map((s, i) => `<button data-i="${i}"><span class="cas">${hhmm(s.useky.find(u => !u.pesky).odj)}</span><b>${s.useky.filter(u => !u.pesky).map(u => odznak(u.linka, u.druh)).join(' → ')}</b><small>v cíli ${hhmm(s.prij)}${s.prestupy ? `, ${s.prestupy}× přestup` : ''}</small></button>`).join('')}</div>
      ${pesLepsi ? '' : pesBtn}<button class="druhe" data-a="z">Zpět</button>`, el => {
      el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => zacni(moznosti[+b.dataset.i], cil, me));
      const pb = el.querySelector('[data-a=pesky]'); if (pb) pb.onclick = () => nabidniPesky(cil, me, null);
      el.querySelector('[data-a=z]').onclick = () => zobraz();
    });
  }

  /* ---------- pěšky: když spoj nejede, nebo je pěšky rychleji ---------- */
  // Soukromí: místo, kde hráč stojí, i jeho vlastní místa (domov…) se posílají jen zaokrouhlená na ~200 m;
  // k začátku modré trasy dovede hráče šipka přímo v telefonu.
  async function nabidniPesky(cil, me, duvod) {
    ui.otevri(`<h2>Hledám cestu pěšky…</h2><p class="smer">${duvod ? esc(duvod) : 'Počítám trasu.'}</p>`);
    const [clat, clon] = P().ll(cil.x, cil.y);
    const z = api.zaokrouhli(me.lat, me.lon), k = cil.vlastni ? api.zaokrouhli(clat, clon) : { lat: clat, lon: clon };
    let t = null, chyba = '';
    if (vzd(me, cil) > 7000) chyba = 'Cíl je moc daleko na cestu pěšky.';
    else { try { t = (await api.pesky(z, k)).trasa; } catch (e) { chyba = e.message; } }
    const zpet = el => { const b = el.querySelector('[data-a=z]'); if (b) b.onclick = () => zobraz(); };
    if (!t) { ui.otevri(`<h2>${duvod ? 'Spojem to teď nejde' : 'Pěšky to nejde najít'}</h2>${duvod ? `<p class="pozn">${esc(duvod)}</p>` : ''}<p class="pozn">${esc(chyba || 'Pěší trasu se nepodařilo najít.')} Požádej dospělého, ať tě doveze.</p><button class="druhe" data-a="z">Zpět</button>`, zpet); return; }
    const min = Math.max(1, Math.round(t.sekund / 60)), km = (t.metru / 1000).toFixed(1).replace('.', ',');
    const daleko = min > 60;
    const pts = bodyTrasy(t);
    mapa.trasy = [{ pts, barva: C.modra, sirka: 6, carky: true, sipky: true }];
    mapa.body = [{ ...cil, typ: 'cil', text: jmeno(cil.n) }, { ...me, typ: 'ja' }];
    mapa.ukazBody([[me.x, me.y], ...pts.filter((_, i) => i % 5 === 0), [cil.x, cil.y]], 330);
    ui.otevri(`<h2>${duvod ? 'Dnes to spojem nejde' : 'Pěšky do cíle'}</h2>${duvod ? `<p class="pozn">${esc(duvod)}</p>` : ''}
      <p class="smer">Pěšky jsi tam za <b>${min} min</b> (${km} km).</p>
      ${daleko ? '<p class="chyba">To je dlouhá cesta. Jdi jen s dospělým, nebo ať tě někdo doveze.</p>' : ''}
      <p class="tip">Půjdeš po modré tečkované čáře. Před každou odbočkou ti řeknu, kam zahnout.</p>
      <button class="hlavni" data-a="jdu">Jdu pěšky</button><button class="druhe" data-a="z">${duvod ? 'Najít spoj později' : 'Zpět'}</button>`, el => {
      zpet(el); el.querySelector('[data-a=jdu]').onclick = () => zacniPesky(t, cil, me, pts);
    });
  }
  function bodyTrasy(t) { try { return decode(t.g, t.pr).map(q => [P().x(q[1]), P().y(q[0])]); } catch { return []; } }

  function zacniPesky(t, cil, me, pts) {
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const blizkyIdx = (x, y) => { let bi = 0, bd = Infinity; pts.forEach(([px, py], i) => { const d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; };
    const kroky = t.kroky.map(k => { const b = bodXY(k.lat, k.lon); return { ...k, ...b, s: cum[blizkyIdx(b.x, b.y)] }; });
    G = { pesky: { pts, cum, kroky, delka: cum[cum.length - 1] || t.metru, metru: t.metru, sekund: t.sekund }, cil: { ...cil }, jizdy: [], i: 0, faze: 'pesky', hlaseno: {}, timer: null };
    mapa.trasy = [{ pts, barva: C.modra, sirka: 6, carky: true, sipky: true }];
    mapa.body = [{ ...G.cil, typ: 'cil', text: jmeno(cil.n) }, ...(ja ? [{ ...ja, typ: 'ja' }] : [])];
    mapa.sledovany = null; mapa.onFrame = null;
    sleduj(); drzDisplej(); povolOznameni();
    if (me) ja = ja || me;
    rekni(`Jdeme pěšky do cíle, ${jmeno(cil.n)}. Jdi po modré čáře.`);
    krok(true);
  }
  const OTOCKA = {
    start: ['↑', 'vyraz'], rovne: ['↑', 'pokračuj rovně'], 'mirne-vlevo': ['↖', 'mírně doleva'], 'mirne-vpravo': ['↗', 'mírně doprava'],
    vlevo: ['↰', 'zahni doleva'], vpravo: ['↱', 'zahni doprava'], 'ostre-vlevo': ['↶', 'ostře doleva'], 'ostre-vpravo': ['↷', 'ostře doprava'],
  };
  const zaokrM = m => m >= 100 ? Math.round(m / 50) * 50 : Math.max(10, Math.round(m / 10) * 10);
  // kde na trase hráč je a co ho čeká
  function stavPesky() {
    const T = G.pesky; if (!ja) return null;
    let bi = 0, bd = Infinity; T.pts.forEach(([x, y], i) => { const d = (x - ja.x) ** 2 + (y - ja.y) ** 2; if (d < bd) { bd = d; bi = i; } });
    const ujito = T.cum[bi], mimo = Math.sqrt(bd);
    const dalsi = T.kroky.find(k => k.otocka !== 'start' && k.s > ujito + 5) || null;
    return { ujito, mimo, zbyva: Math.max(0, T.delka - ujito), dalsi, doOtocky: dalsi ? dalsi.s - ujito : null, naZacatku: bi === 0 && mimo > 40 };
  }
  function krokPesky() {
    const st = stavPesky(); if (!st) return;
    if (vzd(ja, G.cil) < BLIZKO || (st.zbyva < 25 && st.mimo < 50)) { hotovo(true); return; }
    const k = st.dalsi, id = k ? k.s : 'x';
    if (k && st.mimo < 60) {
      const [, slovo] = OTOCKA[k.otocka] || OTOCKA.rovne, ul = k.ulice ? ` do ulice ${k.ulice}` : '';
      if (st.doOtocky <= 60 && st.doOtocky > 20 && !G.hlaseno['p60' + id]) { G.hlaseno['p60' + id] = 1; rekni(`Za ${zaokrM(st.doOtocky)} metrů ${slovo}${ul}.`); }
      if (st.doOtocky <= 15 && !G.hlaseno['p0' + id]) { G.hlaseno['p0' + id] = 1; rekni(`Teď ${slovo}${ul}.`); vibruj([200, 100, 200]); oznam(`Teď ${slovo}`, k.ulice || 'Jdi po modré čáře.', 'pesky'); }
    }
    if (st.mimo > 70 && Date.now() - (G.mimoHlaseno || 0) > 60_000) { G.mimoHlaseno = Date.now(); rekni('Jsi mimo modrou čáru. Vrať se na ni.'); vibruj(400); }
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
    sleduj(); drzDisplej(); povolOznameni();
    if (me) ja = ja || me;
    G.timer = setInterval(obnovRealny, 30_000);
    rekni(`Jdeme na zastávku ${jmeno(jizdy[0].z)}.`);
    krok(true);
  }

  function ukonci(hotovo, zachovatSdileni) {
    if (!zachovatSdileni) konecSdileni(hotovo ? 'cil' : 'ukonceno');
    clearInterval(pripom);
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
    if (G.faze === 'pesky') { if (ja) krokPesky(); if (G) obrazovka(!prekresli); return; }
    const j = jizda(), now = Date.now();
    if (G.faze === 'nazast' && j) {
      const d = ja ? vzd(ja, j.zXY) : null;
      if (d != null && d < Math.max(BLIZKO, Math.min(80, (ja.presnost || 0)))) { G.faze = 'cekej'; rekni(`Jsi na zastávce. Počkej tady na ${DRUH[j.druh]} ${j.linka}.`); vibruj(200); oznam('Jsi na zastávce', `Počkej tady na ${DRUH[j.druh]} ${j.linka}.`, 'zastavka'); obrazovka(); obnovRealny(); return; }
    } else if (G.faze === 'jedes' && j) {
      const zb = zbyva();
      const casove = !j.zastavky && now > j.prij - 90_000;
      if ((zb <= 1 || casove) && !G.hlaseno['vystup' + G.i] && (now > (G.odjelZ || 0) + 20_000)) {
        G.hlaseno['vystup' + G.i] = 1; G.faze = 'vystupuj'; vibruj([400, 200, 400, 200, 400]); oznam('Příští zastávka je tvoje!', `${jmeno(j.do)} – připrav se k výstupu.`, 'vystup');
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

  function hotovo(pesky) {
    pesky = pesky === true || !!(G && G.pesky);
    const nove = U.odznaky([pesky ? 'pesky' : 'venku']), body = pesky ? 20 : 50; U.pridejBody(body);
    rekni('Jsi v cíli. Výborně!'); vibruj([200, 100, 200]);
    const cil = G.cil;
    ukonci(true);
    ui.otevri(`<h2>Jsi v cíli! 🎉</h2><p class="hvezdy">★★★</p><p class="smer">+${body} bodů za cestu ${pesky ? 'pěšky' : 'naostro'} – ${esc(jmeno(cil.n))}.</p>
      ${nove.length ? `<p class="odznak-novy">Nový odznak: ${pesky ? 'Pěšák' : 'Cestovatel naostro'}</p>` : ''}<button class="hlavni" data-a="ok">Hotovo</button>`, el => el.querySelector('[data-a=ok]').onclick = () => zobraz());
  }

  /* ---------- obrazovky ---------- */
  function obrazovka(jenAktualizace) {
    if (!G) return;
    sdilej(false);
    if (jenAktualizace && ui.aktualni() === 'venku-sdileni') return;   // rodič právě skenuje QR kód
    const j = jizda(), f = G.faze;
    const kroky = ['nazast', 'cekej', 'prijizdi', 'jedes', 'vystupuj'];
    const k = f === 'docile' ? 5 : kroky.indexOf(f);
    const tecky = G.pesky ? '<span class="pesi-stitek">🚶 pěšky</span>' : [0, 1, 2, 3, 4].map(i => `<span class="tecka ${i < k ? 'hotovo' : i === k ? 'ted' : ''}"></span>`).join('');
    const hlava = `<div class="venku-hlava">${tecky}<button class="mala ${sdil ? 'sdilim' : ''}" data-a="rodic" title="Sdílet cestu s rodičem">${sdil ? '👪 sdílím' : '👪'}</button><button class="mala" data-a="hlas">${U.data().nastaveni.hlas ? '🔊' : '🔇'}</button><button class="mala" data-a="konec">Ukončit</button></div>`;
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
        <p class="smer">${j.druh === 'vlak' ? `${j.nast ? `Jdi k nástupišti / koleji ${esc(j.nast)}. ` : ''}Stůj za vyznačenou čárou, dál od kraje nástupiště.` : j.nast ? `Stoupni si k nástupišti ${esc(j.nast)}, kousek od kraje.` : 'Stoupni si kousek od kraje chodníku.'}</p></div></div>
        <div class="odjezd">${odznak(j.linka, j.druh)} <span>směr <b>${esc(jmeno(j.smer))}</b></span><span class="velky-cas" id="odpocet">…</span></div>
        <p class="smer">${j.zp ? `<span class="pozde">zpoždění ${j.zp} min</span>` : j.zp === 0 ? '<span class="vcas">jede včas</span>' : ''} · odjezd ${hhmm(j.odj)}</p>
        ${jizdenkaTip(j.druh)}${pojem(j.zp ? 'zpozdeni' : 'nastupiste')}`;
    } else if (f === 'prijizdi') {
      if (!jenAktualizace) {
        vibruj([300, 150, 300]);
        rekni(`Přijíždí tvůj ${DRUH[j.druh]}. Linka ${j.linka}, směr ${jmeno(j.smer)}. Zkontroluj číslo a směr.`);
        oznam(`Přijíždí tvůj ${DRUH[j.druh]}!`, `${j.linka} směr ${jmeno(j.smer)} – zkontroluj číslo a směr.`, 'prijezd');
      }
      h = `${scena(j.druh, j.linka, jmeno(j.smer))}
        <h2>Přijíždí tvůj ${DRUH[j.druh]}!</h2><p>Než nastoupíš, zkontroluj:</p>
        <ul class="kontrola"><li>číslo linky <b>${odznak(j.linka, j.druh)}</b></li><li>směr <b>${esc(jmeno(j.smer))}</b></li><li>${jizdenkaKontrola(j.druh)}</li></ul>
        <p class="tip">${j.druh === 'vlak' ? 'Počkej, až vlak úplně zastaví. Dveře se často otevírají tlačítkem – nejdřív nech lidi vystoupit.' : 'Nastupuj předními dveřmi, až autobus zastaví. Nejdřív nech lidi vystoupit.'}</p>
        <button class="hlavni" data-a="nastoupil">Nastoupil(a) jsem</button><button class="druhe" data-a="ujel">Ujel mi – najdi jiné spojení</button>`;
    } else if (f === 'jedes') {
      const zs = j.zastavky, zb = zbyva();
      h = `<h2>Jedeš: ${odznak(j.linka, j.druh)}</h2><p class="smer">Vystupuješ v zastávce <b>${esc(jmeno(j.do))}</b>${zs ? ` – ještě <b>${zb}</b> ${zb === 1 ? 'zastávka' : zb > 1 && zb < 5 ? 'zastávky' : 'zastávek'}` : ''} · příjezd ${hhmm(j.prij)}</p>
        ${zs ? `<ol class="zastavky-jizda">${zs.map((s, i) => `<li class="${i < zs.length - 1 - zb ? 'hotovo' : i === zs.length - 1 - zb ? 'ted' : ''} ${i === zs.length - 1 ? 'vystup' : ''}">${esc(jmeno(s.n))}<small>${s.prij ? hhmm(s.prij) : ''}</small></li>`).join('')}</ol>` : ''}
        <p class="tip">Sedni si, nebo se pevně drž. Před výstupem tě upozorním.</p>
        <button class="druhe" data-a="vystoupil">Už jsem vystoupil(a)</button>`;
    } else if (f === 'vystupuj') {
      h = `<div class="vystup-alarm"><h2>Příští zastávka je tvoje!</h2><p><b>${esc(jmeno(j.do))}</b></p><p>${j.druh === 'vlak' ? 'Vezmi si věci a jdi ke dveřím. Až vlak zastaví, otevři dveře tlačítkem. Na zastávce na znamení zmáčkni tlačítko u dveří včas.' : 'Zmáčkni tlačítko STOP a připrav se u dveří. Vystup, až autobus zastaví.'}</p></div>
        ${pojem('zastavka_na_znameni')}<button class="hlavni" data-a="vystoupil">Vystoupil(a) jsem</button>`;
    } else if (f === 'pesky') {
      const st = stavPesky(), T = G.pesky;
      if (!st) h = `<div class="pesi-pokyn"><span class="pesi-sipka">…</span><div><b>Čekám na polohu</b><small>Povol polohu v prohlížeči.</small></div></div>`;
      else if (st.mimo > 40 && (st.naZacatku || st.mimo > 70)) {
        const sx = smer(ja, { x: T.pts[0][0], y: T.pts[0][1] }), cilBod = st.naZacatku ? { x: T.pts[0][0], y: T.pts[0][1] } : null;
        const s2 = cilBod ? sx : null;
        h = `<div class="pesi-pokyn"><span class="pesi-sipka" style="transform:rotate(${s2 ? s2.deg : 0}deg)">↑</span><div><b>${st.naZacatku ? 'Dojdi na modrou čáru' : 'Vrať se na modrou čáru'}</b><small>${st.naZacatku ? `asi ${zaokrM(st.mimo)} m směrem na ${sx.slovo}` : `jsi ${zaokrM(st.mimo)} m mimo trasu`}</small></div></div>`;
      } else if (st.dalsi) {
        const [zn, slovo] = OTOCKA[st.dalsi.otocka] || OTOCKA.rovne;
        h = `<div class="pesi-pokyn"><span class="pesi-sipka">${zn}</span><div><b>Za ${zaokrM(st.doOtocky)} m ${slovo.replace('zahni ', '')}</b><small>${st.dalsi.ulice ? `ulice ${esc(st.dalsi.ulice)}` : 'jdi po modré čáře'}</small></div></div>`;
      } else h = `<div class="pesi-pokyn"><span class="pesi-sipka">🏁</span><div><b>Rovně až do cíle</b><small>${esc(jmeno(G.cil.n))}</small></div></div>`;
      const zb = st ? st.zbyva : T.delka;
      h += `<div class="pesi-cisla"><div><b>${zb >= 1000 ? (zb / 1000).toFixed(1).replace('.', ',') + ' km' : zaokrM(zb) + ' m'}</b><small>zbývá</small></div><div><b>${chuzeMin(zb)} min</b><small>pěšky</small></div></div>
        <p class="tip">${['Přecházej jen na přechodu a rozhlédni se vlevo, vpravo a znovu vlevo.', 'Dívej se kolem sebe, ne do telefonu – co dál, ti řeknu nahlas.', 'Kde není chodník, jdi po levé straně proti autům.'][Math.floor(Date.now() / 20000) % 3]}</p>
        <button class="druhe" data-a="cil">Už jsem v cíli</button>`;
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
    if (ja && f === 'pesky' && !jenAktualizace) { const st = stavPesky(); mapa.ukazBody([[ja.x, ja.y], st && st.dalsi ? [st.dalsi.x, st.dalsi.y] : [G.cil.x, G.cil.y]], ui.vyska()); }
    if (ja && (f === 'nazast' || f === 'docile' || f === 'jedes')) mapa.ukazBody([[ja.x, ja.y], f === 'docile' ? [G.cil.x, G.cil.y] : f === 'jedes' ? [j.doXY.x, j.doXY.y] : [j.zXY.x, j.zXY.y]], ui.vyska());
    if (f === 'cekej') aktualizujCas();
  }

  function vazby(el) {
    const on = (a, fn) => el.querySelectorAll(`[data-a=${a}]`).forEach(b => b.onclick = fn);
    on('konec', () => { if (confirmKonec()) ukonci(); });
    on('rodic', ukazSdileni);
    on('hlas', () => { U.nastav('hlas', !U.data().nastaveni.hlas); obrazovka(); });
    on('jsem', () => { G.faze = 'cekej'; obnovRealny(); obrazovka(); });
    on('nastoupil', nastoupil);
    on('ujel', () => { const c = G.cil; sdilej(true, 'hleda'); ukonci(true, true); planuj(c); });
    on('vystoupil', dalsiUsek);
    on('cil', () => hotovo());
  }
  const confirmKonec = () => confirm('Opravdu chceš cestu ukončit?');

  // spoj vybraný v jízdním řádu na mapě: rovnou do hry venku (od cesty na zastávku)
  function jedSpojem(spojeni, cil) {
    if (G) { ui.hlaska('Nejdřív dokonči nebo ukonči cestu venku.'); ui.prepni('venku'); return; }
    ui.prepni('venku');
    zacni(spojeni, cil, ja);
  }
  return { zobraz, zCile: c => { ui.prepni('venku'); zobraz(c); }, jedSpojem, bezi: () => !!G };
}

/* ---------- obrázek přijíždějícího spoje: autobus u sloupku zastávky, vlak u nástupiště ---------- */
function scena(druh, linka, smer) {
  const t = esc(`${linka} · ${String(smer || '').slice(0, 16)}`);
  if (druh === 'vlak') return `<div class="prijezd-scena vlak" aria-hidden="true"><svg viewBox="0 0 360 130" preserveAspectRatio="xMidYMax slice">
    <rect width="360" height="70" fill="#cfe9fb"/><rect y="70" width="360" height="60" fill="#c9c0ae"/>
    <g fill="#8a6f52">${Array.from({ length: 24 }, (_, i) => `<rect x="${i * 16}" y="96" width="7" height="14" rx="1"/>`).join('')}</g>
    <rect y="98" width="360" height="3" fill="#6b7385"/><rect y="106" width="360" height="3" fill="#6b7385"/>
    <rect y="112" width="360" height="18" fill="#bdb4a2"/><rect y="112" width="360" height="3" fill="#f2f2f2"/>
    <g transform="translate(300 18)"><rect x="-2" y="0" width="4" height="52" fill="#6b7385"/><rect x="-34" y="-2" width="68" height="20" rx="4" fill="#2f5d9e" stroke="#fff" stroke-width="2"/><text x="0" y="12" font-family="Nunito" font-weight="800" font-size="11" fill="#fff" text-anchor="middle">NÁSTUPIŠTĚ</text></g>
    <g class="vuz-svg">
      ${[0, 1, 2].map(i => `<g transform="translate(${i * 102} 0)"><rect x="4" y="44" width="96" height="50" rx="${i === 2 ? 14 : 5}" style="fill:var(--vlak)" stroke="#5a4632" stroke-width="3"/>
        ${[0, 1, 2, 3].map(k => `<rect x="${12 + k * 21}" y="52" width="15" height="14" rx="3" fill="#dff1ff" stroke="#5a4632" stroke-width="1.5"/>`).join('')}
        <rect x="${i === 2 ? 70 : 44}" y="52" width="16" height="36" rx="2" fill="#ffd84d" stroke="#5a4632" stroke-width="1.5"/>
        <circle cx="24" cy="96" r="6" fill="#3a3a3a"/><circle cx="80" cy="96" r="6" fill="#3a3a3a"/></g>`).join('')}
      <path d="M250 44 l10 -12 h16 l6 12" fill="none" stroke="#5a4632" stroke-width="2.5"/>
      <rect x="208" y="70" width="88" height="14" rx="3" fill="#2b2b2b"/><text x="252" y="81" font-family="Nunito" font-weight="800" font-size="10" fill="#ffd84d" text-anchor="middle">${t}</text>
      <circle cx="300" cy="86" r="3.5" fill="#fff6a8"/>
    </g></svg></div>`;
  const barva = druh === 'mhd' ? 'var(--mhd)' : 'var(--bus)';
  return `<div class="prijezd-scena bus" aria-hidden="true"><svg viewBox="0 0 360 130" preserveAspectRatio="xMidYMax slice">
    <rect width="360" height="78" fill="#cfe9fb"/><rect y="78" width="360" height="30" fill="#a9a9b3"/>
    <g fill="#fff">${Array.from({ length: 9 }, (_, i) => `<rect x="${i * 44}" y="92" width="22" height="3"/>`).join('')}</g>
    <rect y="108" width="360" height="22" fill="#d6d6dc"/><rect y="106" width="360" height="4" fill="#8f8f99"/>
    <g transform="translate(318 30)"><rect x="-2" y="0" width="4" height="78" fill="#6b7385"/><circle cx="0" cy="2" r="15" fill="#ffd84d" stroke="#2f8a4a" stroke-width="4"/><text x="0" y="8" font-family="Nunito" font-weight="800" font-size="16" fill="#2f8a4a" text-anchor="middle">Z</text></g>
    <g class="vuz-svg">
      <rect x="10" y="36" width="190" height="62" rx="12" style="fill:${barva}" stroke="#5a4632" stroke-width="3"/>
      <path d="M200 48 q6 0 6 10 v30" fill="none" stroke="#5a4632" stroke-width="3"/>
      ${[0, 1, 2, 3, 4].map(k => `<rect x="${20 + k * 30}" y="44" width="24" height="20" rx="4" fill="#dff1ff" stroke="#5a4632" stroke-width="1.5"/>`).join('')}
      <rect x="172" y="44" width="22" height="44" rx="3" fill="#dff1ff" stroke="#5a4632" stroke-width="1.5"/><line x1="183" y1="44" x2="183" y2="88" stroke="#5a4632" stroke-width="1.5"/>
      <rect x="22" y="70" width="116" height="14" rx="3" fill="#2b2b2b"/><text x="80" y="81" font-family="Nunito" font-weight="800" font-size="10" fill="#ffd84d" text-anchor="middle">${t}</text>
      <circle cx="50" cy="100" r="11" fill="#3a3a3a" stroke="#9aa3b8" stroke-width="4"/><circle cx="160" cy="100" r="11" fill="#3a3a3a" stroke="#9aa3b8" stroke-width="4"/>
      <circle cx="198" cy="90" r="4" fill="#fff6a8"/>
    </g></svg></div>`;
}
