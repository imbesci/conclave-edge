import type { TaskDetails } from "@/lib/api";
import { cn } from "@/lib/utils";
import { NumberTicker } from "../affectui/number-ticker";

export function TaskUsage(details: TaskDetails) {
  const u = details.usage!;
  const counted =
    u.counted_tokens ?? (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_write_tokens ?? 0);
  const budgetPct = u.token_budget ? Math.min(100, Math.round((counted / u.token_budget) * 100)) : null;
  return (
    <section>
      {u.budget_exceeded && (
        <div className="alert-box" style={{ marginBottom: 12 }}>
          This run went over its token budget.
        </div>
      )}
      <dl className="facts">
        {(u.latency_ms ?? 0) > 0 && (
          <div>
            <dt>Time</dt>
            <dd className="lead">
              <NumberTicker
                value={Number((u.latency_ms! / 1000).toFixed(1))}
                format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
              />{" "}
              s
            </dd>
          </div>
        )}
        {(u.cost_usd ?? 0) > 0 && (
          <div>
            <dt>Estimated cost</dt>
            <dd className="lead">
              <NumberTicker
                value={u.cost_usd!}
                format={{
                  style: "currency",
                  currency: "USD",
                  minimumFractionDigits: 2,
                  maximumFractionDigits: u.cost_usd! < 0.1 ? 4 : 2,
                }}
              />
            </dd>
          </div>
        )}
        <div
          title={`${(u.input_tokens ?? 0).toLocaleString()} in, ${(u.output_tokens ?? 0).toLocaleString()} out${(u.cache_read_tokens ?? 0) > 0 ? `, ${u.cache_read_tokens!.toLocaleString()} read from cache` : ""}`}
        >
          <dt>Tokens</dt>
          <dd className="lead">
            <NumberTicker value={u.total_tokens ?? 0} />
          </dd>
        </div>
        {u.token_budget ? (
          <div title="Input, output and cache writes count towards the division's limit. Cached re-reads don't.">
            <dt>Of the {u.token_budget.toLocaleString()} budget</dt>
            <dd className="lead">{budgetPct}%</dd>
          </div>
        ) : null}
      </dl>
      {budgetPct !== null && (
        <div className="budget-meter" title={`${budgetPct}% of token budget used`}>
          <div
            className={cn("budget-meter-fill", (u.budget_exceeded || budgetPct >= 90) && "is-over")}
            style={{ width: `${budgetPct}%` }}
          />
        </div>
      )}
    </section>
  );
}
