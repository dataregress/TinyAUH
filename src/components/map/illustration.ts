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
type Building = Flat & { h: number; roof: string; wall: string; seed: number };

export type PaintParams = {
  lighting: Lighting;
  closedRef: string | null;
  favored: Favored;
  font: string;
};

/** Tilt of the oblique view: a building's roof is drawn this many metres north per metre of height. */
const LEAN = 0.55;

const C = {
  ground: "#ead8b2",
  infield: "#e4d0a5",
  sand: "#f0dfba",
  green: "#b8c289",
  greenEdge: "#98a46a",
  canopy: "#7f9452",
  water: "#9ccad0",
  waterEdge: "#73a9b3",
  roadCase: ["#c39b57", "#b9a586", "#b9a586", "#bfb097", "#c4b79f", "#cabea8", "#d0c5b0"],
  roadFill: ["#f6dc9d", "#f9f3e6", "#f9f3e6", "#f8f1e3", "#f6efe1", "#f3ecdd", "#efe7d7"],
  roadWidth: [26, 19, 14, 11, 9, 7, 5],
  parking: "#d6cec0",
  parkingEdge: "#bdb3a2",
  apron: "#d2ccc1",
  apronEdge: "#a89f90",
  apronGrid: "rgba(120, 108, 92, 0.13)",
  shoulder: "#ddd3c0",
  taxi: "#a6a199",
  taxiLine: "#efc244",
  runway: "#6d6e70",
  marking: "#fbfaf6",
  stand: "#e5b33a",
  roofs: ["#f1e9da", "#e9dfcc", "#f3eee4", "#e0d7c7", "#ebe3d4", "#e6dccb", "#f0e4cf"],
  outline: "rgba(84, 64, 44, 0.55)",
  shadow: "rgba(92, 70, 42, 0.2)",
  terminalRoof: "#f8f6f1",
  terminalWall: "#a9bcc6",
  terminalRib: "rgba(150, 166, 176, 0.55)",
  former: "#ddd5c8",
  formerWall: "#b9b0a3",
  vip: "#efe4cd",
  palm: "#5f7f3d",
  palmDark: "#4b6830",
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

function makeBuilding(pts: number[], h: number, seed: number, roof?: string): Building {
  const base = roof ?? C.roofs[Math.floor(hash(seed) * C.roofs.length)];
  return { pts, box: boxOf(pts), h, roof: base, wall: tone(base, -0.24), seed };
}

/** Builds (or rebuilds once scenery arrives) the spatial lists the painter walks. */
export function prepare(scenery: Scenery | null) {
  if (index && index.scenery === scenery) return;
  const kindHeight: Record<string, number> = { hangar: 22, hotel: 24, housing: 14, fire: 9, met: 8, parking: 12, plaza: 10 };
  const airportBuildings = airport.buildings
    .filter((b) => b.kind !== "tower")
    .map((b, i) => {
      const pts = flatten(b.polygon);
      const roof = b.kind === "fire" ? "#c7584a" : b.kind === "hangar" ? "#dfe2e3" : undefined;
      return makeBuilding(pts, b.heightM ?? kindHeight[b.kind] ?? 8, 1000 + i, roof);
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
      g.fillStyle = dark ? "rgba(150, 110, 60, 0.16)" : "rgba(255, 250, 236, 0.4)";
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
    ctx.strokeStyle = "#dccba8";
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
    ctx.strokeStyle = "rgba(110, 86, 58, 0.5)";
    ctx.lineWidth = Math.max(0.5, 0.9 * px);
    ctx.setLineDash([4 * px, 3 * px]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const lean = mpp < 10;
  const buildings = data.buildings.filter((b) => hits(b.box, view, b.h * LEAN + 40));
  ctx.fillStyle = C.shadow;
  ctx.beginPath();
  for (const b of buildings) {
    const s = Math.min(30, b.h * 0.5);
    path(ctx, b.pts, true, s * 0.7, -s * 0.7);
  }
  for (const t of airport.terminals) {
    for (const ring of t.rings) path(ctx, flatten(ring), true, 8, -8);
  }
  ctx.fill();

  const terminals = airport.terminals.map((t) => ({
    t,
    rings: t.rings.map((ring) => flatten(ring)),
    holes: t.holes.map((ring) => flatten(ring)),
  }));
  for (const item of terminals) {
    const open = item.t.status === "open";
    const vip = item.t.status === "vip";
    const h = open ? 26 : 14;
    paintBlock(ctx, item.rings, item.holes, lean ? h * LEAN : 0, open ? C.terminalWall : C.formerWall, open ? C.terminalRoof : vip ? C.vip : C.former, px);
    if (open && mpp < 4) {
      ctx.save();
      ctx.beginPath();
      for (const ring of item.rings) path(ctx, ring, true, 0, lean ? h * LEAN : 0);
      ctx.clip();
      ctx.strokeStyle = C.terminalRib;
      ctx.lineWidth = Math.max(0.6, 0.6 * px);
      ctx.beginPath();
      for (const ring of item.rings) {
        for (const inset of [6, 14, 22]) {
          path(ctx, ring, true, 0, (lean ? h * LEAN : 0) - inset * 0.04);
        }
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  for (const b of buildings) {
    if (mpp > 20 && b.h < 6) continue;
    paintBlock(ctx, [b.pts], [], lean ? b.h * LEAN : 0, b.wall, b.roof, px);
  }

  paintTower(ctx, px, lean);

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
    ctx.fillStyle = params.lighting === "night" ? "rgb(70, 78, 104)" : "rgb(238, 176, 144)";
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = "source-over";
    if (params.lighting === "dusk") {
      ctx.fillStyle = "rgba(70, 36, 70, 0.12)";
      ctx.fillRect(0, 0, size, size);
    }
    toWorld();
    paintLights(ctx, view, mpp, params, buildings);
  }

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

function paintBlock(
  ctx: CanvasRenderingContext2D,
  rings: number[][],
  holes: number[][],
  lift: number,
  wall: string,
  roof: string,
  px: number,
) {
  if (lift > 0) {
    ctx.beginPath();
    for (const ring of rings) {
      for (let i = 0; i < ring.length - 3; i += 2) {
        const ax = ring[i];
        const ay = ring[i + 1];
        const bx = ring[i + 2];
        const by = ring[i + 3];
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx, by + lift);
        ctx.lineTo(ax, ay + lift);
        ctx.closePath();
      }
    }
    ctx.fillStyle = wall;
    ctx.fill("nonzero");
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = Math.max(0.15, 0.5 * px);
    ctx.stroke();
  }
  ctx.beginPath();
  for (const ring of rings) path(ctx, ring, true, 0, lift);
  for (const hole of holes) path(ctx, hole, true, 0, lift);
  ctx.fillStyle = roof;
  ctx.fill("evenodd");
  ctx.strokeStyle = C.outline;
  ctx.lineWidth = Math.max(0.2, 0.8 * px);
  ctx.stroke();
}

function paintTower(ctx: CanvasRenderingContext2D, px: number, lean: boolean) {
  const tower = airport.buildings.find((b) => b.kind === "tower");
  if (!tower) return;
  const ring = tower.polygon as Pt[];
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const h = (tower.heightM ?? 110) * (lean ? LEAN : 0);
  const r = 9;
  ctx.fillStyle = C.shadow;
  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx + r + 40, cy - 40);
  ctx.lineTo(cx - r + 40, cy - 40);
  ctx.fill();
  ctx.fillStyle = "#cfc6b8";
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
  ctx.fillStyle = "#f4f1ea";
  ctx.beginPath();
  ctx.ellipse(cx, cy + h, r * 1.6, r * 0.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#7d97a6";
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

  if (mpp < 4) {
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
    for (const [x, y] of airport.windows as Pt[]) ctx.rect(x, y + 26 * LEAN, Math.max(2, 1.5 * mpp), Math.max(2, 1.5 * mpp));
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

function tone(hex: string, amount: number) {
  const value = hex.replace("#", "");
  const n = parseInt(value, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)),
  );
  return `rgb(${ch[0]}, ${ch[1]}, ${ch[2]})`;
}
