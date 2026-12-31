import type { CalculatorDiff } from "@/lib/calculators/library-types";
import { fmtJson } from "./calculator-promotion-review-helpers";

type PromotionChangesProps = { diff: CalculatorDiff; hasAnyDiff: boolean };
export function PromotionChanges({ diff, hasAnyDiff }: PromotionChangesProps) {
  return (
    <div className="aside-card">
      <strong className="text-[13px]">Changes vs currently published version</strong>
      <div className="lbl mt-1.5 flex flex-col gap-[5px] text-xs">
        {(diff.metadata_changed ?? []).map((mc) => (
          <div key={mc.field}>
            Metadata <code>{mc.field}</code>: <code>{fmtJson(mc.before)}</code> →{" "}
            <code>{fmtJson(mc.after)}</code>
          </div>
        ))}
        {diff.periods_changed && (
          <div>
            Periods: <code>{fmtJson(diff.periods_before)}</code> → <code>{fmtJson(diff.periods_after)}</code>
          </div>
        )}
        {diff.formulas_changed.map((fc) => (
          <div key={fc.name}>
            Formula <code>{fc.name}</code>: <code>{fc.before}</code> → <code>{fc.after}</code>
          </div>
        ))}
        {diff.formulas_added.map((fa) => (
          <div key={fa.name}>
            + Formula <code>{fa.name}</code> = <code>{fa.formula}</code>
          </div>
        ))}
        {diff.formulas_removed.map((fr) => (
          <div key={fr.name}>
            − Formula <code>{fr.name}</code>
          </div>
        ))}
        {diff.inputs_added.length > 0 && <div>+ Inputs added: {diff.inputs_added.join(", ")}</div>}
        {diff.inputs_removed.length > 0 && <div>− Inputs removed: {diff.inputs_removed.join(", ")}</div>}
        {(diff.inputs_changed_detail ?? []).map((ic) => (
          <div key={ic.name}>
            ~ Input <code>{ic.name}</code>: <code>{fmtJson(ic.before)}</code> →{" "}
            <code>{fmtJson(ic.after)}</code>
          </div>
        ))}
        {diff.outputs_added.length > 0 && <div>+ Outputs added: {diff.outputs_added.join(", ")}</div>}
        {diff.outputs_removed.length > 0 && <div>− Outputs removed: {diff.outputs_removed.join(", ")}</div>}
        {(diff.outputs_changed ?? []).map((oc) => (
          <div key={oc.name}>
            ~ Output <code>{oc.name}</code>: <code>{fmtJson(oc.before)}</code> →{" "}
            <code>{fmtJson(oc.after)}</code>
          </div>
        ))}
        {(diff.tables_changed_detail ?? []).map((tc) => (
          <div key={tc.name}>
            ~ Table <code>{tc.name}</code>: <code>{fmtJson(tc.before)}</code> →{" "}
            <code>{fmtJson(tc.after)}</code>
          </div>
        ))}
        {(diff.cases_changed?.length ?? 0) > 0 && (
          <div>~ Saved cases changed: {diff.cases_changed!.join(", ")}</div>
        )}
        {!hasAnyDiff && <div>No document or metadata changes detected.</div>}
      </div>
    </div>
  );
}
