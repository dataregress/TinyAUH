import airport from "@/data/airport.json";
import type { Camera } from "@/lib/geo";
import { worldToScreen } from "@/lib/geo";
import type { Lighting } from "@/lib/lighting";

/** Place names, drawn at screen resolution over the illustrated tiles. */
export function drawLabels(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
  lighting: Lighting,
  font: string,
) {
  const night = lighting === "night";
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const label of airport.labels) {
    if (cam.mpp > label.maxMpp) continue;
    const { sx, sy } = worldToScreen(cam, width, height, label.x, label.y);
    if (sx < -100 || sy < -40 || sx > width + 100 || sy > height + 40) continue;
    const main = label.text === "Terminal A";
    ctx.font = `${main ? 650 : 600} ${main ? 15 : 11}px ${font}`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = night ? "rgba(14, 14, 20, 0.85)" : "rgba(250, 244, 232, 0.92)";
    ctx.strokeText(label.text, sx, sy);
    ctx.fillStyle = night ? "#f3eadc" : "#2a2118";
    ctx.fillText(label.text, sx, sy);
    if ("note" in label && label.note && cam.mpp < 6) {
      ctx.font = `500 9px ${font}`;
      ctx.strokeText(label.note, sx, sy + 12);
      ctx.fillStyle = night ? "#e0b48a" : "#8a5a3a";
      ctx.fillText(label.note, sx, sy + 12);
    }
  }
  ctx.restore();
}
