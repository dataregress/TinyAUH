import airport from "@/data/airport.json";
import type { Lighting } from "@/lib/lighting";
import type { Favored } from "@/lib/runways";

type Pt = [number, number];

export type Scenery = {
  roads: [number, number[]][];
  parking: number[][];
  green: number[][];
  sand: number[][];
  water: number[][];
  buildings: [number, number[]][];
  stands: { ref: string; line: number[] }[];
};

type Box = { minX: number; minY: number; maxX: number; maxY: number };
type Flat = { pts: number[]; box: Box };
type Style = "block" | "concrete" | "glass" | "hub";
type Wall = { ax: number; ay: number; bx: number; by: number; k: number; len: number };
type Building = Flat & {
  holes: number[][];
  z0: number;
  h: number;
  roof: string;
  wall: string;
  seed: number;
  style: Style;
  walls?: Wall[];
};

export type PaintParams = {
  lighting: Lighting;
  closedRef: string | null;
  favored: Favored;
  font: string;
};

/** Tilt of the oblique view: a building's roof is drawn this many metres north per metre of height. */
const LEAN = 0.85;
/** Direction the sunlight comes from (north-west), matching the shadows cast to the south-east. */
const SUN = { x: -0.62, y: 0.78 };
const HUB = { x: -935, y: 2035, r: 240 };
const PIER_H = 18;
const HUB_H = 42;

const C = {
  ground: "#dcddd6",
  infield: "#d2d7c8",
  sand: "#e2e2dc",
  green: "#a9bb92",
  greenEdge: "#8ea47a",
  canopy: "#6c8a57",
  water: "#a3c4cf",
  waterEdge: "#7ea5b4",
  roadCase: ["#a8aaa6", "#b3b5b1", "#b8bab6", "#bec0bc", "#c4c6c2", "#c9cbc7", "#cfd1cd"],
  roadFill: ["#f1efe9", "#fafaf8", "#fafaf8", "#f8f8f6", "#f6f6f4", "#f3f3f1", "#efefec"],
  roadWidth: [26, 19, 14, 11, 9, 7, 5],
  parking: "#cdcfcc",
  parkingEdge: "#b1b4b1",
  apron: "#c5c8c7",
  apronEdge: "#9ca0a1",
  apronGrid: "rgba(70, 78, 86, 0.12)",
  shoulder: "#d2d4cf",
  taxi: "#999c9e",
  taxiLine: "#efc244",
  runway: "#5c5f63",
  marking: "#fbfbf9",
  stand: "#e5b33a",
  roofs: ["#e9e9e6", "#dfe0dd", "#f1f1ef", "#d6d7d4", "#e4e4e1", "#dadbd8", "#eeeeeb"],
  outline: "rgba(44, 50, 58, 0.5)",
  shadow: "rgba(36, 44, 56, 0.22)",
  terminalRoof: "#e3dcc6",
  terminalHub: "#dbd3bb",
  terminalTrim: "rgba(118, 102, 70, 0.07)",
  terminalRib: "rgba(128, 112, 80, 0.42)",
  glass: "#8ea4b3",
  glassNight: "#f6cd8e",
  glassDusk: "#d6c3aa",
  former: "#d5d6d3",
  vip: "#e7e4dc",
  palm: "#56783f",
  palmDark: "#425f31",
};

let index: {
  scenery: Scenery | null;
  roads: (Flat & { cls: number })[];
  parking: Flat[];
  green: Flat[];
  sand: Flat[];
  water: (Flat & { open: boolean })[];
  buildings: Building[];
  stands: { ref: string; pts: number[]; box: Box }[];
  aprons: Flat[];
  taxiways: Flat[];
  works: Flat[];
  airportBuildings: Building[];
  terminals: Building[];
} | null = null;

function boxOf(pts: number[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length - 1; i += 2) {
    minX = Math.min(minX, pts[i]);
    maxX = Math.max(maxX, pts[i]);
    minY = Math.min(minY, pts[i + 1]);
    maxY = Math.max(maxY, pts[i + 1]);
  }
  return { minX, minY, maxX, maxY };
}

function flatten(points: number[][]) {
  const out: number[] = [];
  for (const [x, y] of points) out.push(x, y);
  return out;
}

function hash(n: number) {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

function signedArea(pts: number[]) {
  let sum = 0;
  for (let i = 0, j = pts.length - 2; i < pts.length - 1; j = i, i += 2) sum += pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
  return sum / 2;
}

function oriented(pts: number[], ccw: boolean) {
  if (signedArea(pts) > 0 === ccw) return pts;
  const out: number[] = [];
  for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i], pts[i + 1]);
  return out;
}

