import { claimHasNumber } from "@/lib/citations/passage/claim-numbers";
import { exactNumber } from "@/lib/format/figures";

export type TotalsColumn = { key: string; label: string; unit?: string };
export function aggFigure(value: number, col: TotalsColumn, sql: unknown): string {
  const isShare = () =>
    /^\w+$/.test(col.key) &&
    new RegExp(` over \\([^()]*\\), 0\\)\\) as "${col.key}"`).test(String(sql ?? ""));
  const isFraction = col.unit
    ? col.unit === "fraction"
    : String(col.label ?? "").endsWith(" % change") || isShare();
  if (isFraction) return `${exactNumber(Number((value * 100).toFixed(4)))}%`;
  return col.unit === "percent" ? `${exactNumber(value)}%` : exactNumber(value);
}
export function Totals({ evidence, claim }: { evidence: Record<string, any>; claim?: string | null }) {
  const aggRows = Array.isArray(evidence["rows"]) ? (evidence["rows"] as Record<string, unknown>[]) : [];
  return (
    <>
      {evidence["plain_query"] && (
        <div className="text-[13px] leading-[1.5]">{String(evidence["plain_query"])}</div>
      )}
      {(evidence["as_of"] || evidence["compare_to"] || evidence["series_by"]) && (
        <div className="lbl" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {evidence["as_of"] ? <span>As of {String(evidence["as_of"])}</span> : null}
          {evidence["compare_to"] ? <span>Compared to {String(evidence["compare_to"])}</span> : null}
          {evidence["series_by"] ? <span>Series by {String(evidence["series_by"])}</span> : null}
        </div>
      )}
      {Array.isArray(evidence["columns"]) && evidence["columns"].length > 0 ? (
        <div style={{ width: "100%", overflowX: "auto" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 12.5,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <thead>
              <tr style={{ borderBottom: "1px solid var(--line)" }}>
                {(evidence["columns"] as TotalsColumn[]).map((col) => (
                  <th
                    key={col.key}
                    style={{
                      padding: "6px 8px 6px 0",
                      textAlign: "left",
                      color: "var(--muted-text)",
                      fontWeight: 600,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {aggRows.map((row, rIdx) => (
                <tr key={rIdx} style={{ borderBottom: "1px solid var(--line)" }}>
                  {(evidence["columns"] as TotalsColumn[]).map((col) => {
                    const raw = row[col.key];
                    const formatted =
                      raw === null || raw === undefined
                        ? "—"
                        : typeof raw === "number"
                          ? aggFigure(raw, col, evidence["sql"])
                          : String(raw);
                    return (
                      <td key={col.key} style={{ padding: "6px 8px 6px 0", whiteSpace: "nowrap" }}>
                        {claim && claimHasNumber(claim, raw) ? (
                          <mark className="quote-hit">{formatted}</mark>
                        ) : (
                          formatted
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {aggRows.length === 0 && (
            <div className="lbl" style={{ padding: "8px 0" }}>
              No rows matched.
            </div>
          )}
        </div>
      ) : (
        aggRows.map((row, idx) => (
          <div key={idx} className="person-row">
            <b>{String(row["group"] ?? "")}</b>
            <span className="mono">
              {String(row["total"] ?? "")} ({String(row["count"] ?? 0)} rows)
            </span>
          </div>
        ))
      )}
      {evidence["sql"] && (
        <details>
          <summary className="lbl cursor-pointer">Query</summary>
          <pre className="email-body mt-1.5 overflow-x-auto text-[11.5px]">{String(evidence["sql"])}</pre>
        </details>
      )}
    </>
  );
}
