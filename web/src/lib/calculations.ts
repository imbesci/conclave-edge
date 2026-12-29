/** What core attaches to an answer: the calculator runs it rests on, and the required figures no house calculator backs. */
export type Calculation = {
  run_id: string;
  source: "library" | "room";
  title: string;
  version: number;
  calc_id?: string;
  slug?: string;
  scenario_id?: string;
  scenario_removed?: boolean;
  /** The case's name when several were run at once. */
  case?: string;
  /** `example`: nobody gave a value, so the calculator used its own starting one. */
  inputs: { name: string; label: string; text: string; example?: boolean }[];
  results: { name: string; label: string; text: string }[];
  warnings?: string[];
};

export type HouseFigure = {
  figure: string;
  status: "not_run" | "example" | "mismatch";
  stated?: string;
  title?: string;
  slug?: string;
  calc_id?: string;
};

const list = <T,>(raw: unknown, ok: (item: Record<string, unknown>) => boolean): T[] =>
  (Array.isArray(raw) ? raw : []).filter((x) => x && typeof x === "object" && ok(x as Record<string, unknown>)) as T[];

export function calculationsOf(body: Record<string, unknown> | null | undefined): { runs: Calculation[]; more: number; figures: HouseFigure[] } {
  return {
    runs: list<Calculation>(body?.calculations, (c) => typeof c.run_id === "string" && Array.isArray(c.inputs) && Array.isArray(c.results)),
    more: Number(body?.calculations_more) || 0,
    figures: list<HouseFigure>(body?.house_figures, (f) => typeof f.figure === "string"),
  };
}

const LABELS: Record<HouseFigure["status"], string> = {
  not_run: "Not worked out with the house calculator",
  example: "Worked out with the house calculator's example values",
  mismatch: "Doesn't match the house calculator's result",
};

export const houseFigureLabel = (f: HouseFigure): string => LABELS[f.status] ?? LABELS.not_run;
