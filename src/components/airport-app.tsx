"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BookMarked, CloudSun, Info, LocateFixed, Minus, Moon, PlaneTakeoff, Plus, Search, Sun, SunMoon, Sunset, Tv } from "lucide-react";
import airport from "@/data/airport.json";
import { AirportMap, type FollowState, type MapInfo } from "@/components/map/airport-map";
import type { Tag } from "@/components/map/draw-aircraft";
import { FlightBoard } from "@/components/flight-board";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { emergencyLabel, phaseOf, type LiveAircraft } from "@/lib/aircraft";
import { flightTitle, liveryFor, operatorName } from "@/lib/airlines";
import {
  ago,
  formatAltitude,
  formatDistanceNm,
  formatGst,
  formatGstDateTime,
  formatSpeed,
  formatVertical,
} from "@/lib/format";
import { lightingAt, type Lighting } from "@/lib/lighting";
import { closedRunway, favoredDirection, maintenanceLabel, type Favored } from "@/lib/runways";
import {
  dismissHint,
  hintDismissed,
  loadCollection,
  loadFound,
  rememberAircraft,
  rememberFound,
  type Spotted,
} from "@/lib/storage";
import type { BoardPayload } from "@/app/api/board/route";
import type { FlightRoute } from "@/lib/routes";
import type { WeatherPayload } from "@/app/api/weather/route";

type Panel = "weather" | "airport" | "collection" | "sources" | "flights" | null;
type Zoom = { kind: "in" | "out" | "fit"; n: number };

const LIGHT_MODES: { value: Lighting | null; label: string }[] = [
  { value: null, label: "auto, follows Abu Dhabi time" },
  { value: "day", label: "day" },
  { value: "dusk", label: "dusk" },
  { value: "night", label: "night" },
];

const RAIL =
  "pointer-events-auto flex flex-col gap-1 rounded-2xl bg-popover/90 p-1 shadow-[0_10px_30px_rgba(30,30,40,0.16)] ring-1 ring-foreground/10 backdrop-blur-md";

const LOGO_INK: Record<Lighting, { ink: string; sub: string; halo: string }> = {
  day: { ink: "#1d232b", sub: "#4b5563", halo: "255, 255, 255" },
  dusk: { ink: "#2a2131", sub: "#4d4252", halo: "252, 244, 238" },
  night: { ink: "#f6f3ec", sub: "#c9ccd4", halo: "12, 14, 22" },
};

function silhouette(halo: string, glow: number) {
  return `0 0 1px rgba(${halo}, 1), 0 0 2px rgba(${halo}, 0.95), 0 0 4px rgba(${halo}, 0.8), 0 1px ${glow}px rgba(${halo}, 0.9)`;
}

const COVER: Record<string, string> = {
  SKC: "Clear",
  CLR: "Clear",
  NCD: "No cloud",
  NSC: "No significant cloud",
  FEW: "Few",
  SCT: "Scattered",
  BKN: "Broken",
  OVC: "Overcast",
  VV: "Vertical visibility",
};

