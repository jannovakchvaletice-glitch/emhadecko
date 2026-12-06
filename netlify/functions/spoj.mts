import type { Config } from "@netlify/functions";
import { tripUrl, normalizeTrip, fetchJson } from "../../lib/provoz.mts";

// GET /api/spoj?trip=<tripId> – celá trasa spoje: zastávky s časy a nástupišti, tvar trasy pro mapu.
export default async (req: Request) => {
  const trip = new URL(req.url).searchParams.get("trip") || "";
  if (!trip || trip.length > 300) return json({ chyba: "Chybí spoj." }, 400, 0);
  try {
    const t = normalizeTrip(await fetchJson(tripUrl(trip)));
    if (!t) return json({ chyba: "Spoj nenalezen." }, 404, 300);
    return json(t, 200, 60);
  } catch {
    return json({ chyba: "Trasa spoje teď není dostupná." }, 503, 0);
  }
};

function json(body: unknown, status: number, sMaxAge: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": sMaxAge ? "public, max-age=20" : "no-store",
      ...(sMaxAge ? { "netlify-cdn-cache-control": `public, durable, s-maxage=${sMaxAge}, stale-while-revalidate=60` } : {}),
    },
  });
}

export const config: Config = {
  path: "/api/spoj",
  method: "GET",
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
