import airport from "@/data/airport.json";
import { angleDiff } from "@/lib/geo";

type Seg = {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  heading: number;
  kind: "runway" | "taxiway";
};

let segments: Seg[] | null = null;

function pavement() {
  if (segments) return segments;
  const built: Seg[] = [];
  const pushLine = (
    line: number[][],
    kind: Seg["kind"],
  ) => {
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, ay] = line[i];
      const [bx, by] = line[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < 8) continue;
      let heading = (Math.atan2(dx, dy) * 180) / Math.PI;
      if (heading < 0) heading += 360;
      built.push({ ax, ay, bx, by, heading, kind });
    }
  };
  for (const runway of airport.runways) {
    if (runway.kind !== "runway") continue;
    pushLine(runway.centerline, "runway");
  }
  for (const taxiway of airport.taxiways) {
    if (taxiway.status !== "active") continue;
    pushLine(taxiway.line, "taxiway");
  }
  segments = built;
  return built;
}

/** Pull a moving aircraft onto a nearby centerline when its nose agrees. */
export function snapGround(x: number, y: number, heading: number, knots: number) {
  if (knots < 3 || knots > 160) return { x, y };
  let best: { x: number; y: number; score: number } | null = null;
  for (const seg of pavement()) {
    const limit = seg.kind === "runway" ? 45 : 28;
    const align = Math.min(
      angleDiff(heading, seg.heading),
      angleDiff(heading, (seg.heading + 180) % 360),
    );
    const alignLimit = seg.kind === "runway" ? 22 : 34;
    if (align > alignLimit) continue;
    const abx = seg.bx - seg.ax;
    const aby = seg.by - seg.ay;
    const ab2 = abx * abx + aby * aby;
    const t = Math.max(0, Math.min(1, ((x - seg.ax) * abx + (y - seg.ay) * aby) / ab2));
    const px = seg.ax + t * abx;
    const py = seg.ay + t * aby;
    const d = Math.hypot(x - px, y - py);
    if (d > limit) continue;
    const score = d + align * 0.4 + (seg.kind === "taxiway" ? 8 : 0);
    if (!best || score < best.score) best = { x: px, y: py, score };
  }
  return best ? { x: best.x, y: best.y } : { x, y };
}
