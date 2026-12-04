import { angleDiff } from "@/lib/geo";

export type Phase =
  | "parked"
  | "taxi"
  | "takeoff"
  | "climb"
  | "cruise"
  | "descent"
  | "approach"
  | "airborne";

export type LiveAircraft = {
  hex: string;
  callsign: string;
  registration: string;
  typeCode: string;
  typeName: string;
  spanM: number;
  onGround: boolean;
  altitudeFt: number | null;
  gsKt: number;
  heading: number;
  headingKnown: boolean;
  vertRateFpm: number | null;
  squawk: string | null;
  emergency: string | null;
  lat: number;
  lon: number;
  x: number;
  y: number;
  distanceNm: number;
  seenPosSec: number | null;
  /** Feed-clock time (ms) of the position fix. */
  posAt: number;
  trackDeg: number | null;
  /** Set for airside ground vehicles (ADS-B emitter category C1/C2); names what it probably is. */
  vehicle?: string;
};

const TYPES: Record<string, { name: string; span: number }> = {
  A388: { name: "Airbus A380-800", span: 79.8 },
  A359: { name: "Airbus A350-900", span: 64.8 },
  A35K: { name: "Airbus A350-1000", span: 64.8 },
  A333: { name: "Airbus A330-300", span: 60.3 },
  A332: { name: "Airbus A330-200", span: 60.3 },
  A339: { name: "Airbus A330-900", span: 64 },
  A338: { name: "Airbus A330-800", span: 64 },
  A343: { name: "Airbus A340-300", span: 60.3 },
  A346: { name: "Airbus A340-600", span: 63.4 },
  A306: { name: "Airbus A300-600", span: 44.8 },
  A310: { name: "Airbus A310", span: 43.9 },
  A321: { name: "Airbus A321", span: 35.8 },
  A320: { name: "Airbus A320", span: 35.8 },
  A319: { name: "Airbus A319", span: 35.8 },
  A20N: { name: "Airbus A320neo", span: 35.8 },
  A21N: { name: "Airbus A321neo", span: 35.8 },
  A19N: { name: "Airbus A319neo", span: 35.8 },
  B77W: { name: "Boeing 777-300ER", span: 64.8 },
  B77L: { name: "Boeing 777F", span: 64.8 },
  B772: { name: "Boeing 777-200", span: 60.9 },
  B773: { name: "Boeing 777-300", span: 60.9 },
  B788: { name: "Boeing 787-8", span: 60.1 },
  B789: { name: "Boeing 787-9", span: 60.1 },
  B78X: { name: "Boeing 787-10", span: 60.1 },
  B744: { name: "Boeing 747-400", span: 64.4 },
  B748: { name: "Boeing 747-8", span: 68.4 },
  B763: { name: "Boeing 767-300", span: 47.6 },
  B764: { name: "Boeing 767-400", span: 51.9 },
  B752: { name: "Boeing 757-200", span: 38 },
  B753: { name: "Boeing 757-300", span: 38 },
  B738: { name: "Boeing 737-800", span: 35.8 },
  B38M: { name: "Boeing 737 MAX 8", span: 35.9 },
  B39M: { name: "Boeing 737 MAX 9", span: 35.9 },
  B737: { name: "Boeing 737-700", span: 35.8 },
  B739: { name: "Boeing 737-900", span: 35.8 },
  MD11: { name: "MD-11", span: 51.7 },
  E190: { name: "Embraer E190", span: 28.7 },
  E195: { name: "Embraer E195", span: 28.7 },
  E75L: { name: "Embraer E175", span: 26 },
  E290: { name: "Embraer E190-E2", span: 33.7 },
  AT76: { name: "ATR 72-600", span: 27.1 },
  AT75: { name: "ATR 72-500", span: 27.1 },
  AT72: { name: "ATR 72", span: 27.1 },
  DH8D: { name: "Dash 8 Q400", span: 28.4 },
  B350: { name: "King Air 350", span: 17.7 },
  C172: { name: "Cessna 172", span: 11 },
};

const QUADS = new Set([
  "A388",
  "A342",
  "A343",
  "A345",
  "A346",
  "B741",
  "B742",
  "B743",
  "B744",
  "B748",
  "B74S",
  "IL76",
  "A124",
]);

const TURBOPROPS = new Set([
  "AT43",
  "AT45",
  "AT72",
  "AT75",
  "AT76",
  "DH8A",
  "DH8B",
  "DH8C",
  "DH8D",
  "C208",
  "B190",
  "B350",
]);

const CATEGORY_SPAN: Record<string, number> = {
  A1: 16,
  A2: 25,
  A3: 36,
  A4: 52,
  A5: 65,
  A6: 80,
  A7: 14,
};

export function typeInfo(typeCode: string, category: string | null, description: string | null) {
  const known = TYPES[typeCode];
  if (known) return known;
  const span = (category && CATEGORY_SPAN[category]) || 36;
  if (description && description.trim()) {
    const name = description
      .toLowerCase()
      .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
      .replace(/A-(\d)/g, "A$1");
    return { name, span };
  }
  return { name: typeCode || "Aircraft", span };
}

export function isQuad(typeCode: string) {
  return QUADS.has(typeCode);
}

export function isTurboprop(typeCode: string) {
  return TURBOPROPS.has(typeCode);
}

/** True scale when zoomed in, with a floor so traffic stays visible from afar. */
export function planePixels(spanMeters: number, metersPerPixel: number) {
  const raw = spanMeters / metersPerPixel;
  const floor = metersPerPixel > 30 ? 11 : metersPerPixel > 12 ? 14 : 16;
  return Math.max(floor * (spanMeters / 60) ** 0.35, raw);
}

export function phaseOf(input: {
  onGround: boolean;
  altitudeFt: number | null;
  gsKt: number;
  vertRateFpm: number | null;
  heading: number;
  distanceNm: number;
}): { phase: Phase; label: string } {
  const alt = input.altitudeFt ?? 0;
  const vr = input.vertRateFpm ?? 0;
  if (input.onGround) {
    if (input.gsKt >= 45) return { phase: "takeoff", label: "Takeoff roll" };
    if (input.gsKt >= 3) return { phase: "taxi", label: "Taxiing" };
    return { phase: "parked", label: "Parked" };
  }
  const aligned =
    angleDiff(input.heading, 128) < 28 || angleDiff(input.heading, 308) < 28;
  if (alt < 5500 && input.distanceNm < 18 && (vr < -120 || (alt < 2800 && vr < 250)) && aligned) {
    return { phase: "approach", label: "On approach" };
  }
  if (vr > 250 && alt < 16_000) return { phase: "climb", label: "Climbing" };
  if (alt >= 20_000 && Math.abs(vr) < 500) return { phase: "cruise", label: "Cruising" };
  if (vr < -250) return { phase: "descent", label: "Descending" };
  return { phase: "airborne", label: "Airborne" };
}

export function emergencyLabel(code: string | null) {
  if (code === "7700") return "Emergency squawk 7700";
  if (code === "7600") return "Radio failure squawk 7600";
  if (code === "7500") return "Squawk 7500";
  return null;
}
