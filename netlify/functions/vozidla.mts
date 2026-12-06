import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { fetchVozidla } from "../../lib/provoz.mts";

// GET /api/vozidla – vlaky a autobusy v okrese Kutná Hora.
// Odpověď sdílí CDN Netlify (20 s), takže Transitous dostane jen pár dotazů za minutu bez ohledu na počet hráčů.
// Při výpadku Transitous vrátí poslední platný snímek (nejvýš 15 min starý) s příznakem „stare“.
const MAX_STARE = 15 * 60_000;

export default async () => {
  const now = Date.now();
  const store = getStore({ name: "provoz", consistency: "strong" });
  try {
    const v = await fetchVozidla(now);
    const body = { t: now, v };
    await store.setJSON("posledni", body).catch(() => {});
    return send(body, 20);
  } catch (e) {
    const last = (await store.get("posledni", { type: "json" }).catch(() => null)) as { t: number; v: unknown[] } | null;
    if (last && now - last.t < MAX_STARE) return send({ ...last, stare: true }, 10);
    return new Response(JSON.stringify({ chyba: "Živá data nejsou dostupná." }), { status: 503, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }
};

function send(body: unknown, maxAge: number) {
  return new Response(JSON.stringify(body), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=5",
      "netlify-cdn-cache-control": `public, durable, s-maxage=${maxAge}, stale-while-revalidate=30`,
    },
  });
}

export const config: Config = {
  path: "/api/vozidla",
  method: "GET",
  rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
