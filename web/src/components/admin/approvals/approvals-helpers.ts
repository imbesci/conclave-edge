import { MB } from "./approvals-types";

export const sizeInWords = (n: number) =>
  n % MB === 0 ? `${n / MB} MB` : n % 1024 === 0 ? `${n / 1024} KB` : `${n} bytes`;
export const asPattern = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function wordsOf(pattern: unknown): string | null {
  if (typeof pattern !== "string") return "";
  const words = pattern.replace(/\\([.*+?^${}()|[\]\\])/g, "$1");
  return asPattern(words) === pattern ? words : null;
}
export function duration(minutes: number): string {
  const [n, unit] =
    minutes % 1440 === 0
      ? [minutes / 1440, "day"]
      : minutes % 60 === 0
        ? [minutes / 60, "hour"]
        : [minutes, "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
