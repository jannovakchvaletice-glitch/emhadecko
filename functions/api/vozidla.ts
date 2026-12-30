import { fetchVozidla } from '../../lib/provoz.mts';
import { type Env, sPameti, prilisCasto, json, moc } from '../_lib/sdilene.ts';

// GET /api/vozidla – vlaky a autobusy v okresech Kutná Hora a Kolín.
// Výsledek se drží 20 s v paměti instance, takže Transitous dostane jen pár dotazů za minutu.
// Poslední platný snímek se každých 10 minut uloží do KV pro případ výpadku Transitous.
const MAX_STARE = 15 * 60_000;

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (prilisCasto(request, 120)) return moc();
  const now = Date.now();
  try {
    const body = await sPameti('vozidla', 20_000, async () => {
      const b = { t: Date.now(), v: await fetchVozidla() };
      // jen při skutečném načtení, ne při každém dotazu (bezplatný plán dovoluje 1 000 zápisů denně)
      if (env.KV && now % 600_000 < 20_000) await env.KV.put('provoz:posledni', JSON.stringify(b)).catch(() => {});
      return b;
    });
    return json(body, 200, 20);
  } catch {
    const last = env.KV ? await env.KV.get('provoz:posledni', 'json').catch(() => null) as { t: number } | null : null;
    if (last && now - last.t < MAX_STARE) return json({ ...last, stare: true }, 200, 10);
    return json({ chyba: 'Živá data nejsou dostupná.' }, 503);
  }
};
