export type Place = { iata: string; icao: string; city: string; name: string };

export type FlightRoute = {
  airline: string | null;
  flight: string | null;
  origin: Place | null;
  destination: Place | null;
};

const cache = new Map<string, { at: number; route: FlightRoute | null }>();
const inflight = new Map<string, Promise<FlightRoute | null>>();
const TTL = 6 * 60 * 60 * 1000;
const MISS_TTL = 30 * 60 * 1000;
const LIMIT = 1500;
/** Upstream route lookups allowed per minute, shared by every visitor. */
const BUDGET = 60;
const budget = { start: 0, spent: 0 };

function spendBudget() {
  const now = Date.now();
  if (now - budget.start > 60_000) {
    budget.start = now;
    budget.spent = 0;
  }
  if (budget.spent >= BUDGET) return false;
  budget.spent += 1;
  return true;
}

export function cleanCallsign(value: string) {
  const callsign = value.trim().toUpperCase().replace(/\s+/g, "");
  return /^[A-Z0-9]{3,8}$/.test(callsign) ? callsign : null;
}

export function cachedRoute(callsign: string): FlightRoute | null | undefined {
  const hit = cache.get(callsign);
  if (!hit) return undefined;
  const age = Date.now() - hit.at;
  if (age > (hit.route ? TTL : MISS_TTL)) return undefined;
  return hit.route;
}

export async function lookupRoute(callsign: string): Promise<FlightRoute | null> {
  const known = cachedRoute(callsign);
  if (known !== undefined) return known;
  const pending = inflight.get(callsign);
  if (pending) return pending;
  if (!spendBudget()) return null;
  const job = (async () => {
    try {
      const response = await fetch(`https://api.adsbdb.com/v0/callsign/${callsign}`, {
        headers: { Accept: "application/json", "User-Agent": "TinyAUH/1.0" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (response.status === 429 || response.status >= 500) return null;
      const route = response.ok ? parseRoute(await response.json()) : null;
      remember(callsign, route);
      return route;
    } catch {
      return null;
    } finally {
      inflight.delete(callsign);
    }
  })();
  inflight.set(callsign, job);
  return job;
}

function remember(callsign: string, route: FlightRoute | null) {
  if (cache.size >= LIMIT) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 200);
    for (const [key] of oldest) cache.delete(key);
  }
  cache.set(callsign, { at: Date.now(), route });
}

function parseRoute(payload: unknown): FlightRoute | null {
  if (!payload || typeof payload !== "object") return null;
  const response = (payload as { response?: unknown }).response;
  if (!response || typeof response !== "object") return null;
  const flight = (response as { flightroute?: unknown }).flightroute;
  if (!flight || typeof flight !== "object") return null;
  const record = flight as {
    callsign_iata?: unknown;
    airline?: { name?: unknown };
    origin?: Record<string, unknown>;
    destination?: Record<string, unknown>;
  };
  const origin = place(record.origin);
  const destination = place(record.destination);
  const airline = typeof record.airline?.name === "string" ? record.airline.name : null;
  if (!origin && !destination && !airline) return null;
  const iata = typeof record.callsign_iata === "string" ? record.callsign_iata : null;
  return { airline, flight: iata, origin, destination };
}

function place(value: Record<string, unknown> | undefined): Place | null {
  if (!value || typeof value.iata_code !== "string") return null;
  const str = (field: unknown, fallback: string) => (typeof field === "string" && field ? field : fallback);
  return {
    iata: value.iata_code,
    icao: str(value.icao_code, value.iata_code),
    city: str(value.municipality, value.iata_code),
    name: str(value.name, value.iata_code),
  };
}

export function isHome(place: Place | null) {
  return place?.iata === "AUH" || place?.icao === "OMAA";
}
