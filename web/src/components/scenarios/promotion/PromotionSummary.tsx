import type { CalculatorPromotionDetail } from "@/lib/calculators/library-types";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";

type PromotionSummaryProps = { detail: CalculatorPromotionDetail };
export function PromotionSummary({ detail }: PromotionSummaryProps) {
  return (
    <div className="aside-card">
      <div className="flex items-center gap-1.5 mb-2">
        {detail.test_results.total === 0 ? (
          <AlertTriangle size={14} className="text-[var(--warn-ink)]" />
        ) : detail.test_results.all_passed ? (
          <CheckCircle2 size={14} className="text-[var(--ok-ink)]" />
        ) : (
          <XCircle size={14} className="text-[var(--alert-ink)]" />
        )}
        <strong className="text-[13px]">
          Golden test cases: {detail.test_results.passed}/{detail.test_results.total} passed
        </strong>
      </div>
      {detail.test_results.total === 0 ? (
        <div className="lbl text-xs">No golden test cases submitted with this request.</div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {detail.test_results.cases.map((tc) => (
            <div key={tc.name} className="text-[12.5px]">
              <strong>{tc.name}:</strong>{" "}
              {tc.checks.map((ck, i) => (
                <span key={i} className="mr-2.5">
                  {ck.label} = <strong>{ck.actual_text}</strong> (expected {String(ck.expected)}, tol{" "}
                  {ck.tolerance !== undefined ? `±${ck.tolerance}` : "default ±1e-6"}){" "}
                  <span className={ck.passed ? "text-[var(--ok-ink)]" : "text-[var(--alert-ink)]"}>
                    {ck.passed ? "✓" : "✗"}
                  </span>
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      {detail.test_results.dropped_target_tests && detail.test_results.dropped_target_tests.length > 0 && (
        <div className="alert-box mt-2 text-xs">
          <strong>Dropped published tests:</strong> {detail.test_results.dropped_target_tests.join(", ")}
        </div>
      )}

      {detail.test_results.existing_target_test_results && (
        <div className="mt-2 pt-2 border-t border-[var(--line)] text-xs">
          <strong>Published target regression check:</strong>{" "}
          {detail.test_results.existing_target_test_results.all_passed ? (
            <span className="text-[var(--ok-ink)]">
              All {detail.test_results.existing_target_test_results.total} existing tests still pass
            </span>
          ) : (
            <span className="text-[var(--alert-ink)]">
              {detail.test_results.existing_target_test_results.failed}/
              {detail.test_results.existing_target_test_results.total} existing target tests failed
              {detail.test_results.existing_target_test_results.error
                ? ` (${detail.test_results.existing_target_test_results.error})`
                : ""}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
