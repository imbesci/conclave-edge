import { Bot, Calculator, Loader2, Plus } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { toast } from "sonner";

import type { Space } from "@/lib/api";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/rooms/default-space";
import { useFeature } from "@/lib/account/feature-flags";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type LibraryCalculatorSummary } from "@/lib/calculators/library-types";
import { navigateToScenario } from "@/lib/calculators/scenarios-api";
import { cn } from "@/lib/utils";
import { Input } from "../../ui/Input";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { ScDialog } from "../shared/ScDialog";
import { ScField } from "../shared/ScField";
import { SC_DIR_CARD } from "../shared/scenario-styles";

type TemplatePickerDialogProps = {
  spaceId: string | undefined;
  onClose: () => void;
  canUserAuthor: boolean;
  memberSpaces: Space[];
  targetSpaceId: string;
  setTargetSpaceId: Dispatch<SetStateAction<string>>;
  calculators: LibraryCalculatorSummary[];
  loading: boolean;
  error: string | null;
  selectedId: string;
  setSelectedId: Dispatch<SetStateAction<string>>;
  activeSpace: string;
  customTitle: string;
  setCustomTitle: Dispatch<SetStateAction<string>>;
  creating: boolean;
  handleStart: () => Promise<void>;
};

type TemplateGridProps = {
  spaceId: string | undefined;
  onClose: () => void;
  canUserAuthor: boolean;
  memberSpaces: Space[];
  targetSpaceId: string;
  setTargetSpaceId: Dispatch<SetStateAction<string>>;
  calculators: LibraryCalculatorSummary[];
  selectedId: string;
  setSelectedId: Dispatch<SetStateAction<string>>;
  activeSpace: string;
  customTitle: string;
  setCustomTitle: Dispatch<SetStateAction<string>>;
  creating: boolean;
  handleStart: () => Promise<void>;
};

type CalculatorTemplatesProps = {
  calculators: LibraryCalculatorSummary[];
  selectedId: string;
  setSelectedId: Dispatch<SetStateAction<string>>;
};

