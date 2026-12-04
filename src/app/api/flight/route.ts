import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { cleanCallsign, lookupRoute } from "@/lib/routes";

export async function GET(request: NextRequest) {
  await connection();
  const callsign = cleanCallsign(request.nextUrl.searchParams.get("callsign") ?? "");
  if (!callsign) {
    return Response.json({ route: null, error: "Unrecognised callsign" }, { status: 400 });
  }
  const route = await lookupRoute(callsign);
  return Response.json({ route }, { headers: { "Cache-Control": "no-store" } });
}
