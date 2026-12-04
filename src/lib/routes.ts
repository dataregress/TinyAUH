export type Place = { iata: string; icao: string; city: string; name: string };

export type FlightRoute = {
  airline: string | null;
  flight: string | null;
  origin: Place | null;
  destination: Place | null;
  /** Next stop when AUH is an intermediate stop; origin and destination then describe the leg into AUH. */
  onward?: Place | null;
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
      const [vrs, adsbdb] = await Promise.all([
        fetchJson(`https://vrs-standing-data.adsb.lol/routes/${callsign.slice(0, 2)}/${callsign}.json`),
        fetchJson(`https://api.adsbdb.com/v0/callsign/${callsign}`),
      ]);
      if (vrs === undefined && adsbdb === undefined) return null;
      const listed = adsbdb ? parseRoute(adsbdb) : null;
      const legs = vrs ? parseVrs(vrs) : null;
      // adsbdb keeps retired routes for years; the VRS standing data is corrected by the community as schedules change.
      const route: FlightRoute | null = legs
        ? { airline: listed?.airline ?? null, flight: listed?.flight ?? null, ...legs }
        : listed;
      if (vrs !== undefined || route) remember(callsign, route);
      return route;
    } finally {
      inflight.delete(callsign);
    }
  })();
  inflight.set(callsign, job);
  return job;
}

/** Parsed JSON, null when the source has no record, undefined when it could not be reached. */
async function fetchJson(url: string): Promise<unknown> {
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "TinyAUH/1.0" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    return await response.json();
  } catch {
    return undefined;
  }
}

export function parseVrs(payload: unknown): Pick<FlightRoute, "origin" | "destination" | "onward"> | null {
  if (!payload || typeof payload !== "object") return null;
  const airports = (payload as { _airports?: unknown })._airports;
  if (!Array.isArray(airports) || airports.length < 2) return null;
  const stops = airports
    .map((value) => {
      if (!value || typeof value !== "object") return null;
      const a = value as Record<string, unknown>;
      if (typeof a.icao !== "string") return null;
      const iata = typeof a.iata === "string" && a.iata ? a.iata : a.icao;
      return {
        iata,
        icao: a.icao,
        city: typeof a.location === "string" && a.location ? a.location : iata,
        name: typeof a.name === "string" && a.name ? a.name : iata,
      } satisfies Place;
    })
    .filter((stop): stop is Place => stop !== null);
  if (stops.length < 2) return null;
  const here = stops.findIndex(isHome);
  if (here === -1) return { origin: stops[0], destination: stops[stops.length - 1] };
  if (here === 0) return { origin: stops[0], destination: stops[1] };
  return { origin: stops[here - 1], destination: stops[here], onward: stops[here + 1] ?? null };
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
