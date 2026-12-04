import type { LiveAircraft } from "@/lib/aircraft";
import { angleDiff, lerpAngle } from "@/lib/geo";
import { snapGround } from "@/lib/snap";

const KT = 0.514444;
/** Render this far behind the wall clock so most frames interpolate between real fixes. */
export const RENDER_DELAY_MS = 1200;
const MAX_SAMPLES = 8;
const BREAK_GAP_S = 45;
const SETTLE_S = 0.9;
const PARKED_HOLD_MS = 20 * 60_000;
const MOVING_HOLD_MS = 25_000;

type Sample = {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  alt: number;
  ground: boolean;
  speed: number;
};

export type Pose = { x: number; y: number; heading: number; alt: number; speed: number };

export type Track = {
  plane: LiveAircraft;
  samples: Sample[];
  lastSeen: number;
  reversing: boolean;
  revised: boolean;
  shown: (Pose & { t: number; tx: number; ty: number }) | null;
  offset: { x: number; y: number; heading: number; alt: number };
  /** Metres the drawn aircraft is ahead of its path; spent by waiting rather than backing up. */
  lead: number;
  nose: [number, number];
};

/** Fold a feed payload into tracks. `clockSkew` maps feed time to this browser's clock. */
export function ingest(tracks: Map<string, Track>, aircraft: LiveAircraft[], clockSkew: number, now: number) {
  for (const plane of aircraft) {
    let track = tracks.get(plane.hex);
    if (!track) {
      track = {
        plane,
        samples: [],
        lastSeen: now,
        reversing: false,
        revised: false,
        shown: null,
        offset: { x: 0, y: 0, heading: 0, alt: 0 },
        lead: 0,
        nose: [0, 1],
      };
      tracks.set(plane.hex, track);
    }
    track.plane = plane;
    track.lastSeen = now;
    addSample(track, plane, plane.posAt + clockSkew);
  }
  for (const [hex, track] of tracks) {
    const parked = track.plane.onGround && track.plane.gsKt < 2;
    if (now - track.lastSeen > (parked ? PARKED_HOLD_MS : MOVING_HOLD_MS)) tracks.delete(hex);
  }
}

function addSample(track: Track, plane: LiveAircraft, t: number) {
  const last = track.samples.at(-1);
  if (last && t <= last.t) return;
  if (last && (t - last.t) / 1000 > BREAK_GAP_S) track.samples = [];

  const ground = plane.onGround;
  const speedMs = plane.gsKt * KT;
  const snapped =
    ground && !plane.vehicle ? snapGround(plane.x, plane.y, plane.heading, plane.gsKt) : { x: plane.x, y: plane.y };
  let x = snapped.x;
  let y = snapped.y;
  const prev = track.samples.at(-1);

  if (ground && prev && plane.gsKt < 1 && Math.hypot(x - prev.x, y - prev.y) < 10) {
    x = prev.x;
    y = prev.y;
  }

  let heading = plane.heading;
  let course = ground ? plane.heading : (plane.trackDeg ?? plane.heading);
  if (ground && prev) {
    const moved = Math.hypot(x - prev.x, y - prev.y);
    if (moved > 3 && plane.gsKt < 12) {
      const bearing = (Math.atan2(x - prev.x, y - prev.y) * 180) / Math.PI;
      track.reversing = angleDiff(bearing, heading) > 120;
    } else if (plane.gsKt >= 12) {
      track.reversing = false;
    }
    if (!plane.headingKnown) heading = prev.heading;
  } else if (!ground) {
    track.reversing = false;
  }
  if (track.reversing) course = (heading + 180) % 360;

  const rad = (course * Math.PI) / 180;
  const moving = speedMs >= 0.5;
  track.samples.push({
    t,
    x,
    y,
    vx: moving ? Math.sin(rad) * speedMs : 0,
    vy: moving ? Math.cos(rad) * speedMs : 0,
    heading,
    alt: ground ? 0 : (plane.altitudeFt ?? 0),
    ground,
    speed: speedMs,
  });
  if (track.samples.length > MAX_SAMPLES) track.samples.shift();
  track.revised = true;
}

/** Extrapolated seconds: honest for a few seconds, then easing to a stop. */
function soften(seconds: number, ground: boolean) {
  const full = ground ? 6 : 8;
  const fade = ground ? 6 : 10;
  return seconds <= full ? seconds : full + fade * (1 - Math.exp(-(seconds - full) / fade));
}

