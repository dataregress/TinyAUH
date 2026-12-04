import type { Camera } from "@/lib/geo";

/** Steepest tilt the plane is sized for, in degrees from straight down. */
export const MAX_TILT = 42;

/**
 * The ground is drawn flat onto a "plane" canvas, which CSS tilts back with
 * `perspective(persp) rotateX(tilt)` about the viewport centre. `ox, oy` is
 * the viewport centre in plane pixels.
 */
export type View = {
  w: number;
  h: number;
  pw: number;
  ph: number;
  ox: number;
  oy: number;
  persp: number;
  tilt: number;
};

function reach(w: number, h: number, persp: number, deg: number) {
  const t = (deg * Math.PI) / 180;
  const sin = Math.sin(t);
  const cos = Math.cos(t);
  const top = ((h / 2) * persp) / (persp * cos - (h / 2) * sin);
  const bottom = ((h / 2) * persp) / (persp * cos + (h / 2) * sin);
  const farScale = persp / (persp + top * sin);
  return { top, bottom, half: w / 2 / farScale };
}

/** Plane geometry big enough to cover the viewport at `sizedFor` degrees, shown at `tilt`. */
export function makeView(w: number, h: number, sizedFor: number, tilt: number): View {
  const persp = Math.max(h, w * 0.75) * 1.2;
  if (sizedFor <= 0.01) return { w, h, pw: w, ph: h, ox: w / 2, oy: h / 2, persp, tilt: 0 };
  const r = reach(w, h, persp, sizedFor);
  const pad = 24;
  const half = Math.ceil(r.half + pad);
  const top = Math.ceil(r.top + pad);
  const bottom = Math.ceil(Math.max(r.bottom, h / 2) + pad);
  return { w, h, pw: half * 2, ph: top + bottom, ox: half, oy: top, persp, tilt };
}

export function viewKey(view: View) {
  return `${view.pw}x${view.ph}`;
}

export function planeTransform(view: View) {
  if (view.tilt <= 0.01) return "none";
  return `perspective(${view.persp}px) rotateX(${view.tilt}deg)`;
}

/** Camera for drawing onto the plane: the user's camera centre lands on the viewport centre. */
export function planeCam(cam: Camera, view: View): Camera {
  return {
    cx: cam.cx + (view.pw / 2 - view.ox) * cam.mpp,
    cy: cam.cy - (view.ph / 2 - view.oy) * cam.mpp,
    mpp: cam.mpp,
  };
}

export function toViewport(view: View, px: number, py: number): [number, number] {
  const u = px - view.ox;
  const v = py - view.oy;
  if (view.tilt <= 0.01) return [view.w / 2 + u, view.h / 2 + v];
  const t = (view.tilt * Math.PI) / 180;
  const s = view.persp / (view.persp - v * Math.sin(t));
  return [view.w / 2 + u * s, view.h / 2 + v * Math.cos(t) * s];
}

export function toPlane(view: View, x: number, y: number): [number, number] {
  const X = x - view.w / 2;
  const Y = y - view.h / 2;
  if (view.tilt <= 0.01) return [view.ox + X, view.oy + Y];
  const t = (view.tilt * Math.PI) / 180;
  const sin = Math.sin(t);
  const cos = Math.cos(t);
  const v = (Y * view.persp) / (view.persp * cos + Y * sin);
  const s = view.persp / (view.persp - v * sin);
  return [view.ox + X / s, view.oy + v];
}

export function viewportToWorld(cam: Camera, view: View, x: number, y: number): [number, number] {
  const [px, py] = toPlane(view, x, y);
  const pc = planeCam(cam, view);
  return [pc.cx + (px - view.pw / 2) * cam.mpp, pc.cy - (py - view.ph / 2) * cam.mpp];
}

export function worldToViewport(cam: Camera, view: View, wx: number, wy: number): [number, number] {
  const pc = planeCam(cam, view);
  return toViewport(view, (wx - pc.cx) / cam.mpp + view.pw / 2, (pc.cy - wy) / cam.mpp + view.ph / 2);
}

/** Zooms while keeping the ground under viewport point `x, y` in place. */
export function zoomAtViewport(cam: Camera, view: View, x: number, y: number, nextMpp: number) {
  const [wx, wy] = viewportToWorld(cam, view, x, y);
  cam.mpp = Math.min(90, Math.max(0.65, nextMpp));
  const [ax, ay] = viewportToWorld(cam, view, x, y);
  cam.cx += wx - ax;
  cam.cy += wy - ay;
}
