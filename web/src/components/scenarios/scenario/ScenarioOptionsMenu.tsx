import { Menu, MenuItem } from "@/components/ui/Menu";
import type { AppRoute } from "@/lib/navigation/route-types";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type ScenarioDetail } from "@/lib/calculators/scenario-types";
import { BookmarkPlus, Calculator, Check, Copy, Edit3, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { toast } from "sonner";
import { useCaseActions } from "./hooks/useCaseActions";

type ScenarioOptionsMenuProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  canUserAuthor: boolean;
  detail: ScenarioDetail;
  copiedLink: boolean;
  setTemplateModalOpen: Dispatch<SetStateAction<boolean>>;
  hasChanges: boolean;
  resetToBase: () => void;
  openSaveModal: (mode: "case" | "base") => void;
  saving: boolean;
  caseActions: ReturnType<typeof useCaseActions>;
  canEdit: boolean;
  canRemove: boolean;
};

export function ScenarioOptionsMenu({
  navigate,
  canUserAuthor,
  detail,
  copiedLink,
  setTemplateModalOpen,
  hasChanges,
  resetToBase,
  openSaveModal,
  saving,
  caseActions,
  canEdit,
  canRemove,
}: ScenarioOptionsMenuProps) {
  const { removing, handleRemoveFromRoom, handleCopyLink } = caseActions;

  return (
    <Menu label="More for this calculator" align="end" triggerClassName="head-icon-btn">
      {canEdit && (
        <MenuItem
          className="ws-show-xs hidden max-[480px]:flex"
          icon={<BookmarkPlus size={14} />}
          onClick={() => openSaveModal("case")}
        >
          Save case
        </MenuItem>
      )}
      <MenuItem
        className="ws-show-md hidden max-sm:flex"
        icon={<RotateCcw size={14} />}
        disabled={!hasChanges}
        onClick={resetToBase}
      >
        Reset inputs
      </MenuItem>
      <MenuItem
        className="ws-show-md hidden max-[900px]:flex"
        icon={copiedLink ? <Check size={14} /> : <Copy size={14} />}
        onClick={() => void handleCopyLink()}
      >
        {copiedLink ? "Copied link" : "Share link"}
      </MenuItem>
      {canEdit && canUserAuthor && (
        <MenuItem
          icon={<Edit3 size={14} />}
          onClick={() => navigate({ view: "calculator-builder", scenarioId: detail.scenario_id })}
        >
          Edit model &amp; formulas
        </MenuItem>
      )}
      {canUserAuthor && (
        <MenuItem
          icon={<BookmarkPlus size={14} />}
          onClick={() =>
            void calculatorLibraryApi
              .create({ from_scenario_id: detail.scenario_id })
              .then((created) => {
                toast.success(`Saved personal copy "${created.title}" to My Calculators`);
                navigate({ view: "calculator-builder", calcId: created.calc_id });
              })
              .catch((err) => toast.error((err as Error).message || "Could not save copy to My Calculators."))
          }
        >
          Save copy to My Calculators
        </MenuItem>
      )}
      <MenuItem icon={<Plus size={14} />} onClick={() => setTemplateModalOpen(true)}>
        New from library
      </MenuItem>
      <MenuItem icon={<Calculator size={14} />} onClick={() => navigate({ view: "scenarios" })}>
        All calculators
      </MenuItem>
      {canRemove && (
        <MenuItem
          icon={<Trash2 size={14} />}
          className="text-[var(--alert-ink)]"
          disabled={removing || saving}
          onClick={() => void handleRemoveFromRoom()}
        >
          {removing ? "Removing…" : "Remove from space"}
        </MenuItem>
      )}
    </Menu>
  );
}
