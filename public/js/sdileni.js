// Sdílení cesty s rodičem. Šifruje se přímo v telefonu (AES-GCM, 256bitový klíč). Klíč je jen v odkazu za znakem #,
// a ten se serveru nikdy neposílá – server (src/sdileni.ts) vidí jen nečitelná data a po cestě je sám smaže.
const KLIC_ULOZENI = 'emhadecko:sdileni';
const b64u = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const zB64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - s.length % 4) % 4); return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');

export function novy() { return { id: hex(crypto.getRandomValues(new Uint8Array(16))), klic: b64u(crypto.getRandomValues(new Uint8Array(32))), od: Date.now() }; }
export function ulozene() { try { const s = JSON.parse(localStorage.getItem(KLIC_ULOZENI) || 'null'); return s && Date.now() - s.od < 12 * 3_600_000 ? s : null; } catch { return null; } }
export function uloz(s) { try { localStorage.setItem(KLIC_ULOZENI, JSON.stringify(s)); } catch { /* */ } }
export function zapomen() { try { localStorage.removeItem(KLIC_ULOZENI); } catch { /* */ } }
export const odkaz = s => `${location.origin}/rodic/#${s.id}.${s.klic}`;
export function zOdkazu(hash) { const m = /^#?([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/.exec(hash || ''); return m ? { id: m[1], klic: m[2] } : null; }

const klice = new Map();
async function klic(s) {
  let k = klice.get(s.klic);
  if (!k) { k = await crypto.subtle.importKey('raw', zB64u(s.klic), 'AES-GCM', false, ['encrypt', 'decrypt']); klice.set(s.klic, k); }
  return k;
}
export async function sifruj(s, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await klic(s), new TextEncoder().encode(JSON.stringify(obj))));
  const out = new Uint8Array(iv.length + ct.length); out.set(iv); out.set(ct, iv.length);
  return b64u(out);
}
export async function desifruj(s, d) {
  const b = zB64u(d);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, await klic(s), b.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}

const url = s => `/api/sdileni/${s.id}`;
export async function posli(s, obj, konec = false) {
  const d = await sifruj(s, obj);
  const r = await fetch(url(s) + (konec ? '?konec=1' : ''), { method: 'PUT', body: JSON.stringify({ d }), keepalive: true });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}
export async function nacti(s) {
  const r = await fetch(url(s), { cache: 'no-store' });
  if (r.status === 204) return null;
  // trvala: odkaz je špatně (nemá smysl to zkoušet znovu); ostatní chyby jsou přechodné (síť, server)
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { trvala: r.status === 400 || r.status === 404 });
  const z = await r.json();
  let o; try { o = await desifruj(s, z.d); } catch { throw Object.assign(new Error('Nesprávný klíč.'), { trvala: true }); }
  return { ...o, prijato: z.t, konec: !!z.konec };
}
export const smaz = s => fetch(url(s), { method: 'DELETE', keepalive: true }).catch(() => {});
