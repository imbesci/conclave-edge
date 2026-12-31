import type { ReleaseRequest } from "@/lib/api";
import { Shield } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ReleaseCard } from "./ReleaseCard";

type ReleasesListProps = {
  decidesReleases: boolean;
  loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
  failed: string[];
  decideRelease: (id: string, allow: boolean) => Promise<void>;
  visibleReleases: ReleaseRequest[];
  blockedReleases: Record<string, boolean>;
  setBlockedReleases: Dispatch<SetStateAction<Record<string, boolean>>>;
  setLineageMsgId: Dispatch<SetStateAction<string | null>>;
};
export function ReleasesList({
  decidesReleases,
  loaded,
  failed,
  decideRelease,
  visibleReleases,
  blockedReleases,
  setBlockedReleases,
  setLineageMsgId,
}: ReleasesListProps) {
  return (
    <div className="inbox-stack">
      {!loaded.releases ? (
        <div className="lbl">{failed.length > 0 ? "Not loaded." : "Loading…"}</div>
      ) : visibleReleases.length === 0 ? (
        <div className="page-empty">
          <Shield size={22} />
          <h2>No redacted release requests</h2>
        </div>
      ) : (
        visibleReleases.map((r) => (
          <ReleaseCard
            key={r.release_id}
            decidesReleases={decidesReleases}
            decideRelease={decideRelease}
            setLineageMsgId={setLineageMsgId}
            blockedReleases={blockedReleases}
            setBlockedReleases={setBlockedReleases}
            r={r}
          />
        ))
      )}
    </div>
  );
}
