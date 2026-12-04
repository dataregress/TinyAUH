import { connection } from "next/server";
import type { LiveAircraft } from "@/lib/aircraft";
import { angleDiff } from "@/lib/geo";
import { readFeed } from "@/lib/feed";
import { cachedRoute, cleanCallsign, isHome, lookupRoute, type FlightRoute, type Place } from "@/lib/routes";

export type BoardKind = "arr" | "dep";

export type BoardStage =
  | "inbound"
  | "approach"
  | "final"
  | "landing"
  | "taxi-in"
  | "arrived"
  | "at-stand"
  | "taxi-out"
  | "takeoff"
  | "departed";

export type BoardFlight = {
  hex: string;
  kind: BoardKind;
  callsign: string;
  flight: string;
  airline: string | null;
  other: Place | null;
  typeCode: string;
  registration: string;
  stage: BoardStage;
  status: string;
  etaMin: number | null;
  distanceNm: number;
  altitudeFt: number | null;
  onGround: boolean;
  guessed: boolean;
};

export type BoardPayload = {
  arrivals: BoardFlight[];
  departures: BoardFlight[];
  updatedAt: number;
  pendingLookups: number;
  error: string | null;
};

const LOOKUPS_PER_CALL = 18;
const NEAR_FIELD_NM = 4.5;

export async function GET() {
  await connection();
  const { feed, error } = await readFeed(200, 20_000);
  if (!feed) {
    const empty: BoardPayload = { arrivals: [], departures: [], updatedAt: Date.now(), pendingLookups: 0, error };
    return Response.json(empty, { status: 502, headers: { "Cache-Control": "no-store" } });
  }

  const candidates = feed.aircraft.filter(candidate);
  const missing = candidates
    .map((plane) => cleanCallsign(plane.callsign))
    .filter((callsign): callsign is string => !!callsign && cachedRoute(callsign) === undefined);
  const batch = [...new Set(missing)].sort((a, b) => priority(a, candidates) - priority(b, candidates)).slice(0, LOOKUPS_PER_CALL);
  await Promise.race([
    runLimited(batch, 5, (callsign) => lookupRoute(callsign)),
    new Promise((resolve) => setTimeout(resolve, 4500)),
  ]);

  const arrivals: BoardFlight[] = [];
  const departures: BoardFlight[] = [];
  for (const plane of candidates) {
    const callsign = cleanCallsign(plane.callsign);
    const route = callsign ? cachedRoute(callsign) : undefined;
    const row = classify(plane, route ?? null);
    if (!row) continue;
    (row.kind === "arr" ? arrivals : departures).push(row);
  }
  arrivals.sort((a, b) => order(a) - order(b));
  departures.sort((a, b) => order(a) - order(b));

  const payload: BoardPayload = {
    arrivals,
    departures,
    updatedAt: feed.at,
    pendingLookups: Math.max(0, new Set(missing).size - batch.length),
    error: null,
  };
  return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
}

function candidate(plane: LiveAircraft) {
  if (!cleanCallsign(plane.callsign)) return false;
  if (plane.onGround) return plane.distanceNm < NEAR_FIELD_NM;
  const alt = plane.altitudeFt ?? 0;
  if (plane.distanceNm < 45) return alt < 24_000;
  if (plane.distanceNm > 200 || alt > 40_000) return false;
  const course = plane.trackDeg ?? plane.heading;
  const home = (Math.atan2(-plane.x, -plane.y) * 180) / Math.PI;
  if (angleDiff(course, home) < 30) return true;
  return plane.distanceNm < 80 && angleDiff(course, home + 180) < 30;
}

function priority(callsign: string, list: LiveAircraft[]) {
  const plane = list.find((item) => cleanCallsign(item.callsign) === callsign);
  if (!plane) return 999;
  if (plane.onGround) return 0;
  const descending = (plane.vertRateFpm ?? 0) < -300;
  return plane.distanceNm * (descending ? 0.6 : 1);
}

