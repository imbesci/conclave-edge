import { DiagramChatCard } from "@/components/diagrams/card/DiagramCard";
import { ScenarioChatCard } from "@/components/scenarios/scenario/ScenarioCard";
import type { Artifact } from "@/lib/api";
import { isDiagramArtifact } from "@/lib/diagrams/diagrams-api";
import { isScenarioArtifact } from "@/lib/calculators/scenarios-api";
import { FileText } from "lucide-react";

export function AttachmentList({
  attachments,
  files,
  onOpenArtifact,
}: {
  attachments: unknown;
  files: Artifact[];
  onOpenArtifact?: (artifactId: string) => void;
}) {
  const items = (Array.isArray(attachments) ? attachments : []) as {
    artifact_id?: string;
    name?: string;
    title?: string;
    removed?: boolean;
  }[];
  if (!items.length) return null;
  return (
    <div className="msg-attachments">
      {items.map((att, idx) => {
        if (!att.artifact_id) return null;
        const removed = Boolean(att.removed);
        const resolved = files.find((f) => f.artifact_id === att.artifact_id) ?? (att as Artifact);
        if (isScenarioArtifact(resolved)) {
          return (
            <ScenarioChatCard
              key={`${att.artifact_id}-${idx}`}
              artifact={resolved}
              removed={removed}
              onInspectDetails={removed ? undefined : onOpenArtifact}
            />
          );
        }
        if (isDiagramArtifact(resolved))
          return (
            <DiagramChatCard
              key={`${att.artifact_id}-${idx}`}
              artifact={resolved}
              onInspectDetails={onOpenArtifact}
            />
          );
        if (removed) {
          return (
            <span key={`${att.artifact_id}-${idx}`} className="chip opacity-60">
              <FileText size={12} />
              <span>{att.title || att.name || "Attachment"} · Removed</span>
            </span>
          );
        }
        return (
          <button
            key={`${att.artifact_id}-${idx}`}
            type="button"
            className="chip"
            title={att.title || att.name || "Open attachment"}
            onClick={() => onOpenArtifact?.(att.artifact_id!)}
          >
            <FileText size={12} />
            <span>{att.title || att.name || "Open attachment"}</span>
          </button>
        );
      })}
    </div>
  );
}
