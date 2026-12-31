import { AlertTriangle, CheckCircle2, Cloud, FolderOpen, Loader2, RefreshCw, Upload } from "lucide-react";
import { type Dispatch, Fragment, type SetStateAction, useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import { ALLOWED_UPLOAD_EXTS, collectDroppedFiles, gridsApi, sha256File } from "@/lib/grids";
import { cn, formatBytes } from "@/lib/utils";
import { FileSourcePicker } from "../sources/FileSourcePicker";
import { useFileSources } from "../sources/useFileSources";
import { Badge, Button } from "../ui/primitives";
import { ProgressBar, QUEUE_BOX, QUEUE_ROW } from "./ui";

type QueueStatus = "queued" | "checking" | "uploading" | "done" | "skipped" | "error";

type UploadItem = {
  id: string;
  file: File;
  status: QueueStatus;
  detail: string;
  artifactId?: string;
  leftOut?: { name: string; reason: string }[];
};

const CONCURRENCY = 4;
const extOf = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
};

function useUploadQueue(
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

type UploadProgressProps = {
  items: UploadItem[];
  setItems: Dispatch<SetStateAction<UploadItem[]>>;
  busy: boolean;
  runUploadBatch: (batch: UploadItem[]) => Promise<void>;
  doneCount: number;
  errCount: number;
  pct: number;
};

function UploadProgress({
  items,
  setItems,
  busy,
  runUploadBatch,
  doneCount,
  errCount,
  pct,
}: UploadProgressProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="lbl">
          {doneCount} of {items.length} file{items.length === 1 ? "" : "s"} ready
          {errCount > 0 ? ` · ${errCount} failed` : ""}
        </span>
        <div className="flex gap-1.5">
          {errCount > 0 && !busy && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void runUploadBatch(items.filter((it) => it.status === "error"))}
            >
              <RefreshCw size={12} /> Retry failed ({errCount})
            </Button>
          )}
          {!busy && (
            <Button size="sm" variant="ghost" onClick={() => setItems([])}>
              Clear list
            </Button>
          )}
        </div>
      </div>
      <ProgressBar pct={pct} done={pct === 100 && errCount === 0} />
      <div className={QUEUE_BOX}>
        {items.map((it) => (
          <Fragment key={it.id}>
            <div className={QUEUE_ROW}>
              <span className="min-w-0 flex-1 truncate text-[var(--text)]" title={it.file.name}>
                {it.file.name}
              </span>
              <div className="inline-flex items-center gap-1.5 shrink-0">
                {(it.status === "uploading" || it.status === "checking") && (
                  <Loader2 size={12} className="animate-spin text-[var(--brand-accent)]" />
                )}
                {it.status === "done" && <CheckCircle2 size={12} className="text-[var(--ok)]" />}
                {it.status === "skipped" && <Badge variant="secondary">Skipped</Badge>}
                {it.status === "error" && <AlertTriangle size={12} className="text-[var(--alert-ink)]" />}
                <span
                  className={cn(
                    "lbl max-w-[220px] truncate",
                    it.status === "error" && "!text-[var(--alert-ink)]",
                  )}
                  title={it.detail}
                >
                  {it.detail}
                </span>
              </div>
            </div>
            {it.leftOut && it.leftOut.length > 0 && (
              <details className="px-2.5 pt-1 pb-2 text-xs text-[var(--muted-text)]">
                <summary>
                  {it.leftOut.length} file{it.leftOut.length === 1 ? "" : "s"} in this zip not added
                </summary>
                <ul className="mt-1.5 mb-0 pl-[18px]">
                  {it.leftOut.map((f, i) => (
                    <li key={`${f.name}-${i}`} className="[overflow-wrap:anywhere]">
                      <b>{f.name}</b>: {f.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

export function BulkUploader({
  spaceId,
  onArtifactsAdded,
}: {
  spaceId: string;
  onArtifactsAdded: (artifactIds: string[]) => void;
}) {
  const { sources, reload } = useFileSources();
  const [items, setItems] = useState<UploadItem[]>([]);
  const { busy, runUploadBatch, enqueueFiles, dragging, setDragging, handleDrop } = useUploadQueue(
    spaceId,
    onArtifactsAdded,
    setItems,
  );
  const doneCount = items.filter((i) => i.status === "done" || i.status === "skipped").length;
  const errCount = items.filter((i) => i.status === "error").length;
  const pct = items.length ? Math.round(((doneCount + errCount) / items.length) * 100) : 0;
  const [picking, setPicking] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2.5">
      <div
        className={cn(
          "border-[1.5px] border-dashed rounded-[10px] px-4 py-5 text-center flex flex-col items-center gap-2 transition-colors",
          dragging
            ? "border-[var(--brand-accent)] bg-[var(--accent-bg)]"
            : "border-[var(--line-strong)] bg-[var(--surface-subtle)]",
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => void handleDrop(e)}
      >
        <Upload size={20} className="text-[var(--muted-text)]" />
        <div className="text-[13.5px] font-medium text-[var(--text)]">
          Drag in files, a whole folder, or a .zip archive
        </div>
        <div className="lbl max-w-[480px]">
          PDF (up to 2,000 pages), Excel (.xlsx), Word (.docx), PowerPoint (.pptx, .potx), CSV, Markdown, TXT
          or JSON — up to 100 MB each. Files already in this room are skipped automatically.
        </div>
        <div className="flex gap-2 flex-wrap justify-center mt-1">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => fileInputRef.current?.click()}>
            <Upload size={13} /> Choose files / .zip
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => folderInputRef.current?.click()}>
            <FolderOpen size={13} /> Choose folder
          </Button>
          {sources.length > 0 && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setPicking(true)}>
              <Cloud size={13} /> {sources.length === 1 ? sources[0]!.name : "Other places"}
            </Button>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.xlsx,.docx,.pptx,.potx,.csv,.md,.txt,.json,.zip"
          className="hidden"
          onChange={(e) => {
            enqueueFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          webkitdirectory=""
          className="hidden"
          onChange={(e) => {
            enqueueFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>

      {picking && (
        <FileSourcePicker
          many
          spaceId={spaceId}
          sources={sources}
          onSourcesChanged={reload}
          onClose={() => setPicking(false)}
          onBrought={(files) => {
            onArtifactsAdded([...new Set(files.map((f) => f.artifact_id))]);
            const here = files.filter((f) => f.already_here).length;
            const added = files.length - here;
            toast.success(
              [added && `${added} added`, here && `${here} already in the room`].filter(Boolean).join(", "),
            );
          }}
        />
      )}

      {items.length > 0 && (
        <UploadProgress
          items={items}
          setItems={setItems}
          busy={busy}
          runUploadBatch={runUploadBatch}
          doneCount={doneCount}
          errCount={errCount}
          pct={pct}
        />
      )}
    </div>
  );
}
