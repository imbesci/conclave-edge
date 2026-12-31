import { Upload } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type RoomDropZoneProps = {
  closed: boolean;
  onFiles: (files: FileList) => void;
  children: ReactNode;
};

export function RoomDropZone({ closed, onFiles, children }: RoomDropZoneProps) {
  const [dragOver, setDragOver] = useState(false);

  return (
    <div
      className={cn("space-shell", dragOver && "is-dragover")}
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragOver && !closed) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) onFiles(e.dataTransfer.files);
      }}
    >
      {dragOver && (
        <div className="drop-scrim">
          <div className="drop-scrim-card">
            <Upload size={24} className="text-blue-500" />
            <strong>Drop files to attach &amp; index in this space</strong>
            <span className="lbl">PDF, DOCX, XLSX, PPTX, CSV, Markdown, images</span>
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
