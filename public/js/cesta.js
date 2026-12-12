// Pomůcky pro plánování: chůze, nejbližší zastávky, herní čas.
export const CHUZE = 1.2;          // m/s – klidná dětská chůze (asi 4,3 km/h)
export const OKLIKA = 1.3;         // skutečná cesta je delší než vzdušná čára
export const pesky = m => m * OKLIKA;                       // odhad délky pěší cesty (m)
export const chuzeMin = m => Math.max(1, Math.ceil(pesky(m) / CHUZE / 60)); // minuty chůze
export const vzd = (a, b) => Math.hypot(a.x - b.x, a.y - b.y); // ve světových metrech
export const jmeno = n => String(n || '').replace(/,,/g, ', ').replace(/,(?=\S)/g, ', ').replace(/[‎‏]/g, '').trim();

export function nejblizsi(svet, bod, n = 5, max = 1500) {
  return svet.stops.map(z => ({ z, d: vzd(z, bod) })).filter(o => o.d <= max).sort((a, b) => a.d - b.d).slice(0, n);
}

// nejbližší budoucí výskyt času „HH:MM“ (pracovni = jen pondělí až pátek)
export function dalsiCas(hhmm, pracovni = false, od = Date.now()) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(od); d.setSeconds(0, 0); d.setHours(h, m);
  if (d.getTime() <= od + 5 * 60_000) d.setDate(d.getDate() + 1);
  while (pracovni && (d.getDay() === 0 || d.getDay() === 6)) d.setDate(d.getDate() + 1);
  return d.getTime();
}
export const hhmm = ms => new Date(ms).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
export function kdy(ms) {
  const d = new Date(ms), dnes = new Date(); const z = new Date(); z.setDate(z.getDate() + 1);
  const den = d.toDateString() === dnes.toDateString() ? 'dnes' : d.toDateString() === z.toDateString() ? 'zítra' : d.toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'numeric' });
  return `${den} v ${hhmm(ms)}`;
}
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
