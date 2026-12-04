import data from "@/data/transit.json";

/**
 * Public buses that serve Zayed International, placed by timetable rather than tracking:
 * Abu Dhabi Mobility publishes schedules but no live bus positions.
 */

export type BusStop = { code: string; name: string; x: number; y: number };

export type Call = { code: string; name: string; at: number };

export type Bus = {
  id: string;
  route: string;
  /** "to Al Zahiyah" or "from Khalifa Street". */
  title: string;
  x: number;
  y: number;
  heading: number;
  speed: number;
  fade: number;
  /** Stop code while the bus waits at a stop. */
  at: string | null;
  /** Calls still ahead, with timetable minutes after Abu Dhabi midnight. */
  calls: Call[];
};

export type Departure = { route: string; title: string; at: number; arrival: boolean };

type Pattern = {
  route: string;
  title: string;
  path: number;
  stops: string[];
  entersFromClouds: boolean;
  leavesIntoClouds: boolean;
};

type Path = { points: [number, number][]; cum: number[]; marks: number[] };

type Step = { t0: number; t1: number; s0: number; s1: number };

type Trip = { id: number; pattern: Pattern; times: number[]; steps: Step[]; start: number; end: number };

const ROAD_SPEED = 13;
const LAYOVER_S = 240;
const TERMINUS_S = 150;
const FADE_S = 18;
const RAMP = 0.15;
const DAY_MS = 86_400_000;
const DUBAI_OFFSET_MS = 4 * 3_600_000;

export const BUS_SOURCE = data.source;
export const BUS_STOPS: BusStop[] = data.stops;
const STOP_NAMES = new Map(BUS_STOPS.map((stop) => [stop.code, stop.name]));
const PATTERNS = data.patterns as Pattern[];

const PATHS: Path[] = data.paths.map((raw) => {
  const points = raw.points as [number, number][];
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  return { points, cum, marks: raw.marks };
});

const TRIPS: Record<"weekday" | "weekend", Trip[]> = {
  weekday: data.trips.weekday.map((row, index) => buildTrip(row, index)),
  weekend: data.trips.weekend.map((row, index) => buildTrip(row, index + 10_000)),
};

function buildTrip(row: number[], id: number): Trip {
  const [patternIndex, ...minutes] = row;
  const pattern = PATTERNS[patternIndex];
  const path = PATHS[pattern.path];
  const length = path.cum.at(-1) ?? 0;
  const times = minutes.map((m) => m * 60);
  const marks = path.marks;
  const steps: Step[] = [];
  const dwell = (i: number) => {
    const before = i > 0 ? times[i] - times[i - 1] : Infinity;
    const after = i < times.length - 1 ? times[i + 1] - times[i] : Infinity;
    return Math.min(35, 0.25 * Math.min(before, after));
  };

  if (pattern.entersFromClouds) {
    const arrive = times[0] - dwell(0);
    const run = marks[0] / (ROAD_SPEED * (1 - RAMP));
    steps.push({ t0: arrive - run, t1: arrive, s0: 0, s1: marks[0] });
    steps.push({ t0: arrive, t1: times[0], s0: marks[0], s1: marks[0] });
  } else {
    steps.push({ t0: times[0] - LAYOVER_S, t1: times[0], s0: marks[0], s1: marks[0] });
  }
  for (let i = 1; i < times.length; i++) {
    const arrive = Math.max(times[i - 1] + 10, times[i] - dwell(i));
    steps.push({ t0: times[i - 1], t1: arrive, s0: marks[i - 1], s1: marks[i] });
    steps.push({ t0: arrive, t1: Math.max(arrive, times[i]), s0: marks[i], s1: marks[i] });
  }
  const last = times.at(-1) ?? 0;
  const lastMark = marks.at(-1) ?? 0;
  if (pattern.leavesIntoClouds) {
    const run = (length - lastMark) / (ROAD_SPEED * (1 - RAMP));
    steps.push({ t0: last, t1: last + run, s0: lastMark, s1: length });
  } else {
    steps.push({ t0: last, t1: last + TERMINUS_S, s0: lastMark, s1: lastMark });
  }
  return { id, pattern, times: minutes, steps, start: steps[0].t0, end: steps.at(-1)?.t1 ?? last };
}

