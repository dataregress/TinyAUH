export function formatGst(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function formatGstDateTime(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function formatAltitude(feet: number | null, onGround: boolean) {
  if (onGround) return "On the ground";
  if (feet == null) return "Altitude unknown";
  if (feet >= 18_000) return `FL${String(Math.round(feet / 100)).padStart(3, "0")}`;
  return `${Math.round(feet).toLocaleString("en-US")} ft`;
}

export function formatSpeed(knots: number) {
  return `${Math.round(knots)} kt`;
}

export function formatVertical(fpm: number | null) {
  if (fpm == null || Math.abs(fpm) < 80) return "Level";
  const arrow = fpm > 0 ? "Climbing" : "Descending";
  return `${arrow} ${Math.abs(Math.round(fpm)).toLocaleString("en-US")} ft/min`;
}

export function formatDistanceNm(nm: number) {
  if (nm < 0.35) return "Over the field";
  return `${nm.toFixed(nm < 10 ? 1 : 0)} NM out`;
}

export function ago(then: number, now: number) {
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 15) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} days ago`;
}
