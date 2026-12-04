import { connection } from "next/server";
import { readFeed } from "@/lib/feed";

export async function GET() {
  await connection();
  const { feed, stale, error } = await readFeed(40, 1500);
  if (!feed) {
    return Response.json(
      { aircraft: [], vehicles: [], fetchedAt: Date.now(), feedNow: Date.now(), source: null, stale: true, error },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    {
      aircraft: feed.aircraft,
      vehicles: feed.vehicles,
      fetchedAt: feed.at,
      feedNow: feed.clock,
      serverNow: Date.now(),
      source: feed.source,
      stale,
      error,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
