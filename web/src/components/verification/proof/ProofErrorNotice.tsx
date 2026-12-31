import { AlertTriangle } from "lucide-react";
import type { ProofErrorNoticeProps } from "./proof-types";

export function ProofErrorNotice({ onOpenArtifact, outdatedFiles }: ProofErrorNoticeProps) {
  return (
    <div
      className="flex items-start gap-2 rounded-[10px] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-[11px] py-[9px] text-[12px] leading-[1.45] text-[var(--warn-ink)]"
      role="status"
    >
      <AlertTriangle size={13} className="mt-0.5 shrink-0" />
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        {outdatedFiles.map((drift) => (
          <div key={drift.artifactId} className="flex flex-col items-start gap-0.5">
            <span>
              {drift.uploadedAfterAnswer
                ? "Newer version uploaded since this answer: "
                : "Newer version available: "}
              <strong>
                {drift.name} v{drift.latestVersion}
              </strong>{" "}
              (answer cited v{drift.citedVersion})
            </span>
            <button
              type="button"
              className="link-btn inline-flex min-h-6 items-center"
              onClick={() => onOpenArtifact(drift.latestArtifactId)}
            >
              Open v{drift.latestVersion} →
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
