import { sameNumber } from "./numbers.ts";

export function compare(op: string, x: number, y: number): boolean {
  const same = sameNumber(x, y);
  if (op === "=") return same;
  if (op === "!=") return !same;
  if (op === "<") return x < y && !same;
  if (op === "<=") return x < y || same;
  if (op === ">") return x > y && !same;
  return x > y || same;
}
