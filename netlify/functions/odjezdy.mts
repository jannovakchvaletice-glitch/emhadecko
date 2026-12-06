import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { inBbox, reverseUrl, stoptimesUrl, pickStop, normalizeBoard, fetchJson } from "../../lib/provoz.mts";

// GET /api/odjezdy?lat=&lon=[&cas=ISO]  – jízdní řád (odjezdy) zastávky z mapy hry, volitelně od zadaného času (hra plánuje i na zítřek).
// Souřadnice jsou souřadnice veřejné zastávky ze seznamu zastávek hry, nikoli poloha hráče.
// Párování zastávky na ID v Transitous se ukládá na 30 dní, odjezdy sdílí CDN 60 s.
const DAY = 86_400_000;

export default async (req: Request) => {
  const u = new URL(req.url);
  const lat = Math.round(Number(u.searchParams.get("lat")) * 1e5) / 1e5, lon = Math.round(Number(u.searchParams.get("lon")) * 1e5) / 1e5;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !inBbox(lat, lon)) return json({ chyba: "Zastávka mimo okres." }, 400, 0);
  const casParam = u.searchParams.get("cas");
  let cas: number | undefined;
  if (casParam) {
    cas = Math.floor(Date.parse(casParam) / 60_000) * 60_000;
    if (!Number.isFinite(cas) || cas < Date.now() - 3_600_000 || cas > Date.now() + 8 * DAY) return json({ chyba: "Neplatný čas." }, 400, 0);
  }
  const store = getStore({ name: "zastavky", consistency: "strong" });
  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  try {
    let stop = (await store.get(key, { type: "json" }).catch(() => null)) as { id: string; name: string; t: number } | null;
    if (!stop || Date.now() - stop.t > 30 * DAY) {
      const s = pickStop(await fetchJson(reverseUrl(lat, lon)), lat, lon);
      if (!s) return json({ chyba: "Zastávku se nepodařilo najít v jízdních řádech." }, 404, 3600);
      stop = { ...s, t: Date.now() };
      await store.setJSON(key, stop).catch(() => {});
    }
    const now = Date.now(), od = cas ?? now;
    const odjezdy = normalizeBoard(await fetchJson(stoptimesUrl(stop.id, 20, cas)), od).slice(0, 14);
    return json({ t: now, od, zastavka: stop.name, odjezdy }, 200, cas && cas > now + 3_600_000 ? 600 : 60);
  } catch {
    return json({ chyba: "Jízdní řád teď není dostupný." }, 503, 0);
  }
};

function json(body: unknown, status: number, sMaxAge: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": sMaxAge ? "public, max-age=15" : "no-store",
      ...(sMaxAge ? { "netlify-cdn-cache-control": `public, durable, s-maxage=${sMaxAge}, stale-while-revalidate=60` } : {}),
    },
  });
}

export const config: Config = {
  path: "/api/odjezdy",
  method: "GET",
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
