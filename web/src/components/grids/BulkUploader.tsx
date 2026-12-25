import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  FolderOpen,
  Loader2,
  RefreshCw,
  Upload,
} from "lucide-react";
import { Fragment, useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import {
  ALLOWED_UPLOAD_EXTS,
  collectDroppedFiles,
  gridsApi,
  sha256File,
} from "@/lib/grids";
import { cn, formatBytes } from "@/lib/utils";
import { FileSourcePicker } from "../sources/FileSourcePicker";
import { useFileSources } from "../sources/useFileSources";
import { Badge, Button } from "../ui/primitives";

type QueueStatus = "queued" | "checking" | "uploading" | "done" | "skipped" | "error";

type UploadItem = {
  id: string;
  file: File;
  status: QueueStatus;
  detail: string;
  artifactId?: string;
  /** Files inside a zip that weren't added, and why. */
  leftOut?: { name: string; reason: string }[];
};

type BulkUploaderProps = {
  spaceId: string;
  onArtifactsAdded: (artifactIds: string[]) => void;
};

const CONCURRENCY = 4;

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

export function BulkUploader({ spaceId, onArtifactsAdded }: BulkUploaderProps) {
  const [dragging, setDragging] = useState(false);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [busy, setBusy] = useState(false);
  const { sources, reload } = useFileSources();
  const [picking, setPicking] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);

  const updateItem = useCallback((id: string, patch: Partial<UploadItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const runUploadBatch = useCallback(
    async (batch: UploadItem[]) => {
      if (!batch.length) return;
      setBusy(true);
      const readyIds: string[] = [];

      // Split zips vs regular files; pre-check regular files for duplicates in the room.
      const regular: UploadItem[] = [];
      const zips: UploadItem[] = [];
      for (const it of batch) {
        const ext = extOf(it.file.name);
        if (ext === ".zip") {
          zips.push(it);
        } else if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
          updateItem(it.id, { status: "error", detail: `Unsupported file type (${ext || "none"})` });
        } else if (it.file.size === 0) {
          updateItem(it.id, { status: "error", detail: "File is empty" });
        } else {
          regular.push(it);
        }
      }

      // Hash regular files in chunks of 100 and ask core which are already in the room.
      const toUpload: UploadItem[] = [];
      if (regular.length) {
        for (const it of regular) updateItem(it.id, { status: "checking", detail: "Checking room…" });
        const hashed: { item: UploadItem; sha: string | null }[] = [];
        for (const it of regular) {
          hashed.push({ item: it, sha: await sha256File(it.file) });
        }
        const knownMap = new Map<string, { artifact_id: string; name: string }>();
        const allShas = [...new Set(hashed.map((h) => h.sha).filter((s): s is string => Boolean(s)))];
        for (let i = 0; i < allShas.length; i += 200) {
          try {
            const res = await gridsApi.knownFiles(spaceId, allShas.slice(i, i + 200));
            for (const k of res.known) knownMap.set(k.sha256, k);
          } catch {
            // Fall back to server-side skip_known during upload
          }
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

      // Upload up to CONCURRENCY files in parallel.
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
            updateItem(item.id, {
              status: "error",
              detail: (err as Error).message || "Upload failed",
            });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, toUpload.length) }, () => worker()));

      // Expand any .zip archives sequentially (server enforces per-entry limits).
      for (const z of zips) {
        updateItem(z.id, { status: "uploading", detail: "Expanding zip archive…" });
        try {
          const res = await gridsApi.uploadZip(spaceId, z.file, { skipKnown: true, postMessage: false });
          for (const u of res.uploaded) readyIds.push(u.artifact_id);
          for (const k of res.already_here) readyIds.push(k.artifact_id);
          const bits: string[] = [];
          if (res.uploaded.length) bits.push(`${res.uploaded.length} added`);
          if (res.already_here.length) bits.push(`${res.already_here.length} already in room`);
          if (res.skipped.length) bits.push(`${res.skipped.length} skipped`);
          updateItem(z.id, {
            status: res.uploaded.length || res.already_here.length ? "done" : "error",
            detail: bits.join(" · ") || "No supported files in zip",
            leftOut: res.skipped,
          });
        } catch (err) {
          updateItem(z.id, { status: "error", detail: (err as Error).message || "Could not expand zip" });
        }
      }

      if (readyIds.length) {
        onArtifactsAdded([...new Set(readyIds)]);
      }
      setBusy(false);
    },
    [spaceId, onArtifactsAdded, updateItem],
  );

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

  const retryFailed = () => {
    const failed = items.filter((it) => it.status === "error");
    if (!failed.length) return;
    void runUploadBatch(failed);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    try {
      const files = await collectDroppedFiles(e.dataTransfer);
      if (!files.length) {
        toast.error("No files found in what you dropped.");
        return;
      }
      enqueueFiles(files);
    } catch {
      toast.error("Could not read dropped files.");
    }
  };

  const doneCount = items.filter((i) => i.status === "done" || i.status === "skipped").length;
  const errCount = items.filter((i) => i.status === "error").length;
  const pct = items.length ? Math.round(((doneCount + errCount) / items.length) * 100) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div
        className={cn("bulk-dropzone", dragging && "dragging")}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => void handleDrop(e)}
      >
        <Upload size={20} style={{ color: "var(--muted-text)" }} />
        <div style={{ fontSize: 13.5, fontWeight: 500, color: "var(--text)" }}>
          Drag in files, a whole folder, or a .zip archive
        </div>
        <div className="lbl" style={{ maxWidth: 480 }}>
          PDF (up to 2,000 pages), Excel (.xlsx), Word (.docx), PowerPoint (.pptx), CSV, Markdown, TXT or JSON — up to
          100 MB each. Files already in this room are skipped automatically.
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center", marginTop: 4 }}>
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
          accept=".pdf,.xlsx,.docx,.pptx,.csv,.md,.txt,.json,.zip"
          style={{ display: "none" }}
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
          style={{ display: "none" }}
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
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span className="lbl">
              {doneCount} of {items.length} file{items.length === 1 ? "" : "s"} ready
              {errCount > 0 ? ` · ${errCount} failed` : ""}
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              {errCount > 0 && !busy && (
                <Button size="sm" variant="outline" onClick={retryFailed}>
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
          <div className="grid-progress-track">
            <div className={cn("grid-progress-fill", pct === 100 && errCount === 0 && "done")} style={{ width: `${pct}%` }} />
          </div>
          <div className="bulk-queue">
            {items.map((it) => (
              <Fragment key={it.id}>
              <div className="bulk-queue-row">
                <span className="bulk-queue-name" title={it.file.name}>
                  {it.file.name}
                </span>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  {(it.status === "uploading" || it.status === "checking") && (
                    <Loader2 size={12} className="animate-spin" style={{ color: "var(--brand-accent)" }} />
                  )}
                  {it.status === "done" && <CheckCircle2 size={12} style={{ color: "var(--ok)" }} />}
                  {it.status === "skipped" && <Badge variant="secondary">Skipped</Badge>}
                  {it.status === "error" && <AlertTriangle size={12} style={{ color: "var(--alert-ink)" }} />}
                  <span
                    className="lbl"
                    style={{
                      color: it.status === "error" ? "var(--alert-ink)" : undefined,
                      maxWidth: 220,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={it.detail}
                  >
                    {it.detail}
                  </span>
                </div>
              </div>
              {it.leftOut && it.leftOut.length > 0 && (
                <details className="bulk-left-out">
                  <summary>
                    {it.leftOut.length} file{it.leftOut.length === 1 ? "" : "s"} in this zip not added
                  </summary>
                  <ul>
                    {it.leftOut.map((f, i) => (
                      <li key={`${f.name}-${i}`}>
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
      )}
    </div>
  );
}
