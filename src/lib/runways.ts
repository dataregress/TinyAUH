export type Favored = "13" | "31" | "either";

/** True headings of the two runway directions at OMAA. */
const HEADING_13 = 128;
const HEADING_31 = 308;

export function favoredDirection(
  windDir: number | null,
  windSpeed: number | null,
): Favored {
  if (windDir == null || windSpeed == null || windSpeed < 5) return "either";
  const headwind = (heading: number) =>
    Math.cos(((windDir - heading) * Math.PI) / 180) * windSpeed;
  return headwind(HEADING_31) >= headwind(HEADING_13) ? "31" : "13";
}

/**
 * Scheduled preventive maintenance from the UAE AIP.
 * 13R/31L: Tue, Thu, Sat 1130–1430 UTC.
 * 13L/31R: Mon, Wed, Fri, Sun 1130–1430 UTC.
 */
export function closedRunway(date: Date): "13L/31R" | "13R/31L" | null {
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60;
  if (hour < 11.5 || hour >= 14.5) return null;
  const day = date.getUTCDay();
  if (day === 2 || day === 4 || day === 6) return "13R/31L";
  return "13L/31R";
}

export function maintenanceLabel(date: Date) {
  const closed = closedRunway(date);
  if (!closed) return null;
  return `Runway ${closed} is in its scheduled maintenance window until 18:30 GST.`;
}
