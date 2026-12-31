import type { InputValue } from "@/lib/calculators/engine/engine-types";

export const valuesEqual = (a: InputValue | undefined, b: InputValue | undefined) =>
  Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => v === b[i]) : a === b;
