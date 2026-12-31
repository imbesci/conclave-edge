export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function dateTime(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  const opts: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  };
  try {
    return d.toLocaleString([], timeZone ? { ...opts, timeZone, timeZoneName: "short" } : opts);
  } catch {
    return d.toLocaleString([], opts);
  }
}
