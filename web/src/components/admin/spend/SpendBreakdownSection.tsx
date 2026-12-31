import type { Spend, SpendLine } from "@/lib/account/access";
import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction } from "react";
import { Cap } from "./Cap";
import { runs, usd, monthName } from "./spend-helpers";
import type { By } from "./spend-types";

type SpendBreakdownSectionProps = {
  month: string;
  data: Spend;
  load: () => Promise<void>;
  by: By;
  setBy: Dispatch<SetStateAction<By>>;
  now: boolean;
  lines: SpendLine[];
  most: number;
};
export function SpendBreakdownSection({
  month,
  data,
  load,
  by,
  setBy,
  now,
  lines,
  most,
}: SpendBreakdownSectionProps) {
  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <div className="seg" role="group" aria-label="Show spend by">
          {(["divisions", "people", "models"] as const).map((b) => (
            <button
              key={b}
              type="button"
              className={cn(b === by && "on")}
              aria-pressed={b === by}
              onClick={() => setBy(b)}
            >
              {b[0]!.toUpperCase() + b.slice(1)}
            </button>
          ))}
        </div>
      </div>
      {lines.length ? (
        <div className="row-list">
          {lines.map((l) => (
            <div
              key={l.id ?? ""}
              className="list-row grid min-h-[44px] grid-cols-[minmax(120px,220px)_minmax(60px,1fr)_84px_84px] items-center gap-x-4 gap-y-1 !py-[9px] text-[13px] max-[760px]:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              <span className="truncate font-medium">{l.name}</span>
              <span className="h-1.5 max-[760px]:hidden" aria-hidden>
                <i
                  className="block h-full rounded-r bg-[var(--brand-accent)]"
                  style={{ width: `${most ? (l.usd / most) * 100 : 0}%` }}
                />
              </span>
              <span className="lbl text-right tabular-nums">{runs(l.runs)}</span>
              <span className="text-right font-medium tabular-nums">{usd(l.usd)}</span>
              {by === "divisions" && l.id && (data.can_set_caps || data.caps[l.id] !== undefined) && (
                <Cap
                  small
                  name={l.name}
                  scope={l.id}
                  cap={data.caps[l.id]}
                  spent={l.usd}
                  now={now}
                  mayEdit={data.can_set_caps}
                  onSaved={load}
                />
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="lbl">Nothing was spent in {monthName(month)}.</p>
      )}
    </section>
  );
}
