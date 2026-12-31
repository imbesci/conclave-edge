import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { ago } from "@/lib/widgets/amounts";
import { type Widget } from "@/lib/widgets/widget-types";
import { RefreshCw, TriangleAlert } from "lucide-react";

export function Source({
  widget: w,
  reading,
  problem,
}: {
  widget: Widget;
  reading: boolean;
  problem: string;
}) {
  const failed = w.error || problem;
  return (
    <footer
      className={cn(failed && w.rows && "is-old")}
      title={w.fetched_at ? `Read ${dateTime(w.fetched_at)}` : undefined}
    >
      {failed && w.rows && <TriangleAlert size={12} />}
      <span>
        Warehouse
        {w.fetched_at &&
          ` · ${failed ? `Last updated ${ago(w.fetched_at)}. ${failed}` : `Updated ${ago(w.fetched_at)}`}`}
      </span>
      {reading && <RefreshCw size={11} className="animate-spin" aria-label="Refreshing" />}
    </footer>
  );
}
