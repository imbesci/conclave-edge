import { Button } from "@/components/ui/Button";
import type { Artifact } from "@/lib/api";
import type { Dispatch, SetStateAction, RefObject, JSX } from "react";
import type { AsideTab } from "./aside-types";
import { FilesHeader } from "./FilesHeader";

type CompareFilesFormProps = {
  onCompareFiles: (leftId: string, rightId: string) => void;
  setCompareMode: Dispatch<SetStateAction<boolean>>;
  compareLeft: string;
  setCompareLeft: Dispatch<SetStateAction<string>>;
  compareRight: string;
  setCompareRight: Dispatch<SetStateAction<string>>;
  nonScenarioFiles: Artifact[];
};
export function CompareFilesForm({
  onCompareFiles,
  setCompareMode,
  compareLeft,
  setCompareLeft,
  compareRight,
  setCompareRight,
  nonScenarioFiles,
}: CompareFilesFormProps) {
  return (
    <div className="sidecard-form-card">
      <select value={compareLeft} onChange={(e) => setCompareLeft(e.target.value)} className="version-select">
        {nonScenarioFiles.map((f) => (
          <option key={f.artifact_id} value={f.artifact_id}>
            {f.title || f.name}
            {f.version ? ` (v${f.version})` : ""}
          </option>
        ))}
      </select>
      <select
        value={compareRight}
        onChange={(e) => setCompareRight(e.target.value)}
        className="version-select"
      >
        {nonScenarioFiles.map((f) => (
          <option key={f.artifact_id} value={f.artifact_id}>
            {f.title || f.name}
            {f.version ? ` (v${f.version})` : ""}
          </option>
        ))}
      </select>
      <Button
        size="sm"
        variant="accent"
        disabled={!compareLeft || !compareRight || compareLeft === compareRight}
        onClick={() => {
          onCompareFiles(compareLeft, compareRight);
          setCompareMode(false);
        }}
      >
        Compare selected
      </Button>
    </div>
  );
}
type FilesListProps = {
  setTab: (next: AsideTab) => void;
  tabRefs: RefObject<Record<AsideTab, HTMLButtonElement | null>>;
  latestFiles: Artifact[];
  renderFileRow: (f: Artifact) => JSX.Element;
  shownFiles: Artifact[];
  moreCount: number;
};
export function FilesList({
  setTab,
  tabRefs,
  latestFiles,
  renderFileRow,
  shownFiles,
  moreCount,
}: FilesListProps) {
  return (
    <div className="sidecard-list">
      {shownFiles.map(renderFileRow)}
      {moreCount > 0 && (
        <button
          type="button"
          className="sidecard-more-btn"
          onClick={() => {
            setTab("files");
            window.requestAnimationFrame(() => tabRefs.current.files?.focus());
          }}
        >
          View all {latestFiles.length} files →
        </button>
      )}
    </div>
  );
}
type FilesSectionProps = {
  onCompareFiles: (leftId: string, rightId: string) => void;
  onUploadFiles: (files: FileList) => void;
  closed: boolean;
  canDiff: boolean;
  setTab: (next: AsideTab) => void;
  tabRefs: RefObject<Record<AsideTab, HTMLButtonElement | null>>;
  nonScenarioFiles: Artifact[];
  latestFiles: Artifact[];
  renderFileRow: (f: Artifact) => JSX.Element;
  compareMode: boolean;
  setCompareMode: Dispatch<SetStateAction<boolean>>;
  compareLeft: string;
  setCompareLeft: Dispatch<SetStateAction<string>>;
  compareRight: string;
  setCompareRight: Dispatch<SetStateAction<string>>;
  limit: number | undefined;
  shownFiles: Artifact[];
  moreCount: number;
};
export function FilesSection({
  onCompareFiles,
  onUploadFiles,
  closed,
  canDiff,
  setTab,
  tabRefs,
  nonScenarioFiles,
  latestFiles,
  renderFileRow,
  compareMode,
  setCompareMode,
  compareLeft,
  setCompareLeft,
  compareRight,
  setCompareRight,
  limit,
  shownFiles,
  moreCount,
}: FilesSectionProps) {
  return (
    <section className="sidecard-sec" data-testid="conclave-aside-files" aria-label="Files">
      <FilesHeader
        onUploadFiles={onUploadFiles}
        closed={closed}
        canDiff={canDiff}
        compareMode={compareMode}
        setCompareMode={setCompareMode}
        compareLeft={compareLeft}
        setCompareLeft={setCompareLeft}
        compareRight={compareRight}
        setCompareRight={setCompareRight}
        nonScenarioFiles={nonScenarioFiles}
        limit={limit}
      />

      {canDiff && compareMode && nonScenarioFiles.length >= 2 && (
        <CompareFilesForm
          onCompareFiles={onCompareFiles}
          setCompareMode={setCompareMode}
          compareLeft={compareLeft}
          setCompareLeft={setCompareLeft}
          compareRight={compareRight}
          setCompareRight={setCompareRight}
          nonScenarioFiles={nonScenarioFiles}
        />
      )}

      {shownFiles.length > 0 ? (
        <FilesList
          setTab={setTab}
          tabRefs={tabRefs}
          latestFiles={latestFiles}
          renderFileRow={renderFileRow}
          shownFiles={shownFiles}
          moreCount={moreCount}
        />
      ) : (
        <div className="sidecard-empty">
          {closed ? "No files in this room." : "Drop files here or tap + to add sources."}
        </div>
      )}
    </section>
  );
}
