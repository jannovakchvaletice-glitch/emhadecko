import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { planUrl, normalizePlan, fetchJson, inBbox } from "../../lib/provoz.mts";

// GET /api/plan?z=lat,lon&do=lat,lon&cas=ISO[&prijezd=1] – vyhledání spojení (vzorové řešení úkolu, hra venku).
// Souřadnice jsou zastávky nebo veřejná místa z mapy hry; poloha hráče se sem neposílá.
// Šetrnost k Transitous: souřadnice zaokrouhlené na ~10 m a čas na 5 minut, sdílená cache 10 minut
// a denní strop dotazů (podmínky Transitous: nad ~720 dotazů denně se předem domluvit).
const DENNI_STROP = 500;

const bod = (s: string | null): [number, number] | null => {
  const m = (s || "").split(",").map(Number);
  if (m.length !== 2 || !m.every(Number.isFinite) || !inBbox(m[0], m[1])) return null;
  return [Math.round(m[0] * 1e4) / 1e4, Math.round(m[1] * 1e4) / 1e4];
};

export default async (req: Request) => {
  const u = new URL(req.url);
  const z = bod(u.searchParams.get("z")), k = bod(u.searchParams.get("do"));
  if (!z || !k) return json({ chyba: "Místo mimo okres." }, 400, 0);
  let cas = Date.parse(u.searchParams.get("cas") || "") || Date.now();
  cas = Math.round(cas / 300_000) * 300_000;
  if (cas < Date.now() - 3_600_000 || cas > Date.now() + 8 * 86_400_000) return json({ chyba: "Neplatný čas." }, 400, 0);
  const prijezd = u.searchParams.get("prijezd") === "1";

  const store = getStore({ name: "plan-pocet", consistency: "strong" });
  const den = new Date().toISOString().slice(0, 10);
  const pocet = Number((await store.get(den).catch(() => null)) || 0);
  if (pocet >= DENNI_STROP) return json({ chyba: "Dnes už je vyhledávání spojení vyčerpané, zkus to zítra." }, 429, 0);
  try {
    await store.set(den, String(pocet + 1)).catch(() => {});
    const spojeni = normalizePlan(await fetchJson(planUrl(z, k, cas, prijezd)));
    return json({ cas, prijezd, spojeni }, 200, 600);
  } catch {
    return json({ chyba: "Vyhledání spojení teď nejde." }, 503, 0);
  }
};

function json(body: unknown, status: number, sMaxAge: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": sMaxAge ? "public, max-age=60" : "no-store",
      ...(sMaxAge ? { "netlify-cdn-cache-control": `public, durable, s-maxage=${sMaxAge}, stale-while-revalidate=300` } : {}),
    },
  });
}

export const config: Config = {
  path: "/api/plan",
  method: "GET",
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
