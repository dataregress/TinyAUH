import { isQuad, isTurboprop, planePixels } from "@/lib/aircraft";
import type { LiveAircraft } from "@/lib/aircraft";
import { liveryFor } from "@/lib/airlines";
import type { Camera } from "@/lib/geo";
import { worldToScreen } from "@/lib/geo";
import type { Pose } from "@/lib/motion";

export type Tag = { kind: "arr" | "dep"; code: string | null; flight: string };

type Shape = {
  length: number;
  span: number;
  body: number;
  sweep: number;
  rootChord: number;
  wingAt: number;
  engines: number[];
  prop: boolean;
  tailSpan: number;
};

const SHAPES = new Map<string, Shape>();

function shapeFor(plane: LiveAircraft): Shape {
  const key = `${plane.typeCode}|${plane.spanM}`;
  const hit = SHAPES.get(key);
  if (hit) return hit;
  const span = plane.spanM;
  const prop = isTurboprop(plane.typeCode);
  const quad = isQuad(plane.typeCode);
  const stretch = /^(A21|A346|B753|B39|B78X|B773|B77W|A35K)/.test(plane.typeCode) ? 1.2 : /^A38/.test(plane.typeCode) ? 0.92 : 1.05;
  const length = span * stretch;
  const body = span < 20 ? 1.6 : span < 30 ? 2.8 : span < 40 ? 3.95 : span < 55 ? 5 : span < 72 ? 6.1 : 7.1;
  const shape: Shape = {
    length,
    span,
    body,
    sweep: prop ? 0.03 : span < 20 ? 0.08 : 0.55,
    rootChord: prop ? length * 0.09 : length * 0.2,
    wingAt: prop ? -length * 0.08 : -length * 0.02,
    engines: prop ? [0.3] : quad ? [0.36, 0.64] : [0.32],
    prop,
    tailSpan: span * (prop ? 0.3 : 0.34),
  };
  SHAPES.set(key, shape);
  return shape;
}

export function drawAircraft(options: {
  ctx: CanvasRenderingContext2D;
  plane: LiveAircraft;
  pose: Pose;
  cam: Camera;
  width: number;
  height: number;
  selected: boolean;
  hovered: boolean;
  night: boolean;
  time: number;
  fade: number;
}) {
  const { ctx, plane, pose, cam, width, height, selected, hovered, night, time, fade } = options;
  const { sx, sy } = worldToScreen(cam, width, height, pose.x, pose.y);
  const shape = shapeFor(plane);
  const px = planePixels(shape.span, cam.mpp);
  if (sx < -px - 60 || sy < -px - 60 || sx > width + px + 60 || sy > height + px + 60) return null;

  const k = px / shape.span;
  const rad = (pose.heading * Math.PI) / 180;
  const alt = pose.alt;
  const livery = liveryFor(plane.callsign);

  ctx.save();
  ctx.globalAlpha = fade;

  const lift = alt <= 0 ? 0.12 * px : Math.min(46, 0.14 * px + alt / 260);
  const shadowAlpha = alt <= 0 ? (night ? 0.5 : 0.32) : Math.max(0.06, (night ? 0.32 : 0.24) - alt / 30_000);
  ctx.save();
  ctx.translate(sx + lift * 0.55, sy + lift * 0.8);
  ctx.rotate(rad);
  ctx.scale(k, k);
  ctx.fillStyle = `rgba(20, 14, 8, ${shadowAlpha})`;
  silhouette(ctx, shape);
  ctx.restore();

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rad);
  ctx.scale(k, k);
  paintAirframe(ctx, shape, livery, night, px, time, plane, pose);
  ctx.restore();

  if (selected || hovered || plane.emergency) {
    const ring = px * 0.62 + 6;
    ctx.beginPath();
    ctx.arc(sx, sy, ring, 0, Math.PI * 2);
    ctx.strokeStyle = plane.emergency
      ? `rgba(226, 58, 48, ${0.6 + 0.35 * Math.sin(time / 180)})`
      : selected
        ? night
          ? "rgba(255, 214, 140, 0.95)"
          : "rgba(255, 250, 240, 0.95)"
        : "rgba(255, 250, 240, 0.6)";
    ctx.lineWidth = selected || plane.emergency ? 2.2 : 1.2;
    ctx.stroke();
  }
  ctx.restore();

  return {
    sx,
    sy,
    span: px,
    lx: sx,
    ly: sy + px * 0.55 + 14,
  };
}

function silhouette(ctx: CanvasRenderingContext2D, s: Shape) {
  ctx.beginPath();
  wingPath(ctx, s, s.span / 2, s.rootChord, s.wingAt, s.sweep);
  wingPath(ctx, s, s.tailSpan / 2, s.rootChord * 0.42, s.length * 0.4, s.sweep * 1.1);
  bodyPath(ctx, s);
  ctx.fill();
}

