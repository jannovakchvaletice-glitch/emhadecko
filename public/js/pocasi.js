// Počasí a den/noc podle skutečnosti: Open-Meteo (bez klíče, nic se o hráči neposílá – jen pevné souřadnice
// středu území). Sníh a déšť se kreslí jako částice přes mapu i kabinu, v noci se mapa ztmaví a vozidla svítí.

const STRED = { lat: 49.95, lon: 15.27 }; // Kutná Hora
const URL_POCASI = `https://api.open-meteo.com/v1/forecast?latitude=${STRED.lat}&longitude=${STRED.lon}&current=weather_code,is_day,temperature_2m,wind_speed_10m,precipitation,rain,showers,snowfall&timezone=Europe%2FPrague`;

// kód počasí WMO → druh srážek
export function druhPocasi(kod) {
  if ([71, 73, 75, 77, 85, 86].includes(kod)) return 'snih';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(kod)) return 'dest';
  if ([95, 96, 99].includes(kod)) return 'bourka';
  if ([45, 48].includes(kod)) return 'mlha';
  if ([2, 3].includes(kod)) return 'zatazeno';
  return 'jasno';
}
// Model počasí u nuly často hlásí déšť, i když ve skutečnosti sněží: při teplotě do 3 °C nebo hlášeném
// sněžení (snowfall) bereme srážky jako sníh; srážky bez kódu srážek (mrholení v modelu) také započítáme.
export function upresni(druh, c = {}) {
  const t = Number(c.temperature_2m), srazky = (c.precipitation || 0) > 0 || (c.rain || 0) > 0 || (c.showers || 0) > 0;
  if ((c.snowfall || 0) > 0) return 'snih';
  if ((druh === 'dest' || srazky) && Number.isFinite(t) && t <= 3) return 'snih';
  if (srazky && (druh === 'jasno' || druh === 'zatazeno')) return 'dest';
  return druh;
}
const SILA = k => ([75, 86, 65, 82, 67, 57, 99].includes(k) ? 1 : [73, 63, 81, 55, 85, 96, 95].includes(k) ? 0.7 : 0.45);
const IKONA = { snih: '❄️', dest: '🌧️', bourka: '⛈️', mlha: '🌫️', zatazeno: '☁️', jasno: '☀️' };

// den/noc i bez sítě: přibližný východ a západ slunce pro Kutnou Horu (stačí na „svítí/nesvítí“)
export function jeNoc(d = new Date()) {
  const den = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
  const dekl = 23.44 * Math.sin((2 * Math.PI / 365) * (den - 81)) * Math.PI / 180, lat = STRED.lat * Math.PI / 180;
  const h = Math.acos(Math.max(-1, Math.min(1, (Math.sin(-0.833 * Math.PI / 180) - Math.sin(lat) * Math.sin(dekl)) / (Math.cos(lat) * Math.cos(dekl))))) * 180 / Math.PI;
  const poledneUTC = 12 - STRED.lon / 15, utc = d.getUTCHours() + d.getUTCMinutes() / 60;
  return utc < poledneUTC - h / 15 || utc > poledneUTC + h / 15;
}

export const P = { druh: 'jasno', sila: 0, noc: jeNoc(), teplota: null, vitr: 0, nacteno: false, ikona: '' };

export async function nactiPocasi() {
  try {
    const r = await fetch(URL_POCASI); if (!r.ok) throw new Error();
    const c = (await r.json()).current;
    P.druh = upresni(druhPocasi(c.weather_code), c); P.sila = SILA(c.weather_code); P.noc = c.is_day === 0;
    P.teplota = Math.round(c.temperature_2m); P.vitr = c.wind_speed_10m || 0; P.nacteno = true;
  } catch { P.noc = jeNoc(); }
  P.ikona = P.noc && P.druh === 'jasno' ? '🌙' : IKONA[P.druh];
  return P;
}
export function hlidejPocasi(onZmena) {
  const krok = async () => { await nactiPocasi(); if (onZmena) onZmena(P); };
  krok(); setInterval(krok, 15 * 60_000);
  setInterval(() => { if (!P.nacteno) P.noc = jeNoc(); }, 60_000);
}
export const padaNeco = () => P.druh === 'snih' || P.druh === 'dest' || P.druh === 'bourka';

// částice srážek v souřadnicích obrazovky; jedna sada pro mapu, jedna pro kabinu
export function vytvorSrazky() {
  let castice = [], W0 = 0, H0 = 0, posl = 0;
  return function kresli(ctx, W, H, t, rychlostVetru = 0) {
    if (!padaNeco()) { castice.length = 0; return; }
    const snih = P.druh === 'snih', n = Math.round((snih ? 140 : 110) * P.sila * (W * H) / (400 * 800));
    if (W !== W0 || H !== H0 || castice.length !== n) {
      W0 = W; H0 = H;
      castice = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, r: snih ? 1.2 + Math.random() * 2.3 : 0, v: snih ? 25 + Math.random() * 35 : 420 + Math.random() * 200, f: Math.random() * 6.28 }));
    }
    const dt = Math.min(0.1, posl ? (t - posl) / 1000 : 0.016); posl = t;
    const vx = (snih ? 8 : 40) + rychlostVetru * (snih ? 1.5 : 4);
    ctx.save();
    if (snih) {
      ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.strokeStyle = 'rgba(120,140,170,.35)'; ctx.lineWidth = 0.6;
      for (const p of castice) {
        p.y += p.v * dt; p.x += (vx + Math.sin(t / 700 + p.f) * 12) * dt;
        if (p.y > H + 4) { p.y = -4; p.x = Math.random() * W; } if (p.x > W + 4) p.x = -4; if (p.x < -4) p.x = W + 4;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill(); ctx.stroke();
      }
    } else {
      ctx.strokeStyle = 'rgba(70,110,170,.45)'; ctx.lineWidth = 1.2; ctx.beginPath();
      for (const p of castice) {
        p.y += p.v * dt; p.x += vx * dt;
        if (p.y > H + 10) { p.y = -10; p.x = Math.random() * W; } if (p.x > W + 10) p.x = -10;
        ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - vx * 0.03, p.y - 12);
      }
      ctx.stroke();
    }
    ctx.restore();
  };
}
