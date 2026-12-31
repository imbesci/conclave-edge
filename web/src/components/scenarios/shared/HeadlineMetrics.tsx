import type { ScenarioHeadline } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";

export function HeadlineMetrics({
  items,
  max = 3,
  colorGood = false,
}: {
  items: Pick<ScenarioHeadline, "label" | "text" | "tone">[];
  max?: number;
  colorGood?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(104px,1fr))] gap-x-4 gap-y-2.5">
      {items.slice(0, max).map((m, i) => (
        <div key={`${m.label}-${i}`} className="min-w-0">
          <div className="lbl text-xs [overflow-wrap:anywhere]">{m.label}</div>
          <div
            className={cn(
              "mt-px text-base font-semibold tracking-[-0.01em] tabular-nums",
              m.tone === "bad"
                ? "text-[var(--alert-ink)]"
                : colorGood && m.tone === "good"
                  ? "text-[var(--ok-ink)]"
                  : "text-[var(--text)]",
            )}
          >
            {m.text}
          </div>
        </div>
      ))}
    </div>
  );
}