function classify(plane: LiveAircraft, route: FlightRoute | null): BoardFlight | null {
  let kind: BoardKind | null = null;
  let guessed = false;
  if (route) {
    const climbingOut = !plane.onGround && (plane.vertRateFpm ?? 0) > 300;
    if (isHome(route.destination) && !(route.onward && climbingOut)) kind = "arr";
    else if (isHome(route.origin) || route.onward) kind = "dep";
    else return null;
  } else if (!plane.onGround && plane.distanceNm < 30) {
    const vr = plane.vertRateFpm ?? 0;
    const alt = plane.altitudeFt ?? 0;
    if (alt < 12_000 && vr < -300) kind = "arr";
    else if (alt < 14_000 && vr > 300) kind = "dep";
    guessed = true;
  }
  if (!kind) return null;

  const airborne = !plane.onGround;
  const alt = plane.altitudeFt ?? 0;
  const vr = plane.vertRateFpm ?? 0;
  let stage: BoardStage;
  let etaMin: number | null = null;
  if (kind === "arr") {
    if (airborne) {
      if (plane.distanceNm > 45 && vr > 600 && alt > 15_000) return null;
      const knots = Math.max(plane.gsKt, 140);
      etaMin = Math.max(1, Math.round((plane.distanceNm / knots) * 60 * 1.18 + (plane.distanceNm > 25 ? 3 : 0.5)));
      stage = plane.distanceNm < 7 && alt < 2600 ? "final" : plane.distanceNm < 30 && alt < 10_000 ? "approach" : "inbound";
      if (plane.distanceNm < 3 && alt < 600) stage = "landing";
    } else {
      stage = plane.gsKt >= 45 ? "landing" : plane.gsKt >= 3 ? "taxi-in" : "arrived";
    }
  } else if (airborne) {
    if (plane.distanceNm > 80) return null;
    if (vr < -800 && plane.distanceNm > 30) return null;
    stage = "departed";
  } else {
    stage = plane.gsKt >= 45 ? "takeoff" : plane.gsKt >= 3 ? "taxi-out" : "at-stand";
  }

  return {
    hex: plane.hex,
    kind,
    callsign: plane.callsign,
    flight: route?.flight && /^([A-Z]{2}|[A-Z]\d|\d[A-Z])\d{1,4}[A-Z]?$/.test(route.flight) ? route.flight : plane.callsign,
    airline: route?.airline ?? null,
    other: kind === "arr" ? (route?.origin ?? null) : (route?.onward ?? route?.destination ?? null),
    typeCode: plane.typeCode,
    registration: plane.registration,
    stage,
    status: statusText(stage, plane, etaMin),
    etaMin,
    distanceNm: Math.round(plane.distanceNm * 10) / 10,
    altitudeFt: plane.onGround ? null : plane.altitudeFt,
    onGround: plane.onGround,
    guessed,
  };
}

function statusText(stage: BoardStage, plane: LiveAircraft, eta: number | null) {
  const nm = Math.round(plane.distanceNm);
  switch (stage) {
    case "inbound":
      return `Inbound, ${nm} nm out`;
    case "approach":
      return `On approach, ${nm} nm`;
    case "final":
      return "On final";
    case "landing":
      return plane.onGround ? "Landing roll" : "Touching down";
    case "taxi-in":
      return "Taxiing to stand";
    case "arrived":
      return "Arrived";
    case "at-stand":
      return "At stand";
    case "taxi-out":
      return "Taxiing to runway";
    case "takeoff":
      return "Takeoff roll";
    case "departed":
      return `Departed, ${nm} nm out`;
    default:
      return eta ? `${eta} min` : "";
  }
}

const RANK: Record<BoardStage, number> = {
  landing: 0,
  final: 1,
  approach: 2,
  inbound: 3,
  "taxi-in": 4,
  arrived: 5,
  takeoff: 0,
  "taxi-out": 1,
  "at-stand": 2,
  departed: 3,
};

function order(row: BoardFlight) {
  const inside = row.kind === "arr" && row.etaMin != null ? row.etaMin : row.distanceNm;
  return RANK[row.stage] * 10_000 + inside;
}

async function runLimited<T>(items: T[], limit: number, job: (item: T) => Promise<unknown>) {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index++];
      await job(item);
    }
  });
  await Promise.all(workers);
}
