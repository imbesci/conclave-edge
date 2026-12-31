import { Menu, MenuItem } from "@/components/ui/Menu";
import { confirmDialog } from "@/lib/interface/confirm";
import { gridsApi } from "@/lib/grids/grids-api";
import { type GridDetail, type GridQuestion, type QuestionSet } from "@/lib/grids/grid-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { Bookmark, Download, ExternalLink, FilePlus, Plus, RefreshCw } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { emptyQuestion } from "../questions/QuestionListBuilder";
import { useGridActions } from "./hooks/useGridActions";
import { useGridRemovals } from "./hooks/useGridRemovals";

type GridOptionsMenuProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  setSaveSetOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  gridActions: ReturnType<typeof useGridActions>;
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  setNewColDraft: Dispatch<SetStateAction<GridQuestion>>;
  gridRemovals: ReturnType<typeof useGridRemovals>;
  setQuestionSets: Dispatch<SetStateAction<QuestionSet[]>>;
  canSaveExport: boolean;
};

type AskAgainItemsProps = {
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
};

function AskAgainItems({ handleAskAgain }: AskAgainItemsProps) {
  return (
    <>
      <MenuItem icon={<RefreshCw size={14} />} onClick={() => void handleAskAgain({ only: "failed" })}>
        Ask failed cells again
      </MenuItem>
      <MenuItem icon={<RefreshCw size={14} />} onClick={() => void handleAskAgain({ only: "flagged" })}>
        Ask flagged cells again
      </MenuItem>
      <MenuItem icon={<RefreshCw size={14} />} onClick={() => void handleAskAgain({ only: "not_stated" })}>
        Ask “Not stated” cells again
      </MenuItem>
      <MenuItem
        icon={<RefreshCw size={14} />}
        onClick={async () => {
          if (
            await confirmDialog({
              title: "Ask every cell in this grid again?",
              body: "Cells a person corrected are kept.",
              confirm: "Ask again",
            })
          ) {
            void handleAskAgain({ only: "all" });
          }
        }}
      >
        Ask all cells again
      </MenuItem>
    </>
  );
}

export function GridOptionsMenu({
  navigate,
  setAddFilesOpen,
  setAddColOpen,
  setSaveSetOpen,
  grid,
  gridActions,
  setPickedArtifacts,
  setNewColDraft,
  gridRemovals,
  setQuestionSets,
  canSaveExport,
}: GridOptionsMenuProps) {
  const { handleAskAgain, exporting, handleExport } = gridActions;
  const { setSaveSetName, setSaveSetDesc, setSaveSetShare } = gridRemovals;

  return (
    <Menu
      label="More for this data room"
      align="end"
      className="max-[680px]:order-last"
      triggerClassName="head-icon-btn"
    >
      {grid.can_ask && (
        <MenuItem
          className="hidden max-[680px]:flex"
          icon={<FilePlus size={14} />}
          onClick={() => {
            setPickedArtifacts([]);
            setAddFilesOpen(true);
          }}
        >
          Add files
        </MenuItem>
      )}
      {grid.can_ask && (
        <MenuItem
          className="hidden max-[680px]:flex"
          icon={<Plus size={14} />}
          onClick={() => {
            setNewColDraft(emptyQuestion());
            setAddColOpen(true);
            void gridsApi
              .listQuestionSets()
              .then(setQuestionSets)
              .catch(() => undefined);
          }}
        >
          Add question
        </MenuItem>
      )}
      <MenuItem
        className="hidden max-[680px]:flex"
        icon={<Download size={14} />}
        disabled={exporting}
        onClick={() => void handleExport()}
      >
        {exporting ? "Exporting…" : canSaveExport ? "Export Excel" : "Download Excel"}
      </MenuItem>
      {grid.can_ask && <AskAgainItems handleAskAgain={handleAskAgain} />}
      <MenuItem
        icon={<ExternalLink size={14} />}
        onClick={() => navigate({ view: "space", spaceId: grid.space_id })}
      >
        Open {grid.space_name}
      </MenuItem>
      <MenuItem
        icon={<Bookmark size={14} />}
        title="Reuse these questions in another data room"
        onClick={() => {
          setSaveSetName(`${grid.title} questions`);
          setSaveSetDesc("");
          setSaveSetShare(false);
          setSaveSetOpen(true);
        }}
      >
        Save questions as a set
      </MenuItem>
    </Menu>
  );
}
