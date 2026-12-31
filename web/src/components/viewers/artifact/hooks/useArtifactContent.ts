import type { DrawerTab } from "@/components/viewers/artifact/artifact-types";
import { type ArtifactDetail, api } from "@/lib/api";
import { type Dispatch, type SetStateAction, type RefObject, useState, useEffect } from "react";
import { toast } from "sonner";
import { effectiveRenderMode } from "../artifact-helpers";

type UseArtifactContentOptions = {
  artifactId: string;
  detail: ArtifactDetail | undefined;
  loadedText: string | null;
  setLoadedText: Dispatch<SetStateAction<string | null>>;
  loadSeqRef: RefObject<number>;
  tab: DrawerTab;
  setTextInexact: Dispatch<SetStateAction<boolean>>;
  blobUrl: string | null;
  setBlobUrl: Dispatch<SetStateAction<string | null>>;
};
export function useArtifactContent({
  artifactId,
  detail,
  loadedText,
  setLoadedText,
  loadSeqRef,
  tab,
  setTextInexact,
  blobUrl,
  setBlobUrl,
}: UseArtifactContentOptions) {
  const loadedArtifact = detail?.artifact;
  const [failedContentId, setFailedContentId] = useState<string | null>(null);
  const [contentTry, setContentTry] = useState(0);
  const [contentLoading, setContentLoading] = useState(false);
  useEffect(() => {
    const art = loadedArtifact;
    if (!art || art.artifact_id !== artifactId) return;
    const m = effectiveRenderMode(art);
    if (m === "docx" || m === "xlsx" || m === "pptx" || m === "pdf") return;
    const isBinaryPreview = m === "image";
    if (isBinaryPreview && tab !== "preview") return;
    if (!isBinaryPreview && tab === "extracted") return;
    if (
      art.inline_content != null &&
      ["chart", "diagram", "mermaid", "html", "svg", "markdown", "csv", "json", "text"].includes(m)
    ) {
      return;
    }
    if (
      !["chart", "diagram", "mermaid", "html", "svg", "markdown", "csv", "json", "text", "image"].includes(m)
    ) {
      return;
    }
    if (isBinaryPreview ? blobUrl : loadedText !== null) return;

    const seq = loadSeqRef.current;
    let wanted = true;
    const current = () => wanted && loadSeqRef.current === seq;
    setContentLoading(true);
    setFailedContentId(null);
    void (async () => {
      try {
        const { bytes, contentType } = await api.artifactBytes(art.artifact_id);
        if (!current()) return;
        if (isBinaryPreview) {
          const mime = art.mime_type || contentType || "image/png";
          setBlobUrl(URL.createObjectURL(new Blob([bytes], { type: mime })));
        } else {
          try {
            setLoadedText(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
          } catch {
            setLoadedText(new TextDecoder("utf-8").decode(bytes));
            setTextInexact(true);
          }
        }
      } catch (err) {
        if (!current()) return;
        setFailedContentId(art.artifact_id);
        toast.error((err as Error).message || "Could not load file preview.");
      } finally {
        if (current()) setContentLoading(false);
      }
    })();

    return () => {
      wanted = false;
      setContentLoading(false);
    };
  }, [artifactId, loadedArtifact, tab, blobUrl, loadedText, contentTry]);
  useEffect(() => {
    if (!blobUrl) return;
    return () => URL.revokeObjectURL(blobUrl);
  }, [blobUrl]);
  return { failedContentId, setContentTry, contentLoading };
}
