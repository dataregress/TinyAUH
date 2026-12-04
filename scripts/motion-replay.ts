import type { LiveAircraft } from "@/lib/aircraft";
import { advance, ingest, type Track } from "@/lib/motion";

type Payload = { aircraft: LiveAircraft[]; serverNow: number };

const base = process.argv[2] ?? "http://127.0.0.1:4317";
const seconds = Number(process.argv[3] ?? 40);

async function main() {
  const frames: { at: number; payload: Payload }[] = [];
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const started = Date.now();
    const payload = (await fetch(`${base}/api/traffic`).then((r) => r.json())) as Payload;
    frames.push({ at: Date.now(), payload });
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, 2000 - (Date.now() - started))));
  }

  const tracks = new Map<string, Track>();
  const stats = new Map<string, { maxStep: number; maxSpeed: number; frames: number; ground: boolean; label: string }>();
  let index = 0;
  let prev = new Map<string, { x: number; y: number }>();
  for (let t = frames[0].at; t < frames.at(-1)!.at + 3000; t += 1000 / 60) {
    while (index < frames.length && frames[index].at <= t) {
      const skew = frames[index].at - frames[index].payload.serverNow;
      ingest(tracks, frames[index].payload.aircraft, skew, frames[index].at);
      index++;
    }
    const next = new Map<string, { x: number; y: number }>();
    for (const [hex, track] of tracks) {
      const pose = advance(track, t);
      if (!pose) continue;
      next.set(hex, pose);
      const last = prev.get(hex);
      if (!last) continue;
      const step = Math.hypot(pose.x - last.x, pose.y - last.y);
      const entry = stats.get(hex) ?? {
        maxStep: 0,
        maxSpeed: 0,
        frames: 0,
        ground: track.plane.onGround,
        label: `${track.plane.callsign || track.plane.registration} ${track.plane.onGround ? "ground" : "air"}`,
      };
      if (process.env.TRACE && track.plane.onGround && step > 0.6) {
        console.log(
          `${track.plane.callsign} t=${((t - frames[0].at) / 1000).toFixed(2)} step=${step.toFixed(2)} lead=${track.lead.toFixed(1)} off=${Math.hypot(track.offset.x, track.offset.y).toFixed(1)} samples=${track.samples.length} rev=${track.reversing} gs=${track.plane.gsKt}`,
        );
      }
      entry.maxStep = Math.max(entry.maxStep, step);
      entry.maxSpeed = Math.max(entry.maxSpeed, track.plane.gsKt * 0.514444);
      entry.frames++;
      stats.set(hex, entry);
    }
    prev = next;
  }
  console.log(`payloads ${frames.length}`);
  for (const entry of [...stats.values()].sort((a, b) => Number(b.ground) - Number(a.ground))) {
    const expected = entry.maxSpeed / 60;
    console.log(
      `${entry.label.padEnd(22)} max step ${entry.maxStep.toFixed(2)} m/frame, speed-implied ${expected.toFixed(2)} m/frame, ratio ${(entry.maxStep / Math.max(expected, 0.05)).toFixed(2)}`,
    );
  }
}

void main();
