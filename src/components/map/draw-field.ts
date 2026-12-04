import airport from "@/data/airport.json";
import type { Camera } from "@/lib/geo";
import { boundsVisible, pointInRing, ringBounds, worldToScreen } from "@/lib/geo";
import type { Lighting } from "@/lib/lighting";
import type { Favored } from "@/lib/runways";
import { drawImagery } from "@/lib/tiles";
import { drawClouds } from "@/components/map/clouds";

type Pt = [number, number];

type Palette = {
  desert: string;
  dune: string;
  infield: string;
  apron: string;
  taxi: string;
  taxiLine: string;
  construction: string;
  runway: string;
  marking: string;
  closed: string;
  terminal: string;
  terminalSide: string;
  terminalEdge: string;
  former: string;
  formerSide: string;
  vip: string;
  vipSide: string;
  hangar: string;
  housing: string;
  hotel: string;
  fire: string;
  met: string;
  parking: string;
  plaza: string;
  fence: string;
  label: string;
  halo: string;
  palm: string;
  trunk: string;
  edgeLight: string;
  thresholdLight: string;
  endLight: string;
  approach: string;
  window: string;
  truck: string;
  shadow: string;
};

const PALETTES: Record<Lighting, Palette> = {
  day: {
    desert: "#e4d0aa",
    dune: "#efd8b4",
    infield: "#d9c7a4",
    apron: "#8e8882",
    taxi: "#7d776f",
    taxiLine: "#e2c15a",
    construction: "#c4b08a",
    runway: "#3e444a",
    marking: "#f4f1ea",
    closed: "#e2b43a",
    terminal: "#f4efe4",
    terminalSide: "#c3b39a",
    terminalEdge: "#b8893e",
    former: "#d5cec2",
    formerSide: "#b7b0a4",
    vip: "#efe6d4",
    vipSide: "#c2b49a",
    hangar: "#c8c2b8",
    housing: "#e7dcc8",
    hotel: "#eadcc4",
    fire: "#b5483c",
    met: "#d7cbb6",
    parking: "#b7b1a8",
    plaza: "#ddd4c4",
    fence: "rgba(70, 52, 32, 0.45)",
    label: "#2a2118",
    halo: "rgba(244, 236, 220, 0.88)",
    palm: "#3f6a45",
    trunk: "#6b4a32",
    edgeLight: "#f7f4ee",
    thresholdLight: "#7dff9a",
    endLight: "#ff5a4a",
    approach: "#fff4c2",
    window: "#ffe1a8",
    truck: "#c23b32",
    shadow: "rgba(90, 60, 30, 0.18)",
  },
  dusk: {
    desert: "#e2b07a",
    dune: "#f0c48e",
    infield: "#d7a56e",
    apron: "#6f675f",
    taxi: "#645e56",
    taxiLine: "#f0c56a",
    construction: "#c49a68",
    runway: "#322c2a",
    marking: "#f7f1e4",
    closed: "#f0c14a",
    terminal: "#f6e2c4",
    terminalSide: "#b88858",
    terminalEdge: "#e0b15a",
    former: "#c9b197",
    formerSide: "#a88b6c",
    vip: "#f0d7b0",
    vipSide: "#b88a5c",
    hangar: "#b7a48c",
    housing: "#e6c79a",
    hotel: "#e8c8a0",
    fire: "#c44b38",
    met: "#d7b48a",
    parking: "#a89884",
    plaza: "#d8c0a0",
    fence: "rgba(70, 40, 20, 0.4)",
    label: "#2c1c12",
    halo: "rgba(246, 214, 170, 0.9)",
    palm: "#2f5a3c",
    trunk: "#6a4028",
    edgeLight: "#fff6d8",
    thresholdLight: "#9dffb0",
    endLight: "#ff6a55",
    approach: "#ffe7a0",
    window: "#ffd27a",
    truck: "#d24a38",
    shadow: "rgba(80, 40, 16, 0.28)",
  },
  night: {
    desert: "#17140f",
    dune: "#221c16",
    infield: "#1c1914",
    apron: "#2a2926",
    taxi: "#262422",
    taxiLine: "#8a7340",
    construction: "#4a4034",
    runway: "#24282c",
    marking: "#d9d4cc",
    closed: "#c9a24a",
    terminal: "#2a2723",
    terminalSide: "#151310",
    terminalEdge: "#c6a15a",
    former: "#262420",
    formerSide: "#141210",
    vip: "#2c2822",
    vipSide: "#16130f",
    hangar: "#2a2824",
    housing: "#24211c",
    hotel: "#2a241c",
    fire: "#6e2c28",
    met: "#26221c",
    parking: "#242220",
    plaza: "#26221c",
    fence: "rgba(232, 214, 180, 0.28)",
    label: "#f3eadc",
    halo: "rgba(14, 12, 10, 0.82)",
    palm: "#1d3a28",
    trunk: "#3a2a1e",
    edgeLight: "#f4f0e4",
    thresholdLight: "#5dff88",
    endLight: "#ff4d42",
    approach: "#fff1b0",
    window: "#ffd18a",
    truck: "#a33a32",
    shadow: "rgba(0, 0, 0, 0.45)",
  },
};

