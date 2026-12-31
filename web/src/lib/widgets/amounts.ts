import { exactNumber } from "../format/figures";
import type { Column } from "@/lib/widgets/columns";
import type { WidgetQuery } from "@/lib/widgets/widget-types";

const round = (v: number, digits: number) => Number(v.toFixed(digits));

export function formatAmount(value: unknown, kind: Column["kind"] = "number"): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (kind === "percent") return `${exactNumber(round(value * 100, 1))}%`;
  const abs = Math.abs(value);
  return exactNumber(round(value, abs >= 1000 ? 0 : 2)).replace("-", "−");
}

export function formatBig(value: unknown, kind: Column["kind"]): string {
  if (typeof value !== "number" || kind === "percent" || Math.abs(value) < 1e6)
    return formatAmount(value, kind);
  const [size, letter] = Math.abs(value) >= 1e9 ? [1e9, "B"] : [1e6, "M"];
  return `${formatAmount(round(value / size, 2))}${letter}`;
}

export function periodLabel(period: unknown, by: WidgetQuery["series_by"]): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(period ?? ""));
  if (!m) return String(period ?? "");
  const [, year, month, day] = m;
  if (by === "quarter") return `Q${Math.ceil(Number(month) / 3)} ${year}`;
  const at = new Date(Number(year), Number(month) - 1, Number(day));
  if (by === "month")
    return `${at.toLocaleDateString("en-US", { month: "short" })} ’${String(at.getFullYear()).slice(2)}`;
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}
