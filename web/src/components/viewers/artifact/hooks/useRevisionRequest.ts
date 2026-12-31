import type { DrawerTab } from "@/components/viewers/artifact/artifact-types";
import type { EmbeddedDiagramPanelHandle } from "@/components/diagrams/card/EmbeddedDiagramPanel";
import { type Artifact, type ArtifactComment, api } from "@/lib/api";
import { triggerBlobDownload } from "@/lib/diagrams/diagrams-api";
import { type SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { ReviewRole } from "@/lib/review/review-types";
import { type RefObject, type Dispatch, type SetStateAction, useState, useRef } from "react";
import { toast } from "sonner";
import type { MermaidDiagramHandle } from "../../mermaid/MermaidDiagram";

type UseRevisionRequestOptions = {
  spaceId: string;
  artifactId: string;
  onRevised: ((ev: { task_id: string }) => void) | undefined;
  selectedDiagramElements: SelectedDiagramElement[];
  embeddedDiagramRef: RefObject<EmbeddedDiagramPanelHandle | null>;
  tab: DrawerTab;
  artifact: (Artifact & { space_id: string; epoch: number; label_ids: number[] }) | undefined;
  openComments: ArtifactComment[];
  mode: string;
  setReviseOpen: Dispatch<SetStateAction<boolean>>;
  revisePrompt: string;
  setRevisePrompt: Dispatch<SetStateAction<string>>;
  reviseRole: ReviewRole;
  includeComments: boolean;
};

export function useRevisionRequest({
  spaceId,
  artifactId,
  onRevised,
  selectedDiagramElements,
  embeddedDiagramRef,
  tab,
  artifact,
  openComments,
  mode,
  setReviseOpen,
  revisePrompt,
  setRevisePrompt,
  reviseRole,
  includeComments,
}: UseRevisionRequestOptions) {
  const [revising, setRevising] = useState(false);
  const [scopeDiagramSelection, setScopeDiagramSelection] = useState(true);
  const submitRevision = async (instructionOverride?: string) => {
    const rawInstruction = (instructionOverride ?? revisePrompt).trim();
    if (!rawInstruction || revising) return;
    const liveSelected =
      mode === "diagram"
        ? (embeddedDiagramRef.current?.getSelectedElements() ?? selectedDiagramElements)
        : [];
    const chosen =
      mode === "diagram" && scopeDiagramSelection && liveSelected.length > 0
        ? liveSelected.slice(0, 50)
        : undefined;
    setRevising(true);
    try {
      const res = await api.reviseArtifactWithAgent(spaceId, artifactId, {
        instruction: rawInstruction,
        role: reviseRole,
        include_open_comments: includeComments && openComments.length > 0,
        ...(chosen ? { selected_elements: chosen } : {}),
      });
      setRevisePrompt("");
      setReviseOpen(false);
      toast.success("Revision started");
      onRevised?.(res);
    } catch (err) {
      toast.error((err as Error).message || "Could not start revision");
    } finally {
      setRevising(false);
    }
  };
  const mermaidRef = useRef<MermaidDiagramHandle>(null);
  const handleDownloadVisual = async (fmt: "png" | "jpeg") => {
    if (!artifact) return;
    if (tab !== "preview") {
      toast.info("Switch to Preview to export this diagram as an image.");
      return;
    }
    const baseSlug =
      (artifact.title || artifact.name || "diagram")
        .replace(/\.[^.]+$/, "")
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^-|-$/g, "") || "diagram";
    const ext = fmt === "jpeg" ? "jpg" : "png";
    try {
      const blob =
        mode === "diagram"
          ? fmt === "jpeg"
            ? await embeddedDiagramRef.current?.exportJpegBlob()
            : await embeddedDiagramRef.current?.exportPngBlob()
          : fmt === "jpeg"
            ? await mermaidRef.current?.exportJpegBlob()
            : await mermaidRef.current?.exportPngBlob();
      if (!blob) {
        toast.error("Diagram preview is not ready to export yet.");
        return;
      }
      triggerBlobDownload(blob, `${baseSlug}.${ext}`);
    } catch (err) {
      toast.error((err as Error).message || `Could not export ${fmt.toUpperCase()}.`);
    }
  };
  return {
    revising,
    scopeDiagramSelection,
    setScopeDiagramSelection,
    submitRevision,
    mermaidRef,
    handleDownloadVisual,
  };
}
