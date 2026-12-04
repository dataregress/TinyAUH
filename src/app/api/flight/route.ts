import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { readFeed } from "@/lib/feed";
import { cachedRoute, cleanCallsign, lookupRoute } from "@/lib/routes";

/** Only callsigns of aircraft the live feed currently shows are looked up upstream. */
async function isLive(callsign: string) {
  for (const [radius, ttl] of [
    [40, 15_000],
    [200, 60_000],
  ] as const) {
    const { feed } = await readFeed(radius, ttl);
    if (feed?.aircraft.some((plane) => cleanCallsign(plane.callsign) === callsign)) return true;
  }
  return false;
}

export async function GET(request: NextRequest) {
  await connection();
  const callsign = cleanCallsign(request.nextUrl.searchParams.get("callsign") ?? "");
  if (!callsign) {
    return Response.json({ route: null, error: "Unrecognised callsign" }, { status: 400 });
  }
  const known = cachedRoute(callsign);
  if (known !== undefined) return Response.json({ route: known }, { headers: { "Cache-Control": "no-store" } });
  if (!(await isLive(callsign))) {
    return Response.json({ route: null, error: "That callsign is not in the live feed" }, { status: 404 });
  }
  const route = await lookupRoute(callsign);
  return Response.json({ route }, { headers: { "Cache-Control": "no-store" } });
}
