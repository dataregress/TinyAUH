import type { LiveAircraft } from "@/lib/aircraft";
import { liveryFor } from "@/lib/airlines";

export type Spotted = {
  hex: string;
  registration: string;
  callsign: string;
  typeCode: string;
  typeName: string;
  airline: string;
  firstSeen: number;
  lastSeen: number;
};

const COLLECTION = "tiny-auh-collection";
const FOUND = "tiny-auh-found";
const HINT = "tiny-auh-hint";

export function loadCollection(): Spotted[] {
  return readJson(COLLECTION, []);
}

export function rememberAircraft(planes: LiveAircraft[], now: number) {
  const current = loadCollection();
  const byHex = new Map(current.map((item) => [item.hex, item]));
  for (const plane of planes) {
    const nearby = plane.onGround || plane.distanceNm < 12 || (plane.altitudeFt ?? 99_999) < 10_000;
    if (!nearby) continue;
    const previous = byHex.get(plane.hex);
    byHex.set(plane.hex, {
      hex: plane.hex,
      registration: plane.registration || previous?.registration || "",
      callsign: plane.callsign || previous?.callsign || "",
      typeCode: plane.typeCode || previous?.typeCode || "",
      typeName: plane.typeName || previous?.typeName || "Aircraft",
      airline: liveryFor(plane.callsign).name,
      firstSeen: previous?.firstSeen ?? now,
      lastSeen: now,
    });
  }
  const next = [...byHex.values()]
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .slice(0, 240);
  writeJson(COLLECTION, next);
  return next;
}

export function loadFound(): string[] {
  return readJson(FOUND, []);
}

export function rememberFound(id: string) {
  const found = new Set(loadFound());
  found.add(id);
  const next = [...found];
  writeJson(FOUND, next);
  return next;
}

export function hintDismissed() {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(HINT) === "1";
}

export function dismissHint() {
  window.localStorage.setItem(HINT, "1");
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode or a full disk: the model still works */
  }
}
