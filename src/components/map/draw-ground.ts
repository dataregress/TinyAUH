import type { Camera } from "@/lib/geo";
import { worldToScreen } from "@/lib/geo";

export type Mark = { sx: number; sy: number; r: number; lx: number; ly: number };

type Body = { length: number; width: number };

const BUS: Body = { length: 12, width: 2.55 };

function bodyPixels(length: number, mpp: number) {
  const floor = mpp > 12 ? 9 : 12;
  return Math.max(floor * (length / 12) ** 0.35, length / mpp);
}

/** Keep a long thin body readable when it is only a few pixels across. */
function bodyWidth(width: number, k: number) {
  return Math.max(width, 4.2 / k);
}

function begin(
  cam: Camera,
  width: number,
  height: number,
  x: number,
  y: number,
  length: number,
) {
  const { sx, sy } = worldToScreen(cam, width, height, x, y);
  const px = bodyPixels(length, cam.mpp);
  if (sx < -px - 40 || sy < -px - 40 || sx > width + px + 40 || sy > height + px + 40) return null;
  return { sx, sy, px, k: px / length };
}

export function drawBus(options: {
  ctx: CanvasRenderingContext2D;
  cam: Camera;
  width: number;
  height: number;
  x: number;
  y: number;
  heading: number;
  fade: number;
  night: boolean;
  highlight: boolean;
  moving: boolean;
}): Mark | null {
  const { ctx, cam, width, height, x, y, heading, fade, night, highlight, moving } = options;
  if (cam.mpp > 40) return null;
  const at = begin(cam, width, height, x, y, BUS.length);
  if (!at) return null;
  const { sx, sy, px, k } = at;
  const w = bodyWidth(BUS.width, k);
  const l = BUS.length;
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(sx, sy);
  ctx.rotate((heading * Math.PI) / 180);
  ctx.scale(k, k);

  const lift = Math.max(0.5, 0.9 / k);
  ctx.fillStyle = night ? "rgba(0,0,0,0.45)" : "rgba(20, 24, 30, 0.28)";
  roundRect(ctx, -w / 2 + lift * 0.5, -l / 2 + lift * 0.7, w, l, 0.6);
  ctx.fill();

  ctx.fillStyle = night ? "#c3c8cf" : "#f6f7f7";
  ctx.strokeStyle = night ? "rgba(0,0,0,0.7)" : "rgba(28, 52, 58, 0.8)";
  ctx.lineWidth = Math.max(0.12, 1.1 / k);
  roundRect(ctx, -w / 2, -l / 2, w, l, 0.55);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = night ? "#0d7a73" : "#0f8a83";
  ctx.fillRect(-w / 2, l * 0.02, w, l * 0.4);
  ctx.fillStyle = night ? "#1b222c" : "#26303c";
  roundRect(ctx, -w / 2 + 0.2, -l / 2 + 0.15, w - 0.4, 0.85, 0.3);
  ctx.fill();
  if (px > 14) {
    ctx.fillStyle = night ? "#9aa0a8" : "#d3d7dc";
    roundRect(ctx, -w * 0.3, -l * 0.18, w * 0.6, l * 0.22, 0.2);
    ctx.fill();
  }

  if (night || moving) {
    glow(ctx, -w * 0.32, -l / 2, night ? "rgba(255, 242, 210, 0.85)" : "rgba(255, 246, 220, 0.5)", Math.max(1.4, 3 / k));
    glow(ctx, w * 0.32, -l / 2, night ? "rgba(255, 242, 210, 0.85)" : "rgba(255, 246, 220, 0.5)", Math.max(1.4, 3 / k));
  }
  if (night) {
    glow(ctx, -w * 0.36, l / 2, "rgba(255, 60, 50, 0.8)", Math.max(1, 2.4 / k));
    glow(ctx, w * 0.36, l / 2, "rgba(255, 60, 50, 0.8)", Math.max(1, 2.4 / k));
  }
  ctx.restore();

  if (highlight) ring(ctx, sx, sy, px * 0.6 + 5, night);
  return { sx, sy, r: Math.max(12, px * 0.6), lx: sx, ly: sy + px * 0.5 + 12 };
}

const VEHICLE_SIZE: Record<string, Body> = {
  "Runway sweeper": { length: 7.5, width: 2.5 },
  "Fire tender": { length: 10, width: 2.6 },
  "Aircraft tug": { length: 6.5, width: 2.8 },
  Ambulance: { length: 6.5, width: 2.2 },
};

