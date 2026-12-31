import type { Artifact } from "@/lib/api";
import { cn } from "@/lib/utils";
import { GitCompare, Plus } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type FilesHeaderProps = {
  onUploadFiles: (files: FileList) => void;
  closed: boolean;
  canDiff: boolean;
  compareMode: boolean;
  setCompareMode: Dispatch<SetStateAction<boolean>>;
  compareLeft: string;
  setCompareLeft: Dispatch<SetStateAction<string>>;
  compareRight: string;
  setCompareRight: Dispatch<SetStateAction<string>>;
  nonScenarioFiles: Artifact[];
  limit: number | undefined;
};
export function FilesHeader({
  onUploadFiles,
  closed,
  canDiff,
  compareMode,
  setCompareMode,
  compareLeft,
  setCompareLeft,
  compareRight,
  setCompareRight,
  nonScenarioFiles,
  limit,
}: FilesHeaderProps) {
  return (
    <div className="sidecard-head">
      <span className="sidecard-title">{limit ? "Active sources" : "Files"}</span>
      <div className="sidecard-head-acts">
        {canDiff && nonScenarioFiles.length >= 2 && (
          <button
            type="button"
            className={cn("icon-tiny", compareMode && "is-on")}
            title="Compare two files"
            aria-label="Compare two files"
            onClick={() => {
              setCompareMode((m) => !m);
              if (!compareLeft && nonScenarioFiles[0]) setCompareLeft(nonScenarioFiles[0].artifact_id);
              if (!compareRight && nonScenarioFiles[1]) setCompareRight(nonScenarioFiles[1].artifact_id);
            }}
          >
            <GitCompare size={13} />
          </button>
        )}
        {!closed && (
          <label className="icon-tiny" title="Upload files" aria-label="Upload files">
            <Plus size={14} />
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) onUploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>
    </div>
  );
}
