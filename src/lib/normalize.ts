import { typeInfo } from "@/lib/aircraft";
import type { LiveAircraft } from "@/lib/aircraft";
import { toMeters } from "@/lib/geo";

type RawAircraft = Record<string, unknown>;

export function feedClock(payload: unknown) {
  const now = asNumber(asRecord(payload)?.now);
  if (now == null) return Date.now();
  return now < 1e11 ? Math.round(now * 1000) : Math.round(now);
}

export function normalizeFeed(payload: unknown): LiveAircraft[] {
  const record = asRecord(payload);
  const list = Array.isArray(record?.aircraft)
    ? record.aircraft
    : Array.isArray(record?.ac)
      ? record.ac
      : [];
  const clock = feedClock(payload);
  const out: LiveAircraft[] = [];
  for (const item of list) {
    const plane = normalizeOne(item, clock);
    if (plane) out.push(plane);
  }
  return out;
}

function normalizeOne(value: unknown, clock: number): LiveAircraft | null {
  const raw = asRecord(value);
  if (!raw) return null;
  const lat = asNumber(raw.lat);
  const lon = asNumber(raw.lon);
  if (lat == null || lon == null) return null;

  const registration = text(raw.r);
  const typeCode = text(raw.t);
  const category = text(raw.category) || null;
  if (registration === "TWR" || typeCode === "TWR" || category === "C3") return null;
  const vehicle =
    category === "C0" || category === "C1" || category === "C2" || registration === "GND" || typeCode === "GND";

  const callsign = text(raw.flight);
  if (!callsign && !registration && !vehicle) return null;

  const seen = asNumber(raw.seen_pos);
  if (seen != null && seen > 120) return null;

  const altRaw = raw.alt_baro;
  const onGround = vehicle || altRaw === "ground";
  const altitudeFt = onGround ? 0 : asNumber(altRaw);
  const gsKt = asNumber(raw.gs) ?? 0;
  const trueHeading = asNumber(raw.true_heading);
  const track = asNumber(raw.track);
  const mag = asNumber(raw.mag_heading);
  const heading =
    trueHeading ?? track ?? (mag != null ? (mag + 2 + 360) % 360 : 0);
  const headingKnown = trueHeading != null || track != null || mag != null;
  const description = text(raw.desc) || null;
  const info = vehicle ? { name: vehicleKind(callsign, category), span: 3 } : typeInfo(typeCode, category, description);
  const [x, y] = toMeters(lat, lon);
  const squawk = text(raw.squawk) || null;
  const emergencyField = text(raw.emergency);
  const emergency =
    squawk === "7700" || squawk === "7600" || squawk === "7500"
      ? squawk
      : emergencyField && emergencyField !== "none"
        ? emergencyField
        : null;

  return {
    hex: text(raw.hex).toLowerCase() || `${lat.toFixed(4)},${lon.toFixed(4)}`,
    callsign,
    registration,
    typeCode,
    typeName: info.name,
    spanM: info.span,
    onGround,
    altitudeFt: onGround ? 0 : altitudeFt,
    gsKt,
    heading,
    headingKnown,
    vertRateFpm: asNumber(raw.baro_rate),
    squawk,
    emergency,
    lat,
    lon,
    x,
    y,
    distanceNm: Math.hypot(x, y) / 1852,
    seenPosSec: seen,
    posAt: clock - Math.round((seen ?? 0) * 1000),
    trackDeg: track,
    ...(vehicle ? { vehicle: info.name, registration: registration === "GND" ? "" : registration, typeCode: "" } : {}),
  };
}

const VEHICLES: [RegExp, string][] = [
  [/SWEEP|FOD/, "Runway sweeper"],
  [/^AGL|LIGHT/, "Airfield lighting van"],
  [/FOLLOW|^FM\d|^LEAD|^LDR/, "Follow-me car"],
  [/FIRE|CRASH|RESC|ARFF|^FT\d/, "Fire tender"],
  [/TUG|TOW|PUSH/, "Aircraft tug"],
  [/BIRD|WILD/, "Bird control patrol"],
  [/OPS|OPER|INSP|AOC|SAFETY/, "Airside operations car"],
  [/AMB|MED/, "Ambulance"],
  [/POL|SEC/, "Security patrol"],
  [/MAINT|ENG|WORK/, "Maintenance vehicle"],
];

function vehicleKind(callsign: string, category: string | null) {
  const name = callsign.toUpperCase();
  for (const [pattern, kind] of VEHICLES) if (pattern.test(name)) return kind;
  return category === "C1" ? "Emergency vehicle" : "Airside vehicle";
}

function asRecord(value: unknown): RawAircraft | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as RawAircraft;
}

function asNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
