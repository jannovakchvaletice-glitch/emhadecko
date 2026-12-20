// Zvuky v kabině – vše se syntetizuje přes Web Audio (žádné nahrávky, nic se nestahuje):
// vlak: dunění, cvakání kolejnic (ta-dam podle rychlosti), most (dutý zvuk), tunel (ozvěna), zvonek přejezdu, houkačka,
// dveře (pípání + syčení); autobus: motor podle rychlosti, pneumatiky, most (spáry), tunel, zvonek přejezdu, dveře.
// Zvuk se zapne jen po klepnutí (pravidla prohlížečů) a dá se v kabině vypnout tlačítkem 🔊.

const KLIC = 'emhadecko-zvuky';
export function zvukyZapnute() { try { return localStorage.getItem(KLIC) !== '0'; } catch { return true; } }
export function nastavZvuky(z) { try { localStorage.setItem(KLIC, z ? '1' : '0'); } catch { /* bez úložiště */ } }

// rozestup cvaknutí kolejnic: délka kolejnice 25 m → při rychlosti v (m/s) jedno „ta-dam“ za 25/v s
export function rozestupCvaku(v) { return v > 0.5 ? 25 / v : Infinity; }

export function vytvorZvuky() {
  let A = null, hlavni = null, ozvena = null, sum = null, vrstvy = null, vlak = true, zapnuto = zvukyZapnute(), bezi = false;
  let dalsiCvak = 0, zvonekDo = 0, posledniZvonek = 0, posledniKrok = -1, houknuto = new Set(), naMoste = false;

  function sumBuffer(ctx) {   // 2 s hnědého šumu (dunění, syčení, pneumatiky)
    const n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    return b;
  }
  function init() {
    if (A) return true;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return false;
    A = new AC(); sum = sumBuffer(A);
    hlavni = A.createGain(); hlavni.gain.value = 0; hlavni.connect(A.destination);
    // tunel: krátká ozvěna
    const zp = A.createDelay(0.5); zp.delayTime.value = 0.09; const fb = A.createGain(); fb.gain.value = 0.35; ozvena = A.createGain(); ozvena.gain.value = 0;
    ozvena.connect(zp); zp.connect(fb); fb.connect(zp); zp.connect(hlavni);
    // trvalé vrstvy: šum (dunění / pneumatiky) přes dolní propust, motor (autobus)
    const zdroj = A.createBufferSource(); zdroj.buffer = sum; zdroj.loop = true;
    const lp = A.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = 0.7;
    const gDun = A.createGain(); gDun.gain.value = 0; zdroj.connect(lp); lp.connect(gDun); gDun.connect(hlavni); gDun.connect(ozvena); zdroj.start();
    const mot = A.createOscillator(); mot.type = 'sawtooth'; mot.frequency.value = 40;
    const mlp = A.createBiquadFilter(); mlp.type = 'lowpass'; mlp.frequency.value = 220;
    const gMot = A.createGain(); gMot.gain.value = 0; mot.connect(mlp); mlp.connect(gMot); gMot.connect(hlavni); gMot.connect(ozvena); mot.start();
    vrstvy = { lp, gDun, mot, mlp, gMot };
    return true;
  }
  const ted = () => A.currentTime;
  function plynule(param, cil, cas = 0.25) { param.cancelScheduledValues(ted()); param.setTargetAtTime(cil, ted(), cas); }
  function vystup() { return [hlavni, ozvena]; }
  // krátký úder šumu přes pásmovou propust (cvak kolejnice, spára mostu, bouchnutí dveří)
  function uder(f, Q, hlas, delka, kdy = ted()) {
    const s = A.createBufferSource(); s.buffer = sum; const bp = A.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = Q;
    const g = A.createGain(); g.gain.setValueAtTime(0, kdy); g.gain.linearRampToValueAtTime(hlas, kdy + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, kdy + delka);
    s.connect(bp); bp.connect(g); for (const o of vystup()) g.connect(o); s.start(kdy, Math.random() * 1.5); s.stop(kdy + delka + 0.05);
  }
  function ton(f, hlas, delka, typ = 'sine', kdy = ted(), nabeh = 0.01) {
    const o = A.createOscillator(); o.type = typ; o.frequency.value = f; const g = A.createGain();
    g.gain.setValueAtTime(0, kdy); g.gain.linearRampToValueAtTime(hlas, kdy + nabeh); g.gain.exponentialRampToValueAtTime(0.0008, kdy + delka);
    o.connect(g); for (const x of vystup()) g.connect(x); o.start(kdy); o.stop(kdy + delka + 0.05);
  }
  function syceni(hlas, delka, kdy = ted()) {   // pneumatika dveří
    const s = A.createBufferSource(); s.buffer = sum; const hp = A.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    const g = A.createGain(); g.gain.setValueAtTime(hlas, kdy); g.gain.exponentialRampToValueAtTime(0.0008, kdy + delka);
    s.connect(hp); hp.connect(g); g.connect(hlavni); s.start(kdy, Math.random()); s.stop(kdy + delka + 0.05);
  }
  // zvonek výstražníku: elektronické „cink“ zhruba dvakrát za sekundu
  function cink(hlas) { const k = ted(); for (const [f, h] of [[1320, 1], [2640, 0.35], [3960, 0.15]]) ton(f, hlas * h, 0.28, 'sine', k, 0.002); }
  // houkačka vlaku: dva tóny současně
  function houk() { const k = ted(); for (const f of [370, 466]) ton(f, 0.09, 0.9, 'sawtooth', k, 0.05); }
  function dvere(otevrit) {
    const k = ted();
    if (vlak) { for (let i = 0; i < 3; i++) ton(otevrit ? 880 : 1175, 0.08, 0.12, 'square', k + i * 0.22, 0.005); syceni(0.12, 0.6, k + 0.7); uder(180, 2, 0.25, 0.25, k + (otevrit ? 1.2 : 1.4)); }
    else { ton(otevrit ? 660 : 990, 0.07, 0.25, 'sine', k); ton(otevrit ? 990 : 660, 0.07, 0.3, 'sine', k + 0.25); syceni(0.18, 0.9, k + 0.4); uder(160, 2, 0.2, 0.2, k + 1.3); }
  }

  return {
    // spustit při vstupu do kabiny (z klepnutí uživatele)
    start(jeVlak) {
      vlak = jeVlak; bezi = true; houknuto = new Set(); posledniKrok = -1; zvonekDo = 0; naMoste = false;
      if (!zapnuto || !init()) return;
      try { A.resume(); } catch { /* */ }
      plynule(hlavni.gain, 0.9, 0.4);
    },
    stop() { bezi = false; if (A) { plynule(hlavni.gain, 0, 0.15); setTimeout(() => { if (!bezi && A) A.suspend().catch(() => {}); }, 600); } },
    zapnuto: () => zapnuto,
    dvere(otevrit) { if (bezi && zapnuto && A && A.state === 'running') dvere(otevrit); },
    prepni() {
      zapnuto = !zapnuto; nastavZvuky(zapnuto);
      if (zapnuto && bezi && init()) { A.resume().catch(() => {}); plynule(hlavni.gain, 0.9, 0.3); }
      else if (A) plynule(hlavni.gain, 0, 0.1);
      return zapnuto;
    },
    // každý snímek: v = rychlost m/s, most, tunel, prejezd {d, typ, blik}, krok (2 dveře otevřít, 3 zavírat)
    aktualizuj({ v = 0, most = false, tunel = false, prejezd = null, krok = -1, stoji = false } = {}) {
      if (!bezi || !zapnuto || !A || A.state !== 'running') return;
      const k = ted(), r = Math.max(0, Math.min(1, v / 30));
      // dunění a pneumatiky: hlasitější na mostě a v tunelu; most zní dutě (nižší, rezonance)
      plynule(vrstvy.gDun.gain, (vlak ? 0.05 + 0.5 * r : 0.03 + 0.25 * r) * (tunel ? 1.8 : most ? 1.5 : 1) * (stoji ? 0.3 : 1), 0.3);
      plynule(vrstvy.lp.frequency, most ? 160 : tunel ? 220 : vlak ? 260 + 300 * r : 500 + 600 * r, 0.3);
      vrstvy.lp.Q.value = most ? 6 : 0.7;
      plynule(ozvena.gain, tunel ? 0.8 : 0, 0.4);
      // motor autobusu: otáčky podle rychlosti (u vlaku jen tichý pohon)
      plynule(vrstvy.mot.frequency, vlak ? 55 + 40 * r : 38 + 70 * r + (stoji ? 0 : 6 * Math.sin(k * 0.7)), 0.4);
      plynule(vrstvy.gMot.gain, vlak ? 0.02 * r : 0.1 + 0.12 * r, 0.4);
      // cvakání kolejnic „ta-dam“ (vlak), spáry na mostě (autobus)
      if (vlak && v > 0.8) {
        if (k >= dalsiCvak) { const f = most ? 900 : 1500, h = most ? 0.35 : 0.28; uder(f, 6, h, 0.06, k); uder(f * 0.9, 6, h * 0.85, 0.06, k + Math.min(0.12, 2.4 / v)); dalsiCvak = k + rozestupCvaku(v); }
      } else dalsiCvak = k + 0.3;
      if (most !== naMoste) { naMoste = most; if (!vlak && v > 1) { uder(250, 3, 0.3, 0.12); uder(250, 3, 0.25, 0.12, k + 0.18); } }
      // přejezd: zvonek, když výstražník bliká a přejezd je blízko (od 250 m do 30 m za ním)
      if (prejezd && prejezd.blik && prejezd.d < 250 && prejezd.d > -30) zvonekDo = k + 0.6;
      if (k < zvonekDo && k - posledniZvonek > 0.5) { const h = prejezd ? Math.max(0.03, 0.12 * (1 - Math.min(250, Math.abs(prejezd.d)) / 300)) : 0.04; cink(h); posledniZvonek = k; }
      // houkačka vlaku před přejezdem bez světel (jen výstražný kříž) – jednou na přejezd
      if (vlak && prejezd && !prejezd.blik && prejezd.d < 220 && prejezd.d > 120 && !houknuto.has(prejezd.id)) { houknuto.add(prejezd.id); houk(); }
      // dveře
      if (krok !== posledniKrok) { if (krok === 2) dvere(true); else if (krok === 3) dvere(false); posledniKrok = krok; }
    },
  };
}
