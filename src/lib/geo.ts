import airport from "@/data/airport.json";

export type Pt = [number, number];

export const ARP = airport.arp;
export const M_LAT = airport.metersPerDegree.lat;
export const M_LON = airport.metersPerDegree.lon;

export type Camera = {
  cx: number;
  cy: number;
  mpp: number;
};

export function toMeters(lat: number, lon: number): Pt {
  return [(lon - ARP.lon) * M_LON, (lat - ARP.lat) * M_LAT];
}

export function worldToScreen(
  cam: Camera,
  width: number,
  height: number,
  x: number,
  y: number,
) {
  return {
    sx: (x - cam.cx) / cam.mpp + width / 2,
    sy: (cam.cy - y) / cam.mpp + height / 2,
  };
}

export function screenToWorld(
  cam: Camera,
  width: number,
  height: number,
  sx: number,
  sy: number,
): Pt {
  return [
    cam.cx + (sx - width / 2) * cam.mpp,
    cam.cy - (sy - height / 2) * cam.mpp,
  ];
}

export function zoomAt(
  cam: Camera,
  width: number,
  height: number,
  sx: number,
  sy: number,
  nextMpp: number,
) {
  const [wx, wy] = screenToWorld(cam, width, height, sx, sy);
  cam.mpp = Math.min(90, Math.max(0.65, nextMpp));
  cam.cx = wx - (sx - width / 2) * cam.mpp;
  cam.cy = wy + (sy - height / 2) * cam.mpp;
}

export function fitCamera(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  width: number,
  height: number,
  pad = 1.14,
): Camera {
  const worldW = Math.max(1, bounds.maxX - bounds.minX);
  const worldH = Math.max(1, bounds.maxY - bounds.minY);
  return {
    cx: (bounds.minX + bounds.maxX) / 2,
    cy: (bounds.minY + bounds.maxY) / 2,
    mpp: Math.max(worldW / Math.max(width, 1), worldH / Math.max(height, 1)) * pad,
  };
}

export function pointInRing(x: number, y: number, ring: Pt[]) {
  let inside = false;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    if (y1 > y !== y2 > y) {
      const xinter = ((x2 - x1) * (y - y1)) / (y2 - y1 || 1e-9) + x1;
      if (x < xinter) inside = !inside;
    }
  }
  return inside;
}

export function distanceToRing(x: number, y: number, ring: Pt[]) {
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[i + 1];
    const abx = bx - ax;
    const aby = by - ay;
    const ab2 = abx * abx + aby * aby;
    const t =
      ab2 === 0
        ? 0
        : Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / ab2));
    const dx = x - (ax + t * abx);
    const dy = y - (ay + t * aby);
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}

export function ringBounds(ring: Pt[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}

export function boundsVisible(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  cam: Camera,
  width: number,
  height: number,
  padPx = 40,
) {
  const [left, top] = screenToWorld(cam, width, height, -padPx, -padPx);
  const [right, bottom] = screenToWorld(
    cam,
    width,
    height,
    width + padPx,
    height + padPx,
  );
  const minX = Math.min(left, right);
  const maxX = Math.max(left, right);
  const minY = Math.min(top, bottom);
  const maxY = Math.max(top, bottom);
  return !(
    bounds.maxX < minX ||
    bounds.minX > maxX ||
    bounds.maxY < minY ||
    bounds.minY > maxY
  );
}

export function lerpAngle(a: number, b: number, t: number) {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

export function angleDiff(a: number, b: number) {
  return Math.abs(((((b - a) % 360) + 540) % 360) - 180);
}
