export type Lighting = "day" | "dusk" | "night";

/** Solar elevation in degrees above the horizon. Approximate, good to a few minutes of sunrise. */
export function solarElevation(date: Date, lat: number, lon: number) {
  const rad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const jd = date.getTime() / 86_400_000 + 2_440_587.5;
  const n = jd - 2_451_545.0;
  const meanLong = wrap360(280.46 + 0.9856474 * n);
  const meanAnomaly = wrap360(357.528 + 0.9856003 * n);
  const g = meanAnomaly * rad;
  const ecliptic = wrap360(
    meanLong + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g),
  );
  const obliquity = 23.439 - 0.0000004 * n;
  const lam = ecliptic * rad;
  const eps = obliquity * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = wrap360(280.46061837 + 360.98564736629 * n);
  const lst = wrap360(gmst + lon);
  const ha = wrap180(lst - ra * toDeg);
  const latR = lat * rad;
  const sinEl =
    Math.sin(latR) * Math.sin(dec) +
    Math.cos(latR) * Math.cos(dec) * Math.cos(ha * rad);
  return Math.asin(Math.max(-1, Math.min(1, sinEl))) * toDeg;
}

export function lightingFromElevation(elevation: number): Lighting {
  if (elevation > 6) return "day";
  if (elevation > -4) return "dusk";
  return "night";
}

export function lightingAt(date: Date, lat: number, lon: number): Lighting {
  return lightingFromElevation(solarElevation(date, lat, lon));
}

function wrap360(value: number) {
  return ((value % 360) + 360) % 360;
}

function wrap180(value: number) {
  return wrap360(value + 180) - 180;
}
