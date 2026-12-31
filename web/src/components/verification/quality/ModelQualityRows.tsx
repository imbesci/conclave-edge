import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/utils";
import type { ModelQualityRow } from "@/lib/verification/verification-types";
import { AlertTriangle } from "lucide-react";
import { pct, displayModelName, fmtTokens, fmtSeconds } from "./model-quality-helpers";

type ModelQualityRowsProps = { rows: ModelQualityRow[] };

export function ModelQualityRows({ rows }: ModelQualityRowsProps) {
  return (
    <tbody>
      {rows.map((r) => {
        const sup = pct(r.claims_supported, r.claims);
        const ag = pct(r.claims_by_agent, r.claims_supported);
        const desk = pct(r.desk_approved, r.answers);
        return (
          <tr key={`${r.model}::${r.role}`}>
            <td>
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="[overflow-wrap:anywhere]">{displayModelName(r.model)}</strong>
                <Badge variant="outline">@{r.role}</Badge>
                {r.small_sample && (
                  <Badge
                    variant="warning"
                    title="Fewer than 20 checked answers or 50 claims — interpret percentages with caution"
                  >
                    <AlertTriangle size={10} /> Small sample
                  </Badge>
                )}
              </div>
            </td>
            <td className="num">
              <strong>{r.checked.toLocaleString()}</strong>
              <span className="lbl"> / {r.answers.toLocaleString()}</span>
            </td>
            <td className="num">
              {sup != null ? (
                <div className="inline-flex items-center justify-end gap-2">
                  <div
                    className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-[var(--line)]"
                    aria-hidden="true"
                  >
                    <div
                      className={cn(
                        "h-full rounded-full",
                        sup < 70
                          ? "bg-[var(--alert-ink)]"
                          : sup < 90
                            ? "bg-[var(--warn-ink)]"
                            : "bg-[var(--ok)]",
                      )}
                      style={{ width: `${sup}%` }}
                    />
                  </div>
                  <span>
                    <strong>{sup}%</strong>{" "}
                    <span className="lbl">
                      ({r.claims_supported}/{r.claims})
                    </span>
                  </span>
                </div>
              ) : (
                <span className="lbl">—</span>
              )}
            </td>
            <td className="num">
              {ag != null ? (
                <span>
                  {ag}% <span className="lbl">({r.claims_by_agent})</span>
                </span>
              ) : (
                <span className="lbl">—</span>
              )}
            </td>
            <td className="num">
              {r.desk_approved.toLocaleString()}
              {desk != null && <span className="lbl"> ({desk}%)</span>}
            </td>
            <td className="num">
              <span className={cn(r.bad_citations > 0 && "font-semibold text-[var(--alert-ink)]")}>
                {r.bad_citations.toLocaleString()}
              </span>
            </td>
            <td className="num">{fmtTokens(r.avg_tokens)}</td>
            <td className="num">{fmtSeconds(r.avg_ms)}</td>
          </tr>
        );
      })}
    </tbody>
  );
}
