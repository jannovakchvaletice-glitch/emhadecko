// Plánovací hra: úkol „dostaň se z A do B“ nad skutečným jízdním řádem.
// Postup: zastávka → spoj z tabule odjezdů → zastávka výstupu → (přestup | pěšky do cíle) → vyhodnocení.
import { jizdenkaTip } from './jizdenky.js';
import * as api from './api.js';
import * as U from './ulozeni.js';
import { UROVNE, UKOLY, najdiMisto, ukolyZMist } from './ukoly.js';
import { POJMY, pojem } from './pojmy.js';
import { decode } from './geo.js';
import { C } from './styl.js';
import { chuzeMin, pesky, vzd, nejblizsi, dalsiCas, hhmm, kdy, esc, jmeno } from './cesta.js';

const DRUH = { vlak: 'vlak', bus: 'autobus', mhd: 'MHD' };
const BARVA = { vlak: C.vlak, bus: '#d99a1e', mhd: C.mhd };
const MAX_PESKY = 2500;     // dál už pěšky ne (vzdušnou čarou × oklika)
const PRESTUP_MIN = 2;      // na přestup aspoň 2 minuty

export function vytvorHru({ mapa, svet, ui, venku, onVolna }) {
  let S = null;

  const odznak = (l, d) => `<span class="linka ${d}">${esc(l)}</span>`;
  const bodLL = b => { const [lat, lon] = svet.proj.ll(b.x, b.y); return { lat, lon }; };
  // vlastní místo hráče se na server nikdy neposílá – nahradí ho nejbližší zastávka
  const verejnyBod = b => b.vlastni ? (nejblizsi(svet, b, 1, 3000)[0]?.z || b) : bodLL(b);

  function seznamUkolu() {
    const D = U.data(), hv = D.hvezdy;
    const vlastni = ukolyZMist(D.mista);
    const hotovo = u => (hv[u] || 0) > 0;
    const odemceno = l => l === 1 || UKOLY.filter(u => u.uroven === l - 1).filter(u => hotovo(u.id)).length >= 2 || l === 0;
    let h = `<h2>Hraj a uč se cestovat</h2><p class="smer">${D.body} bodů · ${Object.keys(hv).length} splněných úkolů · ${D.zastavky.length} zastávek ve sbírce</p>`;
    if (onVolna) h += `<h3 class="uroven">Jezdi sám</h3><p class="pozn">Řiď autobus po skutečných silnicích nebo vlak po skutečných kolejích. Na zastávkách nabírej cestující a vez je do jejich cíle. Začneš u zastávky nejblíž středu mapy.</p><div class="volna-start"><button class="hlavni" data-volna="bus">🚌 Autobus</button><button class="hlavni" data-volna="vlak">🚆 Vlak</button></div>`;
    for (const L of UROVNE) {
      const ok = odemceno(L.id);
      h += `<h3 class="uroven">${L.id}. ${esc(L.nazev)} ${ok ? '' : '<small>🔒 splň 2 úkoly z předchozí úrovně</small>'}</h3><p class="pozn">${esc(L.popis)}</p><div class="ukoly">`;
      for (const u of UKOLY.filter(x => x.uroven === L.id))
        h += `<button class="ukol" data-ukol="${u.id}" ${ok ? '' : 'disabled'}><b>${esc(u.nazev)}</b><span class="hv">${'★'.repeat(hv[u.id] || 0)}${'☆'.repeat(3 - (hv[u.id] || 0))}</span></button>`;
      h += '</div>';
    }
    h += `<h3 class="uroven">Moje cesty</h3>`;
    h += vlastni.length ? `<div class="ukoly">${vlastni.map(u => `<button class="ukol" data-ukol="${u.id}"><b>${esc(u.nazev)}</b><span class="hv">${'★'.repeat(hv[u.id] || 0)}</span></button>`).join('')}</div>`
      : `<p class="pozn">Přidej si v záložce <b>Já</b> aspoň dvě svá místa (domov, babička, škola…) a budeš tu mít cesty mezi nimi.</p>`;
    ui.otevri(h, el => { el.querySelectorAll('[data-ukol]').forEach(b => b.onclick = () => zacni([...UKOLY, ...vlastni].find(u => u.id === b.dataset.ukol))); el.querySelectorAll('[data-volna]').forEach(b => b.onclick = () => onVolna(b.dataset.volna)); });
    ui.naStranku();
    vycisti();
  }

  function vycisti() {
    mapa.trasy = []; mapa.body = []; for (const z of svet.stops) z.hra = false;
    mapa.onTap = null; S = null;
  }

  /* ---------- začátek úkolu ---------- */
  function zacni(u) {
    vycisti();
    const A = u.vlastni ? { x: u.am.x, y: u.am.y, n: u.am.nazev, vlastni: true } : najdiMisto(svet, u.a);
    const B = u.vlastni ? { x: u.bm.x, y: u.bm.y, n: u.bm.nazev, vlastni: true } : najdiMisto(svet, u.b);
    if (!A || !B) { ui.otevri(`<h2>${esc(u.nazev)}</h2><p class="pozn">Tohle místo teď v mapě nenacházím. Zkus jiný úkol.</p>`); return; }
    let start, deadline = null;
    if (u.cas.typ === 'ted') start = Date.now() + 60_000;
    else if (u.cas.typ === 'prijezd') { deadline = dalsiCas(u.cas.hhmm, u.cas.pracovni); start = deadline - 80 * 60_000; }
    else start = dalsiCas(u.cas.hhmm, u.cas.pracovni);
    S = { u, A, B, start, deadline, kroky: [], pos: { x: A.x, y: A.y, cas: start, n: A.n }, vzor: null };
    // vzorové řešení se hledá na pozadí (jeden dotaz, sdílená cache serveru)
    S.vzorP = api.plan(verejnyBod(A), verejnyBod(B), deadline || start, !!deadline).then(r => r.spojeni.filter(s => !u.zakaz || s.useky.every(x => x.pesky || x.druh !== u.zakaz))).catch(() => null);
    mapa.body = [{ ...A, typ: 'start', text: jmeno(A.n) }, { ...B, typ: 'cil', text: jmeno(B.n) }];
    mapa.ukazBody([[A.x, A.y], [B.x, B.y]], ui.vyska());
    mapa.onTap = tapVeHre;
    const casTxt = u.cas.typ === 'prijezd' ? `Musíš tam být nejpozději <b>${kdy(deadline)}</b>.` : u.cas.typ === 'ted' ? 'Hraje se <b>teď</b>, se skutečnými zpožděními.' : `Vyrážíš nejdřív <b>${kdy(start)}</b>.`;
    ui.otevri(`<h2>${esc(u.nazev)}</h2><p>${esc(u.text)}</p><p class="zadani">${casTxt}${u.zakaz ? `<br><b>Výluka:</b> ${u.zakaz === 'vlak' ? 'vlaky' : 'autobusy'} nejezdí.` : ''}</p>
      <div class="ab"><span class="pin start">A</span> ${esc(jmeno(A.n))}<br><span class="pin cil">B</span> ${esc(jmeno(B.n))}</div>
      <button class="hlavni" data-a="dal">Začít plánovat</button>${pojem(UROVNE.find(l => l.id === u.uroven)?.pojmy[0] || 'jizdni_rad')}`, el => { el.querySelector('[data-a=dal]').onclick = krokZastavka; });
  }

  function tapVeHre(hit) {
    if (!S) return;
    if (S.faze === 'zastavka' && hit && hit.typ === 'z') vyberZastavku(hit.z);
  }

  /* ---------- 1. zastávka ---------- */
  function krokZastavka() {
    S.faze = 'zastavka';
    const max = S.kroky.length ? 400 : 1500;
    const okoli = nejblizsi(svet, S.pos, 6, max);
    const zpet = S.kroky.length ? '' : '';
    const h = `<h2>${S.kroky.length ? 'Kde přestoupíš?' : 'Na kterou zastávku půjdeš?'}</h2>
      <p class="smer">${S.kroky.length ? `Jsi na zastávce ${esc(jmeno(S.pos.n))} (${hhmm(S.pos.cas)}). Vyber zastávku, odkud pojedeš dál.` : `Jsi u místa ${esc(jmeno(S.pos.n))}. Klepni na zastávku v seznamu nebo na mapě.`}</p>
      ${okoli.length ? `<div class="volby">${okoli.map((o, i) => `<button data-i="${i}"><span class="zn ${o.z.d.includes('vlak') ? 'vlak' : 'bus'}">${o.z.d.includes('vlak') ? 'vlak' : 'Z'}</span><b>${esc(jmeno(o.z.n))}</b><small>${o.d < 30 ? 'jsi tu' : `${chuzeMin(o.d)} min pěšky`}</small></button>`).join('')}</div>`
        : '<p class="pozn">V okolí není žádná zastávka.</p>'}
      ${pesky(vzd(S.pos, S.B)) <= MAX_PESKY ? `<button class="druhe" data-a="pesky">Dojdu do cíle pěšky (${chuzeMin(vzd(S.pos, S.B))} min)</button>` : ''}
      ${zpet}`;
    ui.otevri(h, el => {
      el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => vyberZastavku(okoli[+b.dataset.i].z));
      const p = el.querySelector('[data-a=pesky]'); if (p) p.onclick = vyhodnot;
    });
    mapa.ukazBody([[S.pos.x, S.pos.y], ...okoli.map(o => [o.z.x, o.z.y])], ui.vyska());
  }

  function vyberZastavku(z) {
    const d = vzd(S.pos, z);
    if (pesky(d) > (S.kroky.length ? 800 : 2500)) { ui.hlaska('Tahle zastávka je moc daleko. Vyber nějakou blíž.'); return; }
    for (const s of svet.stops) s.hra = false; z.hra = true;
    S.zast = z; S.chuze = d < 30 ? 0 : chuzeMin(d);
    if (d >= 30) mapa.trasy.push({ pts: [[S.pos.x, S.pos.y], [z.x, z.y]], barva: C.modra, sirka: 5, carky: true });
    S.naZastavce = S.pos.cas + S.chuze * 60_000 + (S.kroky.length ? PRESTUP_MIN * 60_000 - 60_000 : 0);
    krokOdjezd();
  }

  /* ---------- 2. spoj z tabule odjezdů ---------- */
  async function krokOdjezd() {
    S.faze = 'odjezd';
    const z = S.zast;
    ui.otevri(`<h2>${esc(jmeno(z.n))}</h2><p class="smer">Načítám jízdní řád…</p>`);
    let j;
    try { j = await api.odjezdy(z, S.u.cas.typ === 'ted' && !S.kroky.length ? null : S.naZastavce); }
    catch (e) { ui.otevri(`<h2>${esc(jmeno(z.n))}</h2><p class="pozn">${esc(e.message)}</p><button class="druhe" data-a="zpet">Vybrat jinou zastávku</button>`, el => el.querySelector('[data-a=zpet]').onclick = krokZastavka); return; }
    const list = j.odjezdy.filter(o => o.cas >= S.naZastavce - 30_000).slice(0, 10);
    S.tabule = list;
    const radky = list.map((o, i) => {
      const nejede = S.u.zakaz && o.druh === S.u.zakaz;
      return `<tr class="${nejede ? 'nejede' : ''}"><td>${odznak(o.linka, o.druh)}</td><td class="sm">${esc(jmeno(o.smer))}${o.nastupiste ? `<small>nástupiště ${esc(o.nastupiste)}</small>` : ''}${nejede ? '<small class="pozde">výluka – nejede</small>' : ''}</td>
        <td class="cas">${hhmm(o.plan)}${o.zpozdeni ? `<small class="pozde">+${o.zpozdeni}</small>` : ''}</td><td>${nejede ? '' : `<button class="mala" data-i="${i}">Pojedu</button>`}</td></tr>`;
    }).join('');
    ui.otevri(`<h2>${esc(jmeno(z.n))}</h2><p class="smer">${S.chuze ? `Dojdeš sem za ${S.chuze} min, ` : ''}na zastávce budeš v ${hhmm(S.naZastavce)}. Které spojení vybereš?</p>
      ${radky ? `<table class="tab"><tbody>${radky}</tbody></table>` : '<p class="pozn">Odsud v tu dobu nic nejede.</p>'}
      <button class="druhe" data-a="zpet">Vybrat jinou zastávku</button>${pojem('smer')}`, el => {
      el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => vyberSpoj(list[+b.dataset.i]));
      el.querySelector('[data-a=zpet]').onclick = () => { mapa.trasy.pop(); krokZastavka(); };
    });
    mapa.ukazBody([[z.x, z.y], [S.B.x, S.B.y]], ui.vyska());
  }

  /* ---------- 3. kde vystoupit ---------- */
  async function vyberSpoj(o) {
    S.faze = 'vystup'; S.odj = o;
    ui.otevri(`<h2>${odznak(o.linka, o.druh)} směr ${esc(jmeno(o.smer))}</h2><p class="smer">Načítám zastávky spoje…</p>`);
    let t;
    try { t = await api.spoj(o.trip); } catch (e) { ui.hlaska(e.message); krokOdjezd(); return; }
    const P = svet.proj, z = S.zast;
    const zs = t.zastavky.map(s => ({ ...s, x: P.x(s.lon), y: P.y(s.lat) }));
    // nástupní zastávka: nejbližší k vybrané zastávce s odjezdem kolem vybraného času
    let i0 = -1, best = 1e12;
    zs.forEach((s, i) => { const d = vzd(s, z) + Math.abs((s.odj || 0) - o.cas) / 1000; if (s.odj && d < best) { best = d; i0 = i; } });
    const dalsi = zs.slice(i0 + 1).filter(s => s.prij);
    if (i0 < 0 || !dalsi.length) { ui.hlaska('Tenhle spoj odsud už nikam dál nejede.'); krokOdjezd(); return; }
    S.trasa = { t, zs, i0 };
    // trasa spoje na mapě (celá, slabě) – podle zastávek, tvar z geometrie
    let g = []; try { g = decode(t.g, t.pr).map(q => [P.x(q[1]), P.y(q[0])]); } catch { /* bez tvaru */ }
    S.tvar = g.length > 1 ? g : zs.map(s => [s.x, s.y]);
    mapa.trasy.push({ pts: S.tvar, barva: 'rgba(107,79,58,.35)', sirka: 4, docasna: true });
    const dB = s => vzd(s, S.B);
    const nejbliz = dalsi.reduce((a, s) => dB(s) < dB(a) ? s : a, dalsi[0]);
    const napoveda = S.u.uroven <= 2;
    const radky = dalsi.map((s, i) => `<button data-i="${i}" class="${napoveda && s === nejbliz ? 'tip-zast' : ''}"><span class="cas">${hhmm(s.prij)}</span><b>${esc(jmeno(s.n))}</b>${napoveda ? `<small>${(dB(s) / 1000).toFixed(1).replace('.', ',')} km do cíle</small>` : ''}</button>`).join('');
    ui.otevri(`<h2>${odznak(o.linka, o.druh)} ${esc(DRUH[o.druh])} směr ${esc(jmeno(o.smer))}</h2>
      <p class="smer">Odjezd ${hhmm(o.cas)}${o.zpozdeni ? ` (zpoždění ${o.zpozdeni} min)` : ''}${o.nastupiste ? `, nástupiště ${esc(o.nastupiste)}` : ''}. Kde vystoupíš?</p>
      <div class="volby zastavky">${radky}</div><button class="druhe" data-a="zpet">Vybrat jiný spoj</button>${pojem('zastavka_na_znameni')}`, el => {
      el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => vystup(dalsi[+b.dataset.i]));
      el.querySelector('[data-a=zpet]').onclick = () => { mapa.trasy = mapa.trasy.filter(x => !x.docasna); krokOdjezd(); };
    });
    mapa.ukazBody([...S.tvar.filter((_, k) => k % 5 === 0), [S.B.x, S.B.y]], ui.vyska());
  }

  function useknout(tvar, a, b) {
    const idx = p => { let bi = 0, bd = 1e12; tvar.forEach((q, i) => { const d = Math.hypot(q[0] - p.x, q[1] - p.y); if (d < bd) { bd = d; bi = i; } }); return bi; };
    const i = idx(a), j = idx(b); return i <= j ? tvar.slice(i, j + 1) : [[a.x, a.y], [b.x, b.y]];
  }

  function vystup(s) {
    const o = S.odj, z0 = S.trasa.zs[S.trasa.i0];
    mapa.trasy = mapa.trasy.filter(x => !x.docasna);
    mapa.trasy.push({ pts: useknout(S.tvar, z0, s), barva: BARVA[o.druh], sirka: 7 });
    S.kroky.push({ chuze: S.chuze, z: S.zast, odj: o.cas, plan: o.plan, zp: o.zpozdeni, linka: o.linka, druh: o.druh, smer: o.smer, nast: o.nastupiste, vystup: s, prij: s.prij, nastupni: z0 });
    S.pos = { x: s.x, y: s.y, cas: s.prij, n: s.n };
    S.faze = 'dal';
    const d = vzd(S.pos, S.B), pesmo = pesky(d) <= MAX_PESKY;
    ui.otevri(`<h2>Vystupuješ: ${esc(jmeno(s.n))}</h2><p class="smer">Příjezd v ${hhmm(s.prij)}. Do cíle je to ${(d / 1000).toFixed(1).replace('.', ',')} km vzdušnou čarou.</p>
      ${pesmo ? `<button class="hlavni" data-a="cil">Dojdu pěšky do cíle (${chuzeMin(d)} min)</button>` : '<p class="pozn">Pěšky je to do cíle moc daleko.</p>'}
      ${S.kroky.length < 3 ? `<button class="${pesmo ? 'druhe' : 'hlavni'}" data-a="prestup">Přestoupím a pojedu dál</button>` : ''}
      <button class="druhe" data-a="zpet">Vystoupit jinde</button>${pojem('prestup')}`, el => {
      const c = el.querySelector('[data-a=cil]'); if (c) c.onclick = vyhodnot;
      const p = el.querySelector('[data-a=prestup]'); if (p) p.onclick = krokZastavka;
      el.querySelector('[data-a=zpet]').onclick = () => { S.kroky.pop(); mapa.trasy.pop(); const k = S.kroky[S.kroky.length - 1]; S.pos = k ? { x: k.vystup.x, y: k.vystup.y, cas: k.prij, n: k.vystup.n } : { x: S.A.x, y: S.A.y, cas: S.start, n: S.A.n }; vyberSpoj(S.odj); };
    });
  }

  /* ---------- vyhodnocení ---------- */
  async function vyhodnot() {
    S.faze = 'konec';
    const u = S.u, d = vzd(S.pos, S.B);
    if (d >= 30) mapa.trasy.push({ pts: [[S.pos.x, S.pos.y], [S.B.x, S.B.y]], barva: C.modra, sirka: 5, carky: true });
    const prijezd = S.pos.cas + (d < 30 ? 0 : chuzeMin(d)) * 60_000;
    const chyby = [], pochvaly = [];
    let ok = true;
    if (pesky(d) > MAX_PESKY) { ok = false; chyby.push(['Z poslední zastávky je to do cíle moc daleko pěšky.', 'smer']); }
    for (const k of S.kroky) {
      if (vzd(k.vystup, S.B) > vzd(k.nastupni, S.B) + 300) chyby.push([`Linka ${k.linka} tě vezla od cíle pryč – zkontroluj směr jízdy.`, 'smer']);
    }
    if (S.deadline && prijezd > S.deadline) { ok = false; chyby.push([`Do cíle bys dorazil(a) v ${hhmm(prijezd)}, ale měl(a) jsi tam být v ${hhmm(S.deadline)}.`, 'prijezd']); }
    if (!S.kroky.length && pesky(vzd(S.A, S.B)) > MAX_PESKY) ok = false;
    if (u.uroven === 1 && S.kroky.length > 1) chyby.push(['Šlo to i bez přestupu, jedním spojem.', 'prestup']);
    const vlastniKm = S.kroky.length ? 0 : vzd(S.A, S.B) / 1000;
    let pesM = Math.round(pesky(d)); for (const k of S.kroky) pesM += Math.round(pesky(vzd(k.z, k.nastupni)) || 0);
    ui.otevri(`<h2>Vyhodnocuji…</h2>`);
    const vzor = await S.vzorP;
    let hv = 0, vz = vzor && vzor[0];
    if (ok) {
      hv = 1;
      if (!vz) hv = 3;
      else {
        const best = S.deadline ? Math.max(...vzor.filter(s => s.prij <= S.deadline).map(s => s.odj), 0) : Math.min(...vzor.map(s => s.prij));
        const rozdil = S.deadline ? (best ? (best - (S.kroky[0]?.odj || S.start)) / 60_000 : 0) : (prijezd - best) / 60_000;
        hv = rozdil <= 10 ? 3 : rozdil <= 30 ? 2 : 1;
        if (S.deadline && best && (S.kroky[0]?.odj || 0) >= best - 5 * 60_000) pochvaly.push('Vyjel(a) jsi tak akorát – nemusíš zbytečně čekat.');
        if (!S.deadline && rozdil <= 10) pochvaly.push('Rychleji to skoro nejde!');
      }
    }
    // body, sbírka a odznaky (jen v zařízení)
    const zast = S.kroky.flatMap(k => [k.nastupni.n, k.vystup.n]);
    const nove = ok ? U.sbirej(zast) : 0;
    const body = ok ? hv * 10 + nove * 5 : 0;
    if (ok) { U.pridejBody(body); U.hvezdy(u.id, hv); }
    const D = U.data(), oz = [];
    if (ok) {
      oz.push('prvni');
      if (S.kroky.length >= 2) oz.push('prestup');
      if (S.kroky.some(k => k.druh === 'vlak')) oz.push('vlak');
      if (S.kroky.some(k => k.druh === 'bus')) oz.push('autobus');
      if (S.kroky.some(k => k.druh === 'mhd')) oz.push('mhd');
      if (S.deadline) oz.push('vcas');
      if (u.zakaz) oz.push('vyluka');
      if (D.zastavky.length >= 10) oz.push('sberatel10');
      if (D.zastavky.length >= 25) oz.push('sberatel25');
      if (UKOLY.filter(x => x.uroven === 1).every(x => D.hvezdy[x.id])) oz.push('uroven1');
      if (UKOLY.every(x => D.hvezdy[x.id])) oz.push('vsechno');
    }
    const noveOz = U.odznaky(oz);
    U.zaznam({ ukol: u.id, ok, hv, prijezd });
    const cesta = [`<li><b>${hhmm(S.start)}</b> ${esc(jmeno(S.A.n))}</li>`, ...S.kroky.map(k => `<li>${k.chuze ? `pěšky ${k.chuze} min, ` : ''}<b>${hhmm(k.odj)}</b> ${odznak(k.linka, k.druh)} z ${esc(jmeno(k.nastupni.n))} → <b>${hhmm(k.prij)}</b> ${esc(jmeno(k.vystup.n))}</li>`),
      `<li>${d >= 30 ? `pěšky ${chuzeMin(d)} min → ` : ''}<b>${hhmm(prijezd)}</b> ${esc(jmeno(S.B.n))}</li>`].join('');
    const vzorH = vz ? `<details><summary>Vzorové spojení</summary><ol class="cesta">${vz.useky.map(x => x.pesky ? `<li>pěšky ${Math.max(1, Math.round((x.prij - x.odj) / 60_000))} min</li>` : `<li><b>${hhmm(x.odj)}</b> ${odznak(x.linka, x.druh)} ${esc(jmeno(x.z))} → <b>${hhmm(x.prij)}</b> ${esc(jmeno(x.do))}</li>`).join('')}</ol></details>` : '';
    const pojmy = [...new Set(chyby.map(c => c[1]))];
    ui.otevri(`<h2>${ok ? (hv === 3 ? 'Výborně!' : 'Dojel(a) jsi!') : 'Tentokrát to nevyšlo'}</h2>
      <p class="hvezdy">${'★'.repeat(hv)}${'☆'.repeat(3 - hv)}</p>
      ${ok ? `<p class="smer">+${body} bodů${nove ? ` · ${nove} nových zastávek ve sbírce` : ''}</p>` : ''}
      ${noveOz.length ? `<p class="odznak-novy">Nový odznak: ${noveOz.map(o => esc(ODZNAKY[o]?.[0] || o)).join(', ')}</p>` : ''}
      <ol class="cesta">${cesta}</ol>
      ${chyby.map(c => `<p class="chyba">${esc(c[0])}</p>`).join('')}${pochvaly.map(p => `<p class="pochvala">${esc(p)}</p>`).join('')}
      ${vzorH}${ok && S.kroky.length ? `<p class="smer"><b>Nezapomeň:</b> než do spoje nastoupíš, potřebuješ jízdenku.</p>${jizdenkaTip(S.kroky[0].druh)}` : ''}${pojmy.map(p => pojem(p, 'Připomeň si:')).join('') || pojem(UROVNE.find(l => l.id === u.uroven)?.pojmy.at(-1) || 'spoj')}
      <div class="tlacitka"><button class="druhe" data-a="znovu">Zkusit znovu</button><button class="hlavni" data-a="seznam">Další úkol</button></div>
      ${ok && S.kroky.length ? `<button class="druhe" data-a="venku">Vyzkoušet tuhle cestu naživo venku</button>` : ''}`, el => {
      el.querySelector('[data-a=znovu]').onclick = () => zacni(u);
      el.querySelector('[data-a=seznam]').onclick = seznamUkolu;
      const v = el.querySelector('[data-a=venku]'); if (v) v.onclick = () => venku && venku.zCile(S.B);
    });
  }

  return { zobraz: seznamUkolu, ukonci: vycisti };
}

export const ODZNAKY = {
  prvni: ['První cesta', 'Splň první úkol.'],
  prestup: ['Přestupový mistr', 'Dojeď do cíle s přestupem.'],
  vlak: ['Železničář', 'Jeď ve hře vlakem.'],
  autobus: ['Autobusák', 'Jeď ve hře autobusem.'],
  mhd: ['Městský cestovatel', 'Jeď ve hře městskou dopravou.'],
  vcas: ['Dochvilný', 'Přijeď včas do cíle s časem příjezdu.'],
  vyluka: ['Neztratím se', 'Poraď si s výlukou.'],
  sberatel10: ['Sběratel zastávek', 'Měj ve sbírce 10 zastávek.'],
  sberatel25: ['Velký sběratel', 'Měj ve sbírce 25 zastávek.'],
  uroven1: ['Začátečník', 'Splň všechny úkoly první úrovně.'],
  vsechno: ['Mistr mapy', 'Splň všechny úkoly.'],
  venku: ['Cestovatel naostro', 'Projeď cestu venku se hrou.'],
};
export { POJMY };
