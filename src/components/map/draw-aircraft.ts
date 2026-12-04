import { isQuad, isTurboprop, planePixels } from "@/lib/aircraft";
import type { LiveAircraft } from "@/lib/aircraft";
import { liveryFor } from "@/lib/airlines";
import type { Camera } from "@/lib/geo";
import { worldToScreen } from "@/lib/geo";

export type Pose = { x: number; y: number; heading: number };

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
}) {
  const { ctx, plane, pose, cam, width, height, selected, hovered, night, time } = options;
  const { sx, sy } = worldToScreen(cam, width, height, pose.x, pose.y);
  if (sx < -80 || sy < -80 || sx > width + 80 || sy > height + 80) return null;

  const livery = liveryFor(plane.callsign);
  const span = planePixels(plane.spanM, cam.mpp);
  const high = !plane.onGround && (plane.altitudeFt ?? 0) > 18_000;
  const rad = ((plane.headingKnown ? pose.heading : plane.heading) * Math.PI) / 180;
  const shadow = night ? "rgba(0,0,0,0.55)" : "rgba(70, 46, 22, 0.28)";

  ctx.save();
  ctx.globalAlpha = high ? 0.72 : plane.seenPosSec != null && plane.seenPosSec > 25 ? 0.55 : 1;
  ctx.translate(sx, sy);
  ctx.rotate(-rad);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const lift = Math.max(2.5, span * 0.06);
  ctx.save();
  ctx.translate(lift * c + lift * s, -lift * s + lift * c);
  ctx.fillStyle = shadow;
  tracePlane(ctx, span, isTurboprop(plane.typeCode));
  ctx.fill();
  ctx.restore();

  tracePlane(ctx, span, isTurboprop(plane.typeCode));
  ctx.fillStyle = livery.fuselage;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = livery.tail;
  ctx.fillRect(-span, span * 0.22, span * 2, span);
  ctx.restore();

  drawEngines(ctx, span, isQuad(plane.typeCode), isTurboprop(plane.typeCode));
  ctx.fillStyle = night ? "#d7e4ef" : "#243044";
  ctx.beginPath();
  ctx.ellipse(0, -span * 0.34, span * 0.035, span * 0.055, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (selected || hovered || plane.emergency) {
    ctx.beginPath();
    ctx.arc(sx, sy, span * 0.72 + 5, 0, Math.PI * 2);
    ctx.strokeStyle = plane.emergency
      ? `rgba(196, 48, 40, ${0.55 + 0.35 * Math.sin(time / 180)})`
      : selected
        ? "#8a5a28"
        : "rgba(70, 50, 30, 0.45)";
    ctx.lineWidth = selected || plane.emergency ? 2 : 1;
    ctx.stroke();
  }

  return {
    sx,
    sy,
    span,
    label: labelText(plane),
    lx: sx - Math.sin(rad) * (span * 0.72 + 10),
    ly: sy + Math.cos(rad) * (span * 0.72 + 10),
  };
}

export function drawLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  font: string,
  night: boolean,
) {
  ctx.font = `600 12px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 4;
  ctx.strokeStyle = night ? "rgba(16, 13, 10, 0.88)" : "rgba(246, 241, 232, 0.92)";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = night ? "#f3eadc" : "#241c14";
  ctx.fillText(text, x, y);
  return ctx.measureText(text).width + 10;
}

export function drawPrediction(
  ctx: CanvasRenderingContext2D,
  plane: LiveAircraft,
  pose: Pose,
  cam: Camera,
  width: number,
  height: number,
  night: boolean,
) {
  if (plane.gsKt < 4) return;
  const seconds = plane.onGround ? 18 : 22;
  const meters = Math.min(plane.onGround ? 220 : 2800, plane.gsKt * 0.514444 * seconds);
  if (meters < 30) return;
  const h = (pose.heading * Math.PI) / 180;
  const steps = plane.onGround ? 5 : 7;
  ctx.fillStyle = night ? "rgba(224, 181, 106, 0.8)" : "rgba(90, 64, 36, 0.55)";
  for (let i = 1; i <= steps; i++) {
    const d = (meters * i) / steps;
    const { sx, sy } = worldToScreen(
      cam,
      width,
      height,
      pose.x + Math.sin(h) * d,
      pose.y + Math.cos(h) * d,
    );
    ctx.beginPath();
    ctx.arc(sx, sy, plane.onGround ? 1.6 : 2.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

function labelText(plane: LiveAircraft) {
  const callsign = plane.callsign.trim();
  if (callsign) return callsign;
  return plane.registration || plane.typeCode || "Aircraft";
}

function tracePlane(ctx: CanvasRenderingContext2D, span: number, turboprop: boolean) {
  const s = span / 2;
  const yScale = turboprop ? 0.86 : 1.02;
  ctx.beginPath();
  const p = (x: number, y: number) => [x * s, y * s * yScale] as const;
  const move = (x: number, y: number) => {
    const [px, py] = p(x, y);
    ctx.moveTo(px, py);
  };
  const line = (x: number, y: number) => {
    const [px, py] = p(x, y);
    ctx.lineTo(px, py);
  };
  const curve = (cx: number, cy: number, x: number, y: number) => {
    const [cpx, cpy] = p(cx, cy);
    const [px, py] = p(x, y);
    ctx.quadraticCurveTo(cpx, cpy, px, py);
  };
  move(0, -1);
  curve(0.1, -0.72, 0.07, -0.2);
  line(1, 0.16);
  line(0.9, 0.36);
  line(0.08, 0.1);
  line(0.055, 0.52);
  line(0.34, 0.74);
  line(0.28, 0.92);
  line(0.04, 0.7);
  line(0, 1);
  line(-0.04, 0.7);
  line(-0.28, 0.92);
  line(-0.34, 0.74);
  line(-0.055, 0.52);
  line(-0.08, 0.1);
  line(-0.9, 0.36);
  line(-1, 0.16);
  line(-0.07, -0.2);
  curve(-0.1, -0.72, 0, -1);
  ctx.closePath();
}

function drawEngines(
  ctx: CanvasRenderingContext2D,
  span: number,
  quad: boolean,
  turboprop: boolean,
) {
  const spots = quad ? [0.28, 0.52] : [0.38];
  ctx.fillStyle = turboprop ? "#4d463c" : "#2c2a28";
  for (const side of [-1, 1]) {
    for (const spot of spots) {
      ctx.beginPath();
      if (turboprop) {
        ctx.ellipse(side * span * spot * 0.5, span * 0.02, span * 0.07, span * 0.012, 0.4 * side, 0, Math.PI * 2);
      } else {
        ctx.ellipse(side * span * spot * 0.5, span * 0.06, span * 0.03, span * 0.055, 0, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }
}
