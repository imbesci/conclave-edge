import { whole, cents } from "./spend-types";

export const usd = (n: number) =>
  n > 0 && n < 0.01 ? "<$0.01" : n >= 1000 ? whole.format(n) : cents.format(n);
export const runs = (n: number) => (n === 1 ? "1 run" : `${n.toLocaleString()} runs`);
export const utc = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", ...options });
export const monthName = (month: string) => utc(`${month}-01`, { month: "long", year: "numeric" });