export type MapStyle = "aerial" | "model";

export function drawField(options: {
  ctx: CanvasRenderingContext2D;
  cam: Camera;
  width: number;
  height: number;
  dpr: number;
  lighting: Lighting;
  closedRef: string | null;
  favored: Favored;
  font: string;
  style: MapStyle;
}) {
  const { ctx, cam, width, height, lighting, closedRef, favored, font, style } = options;
  const palette = PALETTES[lighting];
  const project = (x: number, y: number) => worldToScreen(cam, width, height, x, y);

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = palette.desert;
  ctx.fillRect(0, 0, width, height);

  if (style === "aerial") {
    drawImagery(ctx, cam, width, height, options.dpr);
    grade(ctx, width, height, lighting);
    if (lighting !== "day") {
      drawApronGlow(ctx, cam, width, height, lighting);
      drawTaxiLights(ctx, cam, width, height, lighting);
      drawLights(ctx, cam, width, height, palette, favored, lighting);
      if (cam.mpp < 10) drawWindows(ctx, cam, width, height, palette);
    }
    const closed = airport.runways.find((runway) => runway.ref === closedRef);
    if (closed) drawClosed(ctx, closed.centerline as Pt[], closed.width, project, cam);
    drawClouds(ctx, cam, width, height, lighting);
    drawLabels(ctx, cam, width, height, palette, font);
    return;
  }

  drawDunes(ctx, cam, width, height, palette);

  traceRing(ctx, airport.fence as Pt[], project);
  ctx.fillStyle = palette.infield;
  ctx.fill();

  for (const apron of airport.aprons) {
    const ring = apron.polygon as Pt[];
    if (!boundsVisible(ringBounds(ring), cam, width, height)) continue;
    traceRing(ctx, ring, project);
    ctx.fillStyle = palette.apron;
    ctx.fill();
  }

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const taxiway of airport.taxiways) {
    if (taxiway.status !== "active") continue;
    const line = taxiway.line as Pt[];
    if (!boundsVisible(ringBounds(line), cam, width, height)) continue;
    strokeLine(ctx, line, project);
    ctx.strokeStyle = palette.taxi;
    ctx.lineWidth = Math.max(1.4, taxiway.width / cam.mpp);
    ctx.stroke();
  }

  for (const runway of airport.runways) {
    const line = runway.centerline as Pt[];
    strokeLine(ctx, line, project);
    ctx.strokeStyle = palette.runway;
    ctx.lineWidth = Math.max(runway.kind === "helipad" ? 2 : 3, runway.width / cam.mpp);
    ctx.stroke();
  }

  for (const runway of airport.runways) {
    if (runway.kind !== "runway") continue;
    drawRunwayMarks(ctx, runway.centerline as Pt[], runway.width, runway.ends, project, cam, palette, font, runway.ref === closedRef);
  }

  for (const taxiway of airport.taxiways) {
    if (taxiway.status !== "active") continue;
    const line = taxiway.line as Pt[];
    if (!boundsVisible(ringBounds(line), cam, width, height)) continue;
    strokeLine(ctx, line, project);
    ctx.strokeStyle = palette.taxiLine;
    ctx.lineWidth = Math.max(0.8, 0.55 / cam.mpp);
    ctx.stroke();
  }

  if (cam.mpp < 9) {
    ctx.setLineDash([4, 5]);
    for (const taxiway of airport.taxiways) {
      if (taxiway.status !== "construction") continue;
      const line = taxiway.line as Pt[];
      if (!boundsVisible(ringBounds(line), cam, width, height)) continue;
      strokeLine(ctx, line, project);
      ctx.strokeStyle = palette.construction;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  if (lighting !== "day") {
    drawLights(ctx, cam, width, height, palette, favored, lighting);
  }

  for (const building of airport.buildings) {
    if (building.kind === "tower") continue;
    const ring = building.polygon as Pt[];
    if (!boundsVisible(ringBounds(ring), cam, width, height)) continue;
    const fill =
      building.kind === "fire"
        ? palette.fire
        : building.kind === "housing"
          ? palette.housing
          : building.kind === "hotel"
            ? palette.hotel
            : building.kind === "hangar"
              ? palette.hangar
              : building.kind === "parking"
                ? palette.parking
                : building.kind === "met"
                  ? palette.met
                  : palette.plaza;
    extrude(ctx, [ring], [], project, cam.mpp, fill, shade(fill), 4);
  }

  for (const terminal of airport.terminals) {
    const rings = terminal.rings as Pt[][];
    const holes = terminal.holes as Pt[][];
    const open = terminal.status === "open";
    const vip = terminal.status === "vip";
    const top = open ? palette.terminal : vip ? palette.vip : palette.former;
    const side = open ? palette.terminalSide : vip ? palette.vipSide : palette.formerSide;
    extrude(ctx, rings, holes, project, cam.mpp, top, side, open ? 10 : 6);
    ctx.strokeStyle = open ? palette.terminalEdge : "rgba(90,70,40,0.25)";
    ctx.lineWidth = open ? 1.6 : 1;
    for (const ring of rings) {
      traceRing(ctx, ring, project);
      ctx.stroke();
    }
  }

  drawTower(ctx, cam, width, height, palette, lighting);
  drawPalms(ctx, cam, width, height, palette);
  drawTrucks(ctx, cam, width, height, palette);

  traceRing(ctx, airport.fence as Pt[], project);
  ctx.strokeStyle = palette.fence;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([2, 5]);
  ctx.stroke();
  ctx.setLineDash([]);

  if (lighting !== "day" && cam.mpp < 10) drawWindows(ctx, cam, width, height, palette);
  drawClouds(ctx, cam, width, height, lighting);
  drawLabels(ctx, cam, width, height, palette, font);
}

function grade(ctx: CanvasRenderingContext2D, width: number, height: number, lighting: Lighting) {
  ctx.save();
  if (lighting === "day") {
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle = "rgba(255, 226, 180, 0.35)";
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = lighting === "night" ? "rgb(78, 84, 108)" : "rgb(236, 170, 140)";
    ctx.fillRect(0, 0, width, height);
    if (lighting === "dusk") {
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(70, 36, 70, 0.14)";
      ctx.fillRect(0, 0, width, height);
    }
  }
  ctx.restore();
}

function drawApronGlow(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  lighting: Lighting,
) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const strength = lighting === "night" ? 0.16 : 0.08;
  for (const apron of airport.aprons) {
    const ring = apron.polygon as Pt[];
    const bounds = ringBounds(ring);
    if (!boundsVisible(bounds, cam, width, height, 200)) continue;
    const step = 170;
    for (let x = bounds.minX + step / 2; x < bounds.maxX; x += step) {
      for (let y = bounds.minY + step / 2; y < bounds.maxY; y += step) {
        if (!pointInRing(x, y, ring)) continue;
        const { sx, sy } = worldToScreen(cam, width, height, x, y);
        const r = 120 / cam.mpp;
        if (sx < -r || sy < -r || sx > width + r || sy > height + r) continue;
        const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
        glow.addColorStop(0, `rgba(255, 196, 120, ${strength})`);
        glow.addColorStop(1, "rgba(255, 196, 120, 0)");
        ctx.fillStyle = glow;
        ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
      }
    }
  }
  ctx.restore();
}