function wingPath(ctx: CanvasRenderingContext2D, s: Shape, semi: number, chord: number, at: number, sweep: number) {
  const tip = chord * 0.28;
  const back = semi * sweep;
  const half = s.body * 0.4;
  ctx.moveTo(-half, at);
  ctx.lineTo(-semi, at + back);
  ctx.lineTo(-semi, at + back + tip);
  ctx.lineTo(-half, at + chord);
  ctx.lineTo(half, at + chord);
  ctx.lineTo(semi, at + back + tip);
  ctx.lineTo(semi, at + back);
  ctx.lineTo(half, at);
  ctx.closePath();
}

function bodyPath(ctx: CanvasRenderingContext2D, s: Shape) {
  const w = s.body / 2;
  const nose = -s.length / 2;
  const tail = s.length / 2;
  ctx.moveTo(0, nose);
  ctx.bezierCurveTo(w * 0.9, nose, w, nose + s.body * 0.9, w, nose + s.body * 1.6);
  ctx.lineTo(w, tail - s.length * 0.2);
  ctx.quadraticCurveTo(w * 0.7, tail - s.length * 0.04, w * 0.18, tail);
  ctx.lineTo(-w * 0.18, tail);
  ctx.quadraticCurveTo(-w * 0.7, tail - s.length * 0.04, -w, tail - s.length * 0.2);
  ctx.lineTo(-w, nose + s.body * 1.6);
  ctx.bezierCurveTo(-w, nose + s.body * 0.9, -w * 0.9, nose, 0, nose);
  ctx.closePath();
}