/** Abu Dhabi has no daylight saving, so local time is always UTC+4. */
function localDay(ms: number) {
  const local = ms + DUBAI_OFFSET_MS;
  const day = Math.floor(local / DAY_MS);
  return { day, seconds: (local - day * DAY_MS) / 1000 };
}

function scheduleFor(day: number) {
  const weekday = new Date(day * DAY_MS).getUTCDay();
  return weekday === 0 || weekday === 6 ? TRIPS.weekend : TRIPS.weekday;
}

/** Timetable buses on the map at `ms` (epoch milliseconds). */
export function busesAt(ms: number): Bus[] {
  const { day, seconds } = localDay(ms);
  const out: Bus[] = [];
  for (const offset of [0, 1]) {
    const t = seconds + offset * 86_400;
    for (const trip of scheduleFor(day - offset)) {
      if (t < trip.start || t > trip.end) continue;
      const bus = place(trip, t, `${day - offset}:${trip.id}`);
      if (bus) out.push(bus);
    }
  }
  return out;
}

function place(trip: Trip, t: number, id: string): Bus | null {
  const step = trip.steps.find((item) => t >= item.t0 && t <= item.t1);
  if (!step) return null;
  const path = PATHS[trip.pattern.path];
  const span = Math.max(1, step.t1 - step.t0);
  const u = (t - step.t0) / span;
  const s = step.s0 + (step.s1 - step.s0) * ease(u);
  const moving = step.s1 !== step.s0;
  const speed = moving ? ((step.s1 - step.s0) / span) * rate(u) : 0;
  const [x, y] = pointAt(path, s);
  const [ax, ay] = pointAt(path, Math.max(0, s - 6));
  const [bx, by] = pointAt(path, s + 6);
  const heading = (Math.atan2(bx - ax, by - ay) * 180) / Math.PI;
  const stopIndex = moving ? -1 : path.marks.findIndex((mark) => Math.abs(mark - s) < 0.5);
  let fade = 1;
  if (!trip.pattern.entersFromClouds) fade = Math.min(fade, (t - trip.start) / FADE_S);
  if (!trip.pattern.leavesIntoClouds) fade = Math.min(fade, (trip.end - t) / FADE_S);
  if (fade <= 0) return null;
  const now = t / 60;
  const calls = trip.pattern.stops
    .map((code, i) => ({ code, name: STOP_NAMES.get(code) ?? code, at: trip.times[i] }))
    .filter((call) => call.at >= now - 0.6);
  return {
    id,
    route: trip.pattern.route,
    title: trip.pattern.title,
    x,
    y,
    heading,
    speed,
    fade: Math.min(1, fade),
    at: stopIndex >= 0 ? trip.pattern.stops[stopIndex] : null,
    calls,
  };
}

/** Next buses calling at a stop, soonest first. */
export function departuresAt(code: string, ms: number, count = 5): Departure[] {
  const { day, seconds } = localDay(ms);
  const now = seconds / 60;
  const out: Departure[] = [];
  for (const offset of [-1, 0, 1]) {
    for (const trip of scheduleFor(day + offset)) {
      const index = trip.pattern.stops.indexOf(code);
      if (index < 0) continue;
      const at = trip.times[index] + offset * 1440;
      if (at < now - 0.5) continue;
      out.push({
        route: trip.pattern.route,
        title: trip.pattern.title,
        at,
        arrival: index === trip.pattern.stops.length - 1 && !trip.pattern.leavesIntoClouds,
      });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, count);
}

export function clockText(minutes: number) {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function pointAt(path: Path, s: number): [number, number] {
  const { points, cum } = path;
  if (s <= 0) return points[0];
  const total = cum.at(-1) ?? 0;
  if (s >= total) return points.at(-1) ?? points[0];
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const k = (s - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
  return [points[lo][0] + (points[hi][0] - points[lo][0]) * k, points[lo][1] + (points[hi][1] - points[lo][1]) * k];
}

/** Trapezoidal speed profile: pull away, cruise, brake. */
function ease(u: number) {
  const v = 1 / (1 - RAMP);
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < RAMP) return (v * u * u) / (2 * RAMP);
  if (u > 1 - RAMP) return 1 - (v * (1 - u) ** 2) / (2 * RAMP);
  return v * (u - RAMP / 2);
}

function rate(u: number) {
  const v = 1 / (1 - RAMP);
  if (u < RAMP) return (v * u) / RAMP;
  if (u > 1 - RAMP) return (v * (1 - u)) / RAMP;
  return v;
}