export function AirportApp({ fontFamily }: { fontFamily: string }) {
  const [aircraft, setAircraft] = useState<LiveAircraft[]>([]);
  const [vehicles, setVehicles] = useState<LiveAircraft[]>([]);
  const [feedSeq, setFeedSeq] = useState(0);
  const [clockSkew, setClockSkew] = useState(0);
  const [board, setBoard] = useState<BoardPayload | null>(null);
  const [boardState, setBoardState] = useState<"loading" | "ready" | "error">("loading");
  const [showBoard, setShowBoard] = useState(true);
  const [wide, setWide] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [weather, setWeather] = useState<WeatherPayload | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  const [tv, setTv] = useState(false);
  const [tilt, setTilt] = useState(true);
  const [follow, setFollow] = useState<FollowState>({ hex: null, paused: false });
  const [flyToken, setFlyToken] = useState(0);
  const [resumeToken, setResumeToken] = useState(0);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [override, setOverride] = useState<Lighting | null>(null);
  const [collection, setCollection] = useState<Spotted[]>([]);
  const [found, setFound] = useState<string[]>([]);
  const [toast, setToast] = useState<(Omit<MapInfo, "eyebrow"> & { eyebrow?: string }) | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [routeEntry, setRouteEntry] = useState<{
    callsign: string;
    route: FlightRoute | null;
    state: "loading" | "done";
  } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const routeCache = useRef(new Map<string, FlightRoute | null>());

  const clock = now == null ? null : new Date(now);
  const lightIndex = Math.max(0, LIGHT_MODES.findIndex((mode) => mode.value === override));
  const lighting = override ?? (clock ? lightingAt(clock, airport.arp.lat, airport.arp.lon) : "day");
  const favored: Favored = favoredDirection(weather?.windDir ?? null, weather?.windSpeed ?? null);
  const closed = clock ? closedRunway(clock) : null;
  const maintenance = clock ? maintenanceLabel(clock) : null;
  const selectedPlane = aircraft.find((plane) => plane.hex === selected) ?? null;
  const places = airport.eggs.length + 1;
  const boardRows = useMemo(() => [...(board?.arrivals ?? []), ...(board?.departures ?? [])], [board]);
  const tags = useMemo(() => {
    const out: Record<string, Tag> = {};
    for (const row of boardRows) out[row.hex] = { kind: row.kind, code: row.other?.iata ?? null, flight: row.flight };
    return out;
  }, [boardRows]);
  const selectedRow = boardRows.find((row) => row.hex === selected) ?? null;

  useEffect(() => {
    const restore = window.setTimeout(() => {
      setFound(loadFound());
      setShowHint(!hintDismissed());
      setCollection(loadCollection());
    }, 0);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(restore);
      window.clearInterval(clock);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", lighting === "night");
  }, [lighting]);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    let stop = false;
    let timer = 0;
    const skews: number[] = [];
    const pull = async () => {
      const started = Date.now();
      try {
        const response = await fetch("/api/traffic", { cache: "no-store" });
        const payload = (await response.json()) as {
          aircraft: LiveAircraft[];
          vehicles?: LiveAircraft[];
          serverNow?: number;
          source: string | null;
          stale: boolean;
          error: string | null;
        };
        if (stop) return;
        const received = Date.now();
        if (payload.serverNow) {
          skews.push(received - payload.serverNow - Math.min(400, (received - started) / 2));
          if (skews.length > 12) skews.shift();
          setClockSkew(Math.min(...skews));
        }
        const nextAircraft = payload.aircraft ?? [];
        setAircraft(nextAircraft);
        setVehicles(payload.vehicles ?? []);
        setFeedSeq((value) => value + 1);
        setSource(payload.source);
        setStale(Boolean(payload.stale));
        setFeedError(response.ok ? null : payload.error);
        setCollection(rememberAircraft(nextAircraft, received));
      } catch {
        if (!stop) setFeedError("The aircraft feed is not reachable.");
      } finally {
        if (!stop) {
          const hidden = document.visibilityState === "hidden";
          timer = window.setTimeout(() => void pull(), Math.max(400, (hidden ? 15_000 : 2000) - (Date.now() - started)));
        }
      }
    };
    void pull();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let stop = false;
    let timer = 0;
    const pull = async () => {
      try {
        const response = await fetch("/api/board", { cache: "no-store" });
        const payload = (await response.json()) as BoardPayload;
        if (stop) return;
        setBoard(payload);
        setBoardState(response.ok ? "ready" : "error");
        timer = window.setTimeout(() => void pull(), payload.pendingLookups > 0 ? 6000 : 15_000);
      } catch {
        if (stop) return;
        setBoardState("error");
        timer = window.setTimeout(() => void pull(), 20_000);
      }
    };
    void pull();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let stop = false;
    const pull = async () => {
      try {
        const response = await fetch("/api/weather", { cache: "no-store" });
        const payload = (await response.json()) as WeatherPayload;
        if (!stop) setWeather(payload);
      } catch {
        if (!stop) setWeather(null);
      }
    };
    void pull();
    const timer = window.setInterval(() => void pull(), 10 * 60 * 1000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const callsign = selectedPlane?.callsign.replace(/\s+/g, "").toUpperCase() ?? "";
    if (!/^[A-Z0-9]{3,8}$/.test(callsign)) return;
    let stop = false;
    const apply = (route: FlightRoute | null, state: "loading" | "done") => {
      if (!stop) setRouteEntry({ callsign, route, state });
    };
    const cached = routeCache.current.get(callsign);
    if (cached !== undefined) {
      const cachedRoute = cached;
      queueMicrotask(() => apply(cachedRoute, "done"));
      return () => {
        stop = true;
      };
    }
    queueMicrotask(() => apply(null, "loading"));
    void fetch(`/api/flight?callsign=${callsign}`, { cache: "no-store" })
      .then((response) => response.json())
      .then((payload: { route: FlightRoute | null }) => {
        routeCache.current.set(callsign, payload.route);
        apply(payload.route, "done");
      })
      .catch(() => apply(null, "done"));
    return () => {
      stop = true;
    };
  }, [selectedPlane?.callsign]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") {
        if (event.key === "Escape") (event.target as HTMLElement).blur();
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        setSearchOpen(true);
        searchRef.current?.focus();
      } else if (event.key === "Escape") {
        setSelected(null);
        setSearchOpen(false);
      }
      else if (event.key === "t" || event.key === "T") setTv((value) => !value);
      else if (event.key === "+" || event.key === "=") setZoom({ kind: "in", n: Date.now() });
      else if (event.key === "-" || event.key === "_") setZoom({ kind: "out", n: Date.now() });
      else if (event.key === "0" || event.key === "h" || event.key === "H") {
        setTv(false);
        setSelected(null);
        setZoom({ kind: "fit", n: Date.now() });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.rows?.length ? 11_000 : 6400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const matches = useMemo(() => {
    const needle = query.trim().toUpperCase().replace(/\s+/g, "");
    if (!needle) return [];
    return aircraft
      .filter((plane) => {
        const livery = liveryFor(plane.callsign);
        const hay = [plane.callsign, plane.registration, plane.hex, plane.typeCode, livery.name, livery.short, flightTitle(plane.callsign), tags[plane.hex]?.flight ?? "", tags[plane.hex]?.code ?? ""]
          .join(" ")
          .toUpperCase()
          .replace(/\s+/g, "");
        return hay.includes(needle);
      })
      .slice(0, 8);
  }, [aircraft, query, tags]);

  const phase = selectedPlane ? phaseOf(selectedPlane) : null;
  const alert = emergencyLabel(selectedPlane?.emergency ?? null);
  const activeCallsign = selectedPlane?.callsign.replace(/\s+/g, "").toUpperCase() ?? "";
  const route = routeEntry?.callsign === activeCallsign ? routeEntry.route : null;
  const routeState = routeEntry?.callsign === activeCallsign ? routeEntry.state : "idle";

  function choose(hex: string) {
    setSelected(hex);
    setFlyToken((value) => value + 1);
    setQuery("");
    setSearchOpen(false);
  }

  function goHome() {
    setTv(false);
    setSelected(null);
    setSearchOpen(false);
    setQuery("");
    setZoom({ kind: "fit", n: Date.now() });
  }

  function pickFromBoard(hex: string) {
    const row = boardRows.find((item) => item.hex === hex);
    if (panel === "flights") setPanel(null);
    if (aircraft.some((plane) => plane.hex === hex)) {
      choose(hex);
      return;
    }
    if (!row) return;
    const name = flightTitle(row.flight) || row.flight;
    setToast({
      id: "board",
      title: `${name} is ${Math.round(row.distanceNm)} nm out`,
      body:
        row.kind === "arr"
          ? `It joins the model once it is within 40 nm${row.etaMin ? `, about ${Math.max(1, row.etaMin - Math.round(40 / 4.5))} minutes from now` : ""}.`
          : "It has left the model's 40 nm circle on its way out.",
    });
  }

  return (
    <main className="relative h-dvh overflow-hidden bg-[#d6d9d8] text-foreground dark:bg-[#14161b]">
      <AirportMap
        aircraft={aircraft}
        vehicles={vehicles}
        feedSeq={feedSeq}
        clockSkew={clockSkew}
        tags={tags}
        font={fontFamily}
        lighting={lighting}
        favored={favored}
        closedRef={closed}
        windDir={weather?.windDir ?? null}
        selectedHex={selected}
        flyToken={flyToken}
        zoomToken={zoom}
        tv={tv}
        tilt={tilt}
        resumeToken={resumeToken}
        onSelect={(hex) => {
          setSelected(hex);
          if (hex) setFlyToken((value) => value + 1);
        }}
        onFollow={(state) => {
          setFollow(state);
          if (tv && state.hex) setSelected(state.hex);
        }}
        onEgg={(egg) => {
          setFound(rememberFound(egg.id));
          setToast(egg);
        }}
        onInfo={(info) => {
          setSelected(null);
          setToast(info);
        }}
      />

      <div className="pointer-events-none absolute top-3 left-4 z-30 select-none sm:top-4 sm:left-5">
        <h1
          className="font-display text-[1.9rem] leading-none tracking-tight transition-[color,text-shadow] duration-700"
          style={{ color: LOGO_INK[lighting].ink, textShadow: silhouette(LOGO_INK[lighting].halo, 16) }}
        >
          TinyAUH
        </h1>
        <p
          className="mt-1 flex items-center gap-1.5 text-[0.68rem] font-medium transition-[color,text-shadow] duration-700"
          style={{ color: LOGO_INK[lighting].sub, textShadow: silhouette(LOGO_INK[lighting].halo, 10) }}
        >
          <span className={`size-1.5 rounded-full ${feedError ? "bg-destructive" : stale ? "bg-amber-500" : "bg-emerald-600"}`} />
          {feedError ? "Feed quiet" : stale ? "Delayed" : "Live"}
          <span aria-hidden>·</span>
          <span suppressHydrationWarning>{clock ? `${formatGst(clock)} GST` : "GST"}</span>
        </p>
      </div>

      <TooltipProvider delay={250}>
        <div className="pointer-events-none absolute top-3 right-3 z-30 flex flex-col items-end gap-2 sm:top-4 sm:right-4">
          <nav aria-label="Map tools" className={RAIL}>
            <RailButton label="Search flights" shortcut="/" active={searchOpen} onClick={() => setSearchOpen((value) => !value)}>
              <Search />
            </RailButton>
            <RailButton
              label="Arrivals and departures"
              active={showBoard && wide}
              onClick={() => {
                if (wide) setShowBoard((value) => !value);
                else setPanel("flights");
              }}
            >
              <PlaneTakeoff />
            </RailButton>
            <RailButton label={tv ? "Stop following" : "TV mode: follow the action"} shortcut="T" active={tv} onClick={() => setTv((value) => !value)}>
              <Tv />
            </RailButton>
            <RailButton label="Back to the airport" shortcut="0" onClick={goHome}>
              <LocateFixed />
            </RailButton>
            <Separator className="mx-auto my-0.5 w-6" />
            <RailButton label={`Collection: ${collection.length} spotted`} onClick={() => setPanel("collection")}>
              <BookMarked />
              {collection.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-primary px-1 text-center text-[0.6rem] leading-4 font-semibold text-primary-foreground tabular-nums">
                  {collection.length > 99 ? "99+" : collection.length}
                </span>
              )}
            </RailButton>
            <RailButton label="Field weather" onClick={() => setPanel("weather")}>
              <CloudSun />
            </RailButton>
            <RailButton label="About the airport" onClick={() => setPanel("airport")}>
              <Info />
            </RailButton>
          </nav>
          <div role="group" aria-label="View" className={RAIL}>
            <RailButton label="Zoom in" shortcut="+" onClick={() => setZoom({ kind: "in", n: Date.now() })}>
              <Plus />
            </RailButton>
            <RailButton label="Zoom out" shortcut="-" onClick={() => setZoom({ kind: "out", n: Date.now() })}>
              <Minus />
            </RailButton>
            <RailButton label={tilt ? "Look straight down" : "Tilt the view"} onClick={() => setTilt((value) => !value)}>
              <span className="text-[11px] font-semibold">{tilt ? "2D" : "3D"}</span>
            </RailButton>
            <RailButton
              label={`Lighting: ${LIGHT_MODES[lightIndex].label}. Switch to ${LIGHT_MODES[(lightIndex + 1) % LIGHT_MODES.length].label}`}
              onClick={() => setOverride(LIGHT_MODES[(lightIndex + 1) % LIGHT_MODES.length].value)}
            >
              {override === "day" ? <Sun /> : override === "dusk" ? <Sunset /> : override === "night" ? <Moon /> : <SunMoon />}
            </RailButton>
          </div>
        </div>
      </TooltipProvider>

      {searchOpen && (
        <div className="pointer-events-auto absolute top-3 right-[4.25rem] z-40 w-[min(22rem,calc(100vw-5.25rem))] sm:top-4 sm:right-[4.75rem]">
          <label className="sr-only" htmlFor="flight-search">
            Search by flight, callsign, or registration
          </label>
          <Input
            id="flight-search"
            ref={searchRef}
            autoFocus
            value={query}
            placeholder="Flight, callsign, or registration"
            className="h-10 rounded-xl bg-popover/95 shadow-[0_10px_30px_rgba(30,30,40,0.16)] backdrop-blur-md"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && matches[0]) choose(matches[0].hex);
              if (event.key === "Escape") {
                setQuery("");
                setSearchOpen(false);
              }
            }}
            autoComplete="off"
          />
          {query.trim() && (
            <ul className="mt-1.5 overflow-hidden rounded-xl bg-popover shadow-lg ring-1 ring-foreground/10">
              {matches.length === 0 ? (
                <li className="px-3 py-2 text-sm text-muted-foreground">No aircraft matches that.</li>
              ) : (
                matches.map((plane) => (
                  <li key={plane.hex}>
                    <button
                      type="button"
                      className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left hover:bg-muted"
                      onClick={() => choose(plane.hex)}
                    >
                      <span className="font-medium">{flightTitle(plane.callsign) || plane.registration}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {plane.registration} · {plane.typeCode || plane.typeName} · {phaseOf(plane).label}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}

      {tv && (
        <div className="pointer-events-auto absolute top-[4.75rem] left-3 z-30 flex max-w-[calc(100vw-5.5rem)] items-center gap-2 rounded-full bg-popover/92 px-3 py-1.5 text-sm shadow-md ring-1 ring-foreground/10 backdrop-blur-md sm:top-4 sm:left-1/2 sm:-translate-x-1/2">
          <span className="truncate">
            {follow.paused
              ? "Follow paused"
              : follow.hex
                ? `Following ${titleOf(aircraft.find((plane) => plane.hex === follow.hex))}`
                : "Waiting for a flight worth following"}
          </span>
          {follow.paused && (
            <Button size="xs" variant="secondary" onClick={() => setResumeToken((value) => value + 1)}>
              Resume
            </Button>
          )}
        </div>
      )}

      {showBoard && !searchOpen && (
        <aside className="pointer-events-auto absolute top-4 right-[4.75rem] z-20 hidden w-[23rem] rounded-2xl bg-popover/92 p-2 shadow-[0_12px_40px_rgba(30,20,10,0.22)] ring-1 ring-foreground/10 backdrop-blur-md lg:block">
          <FlightBoard board={board} state={boardState} now={now} onPick={pickFromBoard} selectedHex={selected} />
        </aside>
      )}

      {selectedPlane && phase && (
        <article className="pointer-events-auto absolute inset-x-3 bottom-8 z-30 max-h-[46dvh] overflow-auto rounded-2xl bg-popover/94 p-4 shadow-[0_16px_50px_rgba(40,28,16,0.2)] ring-1 ring-foreground/10 backdrop-blur-md sm:inset-x-auto sm:right-auto sm:bottom-10 sm:left-4 sm:w-[22rem]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[0.68rem] tracking-[0.16em] text-muted-foreground uppercase">
                {operatorName(selectedPlane.callsign, route?.airline)}
              </p>
              <h2 className="font-display text-3xl leading-none">{flightTitle(selectedPlane.callsign) || selectedPlane.registration || "Aircraft"}</h2>
            </div>
            <div className="flex flex-col items-end gap-1">
              {selectedPlane.typeCode && <Badge variant="secondary">{selectedPlane.typeCode}</Badge>}
              <button type="button" className="text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>
          </div>
          {typeLine(selectedPlane) && <p className="mt-2 text-sm">{typeLine(selectedPlane)}</p>}
          {selectedRow && (
            <p className="mt-2 flex items-center gap-2 text-sm">
              <Badge variant="outline" className={selectedRow.kind === "arr" ? "border-teal-600/40 text-teal-700 dark:text-teal-300" : "border-amber-600/40 text-amber-700 dark:text-amber-300"}>
                {selectedRow.kind === "arr" ? "Arrival" : "Departure"}
              </Badge>
              <span>{selectedRow.status}</span>
            </p>
          )}
          {route?.origin && route.destination && (
            <p className="mt-2 text-sm">
              Scheduled {route.origin.city} {route.origin.iata} to {route.destination.city} {route.destination.iata}
              {route.onward && `, continuing to ${route.onward.city} ${route.onward.iata}`}
            </p>
          )}
          {routeState === "loading" && <p className="mt-2 text-sm text-muted-foreground">Looking up the scheduled route…</p>}
          <Separator className="my-3" />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div>
              <dt className="text-muted-foreground">State</dt>
              <dd className={alert ? "text-destructive" : undefined}>{alert ?? phase.label}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Speed</dt>
              <dd>{formatSpeed(selectedPlane.gsKt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Altitude</dt>
              <dd>{formatAltitude(selectedPlane.altitudeFt, selectedPlane.onGround)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Vertical</dt>
              <dd>{selectedPlane.onGround ? "On the ground" : formatVertical(selectedPlane.vertRateFpm)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Heading</dt>
              <dd>{selectedPlane.headingKnown ? `${Math.round(selectedPlane.heading)}°` : "Not reported"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Distance</dt>
              <dd>{formatDistanceNm(selectedPlane.distanceNm)}</dd>
            </div>
          </dl>
          {selectedPlane.squawk && (
            <p className="mt-3 text-xs text-muted-foreground">Squawk {selectedPlane.squawk}</p>
          )}
          {selectedPlane.onGround && (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Ground positions come from the aircraft&apos;s own transponder every second or two. The dotted line is where it is heading, not a taxi clearance.
            </p>
          )}
        </article>
      )}

      {toast && (
        <div className="pointer-events-none absolute inset-x-3 bottom-24 z-40 sm:inset-x-auto sm:left-4 sm:w-[22rem]">
          <div className="rounded-2xl bg-popover/95 p-3 shadow-lg ring-1 ring-foreground/10">
            <p className="text-[0.68rem] tracking-[0.14em] text-muted-foreground uppercase">
              {toast.eyebrow ?? (toast.id === "board" ? "Beyond the model" : "Found on the field")}
            </p>
            <p className="font-display text-xl leading-tight">{toast.title}</p>
            <p className="mt-1 text-sm leading-relaxed">{toast.body}</p>
            {toast.rows && toast.rows.length > 0 && (
              <ul className="mt-2 divide-y divide-foreground/10 border-t border-foreground/10 text-sm">
                {toast.rows.map((row) => (
                  <li key={`${row.label}-${row.value}`} className="flex items-baseline justify-between gap-3 py-1">
                    <span className="min-w-0 truncate">{row.label}</span>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">{row.value}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {showHint && !toast && !selectedPlane && (
        <div className="pointer-events-auto absolute inset-x-3 bottom-8 z-20 flex items-start justify-between gap-3 rounded-2xl bg-popover/90 px-3 py-2 text-sm shadow-md ring-1 ring-foreground/10 sm:left-4 sm:w-[22rem]">
          <p>Scroll or pinch to move around. Click an aircraft, a bus, or a stop. The target button on the left brings you back to the airport.</p>
          <button
            type="button"
            className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => {
              dismissHint();
              setShowHint(false);
            }}
          >
            Hide
          </button>
        </div>
      )}

      <p className="pointer-events-auto absolute bottom-1 left-3 z-20 max-w-[calc(100%-1.5rem)] truncate text-left text-[10px] text-muted-foreground sm:left-4">
        <button type="button" className="underline-offset-2 hover:underline" onClick={() => setPanel("sources")}>
          {source ? `Aircraft ${source}` : "Aircraft feed"} · Buses by timetable · Map © OpenStreetMap · Weather AWC
        </button>
      </p>

      <p className="sr-only" aria-live="polite">
        {aircraft.length} aircraft near Zayed International.
        {selectedPlane && phase ? `${flightTitle(selectedPlane.callsign)} is ${phase.label}.` : ""}
        {feedError ?? ""}
      </p>

      <Dialog open={panel !== null} onOpenChange={(open) => !open && setPanel(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          {panel === "weather" && (
            <>
              <DialogHeader>
                <DialogTitle>Field weather</DialogTitle>
                <DialogDescription>
                  The latest METAR and TAF for OMAA. This is the observation, not a controller&apos;s ATIS.
                </DialogDescription>
              </DialogHeader>
              <WeatherBody weather={weather} favored={favored} note={maintenance} />
            </>
          )}
          {panel === "airport" && (
            <>
              <DialogHeader>
                <DialogTitle>Zayed International</DialogTitle>
                <DialogDescription>AUH · OMAA · 16.5 NM east of Abu Dhabi.</DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm leading-relaxed">
                <p>
                  Terminal A sits between the two runways. It opened on 31 October 2023 and replaced terminals 1, 2 and 3, which are still drawn to the south, closed.
                </p>
                <ul className="space-y-1 text-muted-foreground">
                  <li>Elevation 83 ft. Reference point on the centreline of 13R/31L.</li>
                  <li>13L/31R is 4,100 × 60 m. 13R/31L is 4,106 × 60 m.</li>
                  <li>Magnetic variation about 2° east. Aerodrome code 4F.</li>
                  <li>13R/31L maintenance: Tue, Thu, Sat, 15:30–18:30 GST.</li>
                  <li>13L/31R maintenance: Mon, Wed, Fri, Sun, the same hours.</li>
                </ul>
                {maintenance && <p>{maintenance}</p>}
                <p className="text-muted-foreground">
                  There is no air traffic control audio in this model. Taxi routes are not clearances.
                </p>
              </div>
            </>
          )}
          {panel === "collection" && (
            <>
              <DialogHeader>
                <DialogTitle>Collection</DialogTitle>
                <DialogDescription>
                  Aircraft that passed near the field while this browser was open. Kept on this device.
                </DialogDescription>
              </DialogHeader>
              {collection.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  The book is empty. Leave the model open and arriving aircraft will collect here.
                </p>
              ) : (
                <ScrollArea className="h-[min(58dvh,26rem)] pr-3">
                  <ul className="divide-y divide-border">
                    {collection.map((item) => (
                      <li key={item.hex} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                        <div>
                          <p className="font-medium">{item.registration || item.callsign || item.hex}</p>
                          <p className="text-xs text-muted-foreground">
                            {item.airline} · {item.typeName}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground">{now == null ? "" : ago(item.lastSeen, now)}</span>
                      </li>
                    ))}
                  </ul>
                </ScrollArea>
              )}
            </>
          )}
          {panel === "flights" && (
            <>
              <DialogHeader>
                <DialogTitle>Arrivals and departures</DialogTitle>
                <DialogDescription>Live from ADS-B, matched to scheduled routes. Tap a flight to find it.</DialogDescription>
              </DialogHeader>
              <FlightBoard board={board} state={boardState} now={now} onPick={pickFromBoard} selectedHex={selected} />
            </>
          )}
          {panel === "sources" && (
            <>
              <DialogHeader>
                <DialogTitle>Sources</DialogTitle>
                <DialogDescription>
                  A small live model of Abu Dhabi&apos;s airport. Positions refresh every two seconds and are smoothed between fixes.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
                <p>Aircraft positions from {source ?? "public ADS-B feeds"} (adsb.fi, with adsb.lol as fallback).</p>
                <p>
                  Yellow and red ground vehicles are airside service vehicles that carry their own ADS-B transponders, from the same
                  feed. Most of the ramp fleet (tugs, buses, loaders) does not broadcast, so only a few show up.
                </p>
                <p>
                  Public buses (A1, A2, A10, A40, K4 and N2) are placed from the Abu Dhabi Mobility timetables effective 20 March
                  2026 along OpenStreetMap roads. Abu Dhabi publishes no live bus positions, so these are where the buses should
                  be, not tracked. Click a teal stop sign for its next buses.
                </p>
                <p>Scheduled routes from the community-maintained Virtual Radar Server route database (via adsb.lol), with adsbdb as a fallback and for airline names. They are airline schedules, not the clearance the crew was given.</p>
                <p>Weather from the Aviation Weather Center METAR and TAF for OMAA.</p>
                <p>The illustration is drawn in your browser from OpenStreetMap buildings, roads, stands and taxiways.</p>
                <p>Arrivals and departures come from aircraft within 200 nm whose scheduled route starts or ends at AUH.</p>
                <p>Map geometry © OpenStreetMap contributors, ODbL. Runway facts from the UAE GCAA AIP.</p>
                <p>Not affiliated with Abu Dhabi Airports or Etihad Airways. {found.length} of {places} places found.</p>
              </div>
              <p className="border-t border-border pt-3 text-sm">
                Built by{" "}
                <a
                  href="https://www.linkedin.com/in/waqa5ahm3d/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium underline underline-offset-2 hover:text-primary"
                >
                  Waqas Ahmed
                </a>{" "}
                <span className="text-muted-foreground">on LinkedIn</span>
              </p>
            </>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}

function RailButton({
  label,
  shortcut,
  active,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-lg"
            variant={active ? "default" : "ghost"}
            className="relative rounded-xl"
            aria-label={label}
            aria-pressed={active}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="left" sideOffset={8}>
        {label}
        {shortcut && <kbd className="rounded bg-background/20 px-1 font-mono text-[0.65rem]">{shortcut}</kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

function WeatherBody({
  weather,
  favored,
  note,
}: {
  weather: WeatherPayload | null;
  favored: Favored;
  note: string | null;
}) {
  if (!weather || weather.error) {
    return <p className="text-sm text-muted-foreground">Weather is not available right now.</p>;
  }
  const wind =
    weather.windSpeed === 0
      ? "Calm"
      : `${weather.windDir ?? "—"}° at ${weather.windSpeed ?? "—"} kt${weather.windGust ? `, gust ${weather.windGust}` : ""}`;
  const favoredText =
    favored === "31" ? "Runway 31 is favored" : favored === "13" ? "Runway 13 is favored" : "Wind is light. Either direction.";
  return (
    <div className="space-y-3 text-sm">
      <p>
        {wind}. {favoredText}.
      </p>
      <p>
        {weather.temperatureC ?? "—"}°C, dew point {weather.dewpointC ?? "—"}°C. Visibility {weather.visibility}. QNH{" "}
        {weather.qnhHpa ?? "—"} hPa.
        {weather.nosig ? " No significant change." : ""}
      </p>
      <p>
        {weather.clouds.length
          ? weather.clouds
              .map((cloud) => `${COVER[cloud.cover] ?? cloud.cover}${cloud.baseFt ? ` at ${cloud.baseFt.toLocaleString("en-US")} ft` : ""}`)
              .join(", ")
          : "No cloud groups reported."}
      </p>
      {note && <p>{note}</p>}
      {weather.observedAt && (
        <p className="text-xs text-muted-foreground">Observed {formatGstDateTime(new Date(weather.observedAt))} GST</p>
      )}
      {weather.rawMetar && <p className="font-mono text-[11px] leading-relaxed break-all">{weather.rawMetar}</p>}
      {weather.rawTaf && <p className="font-mono text-[11px] leading-relaxed break-all">{weather.rawTaf}</p>}
    </div>
  );
}

function typeLine(plane: LiveAircraft) {
  const type = plane.typeName && plane.typeName !== "Aircraft" ? plane.typeName : "";
  return [plane.registration, type].filter(Boolean).join(" · ");
}

function titleOf(plane: LiveAircraft | undefined) {
  if (!plane) return "a flight";
  return flightTitle(plane.callsign) || plane.registration || "a flight";
}