function drawTaxiLights(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  lighting: Lighting,
) {
  if (cam.mpp > 16) return;
  const spacing = cam.mpp < 1.5 ? 15 : cam.mpp < 4 ? 40 : 90;
  const r = cam.mpp < 1.5 ? 1.6 : 1.1;
  ctx.save();
  ctx.fillStyle = lighting === "night" ? "rgba(110, 255, 160, 0.8)" : "rgba(110, 255, 160, 0.55)";
  ctx.shadowColor = "rgba(60, 255, 130, 0.8)";
  ctx.shadowBlur = cam.mpp < 2 ? 5 : 0;
  for (const taxiway of airport.taxiways) {
    if (taxiway.status !== "active") continue;
    const line = taxiway.line as Pt[];
    if (!boundsVisible(ringBounds(line), cam, width, height)) continue;
    let carry = 0;
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, ay] = line[i];
      const [bx, by] = line[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      let d = carry;
      while (d < len) {
        const t = d / len;
        const { sx, sy } = worldToScreen(cam, width, height, ax + (bx - ax) * t, ay + (by - ay) * t);
        if (sx > -4 && sy > -4 && sx < width + 4 && sy < height + 4) {
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
        }
        d += spacing;
      }
      carry = d - len;
    }
  }
  ctx.restore();
}

