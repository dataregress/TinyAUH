import type { Camera } from "@/lib/geo";
import { ARP, M_LAT, M_LON, screenToWorld, toMeters, worldToScreen } from "@/lib/geo";

const URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile";
const MAX_ZOOM = 18;
const MIN_ZOOM = 11;
const EARTH = 156543.03392;

type Entry = { img: HTMLImageElement; ready: boolean; failed: boolean; used: number };

const cache = new Map<string, Entry>();
let listeners: (() => void)[] = [];

export function onTileLoad(listener: () => void) {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter((item) => item !== listener);
  };
}

function tile(z: number, x: number, y: number, now: number) {
  const key = `${z}/${y}/${x}`;
  let entry = cache.get(key);
  if (!entry) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    entry = { img, ready: false, failed: false, used: now };
    const current = entry;
    img.onload = () => {
      current.ready = true;
      for (const listener of listeners) listener();
    };
    img.onerror = () => {
      current.failed = true;
    };
    img.src = `${URL}/${key}`;
    cache.set(key, entry);
    if (cache.size > 900) prune();
  }
  entry.used = now;
  return entry;
}

function prune() {
  const sorted = [...cache.entries()].sort((a, b) => a[1].used - b[1].used);
  for (const [key] of sorted.slice(0, 300)) cache.delete(key);
}

function lonOf(x: number, z: number) {
  return (x / 2 ** z) * 360 - 180;
}

function latOf(y: number, z: number) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (Math.atan(Math.sinh(n)) * 180) / Math.PI;
}

function tileX(lon: number, z: number) {
  return ((lon + 180) / 360) * 2 ** z;
}

function tileY(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** z;
}

function worldToLatLon(x: number, y: number) {
  return { lat: ARP.lat + y / M_LAT, lon: ARP.lon + x / M_LON };
}

/** Paints satellite imagery under the camera. Returns false while tiles are still arriving. */
export function drawImagery(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  dpr: number,
) {
  const now = performance.now();
  const groundMpp = EARTH * Math.cos((ARP.lat * Math.PI) / 180);
  const wanted = Math.log2(groundMpp / (cam.mpp / dpr));
  const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.ceil(wanted - 0.35)));

  const [left, top] = screenToWorld(cam, width, height, 0, 0);
  const [right, bottom] = screenToWorld(cam, width, height, width, height);
  const nw = worldToLatLon(left, top);
  const se = worldToLatLon(right, bottom);
  const x0 = Math.floor(tileX(nw.lon, z));
  const x1 = Math.floor(tileX(se.lon, z));
  const y0 = Math.floor(tileY(nw.lat, z));
  const y1 = Math.floor(tileY(se.lat, z));
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 220) return true;

  let complete = true;
  ctx.imageSmoothingQuality = "high";
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const entry = tile(z, tx, ty, now);
      if (entry.ready) {
        paint(ctx, cam, width, height, entry.img, z, tx, ty, 0, 0, 256);
        continue;
      }
      complete = complete && entry.failed;
      for (let up = 1; up <= 5 && z - up >= MIN_ZOOM - 3; up++) {
        const pz = z - up;
        const px = tx >> up;
        const py = ty >> up;
        const parent = cache.get(`${pz}/${py}/${px}`);
        if (parent?.ready) {
          const size = 256 / 2 ** up;
          const sx = (tx - (px << up)) * size;
          const sy = (ty - (py << up)) * size;
          paint(ctx, cam, width, height, parent.img, z, tx, ty, sx, sy, size);
          parent.used = now;
          break;
        }
      }
    }
  }
  return complete;
}

function paint(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  img: HTMLImageElement,
  z: number,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  size: number,
) {
  const [ax, ay] = toMeters(latOf(ty, z), lonOf(tx, z));
  const [bx, by] = toMeters(latOf(ty + 1, z), lonOf(tx + 1, z));
  const a = worldToScreen(cam, width, height, ax, ay);
  const b = worldToScreen(cam, width, height, bx, by);
  const x = Math.floor(a.sx);
  const y = Math.floor(a.sy);
  ctx.drawImage(img, sx, sy, size, size, x, y, Math.ceil(b.sx) - x + 0.5, Math.ceil(b.sy) - y + 0.5);
}

/** Warm the low zooms so the first frame is never bare sand. */
export function preloadImagery() {
  const now = performance.now();
  for (const z of [12, 13, 14]) {
    const nw = worldToLatLon(-9000, 9000);
    const se = worldToLatLon(9000, -9000);
    for (let ty = Math.floor(tileY(nw.lat, z)); ty <= Math.floor(tileY(se.lat, z)); ty++) {
      for (let tx = Math.floor(tileX(nw.lon, z)); tx <= Math.floor(tileX(se.lon, z)); tx++) {
        tile(z, tx, ty, now);
      }
    }
  }
}
