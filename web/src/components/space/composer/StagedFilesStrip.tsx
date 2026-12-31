import type { Artifact } from "@/lib/api";
import { formatBytes } from "@/lib/format/figures";
import { Code2, Paperclip, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type StagedFilesStripProps = {
  stagedFiles: File[];
  setStagedFiles: Dispatch<SetStateAction<File[]>>;
  stagedArtifacts: Artifact[];
  setStagedArtifacts: Dispatch<SetStateAction<Artifact[]>>;
};
export function StagedFilesStrip({
  stagedFiles,
  setStagedFiles,
  stagedArtifacts,
  setStagedArtifacts,
}: StagedFilesStripProps) {
  return (
    <div className="staged-strip chips">
      {stagedFiles.map((f, idx) => (
        <span key={`${f.name}-${idx}`} className="staged-pill">
          <Paperclip size={11} />
          <span className="truncate" style={{ maxWidth: 180 }}>
            {f.name}
          </span>
          <span className="lbl">{formatBytes(f.size)}</span>
          <button
            type="button"
            aria-label="Remove staged file"
            title={`Remove ${f.name}`}
            onClick={() => setStagedFiles((prev) => prev.filter((_, i) => i !== idx))}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      {stagedArtifacts.map((a) => (
        <span key={a.artifact_id} className="staged-pill is-artifact">
          <Code2 size={11} />
          <span className="truncate" style={{ maxWidth: 180 }}>
            {a.title || a.name}
          </span>
          <span className="lbl">file</span>
          <button
            type="button"
            aria-label={`Detach ${a.name}`}
            onClick={() => setStagedArtifacts((prev) => prev.filter((x) => x.artifact_id !== a.artifact_id))}
          >
            <X size={11} />
          </button>
        </span>
      ))}
    </div>
  );
}
