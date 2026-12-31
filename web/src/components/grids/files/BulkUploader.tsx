import { Cloud, FolderOpen, Upload } from "lucide-react";
import { type Dispatch, type RefObject, type SetStateAction, useRef, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { FileSourcePicker } from "../../sources/picker/FileSourcePicker";
import { useFileSources } from "../../sources/picker/useFileSources";
import { Button } from "@/components/ui/Button";
import type { UploadItem } from "./bulk-uploader-types";
import { useUploadQueue } from "./useUploadQueue";
import { UploadProgress } from "./UploadProgress";
import type { FileSource } from "@/lib/files/file-sources";

type UploadDropzoneProps = {
  sources: FileSource[];
  busy: boolean;
  enqueueFiles: (files: File[]) => void;
  dragging: boolean;
  setDragging: Dispatch<SetStateAction<boolean>>;
  handleDrop: (e: React.DragEvent) => Promise<undefined>;
  setPicking: Dispatch<SetStateAction<boolean>>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  folderInputRef: RefObject<HTMLInputElement | null>;
};

function UploadDropzone({
  sources,
  busy,
  enqueueFiles,
  dragging,
  setDragging,
  handleDrop,
  setPicking,
  fileInputRef,
  folderInputRef,
}: UploadDropzoneProps) {
  return (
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
        PDF (up to 2,000 pages), Excel (.xlsx), Word (.docx), PowerPoint (.pptx, .potx), CSV, Markdown, TXT or
        JSON — up to 100 MB each. Files already in this room are skipped automatically.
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
      <UploadDropzone
        sources={sources}
        busy={busy}
        enqueueFiles={enqueueFiles}
        dragging={dragging}
        setDragging={setDragging}
        handleDrop={handleDrop}
        setPicking={setPicking}
        fileInputRef={fileInputRef}
        folderInputRef={folderInputRef}
      />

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
