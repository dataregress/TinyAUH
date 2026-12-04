import airport from "@/data/airport.json";
import type { Lighting } from "@/lib/lighting";

/** Place names, drawn upright on the flat overlay at their projected spot. */
export function drawLabels(
  ctx: CanvasRenderingContext2D,
  mpp: number,
  width: number,
  height: number,
  project: (x: number, y: number) => [number, number],
  lighting: Lighting,
  font: string,
) {
  const night = lighting === "night";
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const label of airport.labels) {
    if (mpp > label.maxMpp) continue;
    const [sx, sy] = project(label.x, label.y);
    if (sx < -100 || sy < -40 || sx > width + 100 || sy > height + 40) continue;
    const main = label.text === "Terminal A";
    ctx.font = `${main ? 650 : 600} ${main ? 15 : 11}px ${font}`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = night ? "rgba(14, 16, 22, 0.85)" : "rgba(255, 255, 255, 0.92)";
    ctx.strokeText(label.text, sx, sy);
    ctx.fillStyle = night ? "#eceef2" : "#1f242b";
    ctx.fillText(label.text, sx, sy);
    if ("note" in label && label.note && mpp < 6) {
      ctx.font = `500 9px ${font}`;
      ctx.strokeText(label.note, sx, sy + 12);
      ctx.fillStyle = night ? "#c5ccd6" : "#56606c";
      ctx.fillText(label.note, sx, sy + 12);
    }
  }
  ctx.restore();
}