/** Sutherland-Hodgman clip of a ring against a convex counter-clockwise polygon. */
function clipConvex(subject: number[], clip: number[]) {
  let output = subject;
  for (let i = 0; i < clip.length; i += 2) {
    const ax = clip[i];
    const ay = clip[i + 1];
    const bx = clip[(i + 2) % clip.length];
    const by = clip[(i + 3) % clip.length];
    const input = output;
    output = [];
    const side = (x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    for (let j = 0; j < input.length; j += 2) {
      const px = input[j];
      const py = input[j + 1];
      const qx = input[(j + 2) % input.length];
      const qy = input[(j + 3) % input.length];
      const sp = side(px, py);
      const sq = side(qx, qy);
      if (sp >= 0) output.push(px, py);
      if (sp >= 0 !== sq >= 0) {
        const t = sp / (sp - sq);
        output.push(px + (qx - px) * t, py + (qy - py) * t);
      }
    }
    if (!output.length) break;
  }
  return output;
}

function makeBuilding(
  pts: number[],
  h: number,
  seed: number,
  options: { roof?: string; wall?: string; style?: Style; z0?: number; holes?: number[][] } = {},
): Building {
  const roof = options.roof ?? C.roofs[Math.floor(hash(seed) * C.roofs.length)];
  const ring = oriented(pts, true);
  return {
    pts: ring,
    box: boxOf(ring),
    holes: (options.holes ?? []).map((hole) => oriented(hole, false)),
    z0: options.z0 ?? 0,
    h,
    roof,
    wall: options.wall ?? tone(roof, -0.2),
    seed,
    style: options.style ?? "block",
  };
}

function terminalSolids() {
  const solids: Building[] = [];
  const circle: number[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    circle.push(HUB.x + Math.cos(a) * HUB.r, HUB.y + Math.sin(a) * HUB.r);
  }
  airport.terminals.forEach((t, i) => {
    const holes = t.holes.map((ring) => flatten(ring));
    for (const ring of t.rings) {
      const pts = flatten(ring);
      if (t.status === "open") {
        solids.push(makeBuilding(pts, PIER_H, 2000 + i, { roof: C.terminalRoof, wall: C.glass, style: "glass", holes }));
        const hub = clipConvex(oriented(pts, true), circle);
        if (hub.length >= 6) solids.push(makeBuilding(hub, HUB_H, 2100 + i, { roof: C.terminalHub, wall: C.glass, style: "hub", z0: PIER_H }));
      } else {
        const vip = t.status === "vip";
        solids.push(makeBuilding(pts, vip ? 12 : 15, 2000 + i, { roof: vip ? C.vip : C.former, style: "concrete", holes }));
      }
    }
  });
  return solids;
}

/** Builds (or rebuilds once scenery arrives) the spatial lists the painter walks. */
export function prepare(scenery: Scenery | null) {
  if (index && index.scenery === scenery) return;
  const kindHeight: Record<string, number> = { hangar: 22, hotel: 24, housing: 14, fire: 9, met: 8, parking: 12, plaza: 10 };
  const airportBuildings = airport.buildings
    .filter((b) => b.kind !== "tower")
    .map((b, i) => {
      const pts = flatten(b.polygon);
      const roof = b.kind === "fire" ? "#c7584a" : b.kind === "hangar" ? "#e1e4e6" : undefined;
      const style: Style = b.kind === "hotel" || b.kind === "plaza" || b.kind === "parking" ? "concrete" : "block";
      return makeBuilding(pts, b.heightM ?? kindHeight[b.kind] ?? 8, 1000 + i, { roof, style });
    });
  index = {
    scenery,
    roads: (scenery?.roads ?? []).map(([cls, pts]) => ({ cls, pts, box: boxOf(pts) })),
    parking: (scenery?.parking ?? []).map((pts) => ({ pts, box: boxOf(pts) })),
    green: (scenery?.green ?? []).map((pts) => ({ pts, box: boxOf(pts) })),
    sand: (scenery?.sand ?? []).map((pts) => ({ pts, box: boxOf(pts) })),
    water: (scenery?.water ?? []).map((raw) => {
      const open = raw.length % 2 === 1;
      const pts = open ? raw.slice(0, -1) : raw;
      return { pts, box: boxOf(pts), open };
    }),
    buildings: (scenery?.buildings ?? [])
      .map(([h, pts], i) => makeBuilding(pts, h, i))
      .concat(airportBuildings)
      .sort((a, b) => b.box.maxY - a.box.maxY),
    stands: (scenery?.stands ?? []).map((s) => ({ ref: s.ref, pts: s.line, box: boxOf(s.line) })),
    aprons: airport.aprons.map((a) => {
      const pts = flatten(a.polygon);
      return { pts, box: boxOf(pts) };
    }),
    taxiways: airport.taxiways
      .filter((t) => t.status === "active")
      .map((t) => {
        const pts = flatten(t.line);
        return { pts, box: boxOf(pts) };
      }),
    works: airport.taxiways
      .filter((t) => t.status !== "active")
      .map((t) => {
        const pts = flatten(t.line);
        return { pts, box: boxOf(pts) };
      }),
    airportBuildings,
    terminals: terminalSolids(),
  };
}

function hits(box: Box, view: Box, pad = 0) {
  return !(box.maxX < view.minX - pad || box.minX > view.maxX + pad || box.maxY < view.minY - pad || box.minY > view.maxY + pad);
}

function path(ctx: CanvasRenderingContext2D, pts: number[], close: boolean, dx = 0, dy = 0) {
  ctx.moveTo(pts[0] + dx, pts[1] + dy);
  for (let i = 2; i < pts.length - 1; i += 2) ctx.lineTo(pts[i] + dx, pts[i + 1] + dy);
  if (close) ctx.closePath();
}

let grain: HTMLCanvasElement | null = null;
function grainCanvas() {
  if (grain) return grain;
  grain = document.createElement("canvas");
  grain.width = 96;
  grain.height = 96;
  const g = grain.getContext("2d");
  if (g) {
    for (let i = 0; i < 520; i++) {
      const x = hash(i * 3.1) * 96;
      const y = hash(i * 7.7 + 1) * 96;
      const dark = hash(i * 1.3 + 2) > 0.45;
      g.fillStyle = dark ? "rgba(76, 84, 76, 0.13)" : "rgba(255, 255, 255, 0.38)";
      g.fillRect(x, y, dark ? 1.4 : 1.8, dark ? 1.4 : 1.2);
    }
  }
  return grain;
}

/**
 * Paints one square tile of the illustrated airport. `x0,y1` is the tile's
 * north-west corner in metres and `mpp` its metres per pixel.
 */
export function paintTile(
  ctx: CanvasRenderingContext2D,
  size: number,
  x0: number,
  y1: number,
  mpp: number,
  params: PaintParams,
) {
  if (!index) prepare(null);
  const data = index!;
  const view: Box = { minX: x0, maxX: x0 + size * mpp, minY: y1 - size * mpp, maxY: y1 };
  const px = mpp;
  const toWorld = () => ctx.setTransform(1 / mpp, 0, 0, -1 / mpp, -x0 / mpp, y1 / mpp);
  const toPixels = () => ctx.setTransform(1, 0, 0, 1, 0, 0);
  const screen = (x: number, y: number): Pt => [(x - x0) / mpp, (y1 - y) / mpp];

  toPixels();
  ctx.fillStyle = C.ground;
  ctx.fillRect(0, 0, size, size);
  if (mpp <= 6) {
    const pattern = ctx.createPattern(grainCanvas(), "repeat");
    if (pattern) {
      pattern.setTransform(new DOMMatrix().translate(-((x0 / mpp) % 96), -((-y1 / mpp) % 96)));
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, size, size);
    }
  }
  toWorld();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (const item of data.sand) {
    if (!hits(item.box, view)) continue;
    ctx.beginPath();
    path(ctx, item.pts, true);
    ctx.fillStyle = C.sand;
    ctx.fill();
  }

  ctx.beginPath();
  path(ctx, flatten(airport.fence), true);
  ctx.fillStyle = C.infield;
  ctx.fill();

  for (const item of data.water) {
    if (!hits(item.box, view, 40)) continue;
    ctx.beginPath();
    path(ctx, item.pts, !item.open);
    if (item.open) {
      ctx.strokeStyle = C.water;
      ctx.lineWidth = Math.max(14, 1.5 * px);
      ctx.stroke();
    } else {
      ctx.fillStyle = C.water;
      ctx.fill();
      ctx.strokeStyle = C.waterEdge;
      ctx.lineWidth = Math.max(1.5, 0.8 * px);
      ctx.stroke();
    }
  }

  for (const item of data.green) {
    if (!hits(item.box, view)) continue;
    ctx.beginPath();
    path(ctx, item.pts, true);
    ctx.fillStyle = C.green;
    ctx.fill();
    if (mpp < 3) {
      ctx.strokeStyle = C.greenEdge;
      ctx.lineWidth = Math.max(0.6, 0.7 * px);
      ctx.stroke();
    }
  }

  for (const item of data.parking) {
    if (!hits(item.box, view)) continue;
    ctx.beginPath();
    path(ctx, item.pts, true);
    ctx.fillStyle = C.parking;
    ctx.fill();
    if (mpp < 4) {
      ctx.strokeStyle = C.parkingEdge;
      ctx.lineWidth = 0.8 * px;
      ctx.stroke();
    }
  }

  for (const pass of [0, 1]) {
    for (const road of data.roads) {
      if (road.cls >= 6 && mpp > 5) continue;
      if (road.cls >= 5 && mpp > 12) continue;
      const width = C.roadWidth[road.cls];
      if (!hits(road.box, view, width)) continue;
      ctx.beginPath();
      path(ctx, road.pts, false);
      if (pass === 0) {
        ctx.strokeStyle = C.roadCase[road.cls];
        ctx.lineWidth = Math.max(width + 3, (road.cls < 3 ? 2.6 : 1.6) * px);
      } else {
        ctx.strokeStyle = C.roadFill[road.cls];
        ctx.lineWidth = Math.max(width, (road.cls < 3 ? 1.6 : 0.8) * px);
      }
      ctx.stroke();
    }
  }
  if (mpp < 1.2) {
    ctx.setLineDash([3, 6]);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 0.25;
    for (const road of data.roads) {
      if (road.cls > 2 || !hits(road.box, view)) continue;
      ctx.beginPath();
      path(ctx, road.pts, false);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  if (mpp < 6) {
    ctx.beginPath();
    for (const item of data.works) if (hits(item.box, view, 23)) path(ctx, item.pts, false);
    ctx.strokeStyle = "#cdd0c7";
    ctx.lineWidth = Math.max(24, 1.2 * px);
    ctx.stroke();
  }

  for (const apron of data.aprons) {
    if (!hits(apron.box, view)) continue;
    ctx.beginPath();
    path(ctx, apron.pts, true);
    ctx.fillStyle = C.apron;
    ctx.fill();
    ctx.strokeStyle = C.apronEdge;
    ctx.lineWidth = Math.max(0.8, 0.9 * px);
    ctx.stroke();
    if (mpp <= 0.6) {
      ctx.save();
      ctx.beginPath();
      path(ctx, apron.pts, true);
      ctx.clip();
      ctx.strokeStyle = C.apronGrid;
      ctx.lineWidth = 0.6 * px;
      ctx.beginPath();
      const step = 12.5;
      for (let x = Math.floor(Math.max(apron.box.minX, view.minX) / step) * step; x <= Math.min(apron.box.maxX, view.maxX); x += step) {
        ctx.moveTo(x, Math.max(apron.box.minY, view.minY));
        ctx.lineTo(x, Math.min(apron.box.maxY, view.maxY));
      }
      for (let y = Math.floor(Math.max(apron.box.minY, view.minY) / step) * step; y <= Math.min(apron.box.maxY, view.maxY); y += step) {
        ctx.moveTo(Math.max(apron.box.minX, view.minX), y);
        ctx.lineTo(Math.min(apron.box.maxX, view.maxX), y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  const strokeAll = (list: Flat[], color: string, width: number, minPx: number, dash?: number[]) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(width, minPx * px);
    if (dash) ctx.setLineDash(dash);
    for (const item of list) {
      if (!hits(item.box, view, width)) continue;
      ctx.beginPath();
      path(ctx, item.pts, false);
      ctx.stroke();
    }
    if (dash) ctx.setLineDash([]);
  };

  strokeAll(data.taxiways, C.shoulder, 38, 2.4);
  strokeAll(data.taxiways, C.taxi, 23, 1.5);

  for (const runway of airport.runways) {
    const pts = flatten(runway.centerline);
    const box = boxOf(pts);
    if (!hits(box, view, 80)) continue;
    const helipad = runway.kind === "helipad";
    ctx.beginPath();
    path(ctx, pts, false);
    ctx.lineCap = "butt";
    if (!helipad) {
      ctx.strokeStyle = C.shoulder;
      ctx.lineWidth = Math.max(runway.width + 16, 3.6 * px);
      ctx.stroke();
    }
    ctx.strokeStyle = C.runway;
    ctx.lineWidth = Math.max(runway.width, (helipad ? 1.5 : 3) * px);
    ctx.stroke();
    ctx.lineCap = "round";
    if (!helipad && mpp < 14) paintRunwayMarks(ctx, runway.centerline as Pt[], runway.width, px);
  }

  if (mpp < 6) strokeAll(data.taxiways, C.taxiLine, 0.5, 0.7);

  if (mpp < 1.6) {
    ctx.strokeStyle = C.stand;
    ctx.lineWidth = Math.max(0.3, 0.7 * px);
    for (const stand of data.stands) {
      if (stand.pts.length < 4 || !hits(stand.box, view, 10)) continue;
      ctx.beginPath();
      path(ctx, stand.pts, false);
      ctx.stroke();
      const n = stand.pts.length;
      const ex = stand.pts[n - 2];
      const ey = stand.pts[n - 1];
      const dx = ex - stand.pts[n - 4];
      const dy = ey - stand.pts[n - 3];
      const len = Math.hypot(dx, dy) || 1;
      ctx.beginPath();
      ctx.moveTo(ex - (dy / len) * 3, ey + (dx / len) * 3);
      ctx.lineTo(ex + (dy / len) * 3, ey - (dx / len) * 3);
      ctx.stroke();
    }
  }

  const closed = airport.runways.find((runway) => runway.ref === params.closedRef);
  if (closed) paintClosed(ctx, closed.centerline as Pt[], closed.width, px);

  if (mpp < 6) {
    ctx.beginPath();
    path(ctx, flatten(airport.fence), true);
    ctx.strokeStyle = "rgba(72, 80, 88, 0.45)";
    ctx.lineWidth = Math.max(0.5, 0.9 * px);
    ctx.setLineDash([4 * px, 3 * px]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const lean = mpp < 10 ? LEAN : 0;
  const buildings = data.buildings.filter((b) => hits(b.box, view, b.h * LEAN + 40));
  ctx.fillStyle = C.shadow;
  ctx.beginPath();
  for (const b of [...data.terminals, ...buildings]) {
    const s = Math.min(30, b.h * 0.5);
    path(ctx, b.pts, true, s * 0.7, -s * 0.7);
    for (const hole of b.holes) path(ctx, hole, true, s * 0.7, -s * 0.7);
  }
  ctx.fill();

  if (mpp < 2.5) {
    for (const palm of airport.palms as Pt[]) paintPalm(ctx, palm[0], palm[1], 4.5, px, 7);
    let budget = 900;
    for (const g of data.green) {
      if (!hits(g.box, view, 10)) continue;
      const w = g.box.maxX - g.box.minX;
      const hgt = g.box.maxY - g.box.minY;
      if (w * hgt > 400_000) continue;
      const step = 16;
      for (let x = g.box.minX + step / 2; x < g.box.maxX && budget > 0; x += step) {
        for (let y = g.box.minY + step / 2; y < g.box.maxY && budget > 0; y += step) {
          const r = hash(x * 0.37 + y * 1.71);
          if (r < 0.55) continue;
          const jx = x + (hash(x + y * 3.3) - 0.5) * 9;
          const jy = y + (hash(x * 2.1 - y) - 0.5) * 9;
          if (jx < view.minX - 8 || jx > view.maxX + 8 || jy < view.minY - 8 || jy > view.maxY + 8) continue;
          if (!insideFlat(jx, jy, g.pts)) continue;
          paintPalm(ctx, jx, jy, 3 + r * 2, px, Math.floor(r * 1000));
          budget--;
        }
      }
    }
  }

  const night = params.lighting !== "day";
  if (night) {
    toPixels();
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = `rgb(${GRADE[params.lighting].join(", ")})`;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = "source-over";
    if (params.lighting === "dusk") {
      ctx.fillStyle = "rgba(76, 62, 104, 0.06)";
      ctx.fillRect(0, 0, size, size);
    }
    toWorld();
  }

  const ink = inkFor(params.lighting);
  for (const solid of data.terminals) {
    if (hits(solid.box, view, solid.h * LEAN + 40)) paintSolid(ctx, solid, lean, mpp, ink, params.lighting);
  }
  for (const b of buildings) {
    if (mpp > 20 && b.h < 6) continue;
    paintSolid(ctx, b, lean, mpp, ink, params.lighting);
  }
  paintTower(ctx, px, lean, ink);

  if (night) paintLights(ctx, view, mpp, params, buildings);

  toPixels();
  if (mpp < 14) paintRunwayNumbers(ctx, screen, mpp, params.font, night);
  if (mpp <= 0.6) {
    ctx.font = `600 ${Math.max(8, 3.2 / mpp)}px ${params.font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = night ? "rgba(240, 200, 110, 0.85)" : "rgba(120, 88, 30, 0.85)";
    for (const stand of data.stands) {
      if (!stand.ref || !hits(stand.box, view, 10)) continue;
      const [sx, sy] = screen(stand.pts[0], stand.pts[1]);
      ctx.fillText(stand.ref, sx, sy);
    }
  }
}

function insideFlat(x: number, y: number, pts: number[]) {
  let hit = false;
  for (let i = 0, j = pts.length - 2; i < pts.length - 1; j = i, i += 2) {
    const xi = pts[i];
    const yi = pts[i + 1];
    const xj = pts[j];
    const yj = pts[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) hit = !hit;
  }
  return hit;
}

type Ink = (color: string) => string;

const GRADE: Record<Lighting, number[]> = { day: [255, 255, 255], dusk: [240, 228, 226], night: [70, 78, 104] };

/** Colours painted after the night grade must carry it themselves. */
function inkFor(lighting: Lighting): Ink {
  if (lighting === "day") return (color) => color;
  const grade = GRADE[lighting];
  const cache = new Map<string, string>();
  return (color) => {
    let out = cache.get(color);
    if (!out) {
      const [r, g, b, a] = rgbOf(color);
      const ch = [r, g, b].map((c, i) => Math.round((c * grade[i]) / 255));
      out = a < 1 ? `rgba(${ch.join(", ")}, ${a})` : `rgb(${ch.join(", ")})`;
      cache.set(color, out);
    }
    return out;
  };
}

function wallsOf(b: Building) {
  if (b.walls) return b.walls;
  const walls: Wall[] = [];
  for (const ring of [b.pts, ...b.holes]) {
    for (let i = 0; i < ring.length; i += 2) {
      const ax = ring[i];
      const ay = ring[i + 1];
      const bx = ring[(i + 2) % ring.length];
      const by = ring[(i + 3) % ring.length];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.05) continue;
      const nx = (by - ay) / len;
      const ny = -(bx - ax) / len;
      if (ny > -0.02) continue;
      walls.push({ ax, ay, bx, by, len, k: nx * SUN.x + ny * SUN.y });
    }
  }
  walls.sort((p, q) => q.ay + q.by - (p.ay + p.by));
  b.walls = walls;
  return walls;
}

function quadPath(ctx: CanvasRenderingContext2D, w: Wall, l0: number, l1: number) {
  ctx.moveTo(w.ax, w.ay + l0);
  ctx.lineTo(w.bx, w.by + l0);
  ctx.lineTo(w.bx, w.by + l1);
  ctx.lineTo(w.ax, w.ay + l1);
  ctx.closePath();
}

/** One extruded block: lit walls facing the viewer, then the roof with its trim. */
function paintSolid(ctx: CanvasRenderingContext2D, b: Building, lean: number, mpp: number, ink: Ink, lighting: Lighting) {
  const px = mpp;
  const l0 = b.z0 * lean;
  const l1 = b.h * lean;
  const glassy = b.style === "glass" || b.style === "hub";
  const lit = lighting !== "day";
  const wallPx = (l1 - l0) / px;

  if (l1 > l0 && wallPx > 0.6) {
    const walls = wallsOf(b);
    const base = glassy ? (lighting === "night" ? C.glassNight : lighting === "dusk" ? C.glassDusk : C.glass) : b.wall;
    const own = glassy && lit ? (color: string) => color : ink;
    if (mpp >= 3 && !glassy) {
      ctx.beginPath();
      for (const w of walls) quadPath(ctx, w, l0, l1);
      ctx.fillStyle = ink(tone(base, -0.06));
      ctx.fill();
    } else {
      const floor = glassy ? 5 : b.style === "concrete" ? 4 : 3.5;
      const windows = wallPx > 7 && (glassy || mpp < (b.style === "concrete" ? 1.6 : 0.9));
      for (const w of walls) {
        ctx.beginPath();
        quadPath(ctx, w, l0, l1);
        ctx.fillStyle = own(tone(base, 0.16 * w.k));
        ctx.fill();
        if (!windows) continue;
        ctx.beginPath();
        if (glassy) {
          const step = mpp < 0.7 ? 4 : mpp < 1.6 ? 8 : 16;
          for (let d = step; d < w.len - 0.5; d += step) {
            const x = w.ax + ((w.bx - w.ax) * d) / w.len;
            const y = w.ay + ((w.by - w.ay) * d) / w.len;
            ctx.moveTo(x, y + l0);
            ctx.lineTo(x, y + l1);
          }
          for (let z = b.z0 + floor; z < b.h - 0.5; z += floor) {
            ctx.moveTo(w.ax, w.ay + z * lean);
            ctx.lineTo(w.bx, w.by + z * lean);
          }
          ctx.strokeStyle = lit ? "rgba(40, 34, 30, 0.45)" : "rgba(244, 248, 250, 0.55)";
          ctx.lineWidth = Math.max(0.25, 0.55 * px);
          ctx.stroke();
        } else {
          for (let z = b.z0 + 1.2; z + 1.4 < b.h - 0.6; z += floor) {
            ctx.moveTo(w.ax, w.ay + z * lean);
            ctx.lineTo(w.bx, w.by + z * lean);
            ctx.lineTo(w.bx, w.by + (z + 1.4) * lean);
            ctx.lineTo(w.ax, w.ay + (z + 1.4) * lean);
            ctx.closePath();
          }
          ctx.fillStyle = lit
            ? lighting === "night" && hash(b.seed + w.ax) > 0.35
              ? "rgba(255, 206, 136, 0.75)"
              : "rgba(30, 34, 44, 0.5)"
            : "rgba(58, 74, 90, 0.42)";
          ctx.fill();
        }
      }
      if (mpp < 3) {
        ctx.beginPath();
        for (const w of walls) quadPath(ctx, w, l0, l1);
        ctx.strokeStyle = C.outline;
        ctx.lineWidth = Math.max(0.12, 0.45 * px);
        ctx.stroke();
      }
    }
  }

  ctx.beginPath();
  path(ctx, b.pts, true, 0, l1);
  for (const hole of b.holes) path(ctx, hole, true, 0, l1);
  ctx.fillStyle = ink(b.roof);
  ctx.fill("evenodd");

  const bigPx = Math.max(b.box.maxX - b.box.minX, b.box.maxY - b.box.minY) / px;
  if (bigPx > 14 && mpp < 4) {
    ctx.save();
    ctx.clip("evenodd");
    if (glassy) {
      for (const width of [30, 18, 10, 4]) {
        ctx.beginPath();
        path(ctx, b.pts, true, 0, l1);
        for (const hole of b.holes) path(ctx, hole, true, 0, l1);
        ctx.strokeStyle = ink(C.terminalTrim);
        ctx.lineWidth = width;
        ctx.stroke();
      }
      if (b.style === "hub") {
        const cy = HUB.y + l1;
        ctx.beginPath();
        for (let i = 0; i < 64; i++) {
          const a = (i / 64) * Math.PI * 2;
          ctx.moveTo(HUB.x + Math.cos(a) * 34, cy + Math.sin(a) * 34);
          ctx.lineTo(HUB.x + Math.cos(a) * HUB.r * 1.1, cy + Math.sin(a) * HUB.r * 1.1);
        }
        for (const r of [90, 160]) {
          ctx.moveTo(HUB.x + r, cy);
          ctx.arc(HUB.x, cy, r, 0, Math.PI * 2);
        }
        ctx.strokeStyle = ink(C.terminalRib);
        ctx.lineWidth = Math.max(0.5, 0.5 * px);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(HUB.x, cy, 34, 0, Math.PI * 2);
        ctx.fillStyle = lit ? (lighting === "night" ? C.glassNight : C.glassDusk) : "#97a8b0";
        ctx.fill();
        ctx.strokeStyle = ink(C.outline);
        ctx.stroke();
      } else if (mpp < 1.6) {
        ctx.beginPath();
        path(ctx, b.pts, true, 0, l1);
        ctx.strokeStyle = ink("rgba(244, 238, 220, 0.9)");
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
    } else if (mpp < 1.6) {
      ctx.beginPath();
      path(ctx, b.pts, true, 0, l1);
      for (const hole of b.holes) path(ctx, hole, true, 0, l1);
      ctx.strokeStyle = ink(tone(b.roof, -0.12));
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.strokeStyle = ink(tone(b.roof, 0.45));
      ctx.lineWidth = 0.7;
      ctx.stroke();
      const w = b.box.maxX - b.box.minX;
      const d = b.box.maxY - b.box.minY;
      if (mpp < 1 && w * d > 900) {
        for (let i = 0; i < 3; i++) {
          const ux = b.box.minX + w * (0.25 + 0.5 * hash(b.seed * 3 + i));
          const uy = b.box.minY + d * (0.25 + 0.5 * hash(b.seed * 5 + i * 7));
          if (!insideFlat(ux, uy, b.pts)) continue;
          const uh = 1.6 * lean;
          ctx.fillStyle = ink(tone(b.roof, -0.28));
          ctx.fillRect(ux - 3, uy + l1, 6, uh);
          ctx.fillStyle = ink(tone(b.roof, -0.08));
          ctx.fillRect(ux - 3, uy + l1 + uh, 6, 4);
        }
      }
    }
    ctx.restore();
  }

  ctx.beginPath();
  path(ctx, b.pts, true, 0, l1);
  for (const hole of b.holes) path(ctx, hole, true, 0, l1);
  ctx.strokeStyle = C.outline;
  ctx.lineWidth = Math.max(0.2, 0.75 * px);
  ctx.stroke();
}

function paintTower(ctx: CanvasRenderingContext2D, px: number, lean: number, ink: Ink) {
  const tower = airport.buildings.find((b) => b.kind === "tower");
  if (!tower) return;
  const ring = tower.polygon as Pt[];
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const h = (tower.heightM ?? 110) * lean;
  const r = 9;
  ctx.fillStyle = ink(C.shadow);
  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx + r + 40, cy - 40);
  ctx.lineTo(cx - r + 40, cy - 40);
  ctx.fill();
  ctx.fillStyle = ink("#c9cbc9");
  ctx.strokeStyle = C.outline;
  ctx.lineWidth = Math.max(0.3, 0.7 * px);
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.7, cy);
  ctx.lineTo(cx + r * 0.7, cy);
  ctx.lineTo(cx + r * 0.45, cy + h);
  ctx.lineTo(cx - r * 0.45, cy + h);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink("#f2f3f3");
  ctx.beginPath();
  ctx.ellipse(cx, cy + h, r * 1.6, r * 0.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink("#7d97a6");
  ctx.beginPath();
  ctx.ellipse(cx, cy + h - 2, r * 1.3, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
}

function paintPalm(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, px: number, seed: number) {
  if (r / px < 1.2) {
    ctx.fillStyle = C.canopy;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(r, px), 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.fillStyle = "rgba(80, 60, 30, 0.22)";
  ctx.beginPath();
  ctx.ellipse(x + r * 0.9, y - r * 0.9, r, r * 0.8, 0, 0, Math.PI * 2);
  ctx.fill();
  const fronds = 7;
  const turn = hash(seed) * Math.PI;
  for (let i = 0; i < fronds; i++) {
    const a = turn + (i / fronds) * Math.PI * 2;
    ctx.fillStyle = i % 2 ? C.palm : C.palmDark;
    ctx.beginPath();
    ctx.moveTo(x, y + r * 0.6);
    const tx = x + Math.cos(a) * r * 1.15;
    const ty = y + r * 0.6 + Math.sin(a) * r * 1.15;
    const nx = -Math.sin(a) * r * 0.28;
    const ny = Math.cos(a) * r * 0.28;
    ctx.quadraticCurveTo(x + (tx - x) * 0.5 + nx, y + r * 0.6 + (ty - y - r * 0.6) * 0.5 + ny, tx, ty);
    ctx.quadraticCurveTo(x + (tx - x) * 0.5 - nx, y + r * 0.6 + (ty - y - r * 0.6) * 0.5 - ny, x, y + r * 0.6);
    ctx.fill();
  }
}

function runwayFrame(line: Pt[]) {
  const a = line[0];
  const b = line[line.length - 1];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  return { a, b, len, ux, uy, px: -uy, py: ux };
}

function quad(ctx: CanvasRenderingContext2D, ox: number, oy: number, ux: number, uy: number, px: number, py: number, along0: number, along1: number, side0: number, side1: number) {
  ctx.moveTo(ox + ux * along0 + px * side0, oy + uy * along0 + py * side0);
  ctx.lineTo(ox + ux * along1 + px * side0, oy + uy * along1 + py * side0);
  ctx.lineTo(ox + ux * along1 + px * side1, oy + uy * along1 + py * side1);
  ctx.lineTo(ox + ux * along0 + px * side1, oy + uy * along0 + py * side1);
  ctx.closePath();
}

function paintRunwayMarks(ctx: CanvasRenderingContext2D, line: Pt[], width: number, px: number) {
  const f = runwayFrame(line);
  const half = width / 2;
  ctx.fillStyle = C.marking;
  ctx.beginPath();
  for (const [o, dir] of [
    [f.a, 1],
    [f.b, -1],
  ] as const) {
    const ux = f.ux * dir;
    const uy = f.uy * dir;
    const stripes = 8;
    const sw = Math.max(1.8, px * 0.9);
    for (let i = 0; i < stripes; i++) {
      const s = -half + 4 + i * ((width - 8) / stripes) + (i >= stripes / 2 ? 3 : 0);
      quad(ctx, o[0], o[1], ux, uy, f.px, f.py, 6, 51, s, s + sw);
    }
    quad(ctx, o[0], o[1], ux, uy, f.px, f.py, 300, 360, -half + 12, -half + 22);
    quad(ctx, o[0], o[1], ux, uy, f.px, f.py, 300, 360, half - 22, half - 12);
    for (const d of [150, 450, 600]) {
      for (const side of [-1, 1]) {
        const inner = side * 6;
        const outer = side * 13;
        quad(ctx, o[0], o[1], ux, uy, f.px, f.py, d, d + 22, Math.min(inner, outer), Math.max(inner, outer));
      }
    }
  }
  const dashW = Math.max(0.9, px * 0.8);
  for (let d = 160; d < f.len - 160; d += 50) {
    quad(ctx, f.a[0], f.a[1], f.ux, f.uy, f.px, f.py, d, d + 30, -dashW / 2, dashW / 2);
  }
  ctx.fill();
  ctx.strokeStyle = "rgba(250, 248, 242, 0.85)";
  ctx.lineWidth = Math.max(0.9, px * 0.6);
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(f.a[0] + f.px * (half - 1) * side, f.a[1] + f.py * (half - 1) * side);
    ctx.lineTo(f.b[0] + f.px * (half - 1) * side, f.b[1] + f.py * (half - 1) * side);
  }
  ctx.stroke();
}

function paintRunwayNumbers(ctx: CanvasRenderingContext2D, screen: (x: number, y: number) => Pt, mpp: number, font: string, night: boolean) {
  const sizePx = Math.max(7, 26 / mpp);
  ctx.font = `700 ${sizePx}px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = night ? "rgba(230, 230, 232, 0.9)" : C.marking;
  for (const runway of airport.runways) {
    if (runway.kind !== "runway") continue;
    const f = runwayFrame(runway.centerline as Pt[]);
    for (const end of runway.ends) {
      const atA = Math.hypot(end.at[0] - f.a[0], end.at[1] - f.a[1]) < Math.hypot(end.at[0] - f.b[0], end.at[1] - f.b[1]);
      const dir = atA ? 1 : -1;
      const o = atA ? f.a : f.b;
      const [sx, sy] = screen(o[0] + f.ux * dir * 90, o[1] + f.uy * dir * 90);
      const bearing = Math.atan2(f.ux * dir, f.uy * dir);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(bearing + Math.PI);
      ctx.fillText(end.id, 0, 0);
      ctx.restore();
    }
  }
}

function paintClosed(ctx: CanvasRenderingContext2D, line: Pt[], width: number, px: number) {
  const f = runwayFrame(line);
  const half = width / 2;
  ctx.fillStyle = "rgba(214, 52, 46, 0.6)";
  ctx.beginPath();
  quad(ctx, f.a[0], f.a[1], f.ux, f.uy, f.px, f.py, 0, f.len, -half, half);
  ctx.fill();
  ctx.strokeStyle = "#fbf6ee";
  ctx.lineWidth = Math.max(6, 2.5 * px);
  ctx.lineCap = "butt";
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const along = f.len * (0.06 + (i * 0.88) / 6);
    const arm = Math.max(half * 0.85, 9 * px);
    const cx = f.a[0] + f.ux * along;
    const cy = f.a[1] + f.uy * along;
    ctx.moveTo(cx + (f.ux + f.px) * arm * 0.7, cy + (f.uy + f.py) * arm * 0.7);
    ctx.lineTo(cx - (f.ux + f.px) * arm * 0.7, cy - (f.uy + f.py) * arm * 0.7);
    ctx.moveTo(cx + (f.ux - f.px) * arm * 0.7, cy + (f.uy - f.py) * arm * 0.7);
    ctx.lineTo(cx - (f.ux - f.px) * arm * 0.7, cy - (f.uy - f.py) * arm * 0.7);
  }
  ctx.stroke();
  ctx.lineCap = "round";
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function paintLights(ctx: CanvasRenderingContext2D, view: Box, mpp: number, params: PaintParams, buildings: Building[]) {
  const data = index!;
  const strength = params.lighting === "night" ? 1 : 0.55;
  ctx.globalCompositeOperation = "lighter";

  for (const apron of data.aprons) {
    if (!hits(apron.box, view, 200)) continue;
    const step = 160;
    for (let x = apron.box.minX + step / 2; x < apron.box.maxX; x += step) {
      for (let y = apron.box.minY + step / 2; y < apron.box.maxY; y += step) {
        if (x < view.minX - 140 || x > view.maxX + 140 || y < view.minY - 140 || y > view.maxY + 140) continue;
        if (!insideFlat(x, y, apron.pts)) continue;
        glow(ctx, x, y, 190, `rgba(255, 168, 86, ${0.1 * strength})`);
      }
    }
  }

  const dot = (x: number, y: number, r: number) => {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  };

  if (mpp < 8) {
    const spacing = mpp < 0.8 ? 15 : mpp < 2 ? 30 : 60;
    const r = Math.max(0.5, 1.1 * mpp);
    ctx.fillStyle = `rgba(110, 255, 160, ${0.85 * strength})`;
    ctx.beginPath();
    for (const t of data.taxiways) {
      if (!hits(t.box, view, 10)) continue;
      let carry = 0;
      for (let i = 0; i < t.pts.length - 3; i += 2) {
        const ax = t.pts[i];
        const ay = t.pts[i + 1];
        const bx = t.pts[i + 2];
        const by = t.pts[i + 3];
        const len = Math.hypot(bx - ax, by - ay);
        let d = carry;
        while (d < len) {
          dot(ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len, r);
          d += spacing;
        }
        carry = d - len;
      }
    }
    ctx.fill();
  }

  if (mpp < 6) {
    ctx.fillStyle = `rgba(255, 186, 110, ${0.8 * strength})`;
    ctx.beginPath();
    for (const road of data.roads) {
      if (road.cls > 3 || !hits(road.box, view, 20)) continue;
      let carry = 0;
      for (let i = 0; i < road.pts.length - 3; i += 2) {
        const ax = road.pts[i];
        const ay = road.pts[i + 1];
        const bx = road.pts[i + 2];
        const by = road.pts[i + 3];
        const len = Math.hypot(bx - ax, by - ay);
        let d = carry;
        while (d < len) {
          dot(ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len, Math.max(0.8, 1.3 * mpp));
          d += 45;
        }
        carry = d - len;
      }
    }
    ctx.fill();
  }

  if (mpp < 4 && mpp >= 0.9) {
    ctx.fillStyle = `rgba(255, 214, 140, ${0.75 * strength})`;
    ctx.beginPath();
    for (const b of buildings) {
      if (b.h < 6) continue;
      const w = b.box.maxX - b.box.minX;
      const h = b.box.maxY - b.box.minY;
      const count = Math.min(14, Math.floor((w * h) / 300));
      for (let i = 0; i < count; i++) {
        if (hash(b.seed * 13 + i) < 0.45) continue;
        const x = b.box.minX + hash(b.seed + i * 3.1) * w;
        const y = b.box.minY + hash(b.seed * 7 + i) * h;
        if (!insideFlat(x, y, b.pts)) continue;
        ctx.rect(x - 0.8, y + b.h * LEAN - 0.8, Math.max(1.6, 1.4 * mpp), Math.max(1.6, 1.4 * mpp));
      }
    }
    ctx.fill();
  }

  for (const runway of airport.runways) {
    if (runway.kind !== "runway") continue;
    const f = runwayFrame(runway.centerline as Pt[]);
    const half = runway.width / 2 + 1.5;
    const r = Math.max(0.7, 1.4 * mpp);
    ctx.fillStyle = `rgba(255, 252, 240, ${0.95 * strength})`;
    ctx.beginPath();
    for (let d = 0; d <= f.len; d += 60) {
      for (const side of [-1, 1]) dot(f.a[0] + f.ux * d + f.px * half * side, f.a[1] + f.uy * d + f.py * half * side, r);
    }
    ctx.fill();
    for (const [o, dir] of [
      [f.a, 1],
      [f.b, -1],
    ] as const) {
      ctx.fillStyle = `rgba(110, 255, 140, ${strength})`;
      ctx.beginPath();
      for (let i = -4; i <= 4; i++) dot(o[0] + f.ux * dir * 2 + f.px * i * 7, o[1] + f.uy * dir * 2 + f.py * i * 7, r * 1.2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 80, 70, ${strength})`;
      ctx.beginPath();
      for (let i = -4; i <= 4; i++) dot(o[0] + f.ux * dir * 6 + f.px * i * 7, o[1] + f.uy * dir * 6 + f.py * i * 7, r);
      ctx.fill();
    }
    for (const end of runway.ends) {
      const favoredEnd = params.favored === "either" ? end.id.startsWith("31") : end.id.startsWith(params.favored);
      if (!favoredEnd) continue;
      const atA = Math.hypot(end.at[0] - f.a[0], end.at[1] - f.a[1]) < Math.hypot(end.at[0] - f.b[0], end.at[1] - f.b[1]);
      const dir = atA ? -1 : 1;
      const o = atA ? f.a : f.b;
      ctx.fillStyle = `rgba(255, 240, 190, ${0.9 * strength})`;
      ctx.beginPath();
      for (let d = 30; d <= 900; d += 30) {
        dot(o[0] + f.ux * dir * d, o[1] + f.uy * dir * d, r * 1.2);
        if (d % 150 === 0) {
          for (let i = -3; i <= 3; i++) dot(o[0] + f.ux * dir * d + f.px * i * 4, o[1] + f.uy * dir * d + f.py * i * 4, r);
        }
      }
      ctx.fill();
    }
  }
  ctx.globalCompositeOperation = "source-over";
}

function rgbOf(color: string): number[] {
  if (color.startsWith("#")) {
    const n = parseInt(color.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const parts = color.slice(color.indexOf("(") + 1, color.indexOf(")")).split(",").map(Number);
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

function tone(color: string, amount: number) {
  const [r, g, b] = rgbOf(color);
  const ch = [r, g, b].map((c) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)));
  return `rgb(${ch[0]}, ${ch[1]}, ${ch[2]})`;
}
