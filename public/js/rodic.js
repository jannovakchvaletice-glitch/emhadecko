// Stránka pro rodiče: šifrovaná poloha a stav cesty dítěte (jen během cesty, kterou dítě sdílí).
// Klíč je v adrese za znakem # – prohlížeč ho serveru neposílá. Stránka nic neukládá.
import { Svet } from './svet.js';
import { Provoz } from './provoz.js';
import { vytvorMapu } from './mapa.js';
import * as SD from './sdileni.js';
import { esc, jmeno, hhmm } from './cesta.js';

const $ = id => document.getElementById(id);
const svet = new Svet(), provoz = new Provoz(svet), mapa = vytvorMapu($('mapa'), svet, provoz);
const sd = SD.zOdkazu(location.hash);
const DRUH = { vlak: 'vlakem', bus: 'autobusem', mhd: 'městským autobusem' };
const obsah = $('obsah');
let stav = null, prvni = true, timer = null;

const zaMin = ms => { const m = Math.round((Date.now() - ms) / 60_000); return m < 1 ? 'teď' : `před ${m} min`; };
const odznak = (l, d) => `<span class="linka ${d}">${esc(l)}</span>`;

function popis(s) {
  const j = s.spoj;
  switch (s.faze) {
    case 'nazast': return ['Jde na zastávku', j ? `${esc(jmeno(j.z))} – pojede ${odznak(j.linka, j.druh)} v ${hhmm(j.odj)}` : ''];
    case 'cekej': return ['Čeká na zastávce', j ? `${esc(jmeno(j.z))} – ${odznak(j.linka, j.druh)} směr ${esc(jmeno(j.smer))}, odjezd ${hhmm(j.odj)}${j.zp ? ` (zpoždění ${j.zp} min)` : ''}` : ''];
    case 'prijizdi': return ['Spoj právě přijíždí', j ? `${odznak(j.linka, j.druh)} na zastávku ${esc(jmeno(j.z))}` : ''];
    case 'jedes': return [`Jede ${j ? DRUH[j.druh] || '' : ''}`, j ? `${odznak(j.linka, j.druh)} – vystupuje v zastávce <b>${esc(jmeno(j.do))}</b> v ${hhmm(j.prij)}${j.zp ? ` (zpoždění ${j.zp} min)` : ''}` : ''];
    case 'vystupuj': return ['Vystupuje', j ? `zastávka ${esc(jmeno(j.do))}` : ''];
    case 'docile': return ['Jde pěšky do cíle', s.cil ? esc(s.cil.n) : ''];
    case 'pesky': return ['Jde pěšky do cíle', `${s.cil ? esc(s.cil.n) : ''}${s.pesky ? ` – zbývá asi ${s.pesky.zbyva >= 1000 ? (s.pesky.zbyva / 1000).toFixed(1).replace('.', ',') + ' km' : s.pesky.zbyva + ' m'}` : ''}`];
    case 'hleda': return ['Hledá jiné spojení', 'Spoj mu ujel, vybírá další.'];
    case 'cil': return ['Je v cíli 🎉', s.cil ? esc(s.cil.n) : ''];
    case 'ukonceno': return ['Cestu ukončilo', 'Sdílení polohy skončilo.'];
    default: return ['Na cestě', ''];
  }
}

