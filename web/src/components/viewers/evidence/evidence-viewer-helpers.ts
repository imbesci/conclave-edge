import type { EvidenceRef } from "@/lib/api";
import { CLOSE_EVIDENCE_EVENT } from "./evidence-viewer-types";

export function closeEvidencePanel(opts?: { force?: boolean }): boolean {
  if (typeof window === "undefined") return true;
  const ev = new CustomEvent<{ force?: boolean }>(CLOSE_EVIDENCE_EVENT, {
    cancelable: true,
    detail: opts,
  });
  return window.dispatchEvent(ev);
}
export function fileOf(e: EvidenceRef): string | null {
  if (e.artifact_id) return e.artifact_id;
  if ((e.server === "room_files" || e.server === "artifacts") && e.object_ref.startsWith("art_"))
    return e.object_ref.split("#")[0]!;
  return null;
}
