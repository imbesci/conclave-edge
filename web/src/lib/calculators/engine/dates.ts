import { stop } from "./failure.ts";
import { wholeNumber } from "./numbers.ts";

export const DAY = 86400000;
export const EPOCH = Date.UTC(1899, 11, 30);
export const MIN_DAY = 61;
export const MAX_DAY = 109574;
export function inCalendar(day: number): number {
  if (!(day >= MIN_DAY && day < MAX_DAY + 1)) throw stop("the date is outside 1900 to 2199");
  return day;
}

export const dayNumber = (iso: string): number => (Date.parse(`${iso}T00:00:00Z`) - EPOCH) / DAY;
export const toDate = (day: number) => new Date(EPOCH + Math.floor(day) * DAY);
export const calendar = (day: number) => toDate(inCalendar(day));
export const isoDay = (day: number): string => toDate(day).toISOString().slice(0, 10);
function monthStart(n: number): number {
  const y = Math.floor(n / 12);
  if (!(y >= 1900 && y <= 2199)) throw stop("the date is outside 1900 to 2199");
  return (Date.UTC(y, n - y * 12, 1) - EPOCH) / DAY;
}
export function makeDate(y: number, m: number, d: number): number {
  const year = wholeNumber(y, "the year");
  if (!(year >= 1900 && year <= 2199)) throw stop("the date is outside 1900 to 2199");
  const monthIdx = year * 12 + wholeNumber(m, "the month") - 1;
  if (monthIdx < 1900 * 12 + 2) throw stop("the date is outside 1900 to 2199");
  return inCalendar(monthStart(monthIdx) + wholeNumber(d, "the day") - 1);
}
export function moveMonths(day: number, months: number): number {
  const d = calendar(day);
  const n = d.getUTCFullYear() * 12 + d.getUTCMonth() + wholeNumber(months, "the number of months");
  const first = monthStart(n);
  const y = Math.floor(n / 12);
  const length = new Date(Date.UTC(y, n - y * 12 + 1, 0)).getUTCDate();
  return inCalendar(first + Math.min(d.getUTCDate(), length) - 1);
}
