import { type DiffResult, api } from "@/lib/api";
import { useRef, useEffect, useState } from "react";
import type { DiffRequest } from "./diff-types";

export function useDiffDetails(request: DiffRequest, onClose: () => void) {
  const modalRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    modalRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      prev?.focus?.();
    };
  }, [onClose]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [diff, setDiff] = useState<DiffResult | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    if (request.kind === "inline") {
      setLoading(false);
      setError(undefined);
      setDiff(request.result);
      return;
    }
    setLoading(true);
    setError(undefined);
    setDiff(undefined);
    const p =
      request.kind === "files"
        ? api.diffFiles(request.spaceId, request.leftId, request.rightId)
        : request.kind === "artifacts"
          ? api.diffArtifacts(request.spaceId, request.leftId, request.rightId)
          : api.diffPlaybookRuns(request.playbookId, request.leftRunId, request.rightRunId);
    void p
      .then((res) => {
        if (!cancelled) setDiff(res);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message || "Could not load diff.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [request]);
  const leftArtifactId =
    typeof diff?.left["artifact_id"] === "string" && diff.left["artifact_id"].trim()
      ? diff.left["artifact_id"]
      : null;
  const rightArtifactId =
    typeof diff?.right["artifact_id"] === "string" && diff.right["artifact_id"].trim()
      ? diff.right["artifact_id"]
      : null;
  return { modalRef, loading, error, diff, leftArtifactId, rightArtifactId };
}