function paintAirframe(
  ctx: CanvasRenderingContext2D,
  s: Shape,
  livery: { fuselage: string; tail: string },
  night: boolean,
  px: number,
  time: number,
  plane: LiveAircraft,
  pose: Pose,
) {
  const semi = s.span / 2;
  const wingTone = night ? "#8f949c" : "#d9dce1";
  const wingEdge = night ? "#5d6168" : "#a9adb4";

  ctx.fillStyle = wingTone;
  ctx.strokeStyle = wingEdge;
  ctx.lineWidth = Math.max(0.12, s.span / px) * 0.9;
  ctx.beginPath();
  wingPath(ctx, s, semi, s.rootChord, s.wingAt, s.sweep);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  wingPath(ctx, s, s.tailSpan / 2, s.rootChord * 0.42, s.length * 0.4, s.sweep * 1.1);
  ctx.fill();
  ctx.stroke();

  for (const at of s.engines) {
    for (const side of [-1, 1]) {
      const ex = side * semi * at;
      const ey = s.wingAt + semi * at * s.sweep;
      if (s.prop) {
        ctx.fillStyle = night ? "#4a4d52" : "#6b6f75";
        roundRect(ctx, ex - s.body * 0.22, ey - s.length * 0.07, s.body * 0.44, s.length * 0.16, s.body * 0.2);
        ctx.fill();
        if (px > 14) {
          ctx.fillStyle = night ? "rgba(200,200,210,0.18)" : "rgba(40,40,46,0.22)";
          ctx.beginPath();
          ctx.ellipse(ex, ey - s.length * 0.075, s.span * 0.075, s.span * 0.012 + s.body * 0.05, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const len = s.length * 0.12;
        const dia = Math.max(1.4, s.body * 0.55);
        ctx.fillStyle = night ? "#5c6068" : "#b9bdc4";
        roundRect(ctx, ex - dia / 2, ey - len * 0.85, dia, len, dia * 0.45);
        ctx.fill();
        ctx.fillStyle = night ? "#22252a" : "#3b3e44";
        ctx.fillRect(ex - dia * 0.36, ey - len * 0.85, dia * 0.72, len * 0.12);
      }
    }
  }

  const w = s.body / 2;
  const body = ctx.createLinearGradient(-w, 0, w, 0);
  const base = night ? dim(livery.fuselage) : livery.fuselage;
  body.addColorStop(0, shade(base, -0.18));
  body.addColorStop(0.45, shade(base, 0.12));
  body.addColorStop(1, shade(base, -0.22));
  ctx.fillStyle = body;
  ctx.beginPath();
  bodyPath(ctx, s);
  ctx.fill();
  ctx.strokeStyle = night ? "rgba(0,0,0,0.5)" : "rgba(60, 64, 72, 0.45)";
  ctx.lineWidth = Math.max(0.1, s.span / px) * 0.8;
  ctx.stroke();

  ctx.fillStyle = night ? dim(livery.tail) : livery.tail;
  ctx.beginPath();
  const finRoot = s.length * 0.3;
  ctx.moveTo(-w * 0.32, finRoot);
  ctx.lineTo(w * 0.32, finRoot);
  ctx.lineTo(w * 0.22, s.length / 2 + s.length * 0.015);
  ctx.lineTo(-w * 0.22, s.length / 2 + s.length * 0.015);
  ctx.closePath();
  ctx.fill();

  if (px > 22) {
    ctx.fillStyle = night ? "#1a2230" : "#253041";
    ctx.beginPath();
    const ny = -s.length / 2 + s.body * 0.75;
    ctx.ellipse(0, ny, w * 0.72, s.body * 0.22, 0, Math.PI, 0);
    ctx.fill();
  }

  const lights = night || pose.alt > 0 || pose.speed > 1.5;
  if (!lights || px < 7) return;
  const glow = (x: number, y: number, color: string, r: number) => {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
  };
  const unit = s.span / px;
  const tipY = s.wingAt + semi * s.sweep + s.rootChord * 0.1;
  if (night) {
    glow(-semi, tipY, "rgba(255,60,50,0.95)", unit * 5);
    glow(semi, tipY, "rgba(60,255,120,0.95)", unit * 5);
  }
  const strobe = (time + hashOf(plane.hex)) % 1300 < 70;
  if (strobe && (pose.alt > 0 || pose.speed > 15)) {
    glow(-semi, tipY, "rgba(255,255,255,1)", unit * 8);
    glow(semi, tipY, "rgba(255,255,255,1)", unit * 8);
  }
  if ((time + hashOf(plane.hex) * 3) % 1000 < 120) glow(0, 0, "rgba(255,70,50,0.9)", unit * (night ? 6 : 3.5));
  if (night && (pose.alt < 3000 || pose.speed > 2)) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const reach = pose.alt > 0 ? s.length * 1.4 : s.length * 0.9;
    const g = ctx.createLinearGradient(0, -s.length / 2, 0, -s.length / 2 - reach);
    g.addColorStop(0, "rgba(255, 244, 214, 0.42)");
    g.addColorStop(1, "rgba(255, 244, 214, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-w * 0.6, -s.length / 2);
    ctx.lineTo(w * 0.6, -s.length / 2);
    ctx.lineTo(reach * 0.32, -s.length / 2 - reach);
    ctx.lineTo(-reach * 0.32, -s.length / 2 - reach);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

export function drawTag(
  ctx: CanvasRenderingContext2D,
  options: { title: string; tag: Tag | null; x: number; y: number; font: string; night: boolean; strong: boolean },
) {
  const { title, tag, x, y, font, night, strong } = options;
  ctx.save();
  ctx.font = `650 11.5px ${font}`;
  const titleW = ctx.measureText(title).width;
  const sub = tag ? `${tag.kind === "arr" ? "from" : "to"} ${tag.code ?? "?"}` : "";
  ctx.font = `600 10px ${font}`;
  const subW = sub ? ctx.measureText(sub).width + 18 : 0;
  const w = titleW + subW + 14;
  const h = 19;
  const left = x - w / 2;
  const top = y - h / 2;
  ctx.fillStyle = night ? "rgba(18, 20, 26, 0.82)" : "rgba(252, 249, 243, 0.9)";
  ctx.shadowColor = "rgba(0,0,0,0.25)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 1;
  roundRect(ctx, left, top, w, h, h / 2);
  ctx.fill();
  ctx.shadowColor = "transparent";
  if (strong) {
    ctx.strokeStyle = night ? "rgba(255, 214, 140, 0.9)" : "rgba(40, 30, 20, 0.6)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `650 11.5px ${font}`;
  ctx.fillStyle = night ? "#f6efe2" : "#1f1912";
  ctx.fillText(title, left + 7, y + 0.5);
  if (tag && sub) {
    const color = tag.kind === "arr" ? (night ? "#6fd3c4" : "#0f7d6e") : night ? "#f4b968" : "#b4600f";
    const cx = left + 7 + titleW + 9;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (tag.kind === "arr") {
      ctx.moveTo(cx - 3.5, y - 2);
      ctx.lineTo(cx + 3.5, y - 2);
      ctx.lineTo(cx, y + 3);
    } else {
      ctx.moveTo(cx - 3.5, y + 2);
      ctx.lineTo(cx + 3.5, y + 2);
      ctx.lineTo(cx, y - 3);
    }
    ctx.closePath();
    ctx.fill();
    ctx.font = `600 10px ${font}`;
    ctx.fillText(sub, cx + 6, y + 0.5);
  }
  ctx.restore();
  return { w, h };
}

export function drawPath(
  ctx: CanvasRenderingContext2D,
  points: [number, number][],
  cam: Camera,
  width: number,
  height: number,
  color: string,
  dotted: boolean,
) {
  if (points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = dotted ? 2 : 1.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (dotted) ctx.setLineDash([1, 6]);
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    const { sx, sy } = worldToScreen(cam, width, height, x, y);
    if (index === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  ctx.stroke();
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

function hashOf(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 997;
  return h;
}

function parse(hex: string) {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shade(hex: string, amount: number) {
  if (!hex.startsWith("#")) return hex;
  const [r, g, b] = parse(hex);
  const f = (c: number) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount));
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}

function dim(hex: string) {
  if (!hex.startsWith("#")) return hex;
  const [r, g, b] = parse(hex);
  const rgb = [r * 0.62, g * 0.64, b * 0.72].map((c) => Math.round(c).toString(16).padStart(2, "0"));
  return `#${rgb.join("")}`;
}
