import { connection } from "next/server";
import type { NextRequest } from "next/server";

export type FlightRoute = {
  airline: string | null;
  origin: { iata: string; city: string } | null;
  destination: { iata: string; city: string } | null;
};

const cache = new Map<string, { at: number; route: FlightRoute | null }>();
const TTL = 2 * 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  await connection();
  const callsign = (request.nextUrl.searchParams.get("callsign") ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!/^[A-Z0-9]{3,8}$/.test(callsign)) {
    return Response.json({ route: null, error: "Unrecognised callsign" }, { status: 400 });
  }
  const cached = cache.get(callsign);
  if (cached && Date.now() - cached.at < TTL) {
    return Response.json({ route: cached.route }, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const response = await fetch(`https://api.adsbdb.com/v0/callsign/${callsign}`, {
      headers: { Accept: "application/json", "User-Agent": "TinyAUH/1.0" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!response.ok) {
      cache.set(callsign, { at: Date.now(), route: null });
      return Response.json({ route: null }, { headers: { "Cache-Control": "no-store" } });
    }
    const payload: unknown = await response.json();
    const route = parseRoute(payload);
    if (cache.size > 300) {
      const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (oldest) cache.delete(oldest[0]);
    }
    cache.set(callsign, { at: Date.now(), route });
    return Response.json({ route }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ route: null }, { headers: { "Cache-Control": "no-store" } });
  }
}

function parseRoute(payload: unknown): FlightRoute | null {
  if (!payload || typeof payload !== "object") return null;
  const response = (payload as { response?: unknown }).response;
  if (!response || typeof response !== "object") return null;
  const flight = (response as { flightroute?: unknown }).flightroute;
  if (!flight || typeof flight !== "object") return null;
  const record = flight as {
    airline?: { name?: unknown };
    origin?: { iata_code?: unknown; municipality?: unknown };
    destination?: { iata_code?: unknown; municipality?: unknown };
  };
  const origin = place(record.origin);
  const destination = place(record.destination);
  const airline = typeof record.airline?.name === "string" ? record.airline.name : null;
  if (!origin && !destination && !airline) return null;
  return { airline, origin, destination };
}

function place(value: { iata_code?: unknown; municipality?: unknown } | undefined) {
  if (!value || typeof value.iata_code !== "string") return null;
  const city = typeof value.municipality === "string" ? value.municipality : value.iata_code;
  return { iata: value.iata_code, city };
}
