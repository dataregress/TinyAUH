import type { Camera } from "@/lib/geo";
import { worldToScreen } from "@/lib/geo";
import type { Lighting } from "@/lib/lighting";

const SIZE = 512;
const SPAN_M = 40_000;
const CENTER = { x: -150, y: 1050 };
const AXIS_DEG = 128;
const SEMI_ALONG = 4700;
const SEMI_ACROSS = 3500;

const TONES: Record<Lighting, { light: number[]; dark: number[]; max: number }> = {
  day: { light: [250, 251, 252], dark: [204, 208, 213], max: 0.96 },
  dusk: { light: [246, 214, 190], dark: [150, 120, 130], max: 0.95 },
  night: { light: [66, 70, 84], dark: [30, 32, 40], max: 0.94 },
};

const built = new Map<Lighting, HTMLCanvasElement>();

function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function noise(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number) {
  let total = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 5; i++) {
    total += noise(x * freq, y * freq) * amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return total;
}

function build(lighting: Lighting) {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const image = ctx.createImageData(SIZE, SIZE);
  const tone = TONES[lighting];
  const rad = (AXIS_DEG * Math.PI) / 180;
  const ux = Math.sin(rad);
  const uy = Math.cos(rad);
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      const wx = CENTER.x + (px / SIZE - 0.5) * SPAN_M;
      const wy = CENTER.y - (py / SIZE - 0.5) * SPAN_M;
      const dx = wx - CENTER.x;
      const dy = wy - CENTER.y;
      const along = (dx * ux + dy * uy) / SEMI_ALONG;
      const across = (dx * uy - dy * ux) / SEMI_ACROSS;
      const d = Math.hypot(along, across);
      const n = fbm(px / 38, py / 38);
      const edge = d + (n - 0.5) * 0.55;
      const t = Math.max(0, Math.min(1, (edge - 0.88) / 0.32));
      const cover = t * t * (3 - 2 * t);
      const puff = fbm(px / 22 + 40, py / 22 - 13);
      const shade = Math.max(0, Math.min(1, puff * 1.4 - 0.15));
      const i = (py * SIZE + px) * 4;
      image.data[i] = tone.dark[0] + (tone.light[0] - tone.dark[0]) * shade;
      image.data[i + 1] = tone.dark[1] + (tone.light[1] - tone.dark[1]) * shade;
      image.data[i + 2] = tone.dark[2] + (tone.light[2] - tone.dark[2]) * shade;
      image.data[i + 3] = 255 * cover * tone.max;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** The airport sits in a hole in the clouds, like a model on a table. */
export function drawClouds(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  lighting: Lighting,
) {
  let texture = built.get(lighting);
  if (!texture) {
    texture = build(lighting);
    built.set(lighting, texture);
  }
  const a = worldToScreen(cam, width, height, CENTER.x - SPAN_M / 2, CENTER.y + SPAN_M / 2);
  const size = SPAN_M / cam.mpp;
  ctx.save();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(texture, a.sx, a.sy, size, size);
  const tone = TONES[lighting];
  const [r, g, b] = tone.dark.map((value, index) => Math.round(value + (tone.light[index] - value) * 0.5));
  ctx.fillStyle = `rgba(${r},${g},${b},${tone.max})`;
  if (a.sx > 0) ctx.fillRect(0, 0, a.sx, height);
  if (a.sx + size < width) ctx.fillRect(a.sx + size, 0, width - a.sx - size, height);
  if (a.sy > 0) ctx.fillRect(0, 0, width, a.sy);
  if (a.sy + size < height) ctx.fillRect(0, a.sy + size, width, height - a.sy - size);
  ctx.restore();
}
