import type { LiveAircraft } from "@/lib/aircraft";
import { feedClock, normalizeFeed } from "@/lib/normalize";

const CENTER = "lat/24.4331/lon/54.6511/dist";
const SOURCES = [
  { name: "adsb.fi", url: (nm: number) => `https://opendata.adsb.fi/api/v2/${CENTER}/${nm}` },
  { name: "adsb.lol", url: (nm: number) => `https://api.adsb.lol/v2/${CENTER}/${nm}` },
];

export type Feed = {
  at: number;
  clock: number;
  source: string;
  aircraft: LiveAircraft[];
  /** Airside ground vehicles that broadcast ADS-B. Kept apart so flights, boards and lookups never see them. */
  vehicles: LiveAircraft[];
};

type Slot = { feed: Feed | null; pending: Promise<Feed> | null; error: string };

const slots = new Map<number, Slot>();

/** One shared, de-duplicated pull of the public ADS-B feed per radius. */
export async function readFeed(radiusNm: number, ttlMs: number): Promise<{ feed: Feed | null; stale: boolean; error: string | null }> {
  let slot = slots.get(radiusNm);
  if (!slot) {
    slot = { feed: null, pending: null, error: "" };
    slots.set(radiusNm, slot);
  }
  if (slot.feed && Date.now() - slot.feed.at < ttlMs) return { feed: slot.feed, stale: false, error: null };
  const current = slot;
  current.pending ??= pull(radiusNm).finally(() => {
    current.pending = null;
  });
  try {
    current.feed = await current.pending;
    return { feed: current.feed, stale: false, error: null };
  } catch (error) {
    current.error = error instanceof Error ? error.message : "The aircraft feed did not answer.";
    return { feed: current.feed, stale: true, error: current.error };
  }
}

async function pull(radiusNm: number): Promise<Feed> {
  let lastError = "The aircraft feed did not answer.";
  for (const source of SOURCES) {
    try {
      const response = await fetch(source.url(radiusNm), {
        headers: {
          Accept: "application/json",
          "User-Agent": "TinyAUH/1.0 (educational model of Zayed International)",
        },
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      });
      if (!response.ok) {
        lastError = `${source.name} returned ${response.status}`;
        continue;
      }
      const payload: unknown = await response.json();
      const all = normalizeFeed(payload);
      return {
        at: Date.now(),
        clock: feedClock(payload),
        source: source.name,
        aircraft: all.filter((item) => !item.vehicle),
        vehicles: all.filter((item) => item.vehicle && item.distanceNm < 6),
      };
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
    }
  }
  throw new Error(lastError);
}
