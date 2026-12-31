import type { Row } from "@/lib/widgets/widget-types";

export function pivot(rows: Row[], group: string, value: string, most = 6): { data: Row[]; names: string[] } {
  const last = new Map<string, number>();
  const inOrder = [...rows].sort((a, b) => String(a.period).localeCompare(String(b.period)));
  for (const r of inOrder) last.set(String(r[group] ?? "None"), Math.abs(Number(r[value] ?? 0)));
  const names = [...last]
    .sort((a, b) => b[1] - a[1])
    .slice(0, most)
    .map(([n]) => n);
  const byPeriod = new Map<string, Row>();
  for (const r of rows) {
    const period = String(r.period ?? "");
    const at = names.indexOf(String(r[group] ?? "None"));
    if (at < 0) continue;
    const row = byPeriod.get(period) ?? { period };
    row[`g${at}`] = r[value] ?? null;
    byPeriod.set(period, row);
  }
  return {
    data: [...byPeriod.values()].sort((a, b) => String(a.period).localeCompare(String(b.period))),
    names,
  };
}
