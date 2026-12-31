import type { CitationReport } from "@/lib/verification/verification-types";

export function ClaimReportsList({ reports, claimN }: { reports: CitationReport[]; claimN: number }) {
  const matched = reports.filter((r) => r.claim_n === claimN);
  if (matched.length === 0) return null;
  return (
    <div className="lbl text-[var(--warn-ink)]">
      {matched.map((r) => (
        <div key={r.report_id}>
          Reported by {r.reported_by_name}: “{r.reason}”
        </div>
      ))}
    </div>
  );
}