function sampleAt(samples: Sample[], t: number, reversing: boolean): Pose {
  const last = samples[samples.length - 1];
  if (t >= last.t) {
    if (last.speed < 0.5) return { x: last.x, y: last.y, heading: last.heading, alt: last.alt, speed: 0 };
    const e = soften((t - last.t) / 1000, last.ground);
    const climb =
      samples.length > 1 && !last.ground
        ? (last.alt - samples[samples.length - 2].alt) / Math.max(1, (last.t - samples[samples.length - 2].t) / 1000)
        : 0;
    return {
      x: last.x + last.vx * e,
      y: last.y + last.vy * e,
      heading: last.heading,
      alt: Math.max(0, last.alt + climb * e),
      speed: last.speed,
    };
  }
  const first = samples[0];
  if (t <= first.t) return { x: first.x, y: first.y, heading: first.heading, alt: first.alt, speed: first.speed };

  let i = samples.length - 2;
  while (i > 0 && samples[i].t > t) i--;
  const a = samples[i];
  const b = samples[i + 1];
  const dt = (b.t - a.t) / 1000;
  const p = (t - a.t) / (b.t - a.t);
  const gx = b.x - a.x;
  const gy = b.y - a.y;
  const gap = Math.hypot(gx, gy);
  const smooth = dt <= 20 && gap > 2;
  const tangent = (s: Sample) => {
    if (!smooth) return [gx, gy];
    const len = Math.hypot(s.vx, s.vy) * dt;
    const k = len > 1.5 * gap ? (1.5 * gap) / len : 1;
    return [s.vx * dt * k, s.vy * dt * k];
  };
  const [ax, ay] = tangent(a);
  const [bx, by] = tangent(b);
  const p2 = p * p;
  const p3 = p2 * p;
  const h00 = 2 * p3 - 3 * p2 + 1;
  const h10 = p3 - 2 * p2 + p;
  const h01 = 3 * p2 - 2 * p3;
  const h11 = p3 - p2;
  const x = h00 * a.x + h10 * ax + h01 * b.x + h11 * bx;
  const y = h00 * a.y + h10 * ay + h01 * b.y + h11 * by;

  let heading = lerpAngle(a.heading, b.heading, p);
  if (a.ground && b.ground && gap > 2 && !reversing) {
    const dx = (6 * p2 - 6 * p) * (a.x - b.x) + (3 * p2 - 4 * p + 1) * ax + (3 * p2 - 2 * p) * bx;
    const dy = (6 * p2 - 6 * p) * (a.y - b.y) + (3 * p2 - 4 * p + 1) * ay + (3 * p2 - 2 * p) * by;
    if (Math.abs(dx) + Math.abs(dy) > 1e-6) {
      const path = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
      if (angleDiff(path, heading) < 70) heading = path;
    }
  }
  return {
    x,
    y,
    heading,
    alt: a.alt + (b.alt - a.alt) * p,
    speed: a.speed + (b.speed - a.speed) * p,
  };
}

/**
 * Where to draw the aircraft at wall-clock `now`. When a new fix revises the
 * path, the jump is absorbed into an offset that bleeds away over about a second.
 */
export function advance(track: Track, now: number): Pose | null {
  if (track.samples.length === 0) return null;
  const t = now - RENDER_DELAY_MS;
  const target = sampleAt(track.samples, t, track.reversing);
  const shown = track.shown;
  const offset = track.offset;
  const last = track.samples[track.samples.length - 1];
  if (shown && track.revised) {
    const redo = sampleAt(track.samples, shown.t, track.reversing);
    offset.x = shown.x - redo.x;
    offset.y = shown.y - redo.y;
    offset.alt = shown.alt - redo.alt;
    offset.heading = ((((shown.heading - redo.heading) % 360) + 540) % 360) - 180;
    shown.tx = redo.x;
    shown.ty = redo.y;
    track.lead = 0;
    if (Math.hypot(offset.x, offset.y) > 600) {
      offset.x = offset.y = offset.alt = offset.heading = 0;
    } else if (last.ground && !track.reversing) {
      const rad = (redo.heading * Math.PI) / 180;
      const nose: [number, number] = [Math.sin(rad), Math.cos(rad)];
      const ahead = offset.x * nose[0] + offset.y * nose[1];
      if (ahead > 0) {
        track.lead = ahead;
        track.nose = nose;
        offset.x -= nose[0] * ahead;
        offset.y -= nose[1] * ahead;
      }
    }
  }
  track.revised = false;
  if (shown) {
    const dt = Math.max(0, t - shown.t) / 1000;
    const decay = Math.exp(-dt / SETTLE_S);
    offset.alt *= decay;
    offset.heading *= decay;
    const r = Math.hypot(offset.x, offset.y);
    if (r > 0) {
      const pace = Math.hypot(target.x - shown.tx, target.y - shown.ty) / Math.max(dt, 1e-3);
      const step = Math.min(r * (1 - decay), (0.8 * pace + 4) * dt);
      offset.x *= 1 - step / r;
      offset.y *= 1 - step / r;
    }
    if (track.lead > 0) {
      const forward = (target.x - shown.tx) * track.nose[0] + (target.y - shown.ty) * track.nose[1];
      track.lead -= Math.min(track.lead, Math.max(0, forward) + track.lead * (1 - Math.exp(-dt / 6)));
    }
  }
  const pose: Pose = {
    x: target.x + offset.x + track.nose[0] * track.lead,
    y: target.y + offset.y + track.nose[1] * track.lead,
    alt: Math.max(0, target.alt + offset.alt),
    heading: (target.heading + offset.heading + 360) % 360,
    speed: target.speed,
  };
  track.shown = { t, tx: target.x, ty: target.y, ...pose };
  return pose;
}

/** Positions the aircraft is expected to pass through in the next `seconds`. */
export function projectAhead(track: Track, pose: Pose, seconds: number, steps: number) {
  const last = track.samples.at(-1);
  if (!last || last.speed < 1.5) return [];
  const vx = last.vx;
  const vy = last.vy;
  const out: [number, number][] = [];
  for (let i = 1; i <= steps; i++) {
    const s = (seconds * i) / steps;
    out.push([pose.x + vx * s, pose.y + vy * s]);
  }
  return out;
}
