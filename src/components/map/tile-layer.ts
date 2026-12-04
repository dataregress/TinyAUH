import type { Camera } from "@/lib/geo";
import { paintTile, prepare, type PaintParams, type Scenery } from "@/components/map/illustration";

const SIZE = 512;
const LEVELS = [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64];
const MAX_TILES = 110;
const BUDGET_MS = 9;

type Tile = { canvas: HTMLCanvasElement; used: number };

/**
 * Paints the illustrated field into cached 512px tiles so panning and
 * following an aircraft only blit images.
 */
export class TileLayer {
  private tiles = new Map<string, Tile>();
  private spare: HTMLCanvasElement[] = [];
  private paramsKey = "";

  setScenery(scenery: Scenery | null) {
    prepare(scenery);
    this.clear();
  }

  clear() {
    for (const tile of this.tiles.values()) this.spare.push(tile.canvas);
    this.tiles.clear();
  }

  /** Returns true when every visible tile was drawn at the wanted level. */
  draw(ctx: CanvasRenderingContext2D, cam: Camera, width: number, height: number, dpr: number, params: PaintParams) {
    const key = `${params.lighting}|${params.closedRef ?? ""}|${params.favored}`;
    if (key !== this.paramsKey) {
      this.paramsKey = key;
      this.clear();
    }
    const deviceMpp = cam.mpp / dpr;
    let level = LEVELS[0];
    for (const candidate of LEVELS) if (candidate <= deviceMpp * 1.25) level = candidate;

    const started = performance.now();
    const span = SIZE * level;
    const left = cam.cx - (width / 2) * cam.mpp;
    const right = cam.cx + (width / 2) * cam.mpp;
    const top = cam.cy + (height / 2) * cam.mpp;
    const bottom = cam.cy - (height / 2) * cam.mpp;
    const i0 = Math.floor(left / span);
    const i1 = Math.floor(right / span);
    const j0 = Math.floor(bottom / span);
    const j1 = Math.floor(top / span);

    const wanted: { i: number; j: number; d: number }[] = [];
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const cx = (i + 0.5) * span;
        const cy = (j + 0.5) * span;
        wanted.push({ i, j, d: Math.hypot(cx - cam.cx, cy - cam.cy) });
      }
    }
    wanted.sort((a, b) => a.d - b.d);

    let complete = true;
    const now = performance.now();
    for (const { i, j } of wanted) {
      let tile = this.tiles.get(`${level}|${i}|${j}`);
      if (!tile && performance.now() - started < BUDGET_MS) tile = this.render(level, i, j, params, now);
      if (tile) {
        tile.used = now;
        this.blit(ctx, cam, width, height, tile.canvas, i * span, (j + 1) * span, span, 0, 0, SIZE);
        continue;
      }
      complete = false;
      this.fallback(ctx, cam, width, height, level, i, j, params, now, started);
    }
    if (this.tiles.size > MAX_TILES) this.evict();
    return complete;
  }

  private fallback(
    ctx: CanvasRenderingContext2D,
    cam: Camera,
    width: number,
    height: number,
    level: number,
    i: number,
    j: number,
    params: PaintParams,
    now: number,
    started: number,
  ) {
    const span = SIZE * level;
    for (let up = 1; up <= 4; up++) {
      const coarse = level * 2 ** up;
      if (!LEVELS.includes(coarse)) break;
      const factor = 2 ** up;
      const pi = Math.floor(i / factor);
      const pj = Math.floor(j / factor);
      let parent = this.tiles.get(`${coarse}|${pi}|${pj}`);
      if (!parent && up >= 2 && performance.now() - started < BUDGET_MS * 2) parent = this.render(coarse, pi, pj, params, now);
      if (!parent) continue;
      parent.used = now;
      const sub = SIZE / factor;
      const sx = (i - pi * factor) * sub;
      const sy = (factor - 1 - (j - pj * factor)) * sub;
      this.blit(ctx, cam, width, height, parent.canvas, i * span, (j + 1) * span, span, sx, sy, sub);
      return;
    }
  }

  private render(level: number, i: number, j: number, params: PaintParams, now: number) {
    const canvas = this.spare.pop() ?? document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    const span = SIZE * level;
    paintTile(ctx, SIZE, i * span, (j + 1) * span, level, params);
    const tile = { canvas, used: now };
    this.tiles.set(`${level}|${i}|${j}`, tile);
    return tile;
  }

  private blit(
    ctx: CanvasRenderingContext2D,
    cam: Camera,
    width: number,
    height: number,
    image: HTMLCanvasElement,
    worldLeft: number,
    worldTop: number,
    span: number,
    sx: number,
    sy: number,
    sSize: number,
  ) {
    const x0 = Math.round((worldLeft - cam.cx) / cam.mpp + width / 2);
    const y0 = Math.round((cam.cy - worldTop) / cam.mpp + height / 2);
    const x1 = Math.round((worldLeft + span - cam.cx) / cam.mpp + width / 2);
    const y1 = Math.round((cam.cy - (worldTop - span)) / cam.mpp + height / 2);
    ctx.drawImage(image, sx, sy, sSize, sSize, x0, y0, x1 - x0, y1 - y0);
  }

  private evict() {
    const sorted = [...this.tiles.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [key, tile] of sorted.slice(0, this.tiles.size - MAX_TILES + 10)) {
      this.tiles.delete(key);
      if (this.spare.length < 8) this.spare.push(tile.canvas);
    }
  }
}