function CalculatorTemplates({ calculators, selectedId, setSelectedId }: CalculatorTemplatesProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(260px,100%),1fr))] gap-3">
      {calculators.map((calc) => {
        const on = calc.calc_id === selectedId;
        return (
          <button
            key={calc.calc_id}
            type="button"
            className={cn(
              SC_DIR_CARD,
              "text-left cursor-pointer",
              on && "border-[var(--brand-accent)] bg-[var(--accent-bg)]",
            )}
            aria-pressed={on}
            onClick={() => setSelectedId(calc.calc_id)}
          >
            <div className="flex justify-between items-center gap-1.5">
              <strong className="text-[13.5px]">{calc.title}</strong>
              <Badge variant={on ? "accent" : "outline"}>{calc.scope_label}</Badge>
            </div>
            <div className="lbl leading-[1.45]">{calc.description || calc.when_to_use || calc.category}</div>
            <div className="flex gap-1.5 flex-wrap mt-auto items-center">
              {calc.effectively_agent_discoverable && (
                <Badge variant="accent">
                  <Bot size={10} /> Agent
                </Badge>
              )}
              {calc.headline.slice(0, 2).map((h, i) => (
                <span
                  key={i}
                  className={cn(
                    "inline-flex items-center gap-1 px-[7px] py-px rounded-full border bg-[var(--card)] text-[11px]",
                    h.tone === "good"
                      ? "border-[var(--accent-line)] text-[var(--accent-ink)]"
                      : "border-[var(--line)] text-[var(--muted-text)]",
                  )}
                >
                  {h.label}: <strong>{h.text}</strong>
                </span>
              ))}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function TemplateGrid({
  spaceId,
  onClose,
  canUserAuthor,
  memberSpaces,
  targetSpaceId,
  setTargetSpaceId,
  calculators,
  selectedId,
  setSelectedId,
  activeSpace,
  customTitle,
  setCustomTitle,
  creating,
  handleStart,
}: TemplateGridProps) {
  return (
    <>
      <CalculatorTemplates calculators={calculators} selectedId={selectedId} setSelectedId={setSelectedId} />

      <div className="flex flex-col gap-3 mt-3">
        {!spaceId && (
          <ScField label="Room" htmlFor="tpl-space-select">
            <select
              id="tpl-space-select"
              className="sc-select !w-full !max-w-none"
              value={targetSpaceId}
              onChange={(e) => setTargetSpaceId(e.target.value)}
            >
              {memberSpaces.map((sp) => (
                <option key={sp.space_id} value={sp.space_id}>
                  {sp.name}
                </option>
              ))}
            </select>
          </ScField>
        )}
        <ScField label="Title (optional)" htmlFor="tpl-title-input">
          <Input
            id="tpl-title-input"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Leave blank to use the library calculator name"
            maxLength={160}
          />
        </ScField>
      </div>

      <div className="flex justify-between items-center gap-2 mt-4">
        {canUserAuthor ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              onClose();
              window.history.pushState(null, "", "/calculators/new");
              window.dispatchEvent(new PopStateEvent("popstate"));
            }}
          >
            <Plus size={13} /> Build from scratch
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="accent"
            disabled={!activeSpace || !selectedId || creating}
            onClick={() => void handleStart()}
          >
            {creating ? "Opening…" : "Open calculator"}
          </Button>
        </div>
      </div>
    </>
  );
}

function TemplatePickerDialog({
  spaceId,
  onClose,
  canUserAuthor,
  memberSpaces,
  targetSpaceId,
  setTargetSpaceId,
  calculators,
  loading,
  error,
  selectedId,
  setSelectedId,
  activeSpace,
  customTitle,
  setCustomTitle,
  creating,
  handleStart,
}: TemplatePickerDialogProps) {
  return (
    <ScDialog
      open
      onClose={onClose}
      title="Open calculator in room"
      ariaLabel="Start a calculator from library"
      widthClass="max-w-[700px] max-h-[88vh]"
      icon={<Calculator size={16} className="text-[var(--brand-accent)]" />}
    >
      <p className="lbl mt-1.5 mb-3">
        Choose a personal, divisional, or firm-wide calculator. You can adjust every input, save named cases,
        and export to Excel with live formulas.
      </p>

      {loading && (
        <div className="lbl flex items-center gap-2 py-[18px]">
          <Loader2 size={14} className="animate-spin" /> Loading library…
        </div>
      )}
      {error && <div className="alert-box">{error}</div>}

      {!loading && !error && (
        <TemplateGrid
          spaceId={spaceId}
          onClose={onClose}
          canUserAuthor={canUserAuthor}
          memberSpaces={memberSpaces}
          targetSpaceId={targetSpaceId}
          setTargetSpaceId={setTargetSpaceId}
          calculators={calculators}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          activeSpace={activeSpace}
          customTitle={customTitle}
          setCustomTitle={setCustomTitle}
          creating={creating}
          handleStart={handleStart}
        />
      )}
    </ScDialog>
  );
}

export function TemplatePickerModal({
  spaceId,
  spaces,
  onClose,
  onCreated,
}: {
  spaceId?: string;
  spaces?: Space[];
  onClose: () => void;
  onCreated?: (scenarioId: string) => void;
}) {
  const canUserAuthor = useFeature("calculators");
  const memberSpaces = (spaces ?? []).filter((s) => s.member && !s.archived_at);
  const [targetSpaceId, setTargetSpaceId] = useState(spaceId || pickDefaultSpace(memberSpaces));
  const [calculators, setCalculators] = useState<LibraryCalculatorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState("");
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    void calculatorLibraryApi
      .list()
      .then((res) => {
        if (!alive) return;
        setCalculators(res.calculators);
        if (res.calculators[0]) setSelectedId(res.calculators[0].calc_id);
      })
      .catch((err) => {
        if (alive) setError((err as Error).message || "Could not load calculator library.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);
  const activeSpace = spaceId || targetSpaceId;
  const [customTitle, setCustomTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const handleStart = async () => {
    if (!activeSpace || !selectedId || creating) return;
    setCreating(true);
    try {
      const created = await calculatorLibraryApi.instantiate(selectedId, {
        space_id: activeSpace,
        title: customTitle.trim() || undefined,
        post_message: true,
      });
      toast.success(`Started "${created.title}"`);
      onClose();
      if (onCreated) onCreated(created.scenario_id);
      else navigateToScenario(created.scenario_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not start calculator.");
    } finally {
      setCreating(false);
    }
  };
  return (
    <TemplatePickerDialog
      spaceId={spaceId}
      onClose={onClose}
      canUserAuthor={canUserAuthor}
      memberSpaces={memberSpaces}
      targetSpaceId={targetSpaceId}
      setTargetSpaceId={setTargetSpaceId}
      calculators={calculators}
      loading={loading}
      error={error}
      selectedId={selectedId}
      setSelectedId={setSelectedId}
      activeSpace={activeSpace}
      customTitle={customTitle}
      setCustomTitle={setCustomTitle}
      creating={creating}
      handleStart={handleStart}
    />
  );
}
