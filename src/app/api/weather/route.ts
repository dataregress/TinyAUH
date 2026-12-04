import { connection } from "next/server";

type Cloud = { cover: string; baseFt: number | null };

export type WeatherPayload = {
  observedAt: string | null;
  rawMetar: string;
  rawTaf: string;
  windDir: number | null;
  windSpeed: number | null;
  windGust: number | null;
  visibility: string;
  temperatureC: number | null;
  dewpointC: number | null;
  qnhHpa: number | null;
  clouds: Cloud[];
  nosig: boolean;
  flightCategory: string | null;
  error: string | null;
};

let cache: { at: number; data: WeatherPayload } | null = null;
const TTL = 5 * 60 * 1000;

export async function GET() {
  await connection();
  if (cache && Date.now() - cache.at < TTL) {
    return Response.json(cache.data, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const [metarRes, tafRes] = await Promise.all([
      fetch("https://aviationweather.gov/api/data/metar?ids=OMAA&format=json", {
        headers: { Accept: "application/json", "User-Agent": "TinyAUH/1.0" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }),
      fetch("https://aviationweather.gov/api/data/taf?ids=OMAA&format=json", {
        headers: { Accept: "application/json", "User-Agent": "TinyAUH/1.0" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }),
    ]);
    if (!metarRes.ok) throw new Error(`METAR ${metarRes.status}`);
    const metars: unknown = await metarRes.json();
    const tafs: unknown = tafRes.ok ? await tafRes.json() : [];
    const metar = Array.isArray(metars) ? asRecord(metars[0]) : null;
    const taf = Array.isArray(tafs) ? asRecord(tafs[0]) : null;
    if (!metar) throw new Error("No METAR for OMAA");
    const rawMetar = text(metar.rawOb);
    const data: WeatherPayload = {
      observedAt: text(metar.reportTime) || null,
      rawMetar,
      rawTaf: text(taf?.rawTAF),
      windDir: numberOrNull(metar.wdir),
      windSpeed: numberOrNull(metar.wspd),
      windGust: numberOrNull(metar.wgst),
      visibility: visibilityText(metar.visib, rawMetar),
      temperatureC: numberOrNull(metar.temp),
      dewpointC: numberOrNull(metar.dewp),
      qnhHpa: numberOrNull(metar.altim),
      clouds: cloudsOf(metar.clouds),
      nosig: rawMetar.includes("NOSIG"),
      flightCategory: text(metar.fltCat) || null,
      error: null,
    };
    cache = { at: Date.now(), data };
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (cache) {
      return Response.json(cache.data, { headers: { "Cache-Control": "no-store" } });
    }
    const data: WeatherPayload = {
      observedAt: null,
      rawMetar: "",
      rawTaf: "",
      windDir: null,
      windSpeed: null,
      windGust: null,
      visibility: "",
      temperatureC: null,
      dewpointC: null,
      qnhHpa: null,
      clouds: [],
      nosig: false,
      flightCategory: null,
      error: error instanceof Error ? error.message : "Weather unavailable",
    };
    return Response.json(data, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

function visibilityText(value: unknown, raw: string) {
  if (raw.includes("9999")) return "10 km or more";
  if (typeof value === "string" && value.includes("+")) return `${value} statute miles`;
  if (typeof value === "number" || typeof value === "string") return `${value} statute miles`;
  return "Not reported";
}

function cloudsOf(value: unknown): Cloud[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const cloud = asRecord(item);
    if (!cloud) return [];
    const cover = text(cloud.cover);
    if (!cover) return [];
    return [{ cover, baseFt: numberOrNull(cloud.base) }];
  });
}

function asRecord(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function numberOrNull(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
