"use client";

import { PlaneLanding, PlaneTakeoff } from "lucide-react";
import type { BoardFlight, BoardPayload } from "@/app/api/board/route";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { flightTitle, liveryFor } from "@/lib/airlines";
import { formatGst } from "@/lib/format";

const LIVE_STAGES = new Set(["final", "landing", "taxi-in", "taxi-out", "takeoff"]);

export function FlightBoard({
  board,
  state,
  now,
  onPick,
  selectedHex,
  className,
}: {
  board: BoardPayload | null;
  state: "loading" | "ready" | "error";
  now: number | null;
  onPick: (hex: string) => void;
  selectedHex: string | null;
  className?: string;
}) {
  const arrivals = board?.arrivals ?? [];
  const departures = board?.departures ?? [];
  return (
    <Tabs defaultValue="arr" className={className}>
      <TabsList className="w-full">
        <TabsTrigger value="arr">
          <PlaneLanding />
          Arrivals
          <span className="text-xs text-muted-foreground tabular-nums">{arrivals.length}</span>
        </TabsTrigger>
        <TabsTrigger value="dep">
          <PlaneTakeoff />
          Departures
          <span className="text-xs text-muted-foreground tabular-nums">{departures.length}</span>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="arr">
        <Rows rows={arrivals} state={state} now={now} onPick={onPick} selectedHex={selectedHex} kind="arr" />
      </TabsContent>
      <TabsContent value="dep">
        <Rows rows={departures} state={state} now={now} onPick={onPick} selectedHex={selectedHex} kind="dep" />
      </TabsContent>
      {board && board.pendingLookups > 0 && (
        <p className="px-1 text-[11px] text-muted-foreground">Matching {board.pendingLookups} more flights to their routes…</p>
      )}
    </Tabs>
  );
}

function Rows({
  rows,
  state,
  now,
  onPick,
  selectedHex,
  kind,
}: {
  rows: BoardFlight[];
  state: "loading" | "ready" | "error";
  now: number | null;
  onPick: (hex: string) => void;
  selectedHex: string | null;
  kind: "arr" | "dep";
}) {
  if (rows.length === 0) {
    return (
      <p className="px-1 py-6 text-center text-sm text-muted-foreground">
        {state === "loading"
          ? "Reading the sky around Abu Dhabi…"
          : state === "error"
            ? "The flight board can't reach the feed right now."
            : kind === "arr"
              ? "No arrivals within 200 nm right now."
              : "No departures on the field or climbing out right now."}
      </p>
    );
  }
  return (
    <div className="max-h-[min(46dvh,26rem)] overflow-y-auto overscroll-contain pr-1">
      <ul className="divide-y divide-border/70">
        {rows.map((row) => {
          const live = LIVE_STAGES.has(row.stage);
          const eta = row.kind === "arr" && row.etaMin != null && !row.onGround && now != null ? new Date(now + row.etaMin * 60_000) : null;
          return (
            <li key={row.hex}>
              <button
                type="button"
                onClick={() => onPick(row.hex)}
                className={`grid w-full grid-cols-[1fr_auto] items-center gap-x-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted ${selectedHex === row.hex ? "bg-muted" : ""}`}
              >
                <span className="min-w-0">
                  <span className="flex items-baseline gap-2">
                    <span className="font-medium tabular-nums">{flightTitle(row.flight) || row.flight}</span>
                    <span className="truncate text-sm">
                      {row.other ? `${row.other.city}` : row.guessed ? (row.kind === "arr" ? "Arriving" : "Departing") : "Route unknown"}
                    </span>
                    {row.other && <span className="text-xs text-muted-foreground">{row.other.iata}</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {row.airline ?? liveryFor(row.callsign).name}
                    {row.typeCode ? ` · ${row.typeCode}` : ""}
                    {row.guessed ? " · direction guessed from climb" : ""}
                  </span>
                </span>
                <span className="flex flex-col items-end">
                  <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${live ? (row.kind === "arr" ? "text-teal-700 dark:text-teal-300" : "text-amber-700 dark:text-amber-300") : ""}`}>
                    {live && <span className="size-1.5 animate-pulse rounded-full bg-current" />}
                    {row.status}
                  </span>
                  {eta && <span className="text-[11px] text-muted-foreground tabular-nums">Lands ~{formatGst(eta)}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
