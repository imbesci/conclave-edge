import { Button } from "@/components/ui/Button";
import type { Artifact } from "@/lib/api";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { formatBytes } from "@/lib/format/figures";
import { FileText, Maximize2, Minimize2, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type ArtifactHeadProps = {
  full: boolean;
  setFull: Dispatch<SetStateAction<boolean>>;
  requestClose: () => void;
  artifact: (Artifact & { space_id: string; epoch: number; label_ids: number[] }) | undefined;
  mode: string;
};
export function ArtifactHead({ full, setFull, requestClose, artifact, mode }: ArtifactHeadProps) {
  return (
    <div className="artifact-head">
      <div style={{ minWidth: 0, flex: 1, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <FileText size={14} className="text-muted-foreground shrink-0" />
          <strong
            style={{
              fontSize: 13.5,
              minWidth: 0,
              flex: "0 1 auto",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={artifact?.title || artifact?.name}
          >
            {artifact?.title || artifact?.name || "Loading document…"}
          </strong>
        </div>
        {artifact && (
          <div className="lbl truncate" style={{ marginTop: 2 }} title={artifact.name}>
            {mode.toUpperCase()}
            {(artifact.version ?? 1) > 1 ? ` · v${artifact.version}` : ""}
            {artifact.size_bytes ? ` · ${formatBytes(artifact.size_bytes)}` : ""}
            {artifact.created_at ? (
              <span className="max-sm:hidden"> · {dateTime(artifact.created_at)}</span>
            ) : null}
          </div>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
        <Button
          size="icon"
          variant="ghost"
          className={cn(!full && "hide-sm")}
          title={full ? "Collapse view (Esc)" : "Expand view"}
          aria-label={full ? "Collapse view" : "Expand view"}
          onClick={() => setFull((v) => !v)}
        >
          {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title="Close viewer (Esc)"
          aria-label="Close artifact drawer"
          onClick={requestClose}
        >
          <X size={15} />
        </Button>
      </div>
    </div>
  );
}
