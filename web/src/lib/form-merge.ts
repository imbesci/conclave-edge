/**
 * Settings that several admins can edit at once: send only what this person changed, and take over what others changed
 * meanwhile without losing the edits on screen.
 */
export type FormValue = string | boolean | string[];
export type FormValues = Record<string, FormValue>;

function same(a: FormValue | undefined, b: FormValue | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return [...a].sort().join("\n") === [...b].sort().join("\n");
  return typeof a === "string" && typeof b === "string" ? a.trim() === b.trim() : a === b;
}

/** The fields that differ from what the form was filled with. */
export function changedFields<T extends FormValues>(base: T, form: T): (keyof T)[] {
  return (Object.keys(form) as (keyof T)[]).filter((k) => !same(base[k], form[k]));
}

/** The latest settings with this person's own edits kept on top. */
export function rebaseForm<T extends FormValues>(base: T, form: T, latest: T): T {
  const next = { ...latest };
  for (const k of changedFields(base, form)) next[k] = form[k];
  return next;
}

/** A whole number within its limits, or null. Never a stand-in for something left empty. */
export function wholeNumberIn(raw: string, min: number, max: number): number | null {
  const n = Number(raw);
  return raw.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
}
