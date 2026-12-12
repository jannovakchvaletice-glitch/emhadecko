// Volání vlastního API (Netlify Functions). Prohlížeč hráče nikdy nevolá Transitous přímo.
async function get(url) {
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  let j = null; try { j = await r.json(); } catch { /* prázdná odpověď */ }
  if (!r.ok) throw new Error((j && j.chyba) || 'Data teď nejdou načíst.');
  return j;
}
const iso = ms => new Date(ms).toISOString();
// odjezdy ze zastávky (souřadnice zastávky ze seznamu hry), volitelně od zadaného času
export const odjezdy = (z, cas) => get(`/api/odjezdy?lat=${z.lat}&lon=${z.lon}` + (cas ? `&cas=${encodeURIComponent(iso(cas))}` : ''));
export const spoj = trip => get(`/api/spoj?trip=${encodeURIComponent(trip)}`);
// vyhledání spojení mezi dvěma veřejnými body (zastávka nebo místo z mapy), nikdy ne poloha hráče
export const plan = (z, k, cas, prijezd = false) => get(`/api/plan?z=${z.lat.toFixed(5)},${z.lon.toFixed(5)}&do=${k.lat.toFixed(5)},${k.lon.toFixed(5)}&cas=${encodeURIComponent(iso(cas))}${prijezd ? '&prijezd=1' : ''}`);
// pěší trasa: polohu hráče a vlastní místa posílá volající už zaokrouhlené (viz zaokrouhli), veřejná místa přesně
export const pesky = (z, k) => get(`/api/pesky?z=${z.lat.toFixed(5)},${z.lon.toFixed(5)}&do=${k.lat.toFixed(5)},${k.lon.toFixed(5)}`);
// soukromý bod (kde hráč stojí, jeho domov…) zaokrouhlený na mřížku asi 220 × 215 m – přesná poloha telefon neopustí
export const zaokrouhli = (lat, lon) => ({ lat: Math.round(lat / 0.002) * 0.002, lon: Math.round(lon / 0.003) * 0.003 });