function drawClosed(
  ctx: CanvasRenderingContext2D,
  line: Pt[],
  widthM: number,
  project: (x: number, y: number) => { sx: number; sy: number },
  cam: Camera,
) {
  const [a, b] = [line[0], line[line.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const px = -uy;
  const py = ux;
  const half = widthM / 2;
  const corners = [
    project(a[0] + px * half, a[1] + py * half),
    project(b[0] + px * half, b[1] + py * half),
    project(b[0] - px * half, b[1] - py * half),
    project(a[0] - px * half, a[1] - py * half),
  ];
  ctx.save();
  ctx.fillStyle = "rgba(214, 52, 46, 0.55)";
  ctx.beginPath();
  ctx.moveTo(corners[0].sx, corners[0].sy);
  for (const corner of corners.slice(1)) ctx.lineTo(corner.sx, corner.sy);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#fbf6ee";
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(2, 7 / cam.mpp);
  for (let i = 0; i < 7; i++) {
    const f = 0.06 + (i * 0.88) / 6;
    const cx = a[0] + ux * len * f;
    const cy = a[1] + uy * len * f;
    const arm = Math.max(half * 0.8, 7 * cam.mpp);
    const p1 = project(cx + (ux + px) * arm * 0.7, cy + (uy + py) * arm * 0.7);
    const p2 = project(cx - (ux + px) * arm * 0.7, cy - (uy + py) * arm * 0.7);
    const p3 = project(cx + (ux - px) * arm * 0.7, cy + (uy - py) * arm * 0.7);
    const p4 = project(cx - (ux - px) * arm * 0.7, cy - (uy - py) * arm * 0.7);
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.moveTo(p3.sx, p3.sy);
    ctx.lineTo(p4.sx, p4.sy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawDunes(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  palette: Palette,
) {
  const bounds = airport.bounds;
  let seed = 42;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  ctx.fillStyle = palette.dune;
  for (let i = 0; i < 16; i++) {
    const x = bounds.minX - 400 + rnd() * (bounds.maxX - bounds.minX + 800);
    const y = bounds.minY - 400 + rnd() * (bounds.maxY - bounds.minY + 800);
    const { sx, sy } = worldToScreen(cam, width, height, x, y);
    const rx = (180 + rnd() * 420) / cam.mpp;
    const ry = (70 + rnd() * 160) / cam.mpp;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawRunwayMarks(
  ctx: CanvasRenderingContext2D,
  line: Pt[],
  widthM: number,
  ends: { id: string; at: number[] }[],
  project: (x: number, y: number) => { sx: number; sy: number },
  cam: Camera,
  palette: Palette,
  font: string,
  closed: boolean,
) {
  if (line.length < 2) return;
  const [a, b] = [line[0], line[line.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const px = -uy;
  const py = ux;

  ctx.fillStyle = palette.marking;
  dashCenterline(ctx, a, ux, uy, len, project, cam);
  paintThreshold(ctx, a, ux, uy, px, py, widthM, project, cam);
  paintThreshold(ctx, b, -ux, -uy, px, py, widthM, project, cam);
  paintAiming(ctx, a, ux, uy, px, py, project, cam);
  paintAiming(ctx, b, -ux, -uy, px, py, project, cam);

  const fontPx = Math.min(26, Math.max(10, 78 / cam.mpp));
  ctx.font = `700 ${fontPx}px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const end of ends) {
    const from = end.at as Pt;
    const toward = end.id.startsWith("13") || end.id.startsWith("31") ? (samePoint(from, a) ? b : a) : b;
    const dx = toward[0] - from[0];
    const dy = toward[1] - from[1];
    const dlen = Math.hypot(dx, dy) || 1;
    const along = 150;
    const wx = from[0] + (dx / dlen) * along;
    const wy = from[1] + (dy / dlen) * along;
    const { sx, sy } = project(wx, wy);
    const bearing = (Math.atan2(dx, dy) * 180) / Math.PI;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate((-bearing * Math.PI) / 180);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(30, 32, 34, 0.35)";
    ctx.strokeText(end.id, 0, 0);
    ctx.fillStyle = palette.marking;
    ctx.fillText(end.id, 0, 0);
    ctx.restore();
  }

  if (closed) {
    ctx.strokeStyle = palette.closed;
    ctx.lineWidth = Math.max(2, 8 / cam.mpp);
    for (const fraction of [0.32, 0.68]) {
      const x = a[0] + ux * len * fraction;
      const y = a[1] + uy * len * fraction;
      const arm = widthM * 0.38;
      const { sx, sy } = project(x, y);
      const ax = (px * arm) / cam.mpp;
      const ay = (-py * arm) / cam.mpp;
      const bx = (ux * arm) / cam.mpp;
      const by = (-uy * arm) / cam.mpp;
      ctx.beginPath();
      ctx.moveTo(sx - ax - bx, sy - ay - by);
      ctx.lineTo(sx + ax + bx, sy + ay + by);
      ctx.moveTo(sx + ax - bx, sy + ay - by);
      ctx.lineTo(sx - ax + bx, sy - ay + by);
      ctx.stroke();
    }
  }
}

function dashCenterline(
  ctx: CanvasRenderingContext2D,
  origin: Pt,
  ux: number,
  uy: number,
  len: number,
  project: (x: number, y: number) => { sx: number; sy: number },
  cam: Camera,
) {
  ctx.fillStyle = "#f4f1ea";
  for (let d = 160; d < len - 160; d += 48) {
    const x1 = origin[0] + ux * d;
    const y1 = origin[1] + uy * d;
    const x2 = origin[0] + ux * (d + 28);
    const y2 = origin[1] + uy * (d + 28);
    const p1 = project(x1, y1);
    const p2 = project(x2, y2);
    ctx.lineWidth = Math.max(1, 0.9 / cam.mpp);
    ctx.strokeStyle = "#f4f1ea";
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
  }
}

function paintThreshold(
  ctx: CanvasRenderingContext2D,
  origin: Pt,
  ux: number,
  uy: number,
  px: number,
  py: number,
  widthM: number,
  project: (x: number, y: number) => { sx: number; sy: number },
  cam: Camera,
) {
  const stripes = 8;
  const stripe = widthM / (stripes * 2.1);
  ctx.fillStyle = "#f7f4ee";
  for (let i = 0; i < stripes; i++) {
    const offset = (i - (stripes - 1) / 2) * stripe * 2.1;
    const corners = [6, 40].flatMap((along) => {
      const x = origin[0] + ux * along + px * offset;
      const y = origin[1] + uy * along + py * offset;
      return [project(x, y)];
    });
    const o1 = project(
      origin[0] + ux * 6 + px * (offset + stripe * 0.7),
      origin[1] + uy * 6 + py * (offset + stripe * 0.7),
    );
    const o2 = project(
      origin[0] + ux * 40 + px * (offset + stripe * 0.7),
      origin[1] + uy * 40 + py * (offset + stripe * 0.7),
    );
    void cam;
    ctx.beginPath();
    ctx.moveTo(corners[0].sx, corners[0].sy);
    ctx.lineTo(corners[1].sx, corners[1].sy);
    ctx.lineTo(o2.sx, o2.sy);
    ctx.lineTo(o1.sx, o1.sy);
    ctx.closePath();
    ctx.fill();
  }
}

function paintAiming(
  ctx: CanvasRenderingContext2D,
  origin: Pt,
  ux: number,
  uy: number,
  px: number,
  py: number,
  project: (x: number, y: number) => { sx: number; sy: number },
  cam: Camera,
) {
  void cam;
  for (const side of [-1, 1]) {
    const near = 280;
    const far = 330;
    const inner = 12 * side;
    const outer = 22 * side;
    const points = [
      project(origin[0] + ux * near + px * inner, origin[1] + uy * near + py * inner),
      project(origin[0] + ux * far + px * inner, origin[1] + uy * far + py * inner),
      project(origin[0] + ux * far + px * outer, origin[1] + uy * far + py * outer),
      project(origin[0] + ux * near + px * outer, origin[1] + uy * near + py * outer),
    ];
    ctx.beginPath();
    ctx.moveTo(points[0].sx, points[0].sy);
    for (const point of points.slice(1)) ctx.lineTo(point.sx, point.sy);
    ctx.closePath();
    ctx.fill();
  }
}

function drawLights(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  palette: Palette,
  favored: Favored,
  lighting: Lighting,
) {
  const alpha = lighting === "night" ? 0.95 : 0.7;
  for (const runway of airport.runways) {
    if (runway.kind !== "runway") continue;
    const line = runway.centerline as Pt[];
    const a = line[0];
    const b = line[line.length - 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const px = -uy;
    const py = ux;
    const half = runway.width / 2;
    for (let d = 0; d <= len; d += 60) {
      for (const side of [-1, 1]) {
        const x = a[0] + ux * d + px * half * side;
        const y = a[1] + uy * d + py * half * side;
        const { sx, sy } = worldToScreen(cam, width, height, x, y);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = palette.edgeLight;
        ctx.beginPath();
        ctx.arc(sx, sy, lighting === "night" ? 1.7 : 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    paintEndLights(ctx, cam, width, height, a, ux, uy, px, py, palette.thresholdLight, palette.endLight);
    paintEndLights(ctx, cam, width, height, b, -ux, -uy, px, py, palette.thresholdLight, palette.endLight);
    ctx.globalAlpha = 1;

    for (const end of runway.ends) {
      const favoredEnd =
        favored === "either" ? end.id.startsWith("31") : end.id.startsWith(favored);
      if (!favoredEnd) continue;
      const from = end.at as Pt;
      const away = samePoint(from, a) ? b : a;
      const dx = from[0] - away[0];
      const dy = from[1] - away[1];
      const dlen = Math.hypot(dx, dy) || 1;
      for (let d = 40; d <= 480; d += 30) {
        const x = from[0] + (dx / dlen) * d;
        const y = from[1] + (dy / dlen) * d;
        const { sx, sy } = worldToScreen(cam, width, height, x, y);
        ctx.fillStyle = palette.approach;
        ctx.globalAlpha = lighting === "night" ? 0.9 : 0.55;
        ctx.beginPath();
        ctx.arc(sx, sy, d % 150 === 40 ? 2.4 : 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}

function paintEndLights(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  origin: Pt,
  ux: number,
  uy: number,
  px: number,
  py: number,
  green: string,
  red: string,
) {
  for (let i = -3; i <= 3; i++) {
    const greenP = worldToScreen(cam, width, height, origin[0] + ux * 4 + px * i * 8, origin[1] + uy * 4 + py * i * 8);
    const redP = worldToScreen(cam, width, height, origin[0] - ux * 8 + px * i * 8, origin[1] - uy * 8 + py * i * 8);
    ctx.fillStyle = green;
    ctx.beginPath();
    ctx.arc(greenP.sx, greenP.sy, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = red;
    ctx.beginPath();
    ctx.arc(redP.sx, redP.sy, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTower(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  palette: Palette,
  lighting: Lighting,
) {
  const tower = airport.buildings.find((building) => building.kind === "tower");
  if (!tower) return;
  const ring = tower.polygon as Pt[];
  const cx = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const cy = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  const { sx, sy } = worldToScreen(cam, width, height, cx, cy);
  const h = Math.min(28, Math.max(14, 120 / cam.mpp));
  ctx.fillStyle = palette.shadow;
  ctx.fillRect(sx - 3 + 3, sy - h + 4, 7, h);
  ctx.fillStyle = lighting === "night" ? "#3a342c" : "#8d8378";
  ctx.fillRect(sx - 3, sy - h, 6, h);
  ctx.fillStyle = lighting === "night" ? "#5c5348" : "#f3eee6";
  ctx.fillRect(sx - 7, sy - h - 5, 14, 7);
  if (lighting !== "day") {
    ctx.fillStyle = "#ff5a4a";
    ctx.beginPath();
    ctx.arc(sx, sy - h - 7, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPalms(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  palette: Palette,
) {
  const r = Math.min(8, Math.max(2.4, 12 / cam.mpp));
  for (const palm of airport.palms as Pt[]) {
    const { sx, sy } = worldToScreen(cam, width, height, palm[0], palm[1]);
    ctx.strokeStyle = palette.trunk;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy + r * 0.2);
    ctx.lineTo(sx, sy + r * 1.1);
    ctx.stroke();
    ctx.fillStyle = palette.palm;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTrucks(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  palette: Palette,
) {
  if (cam.mpp > 12) return;
  const fire = airport.buildings.find((building) => building.name === "Main Fire Station");
  if (!fire) return;
  const ring = fire.polygon as Pt[];
  const cx = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const cy = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  for (const offset of [12, -8]) {
    const { sx, sy } = worldToScreen(cam, width, height, cx + 22, cy + offset);
    ctx.fillStyle = palette.truck;
    ctx.fillRect(sx, sy, Math.max(5, 10 / cam.mpp), Math.max(2.5, 4 / cam.mpp));
  }
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  palette: Palette,
  font: string,
) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const label of airport.labels) {
    if (cam.mpp > label.maxMpp) continue;
    const { sx, sy } = worldToScreen(cam, width, height, label.x, label.y);
    const size = label.text === "Terminal A" ? 15 : 11;
    ctx.font = `${label.text === "Terminal A" ? 650 : 600} ${size}px ${font}`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = palette.halo;
    ctx.strokeText(label.text, sx, sy);
    ctx.fillStyle = palette.label;
    ctx.fillText(label.text, sx, sy);
    if ("note" in label && label.note && cam.mpp < 6) {
      ctx.font = `500 9px ${font}`;
      ctx.strokeText(label.note, sx, sy + 12);
      ctx.fillStyle = "#8a5a3a";
      ctx.fillText(label.note, sx, sy + 12);
    }
  }
  if (cam.mpp < 11) {
    const { sx, sy } = worldToScreen(cam, width, height, 0, 0);
    ctx.strokeStyle = palette.label;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sx - 5, sy);
    ctx.lineTo(sx + 5, sy);
    ctx.moveTo(sx, sy - 5);
    ctx.lineTo(sx, sy + 5);
    ctx.stroke();
  }
}

function drawWindows(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  palette: Palette,
) {
  ctx.fillStyle = palette.window;
  for (const window of airport.windows as Pt[]) {
    const { sx, sy } = worldToScreen(cam, width, height, window[0], window[1]);
    ctx.fillRect(sx, sy, 1.7, 1.7);
  }
}

function extrude(
  ctx: CanvasRenderingContext2D,
  rings: Pt[][],
  holes: Pt[][],
  project: (x: number, y: number) => { sx: number; sy: number },
  mpp: number,
  top: string,
  side: string,
  heightM: number,
) {
  const lift = Math.min(16, Math.max(3, (heightM / mpp) * 0.55));
  ctx.save();
  ctx.translate(lift * 0.65, lift * 0.85);
  traceMulti(ctx, rings, holes, project);
  ctx.fillStyle = side;
  ctx.fill("evenodd");
  ctx.restore();
  traceMulti(ctx, rings, holes, project);
  ctx.fillStyle = top;
  ctx.fill("evenodd");
}

function traceMulti(
  ctx: CanvasRenderingContext2D,
  rings: Pt[][],
  holes: Pt[][],
  project: (x: number, y: number) => { sx: number; sy: number },
) {
  ctx.beginPath();
  for (const ring of rings) addRing(ctx, ring, project);
  for (const hole of holes) addRing(ctx, hole, project);
}

function traceRing(
  ctx: CanvasRenderingContext2D,
  ring: Pt[],
  project: (x: number, y: number) => { sx: number; sy: number },
) {
  ctx.beginPath();
  addRing(ctx, ring, project);
}

function addRing(
  ctx: CanvasRenderingContext2D,
  ring: Pt[],
  project: (x: number, y: number) => { sx: number; sy: number },
) {
  ring.forEach((point, index) => {
    const { sx, sy } = project(point[0], point[1]);
    if (index === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
}

function strokeLine(
  ctx: CanvasRenderingContext2D,
  line: Pt[],
  project: (x: number, y: number) => { sx: number; sy: number },
) {
  ctx.beginPath();
  line.forEach((point, index) => {
    const { sx, sy } = project(point[0], point[1]);
    if (index === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
}

function samePoint(a: Pt, b: Pt) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < 2;
}

function shade(color: string) {
  return color;
}
