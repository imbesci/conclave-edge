import { gridsApi } from "@/lib/grids/grids-api";
import { sha256File, collectDroppedFiles, ALLOWED_UPLOAD_EXTS } from "@/lib/grids/uploads";
import { formatBytes } from "@/lib/format/figures";
import { type Dispatch, type SetStateAction, useCallback, useState, useRef } from "react";
import { toast } from "sonner";
import type { UploadItem } from "./bulk-uploader-types";

const CONCURRENCY = 4;
const extOf = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
};
export function useUploadQueue(
  spaceId: string,
  onArtifactsAdded: (artifactIds: string[]) => void,
  setItems: Dispatch<SetStateAction<UploadItem[]>>,
) {
  const updateItem = useCallback((id: string, patch: Partial<UploadItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);
  const [busy, setBusy] = useState(false);
  const runUploadBatch = useCallback(
    async (batch: UploadItem[]) => {
      if (!batch.length) return;
      setBusy(true);
      const readyIds: string[] = [];
      const regular: UploadItem[] = [];
      const zips: UploadItem[] = [];
      for (const it of batch) {
        const ext = extOf(it.file.name);
        if (ext === ".zip") zips.push(it);
        else if (!ALLOWED_UPLOAD_EXTS.has(ext))
          updateItem(it.id, { status: "error", detail: `Unsupported file type (${ext || "none"})` });
        else if (it.file.size === 0) updateItem(it.id, { status: "error", detail: "File is empty" });
        else regular.push(it);
      }

      const toUpload: UploadItem[] = [];
      if (regular.length) {
        for (const it of regular) updateItem(it.id, { status: "checking", detail: "Checking room…" });
        const hashed: { item: UploadItem; sha: string | null }[] = [];
        for (const it of regular) hashed.push({ item: it, sha: await sha256File(it.file) });
        const knownMap = new Map<string, { artifact_id: string; name: string }>();
        const allShas = [...new Set(hashed.map((h) => h.sha).filter((s): s is string => Boolean(s)))];
        for (let i = 0; i < allShas.length; i += 200) {
          try {
            const res = await gridsApi.knownFiles(spaceId, allShas.slice(i, i + 200));
            for (const k of res.known) knownMap.set(k.sha256, k);
          } catch {}
        }
        for (const { item, sha } of hashed) {
          const hit = sha ? knownMap.get(sha) : undefined;
          if (hit) {
            updateItem(item.id, {
              status: "skipped",
              detail: "Already in room",
              artifactId: hit.artifact_id,
            });
            readyIds.push(hit.artifact_id);
          } else {
            toUpload.push(item);
          }
        }
      }

      let cursor = 0;
      const worker = async () => {
        while (cursor < toUpload.length) {
          const item = toUpload[cursor++]!;
          updateItem(item.id, { status: "uploading", detail: "Uploading…" });
          try {
            const res = await gridsApi.uploadFileBackground(spaceId, item.file, {
              skipKnown: true,
              postMessage: false,
            });
            readyIds.push(res.artifact_id);
            updateItem(item.id, {
              status: res.already_here ? "skipped" : "done",
              detail: res.already_here ? "Already in room" : "Queued to read",
              artifactId: res.artifact_id,
            });
          } catch (err) {
            updateItem(item.id, { status: "error", detail: (err as Error).message || "Upload failed" });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, toUpload.length) }, () => worker()));

      for (const z of zips) {
        updateItem(z.id, { status: "uploading", detail: "Expanding zip archive…" });
        try {
          const res = await gridsApi.uploadZip(spaceId, z.file, { skipKnown: true, postMessage: false });
          for (const u of res.uploaded) readyIds.push(u.artifact_id);
          for (const k of res.already_here) readyIds.push(k.artifact_id);
          const bits = [
            res.uploaded.length && `${res.uploaded.length} added`,
            res.already_here.length && `${res.already_here.length} already in room`,
            res.skipped.length && `${res.skipped.length} skipped`,
          ].filter(Boolean);
          updateItem(z.id, {
            status: res.uploaded.length || res.already_here.length ? "done" : "error",
            detail: bits.join(" · ") || "No supported files in zip",
            leftOut: res.skipped,
          });
        } catch (err) {
          updateItem(z.id, { status: "error", detail: (err as Error).message || "Could not expand zip" });
        }
      }

      if (readyIds.length) onArtifactsAdded([...new Set(readyIds)]);
      setBusy(false);
    },
    [spaceId, onArtifactsAdded, updateItem],
  );
  const seqRef = useRef(0);
  const enqueueFiles = useCallback(
    (files: File[]) => {
      if (!files.length) return;
      const fresh: UploadItem[] = files.map((file) => ({
        id: `up_${++seqRef.current}`,
        file,
        status: "queued",
        detail: formatBytes(file.size),
      }));
      setItems((prev) => [...fresh, ...prev]);
      void runUploadBatch(fresh);
    },
    [runUploadBatch],
  );
  const [dragging, setDragging] = useState(false);
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    try {
      const files = await collectDroppedFiles(e.dataTransfer);
      if (!files.length) return void toast.error("No files found in what you dropped.");
      enqueueFiles(files);
    } catch {
      toast.error("Could not read dropped files.");
    }
  };
  return { busy, runUploadBatch, enqueueFiles, dragging, setDragging, handleDrop };
}
