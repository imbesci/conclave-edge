import { cn, dateTime } from "@/lib/utils";
import { type Widget, ago } from "@/lib/widgets";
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
