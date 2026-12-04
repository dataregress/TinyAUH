import { connection } from "next/server";
import { normalizeFeed } from "@/lib/normalize";
import type { LiveAircraft } from "@/lib/aircraft";

const CENTER = "24.4331/lon/54.6511/dist/40";
const SOURCES = [
  { name: "adsb.fi", url: `https://opendata.adsb.fi/api/v2/lat/${CENTER}` },
  { name: "adsb.lol", url: `https://api.adsb.lol/v2/lat/${CENTER}` },
];

type Cache = {
  at: number;
  source: string;
  aircraft: LiveAircraft[];
};

let cache: Cache | null = null;
const TTL = 6000;

export async function GET() {
  await connection();
  if (cache && Date.now() - cache.at < TTL) {
    return Response.json(body(cache, false), { headers: { "Cache-Control": "no-store" } });
  }

  let lastError = "The aircraft feed did not answer.";
  for (const source of SOURCES) {
    try {
      const response = await fetch(source.url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "TinyAUH/1.0 (educational model of Zayed International)",
        },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (!response.ok) {
        lastError = `${source.name} returned ${response.status}`;
        continue;
      }
      const payload: unknown = await response.json();
      const aircraft = normalizeFeed(payload);
      cache = { at: Date.now(), source: source.name, aircraft };
      return Response.json(body(cache, false), { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
    }
  }

  if (cache) {
    return Response.json(body(cache, true), { headers: { "Cache-Control": "no-store" } });
  }
  return Response.json(
    { aircraft: [], fetchedAt: Date.now(), source: null, stale: true, error: lastError },
    { status: 502, headers: { "Cache-Control": "no-store" } },
  );
}

function body(current: Cache, stale: boolean) {
  return {
    aircraft: current.aircraft,
    fetchedAt: current.at,
    source: current.source,
    stale,
    error: null,
  };
}
