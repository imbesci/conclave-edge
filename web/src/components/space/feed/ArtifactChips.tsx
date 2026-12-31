import { Badge } from "@/components/ui/Badge";
import { type Artifact, api } from "@/lib/api";
import { formatBytes } from "@/lib/format/figures";
import { Download, FileText } from "lucide-react";

type ArtifactChipsProps = {
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  nonScenarioArtifacts: Artifact[];
};

export function ArtifactChips({ onOpenArtifact, nonScenarioArtifacts }: ArtifactChipsProps) {
  return (
    <div className="artifact-chips">
      {nonScenarioArtifacts.map((a) =>
        a.removed ? (
          <div key={a.artifact_id} className="artifact-chip opacity-60">
            <span className="artifact-chip-main">
              <FileText size={13} className="shrink-0" />
              <span className="truncate" style={{ minWidth: 0, flex: "1 1 auto" }}>
                {a.title || a.name} · Removed
              </span>
            </span>
          </div>
        ) : (
          <div key={a.artifact_id} className="artifact-chip">
            <button
              type="button"
              className="artifact-chip-main"
              title={a.title || a.name}
              onClick={() => onOpenArtifact?.(a.artifact_id)}
            >
              <FileText size={13} className="text-blue-500 shrink-0" />
              <span className="truncate" style={{ minWidth: 0, flex: "1 1 auto" }}>
                {a.title || a.name}
              </span>
              {a.version && (
                <Badge variant="outline" className="shrink-0">
                  v{a.version}
                </Badge>
              )}
              {a.size_bytes ? <span className="lbl shrink-0">{formatBytes(a.size_bytes)}</span> : null}
            </button>
            <button
              type="button"
              className="artifact-chip-dl"
              title={`Download ${a.name}`}
              aria-label={`Download ${a.name}`}
              onClick={() => void api.download(a)}
            >
              <Download size={12} />
            </button>
          </div>
        ),
      )}
    </div>
  );
}