function vykresli() {
  if (!stav) return;
  const [nadpis, detail] = popis(stav);
  const t = stav.ja?.t || stav.t, stare = Date.now() - t > 3 * 60_000;
  const otevreno = stav.otevreno && Date.now() - stav.prijato < 90_000;
  const konec = stav.faze === 'cil' || stav.faze === 'ukonceno';
  const stitek = konec ? '' : !otevreno
    ? `<span class="stari zavrene">Aplikace dítěte je teď zavřená · poslední poloha ${zaMin(t)}</span>`
    : `<span class="stari ${stare ? 'stare' : ''}">poloha ${zaMin(t)}${stav.ja?.p ? ` · přesnost ±${stav.ja.p} m` : ''}</span>`;
  obsah.innerHTML = `<h2>${nadpis}</h2>${detail ? `<p class="smer">${detail}</p>` : ''}${stitek}
    ${stav.cil && !konec ? `<p class="pozn">Cíl cesty: ${esc(stav.cil.n)}</p>` : ''}
    <button class="druhe" data-a="konec">Ukončit sledování</button>`;
  obsah.querySelector('[data-a=konec]').onclick = ukoncit;
  $('pocet').textContent = konec ? 'cesta skončila' : 'sleduji cestu';
  // mapa: dítě (modrá tečka), cíl, spoj, kterým jede
  const P = svet.proj; if (!P) return;
  const body = [];
  if (stav.cil) body.push({ x: P.x(stav.cil.lon), y: P.y(stav.cil.lat), typ: 'cil', text: stav.cil.n });
  if (stav.ja) body.push({ x: P.x(stav.ja.lon), y: P.y(stav.ja.lat), typ: 'ja', presnost: stav.ja.p });
  mapa.body = body;
  mapa.sledovany = v => !!stav?.spoj?.trip && v.id === stav.spoj.trip;
  // poprvé rovnou na dítě (bez animace); střed posunutý nahoru nad panel se stavem
  if (prvni && stav.ja) { prvni = false; const pan = $('panel').getBoundingClientRect().height || 240; Object.assign(mapa.cam, { s: 0.5, x: P.x(stav.ja.lon), y: P.y(stav.ja.lat) + pan / 2 / 0.5 }); }
}

async function nacti() {
  try {
    const s = await SD.nacti(sd);
    if (!s) { stav = null; obsah.innerHTML = '<h2>Sdílení neběží</h2><p class="smer">Dítě zatím sdílení nezapnulo, nebo cesta už skončila a data se smazala.</p><p class="pozn">Stránka se sama obnovuje.</p>'; $('pocet').textContent = 'čekám na dítě'; return; }
    stav = s; vykresli();
  } catch (e) {
    if (!e.trvala) {   // výpadek sítě nebo serveru: nechat poslední polohu a zkoušet dál
      $('pocet').textContent = 'bez připojení – zkouším to znovu';
      if (!stav) obsah.innerHTML = '<h2>Bez připojení</h2><p class="smer">Stránka se sama obnoví, jakmile bude signál.</p>';
      return;
    }
    obsah.innerHTML = '<h2>Nedá se přečíst</h2><p class="smer">Odkaz je neúplný nebo neplatný. Naskenujte znovu QR kód z telefonu dítěte.</p>';
    clearInterval(timer);
  }
}
function ukoncit() {
  if (!confirm('Ukončit sledování? Polohu už neuvidíte. Dítě sdílení vypne ve hře tlačítkem 👪.')) return;
  clearInterval(timer); stav = null; mapa.body = [];
  SD.smaz(sd); history.replaceState(null, '', location.pathname);
  obsah.innerHTML = '<h2>Sledování ukončeno</h2><p class="smer">Data na serveru jsou smazaná.</p>';
}

$('plus').onclick = () => mapa.zoom(1.6);
$('minus').onclick = () => mapa.zoom(1 / 1.6);
$('cely').onclick = () => { if (stav?.ja) mapa.prelet(svet.proj.x(stav.ja.lon), svet.proj.y(stav.ja.lat), Math.max(mapa.cam.s, 0.5)); else mapa.fit(); };

async function start() {
  if (!sd) { obsah.innerHTML = '<h2>Kde je dítě</h2><p class="smer">Tuhle stránku otevřete naskenováním QR kódu v telefonu dítěte (Hra venku → 👪).</p>'; $('pocet').textContent = ''; }
  try { await svet.init(); } catch { $('pocet').textContent = 'Mapa se nenačetla.'; return; }
  mapa.start(); provoz.start();
  setInterval(() => { if (stav) vykresli(); }, 30_000);   // stáří polohy
  if (!sd) return;
  await nacti(); timer = setInterval(() => { if (document.visibilityState === 'visible') nacti(); }, 15_000);
}
window.emhBezi = true;   // všechny soubory se sešly (viz pojistka.js)
start();
