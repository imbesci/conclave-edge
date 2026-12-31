import type { DiffResult } from "@/lib/api";

const RISK_METRIC_RE = /\b(leverage|debt|spread|default|loss|risk|exposure|drawdown|ratio)\b|\(x\)/i;
export function deltaColor(metric: string, delta: number): string {
  if (RISK_METRIC_RE.test(metric)) {
    return delta > 0 ? "var(--warn-ink)" : "var(--ok-ink)";
  }
  return delta > 0 ? "var(--ok-ink)" : "var(--alert-ink)";
}

export function fmtNum(v: number): string {
  if (Math.abs(v) >= 1000000000) return `${(v / 1000000000).toFixed(2)}B`;
  if (Math.abs(v) >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
  if (Math.abs(v) >= 1000) return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return v.toLocaleString(
    undefined,
    Math.abs(v) < 1 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 4 },
  );
}
type DiffFiguresProps = { diff: DiffResult };
export function DiffFigures({ diff }: DiffFiguresProps) {
  return (
    <section className="card" style={{ padding: "12px 14px" }}>
      <div
        style={{
          fontSize: 12,
          fontWeight: 600,
          color: "var(--muted-text)",
          marginBottom: 8,
        }}
      >
        Numeric metric deltas
      </div>
      <div className="md-table-wrap" style={{ margin: 0 }}>
        <table className="md-table">
          <thead>
            <tr>
              <th>Metric</th>
              <th className="num">Before</th>
              <th className="num">After</th>
              <th className="num">Δ</th>
              <th className="num">% Change</th>
            </tr>
          </thead>
          <tbody>
            {diff.metric_diff.numeric_deltas!.map((nd) => (
              <tr key={nd.metric}>
                <td style={{ fontWeight: 500, textTransform: "capitalize" }}>{nd.metric}</td>
                <td className="num">{fmtNum(nd.before)}</td>
                <td className="num">{fmtNum(nd.after)}</td>
                <td className="num" style={{ color: deltaColor(nd.metric, nd.delta) }}>
                  {nd.delta > 0 ? "+" : ""}
                  {fmtNum(nd.delta)}
                </td>
                <td className="num" style={{ color: deltaColor(nd.metric, nd.delta) }}>
                  {nd.pct_change === null || nd.pct_change === undefined
                    ? "n/a"
                    : `${nd.delta > 0 ? "+" : "−"}${Math.abs(nd.pct_change).toFixed(1)}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