export function drawVehicle(options: {
  ctx: CanvasRenderingContext2D;
  cam: Camera;
  width: number;
  height: number;
  x: number;
  y: number;
  heading: number;
  kind: string;
  fade: number;
  night: boolean;
  time: number;
  seed: number;
  highlight: boolean;
}): Mark | null {
  const { ctx, cam, width, height, x, y, heading, kind, fade, night, time, seed, highlight } = options;
  if (cam.mpp > 40) return null;
  const size = VEHICLE_SIZE[kind] ?? { length: 5.4, width: 2.2 };
  const at = begin(cam, width, height, x, y, size.length);
  if (!at) return null;
  const { sx, sy, px, k } = at;
  const l = size.length;
  const w = bodyWidth(size.width, k);
  const fire = kind === "Fire tender";
  const roof = fire ? "#d8392d" : kind === "Ambulance" ? "#f4f4f2" : "#f2c230";
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(sx, sy);
  ctx.rotate((heading * Math.PI) / 180);
  ctx.scale(k, k);

  const lift = Math.max(0.4, 0.8 / k);
  ctx.fillStyle = night ? "rgba(0,0,0,0.45)" : "rgba(20, 24, 30, 0.3)";
  roundRect(ctx, -w / 2 + lift * 0.5, -l / 2 + lift * 0.7, w, l, 0.5);
  ctx.fill();

  ctx.fillStyle = night ? dim(roof) : roof;
  ctx.strokeStyle = night ? "rgba(0,0,0,0.7)" : "rgba(60, 44, 12, 0.85)";
  ctx.lineWidth = Math.max(0.1, 1.1 / k);
  roundRect(ctx, -w / 2, -l / 2, w, l, 0.45);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = night ? "#1b222c" : "#2a313b";
  roundRect(ctx, -w / 2 + 0.2, -l / 2 + 0.25, w - 0.4, Math.min(1.1, l * 0.18), 0.25);
  ctx.fill();
  if (kind === "Follow-me car" || kind === "Airfield lighting van" || kind === "Airside vehicle") {
    const cell = w / 4;
    ctx.fillStyle = "#1f2329";
    for (let i = 0; i < 4; i++) ctx.fillRect(-w / 2 + i * cell, l / 2 - cell * (i % 2 ? 2 : 1), cell, cell);
  }
  if (kind === "Runway sweeper" && px > 9) {
    ctx.fillStyle = night ? "#7a7f86" : "#9aa0a7";
    ctx.beginPath();
    ctx.arc(-w * 0.35, -l / 2 - 0.4, 0.8, 0, Math.PI * 2);
    ctx.arc(w * 0.35, -l / 2 - 0.4, 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  const flash = (time + seed * 37) % 900 < 380;
  const beacon = fire || kind === "Ambulance" ? "rgba(255, 70, 60, 0.95)" : "rgba(255, 170, 40, 0.95)";
  if (flash) glow(ctx, 0, -l * 0.12, beacon, Math.max(1.6, (night ? 7 : 4.5) / k));
  ctx.restore();

  if (highlight) ring(ctx, sx, sy, px * 0.6 + 5, night);
  return { sx, sy, r: Math.max(11, px * 0.6), lx: sx, ly: sy + px * 0.5 + 12 };
}

export function drawStop(options: {
  ctx: CanvasRenderingContext2D;
  cam: Camera;
  width: number;
  height: number;
  x: number;
  y: number;
  night: boolean;
  highlight: boolean;
}): Mark | null {
  const { ctx, cam, width, height, x, y, night, highlight } = options;
  if (cam.mpp > 9) return null;
  const { sx, sy } = worldToScreen(cam, width, height, x, y);
  if (sx < -20 || sy < -20 || sx > width + 20 || sy > height + 20) return null;
  const r = cam.mpp < 2 ? 6.5 : 5;
  ctx.save();
  ctx.fillStyle = night ? "rgba(0,0,0,0.4)" : "rgba(20,24,30,0.22)";
  roundRect(ctx, sx - r + 1, sy - r + 1.5, r * 2, r * 2, r * 0.45);
  ctx.fill();
  ctx.fillStyle = night ? "#11847d" : "#0f8a83";
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.lineWidth = 1.3;
  roundRect(ctx, sx - r, sy - r, r * 2, r * 2, r * 0.45);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, sx - r * 0.5, sy - r * 0.55, r, r * 0.9, r * 0.2);
  ctx.fill();
  ctx.fillStyle = night ? "#11847d" : "#0f8a83";
  ctx.fillRect(sx - r * 0.38, sy - r * 0.42, r * 0.76, r * 0.34);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(sx - r * 0.42, sy + r * 0.36, r * 0.2, r * 0.22);
  ctx.fillRect(sx + r * 0.22, sy + r * 0.36, r * 0.2, r * 0.22);
  ctx.restore();
  if (highlight) ring(ctx, sx, sy, r + 5, night);
  return { sx, sy, r: Math.max(12, r + 4), lx: sx, ly: sy + r + 12 };
}

function ring(ctx: CanvasRenderingContext2D, sx: number, sy: number, r: number, night: boolean) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.strokeStyle = night ? "rgba(255, 214, 140, 0.95)" : "rgba(255, 250, 240, 0.95)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, r: number) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function dim(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return `rgb(${Math.round(r * 0.66)}, ${Math.round(g * 0.66)}, ${Math.round(b * 0.72)})`;
}
