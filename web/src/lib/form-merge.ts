export type FormValue = string | boolean | string[];
export type FormValues = Record<string, FormValue>;

function same(a: FormValue | undefined, b: FormValue | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return [...a].sort().join("\n") === [...b].sort().join("\n");
  return typeof a === "string" && typeof b === "string" ? a.trim() === b.trim() : a === b;
}

export function changedFields<T extends FormValues>(base: T, form: T): (keyof T)[] {
  return (Object.keys(form) as (keyof T)[]).filter((k) => !same(base[k], form[k]));
}

export function rebaseForm<T extends FormValues>(base: T, form: T, latest: T): T {
  const next = { ...latest };
  for (const k of changedFields(base, form)) {
    const [was, mine, now] = [base[k], form[k], latest[k]] as FormValue[];
    next[k] = (
      Array.isArray(was) && Array.isArray(mine) && Array.isArray(now)
        ? [
            ...now.filter((x) => mine.includes(x) || !was.includes(x)),
            ...mine.filter((x) => !was.includes(x) && !now.includes(x)),
          ]
        : mine
    ) as T[keyof T];
  }
  return next;
}

export function wholeNumberIn(raw: string, min: number, max: number): number | null {
  const n = Number(raw);
  return raw.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
}
