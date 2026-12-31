import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Calculator,
  Check,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  GitCompare,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { ApiError, invalidateSpaceCache } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import { useFeature } from "@/lib/feature-flags";
import type { FeatureViewProps } from "@/lib/features";
import {
  CANT,
  Engine,
  Failure,
  formatInput,
  formatValue,
  readValue,
  type Result,
  type Run,
  snap,
  toneOf,
  type Value,
  type InputValue,
  type Values,
} from "@/lib/scenario-engine";
import {
  calculatorLibraryApi,
  parseScenarioVersionConflict,
  type ScenarioDocument,
  type ScenarioFormulaDoc,
  type ScenarioOutputDoc,
  scenariosApi,
  type SaveScenarioVersionPayload,
  type ScenarioCaseDoc,
  type ScenarioDetail,
  type ScenarioInputDoc,
  type ScenarioSummary,
  type ScenarioVersionConflict,
} from "@/lib/scenarios";
import { cn, dateTime, plainAuthor } from "@/lib/utils";
import { Menu, MenuItem } from "../ui/Menu";
import { Button, Input } from "../ui/primitives";
import { closeEvidencePanel, EvidenceLink } from "../viewers/EvidenceViewer";
import { ScenarioCharts } from "./ScenarioCharts";
import { TemplatePickerModal } from "./TemplatePickerModal";
import {
  AssumptionTag,
  SC_CASE_PILL,
  SC_CASE_PILL_ON,
  SC_INNER,
  SC_KPI,
  SC_NUM_CELL,
  SC_NUM_INPUT,
  SC_PAGE,
  SC_PANEL,
  SC_PANEL_HEAD,
  SC_PANEL_TITLE,
  SC_RANGE,
  SC_SWITCH,
  SC_TAB,
  SC_TAB_ON,
  SC_TABLE,
  SC_TABLE_WRAP,
  SC_TABS,
  SC_TEXT_INPUT,
  SC_WORKING_ROW,
  ScBanner,
  ScDialog,
  ScField,
} from "./ui";
import type { AppRoute } from "@/lib/router";

const fillOf = (value: number, min: number, max: number) =>
  max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;

const valuesEqual = (a: InputValue | undefined, b: InputValue | undefined) =>
  Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => v === b[i]) : a === b;

const NUMERIC_TYPES = new Set(["number", "percent", "bps", "multiple", "currency"]);

function NumberField({
  id,
  input,
  value,
  ariaLabel,
  className,
  onChange,
  onProblemChange,
}: {
  id: string;
  input: ScenarioInputDoc;
  value: number;
  ariaLabel?: string;
  className?: string;
  onChange: (next: number) => void;
  onProblemChange?: (problem: string | null) => void;
}) {
  const onProbRef = useRef(onProblemChange);
  onProbRef.current = onProblemChange;
  const [problem, setProblem] = useState<string | null>(null);
  const report = useCallback((next: string | null) => {
    setProblem(next);
    onProbRef.current?.(next);
  }, []);
  const lastOwnRef = useRef(value);
  const commit = useCallback(
    (next: number) => {
      if (lastOwnRef.current === next && value === next) return;
      lastOwnRef.current = next;
      onChange(next);
    },
    [onChange, value],
  );
  const [draft, setDraft] = useState(() => String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (value !== lastOwnRef.current) {
      lastOwnRef.current = value;
      if (!editing) setDraft(String(value));
      report(null);
    }
  }, [value, editing, report]);
  const scalarSpec = useMemo(() => ({ ...input, per_period: false }), [input]);
  const beforeRef = useRef(value);
  const cancelledRef = useRef(false);
  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      className={cn(SC_NUM_INPUT, problem && "!border-[var(--destructive)]", className)}
      aria-label={ariaLabel}
      aria-invalid={Boolean(problem)}
      value={editing ? draft : String(value)}
      onFocus={() => {
        cancelledRef.current = false;
        beforeRef.current = value;
        lastOwnRef.current = value;
        setEditing(true);
        setDraft(String(value));
        report(null);
      }}
      onChange={(e) => {
        const txt = e.target.value;
        setDraft(txt);
        const parsed = readValue(scalarSpec, txt);
        if ("problem" in parsed) {
          report(parsed.problem);
          commit(beforeRef.current);
          return;
        }
        report(null);
        commit(parsed.value as number);
      }}
      onBlur={() => {
        setEditing(false);
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        const parsed = readValue(scalarSpec, draft);
        if ("problem" in parsed) {
          report(parsed.problem);
          setDraft(String(beforeRef.current));
          commit(beforeRef.current);
          return;
        }
        report(null);
        const committed = parsed.value as number;
        setDraft(String(committed));
        commit(committed);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") {
          e.preventDefault();
          cancelledRef.current = true;
          setEditing(false);
          setDraft(String(beforeRef.current));
          report(null);
          commit(beforeRef.current);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function DateField({
  id,
  input,
  value,
  ariaLabel,
  className,
  onChange,
  onProblemChange,
}: {
  id: string;
  input: ScenarioInputDoc;
  value: string;
  ariaLabel?: string;
  className?: string;
  onChange: (next: string) => void;
  onProblemChange?: (problem: string | null) => void;
}) {
  const onProbRef = useRef(onProblemChange);
  onProbRef.current = onProblemChange;
  const [problem, setProblem] = useState<string | null>(null);
  const report = useCallback((next: string | null) => {
    setProblem(next);
    onProbRef.current?.(next);
  }, []);
  const lastOwnRef = useRef(value);
  const commit = useCallback(
    (next: string) => {
      if (lastOwnRef.current === next && value === next) return;
      lastOwnRef.current = next;
      onChange(next);
    },
    [onChange, value],
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const editingRef = useRef(false);
  useEffect(() => {
    if (value !== lastOwnRef.current) {
      lastOwnRef.current = value;
      if (!editingRef.current && inputRef.current && inputRef.current.value !== value)
        inputRef.current.value = value;
      report(null);
    }
  }, [value, report]);
  const scalarSpec = useMemo(() => ({ ...input, per_period: false }), [input]);
  const beforeRef = useRef(value);
  const cancelledRef = useRef(false);
  return (
    <input
      ref={inputRef}
      id={id}
      type="date"
      className={cn(className, problem && "!border-[var(--destructive)]")}
      aria-label={ariaLabel}
      aria-invalid={Boolean(problem)}
      min={typeof input.min === "string" ? input.min : undefined}
      max={typeof input.max === "string" ? input.max : undefined}
      defaultValue={value}
      onFocus={() => {
        cancelledRef.current = false;
        editingRef.current = true;
        beforeRef.current = value;
        lastOwnRef.current = value;
        report(null);
      }}
      onChange={(e) => {
        const parsed = readValue(scalarSpec, e.target.value);
        if ("problem" in parsed) {
          report(parsed.problem);
          commit(beforeRef.current);
          return;
        }
        report(null);
        commit(String(parsed.value));
      }}
      onBlur={(e) => {
        editingRef.current = false;
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        const parsed = readValue(scalarSpec, e.currentTarget.value);
        if ("problem" in parsed) {
          report(parsed.problem);
          e.currentTarget.value = beforeRef.current;
          commit(beforeRef.current);
          return;
        }
        report(null);
        commit(String(parsed.value));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") {
          e.preventDefault();
          cancelledRef.current = true;
          editingRef.current = false;
          e.currentTarget.value = beforeRef.current;
          report(null);
          commit(beforeRef.current);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

const INPUT_ROW_CLS =
  "sc-input-row flex flex-col gap-1.5 px-2 py-1 -mx-2 max-sm:mx-0 rounded-[9px] border border-transparent transition-[border-color,background-color]";

function ScalarInputControl({
  input,
  value,
  isChanged,
  spaceId,
  onChange,
}: {
  input: ScenarioInputDoc;
  value: InputValue;
  isChanged: boolean;
  spaceId: string;
  onChange: (next: InputValue) => void;
}) {
  const id = `sc-in-${input.name}`;
  const isNumeric = NUMERIC_TYPES.has(input.type);
  const unitSuffix =
    input.type === "percent"
      ? "%"
      : input.type === "bps"
        ? "bps"
        : input.type === "multiple"
          ? "x"
          : input.unit || "";
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className={cn(INPUT_ROW_CLS, isChanged && "border-[var(--accent-line)] bg-[var(--accent-bg)]")}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-[550] text-[var(--text)] [overflow-wrap:anywhere]">
          {input.label}
        </label>
        <span className="lbl tabular-nums whitespace-nowrap">{formatInput(input, value)}</span>
      </div>

      {isNumeric && (
        <div className="grid grid-cols-[minmax(0,1fr)_114px] max-sm:grid-cols-[minmax(0,1fr)_98px] gap-2.5 max-sm:gap-2 items-center">
          <input
            type="range"
            className={SC_RANGE}
            aria-label={`${input.label} slider`}
            min={Number(input.min ?? 0)}
            max={Number(input.max ?? 100)}
            step={input.step ?? "any"}
            value={Number(value)}
            style={
              {
                "--at": `${fillOf(Number(value), Number(input.min ?? 0), Number(input.max ?? 100))}%`,
              } as React.CSSProperties
            }
            onChange={(e) => {
              setProblem(null);
              onChange(snap(input, Number(e.target.value)));
            }}
          />
          <NumberField
            id={id}
            input={input}
            value={Number(value)}
            ariaLabel={`${input.label} value${unitSuffix ? ` (${unitSuffix})` : ""}`}
            onChange={onChange}
            onProblemChange={setProblem}
          />
        </div>
      )}

      {input.type === "choice" && (
        <select
          id={id}
          className="sc-select !w-full !max-w-none"
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
        >
          {(input.options ?? []).map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      )}

      {input.type === "switch" && (
        <div>
          <button
            id={id}
            type="button"
            role="switch"
            aria-checked={Boolean(value)}
            className={SC_SWITCH}
            onClick={() => onChange(!value)}
          >
            {value ? "On" : "Off"}
          </button>
        </div>
      )}

      {input.type === "date" && (
        <DateField
          id={id}
          input={input}
          value={String(value)}
          className={SC_TEXT_INPUT}
          onChange={onChange}
          onProblemChange={setProblem}
        />
      )}

      {problem && (
        <div className="text-[11.5px] text-[var(--alert-ink)]" role="alert">
          {problem}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-[var(--muted-text)]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <AssumptionTag source={input.source} setByName={input.set_by?.name} spaceId={spaceId} />
          {isChanged && <span className="lbl">Base: {formatInput(input, input.default)}</span>}
        </div>
        {input.note && <span title={input.note}>{input.note}</span>}
      </div>
    </div>
  );
}

function PerPeriodInputControl({
  input,
  value,
  labels,
  isChanged,
  spaceId,
  onChange,
}: {
  input: ScenarioInputDoc;
  value: InputValue;
  labels: string[];
  isChanged: boolean;
  spaceId: string;
  onChange: (next: InputValue) => void;
}) {
  const arr = Array.isArray(value) ? value : labels.map(() => (typeof value === "number" ? value : 0));
  const [problems, setProblems] = useState<Record<number, string | null>>({});
  const setCellProblem = useCallback((idx: number, next: string | null) => {
    setProblems((prev) => (prev[idx] === next ? prev : { ...prev, [idx]: next }));
  }, []);
  const activeProblem = Object.values(problems).find((p): p is string => Boolean(p)) ?? null;

  return (
    <div className={cn(INPUT_ROW_CLS, isChanged && "border-[var(--accent-line)] bg-[var(--accent-bg)]")}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-[550] text-[var(--text)] [overflow-wrap:anywhere]">
          {input.label}
        </span>
        <span className="lbl">
          {input.unit || (input.type === "percent" ? "%" : input.type === "bps" ? "bps" : "")}
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-1.5">
        {labels.map((lbl, idx) => (
          <div key={idx} className="flex flex-col gap-[3px]">
            <label htmlFor={`sc-pp-${input.name}-${idx}`} className="text-[11px] text-[var(--muted-text)]">
              {lbl}
            </label>
            {input.type === "date" ? (
              <DateField
                id={`sc-pp-${input.name}-${idx}`}
                input={input}
                value={String(arr[idx] ?? "")}
                className={cn(SC_NUM_INPUT, "!text-left")}
                onChange={(v) => {
                  const next = [...arr];
                  next[idx] = v;
                  onChange(next);
                }}
                onProblemChange={(p) => setCellProblem(idx, p)}
              />
            ) : (
              <NumberField
                id={`sc-pp-${input.name}-${idx}`}
                input={input}
                value={Number(arr[idx] ?? 0)}
                onChange={(v) => {
                  const next = [...arr];
                  next[idx] = v;
                  onChange(next);
                }}
                onProblemChange={(p) => setCellProblem(idx, p)}
              />
            )}
          </div>
        ))}
      </div>
      {activeProblem && (
        <div className="text-[11.5px] text-[var(--alert-ink)]" role="alert">
          {activeProblem}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-[var(--muted-text)]">
        <AssumptionTag source={input.source} setByName={input.set_by?.name} spaceId={spaceId} />
      </div>
    </div>
  );
}

type PendingSave = {
  scenarioId: string;
  payload: SaveScenarioVersionPayload;
  kind: "case" | "base" | "delete_case";
  caseName?: string;
};

type UseScenarioLoaderOptions = {
  scenarioId: string;
  refreshRoomList: (spaceId: string) => void;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setErrorKind: Dispatch<SetStateAction<"none" | "error" | "access">>;
  setErrorMsg: Dispatch<SetStateAction<string>>;
  setValues: Dispatch<SetStateAction<Values>>;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  setDetailTab: Dispatch<SetStateAction<"working" | "sources" | "periods">>;
  saveModalMode: "base" | "closed" | "case";
  setSaveModalMode: Dispatch<SetStateAction<"base" | "closed" | "case">>;
};

function useScenarioLoader({
  scenarioId,
  refreshRoomList,
  detail,
  setDetail,
  setLoading,
  setErrorKind,
  setErrorMsg,
  setValues,
  setActiveCaseName,
  setDetailTab,
  saveModalMode,
  setSaveModalMode,
}: UseScenarioLoaderOptions) {
  const [versionConflict, setVersionConflict] = useState<{
    conflict: ScenarioVersionConflict;
    pending: PendingSave;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const shownIdRef = useRef<string | null>(null);
  const loadSeq = useRef(0);
  const loadScenario = useCallback(
    async (id: string) => {
      const seq = ++loadSeq.current;
      setLoading(true);
      setErrorKind("none");
      setErrorMsg("");
      setSaveModalMode("closed");
      setVersionConflict(null);
      setTemplateModalOpen(false);
      setCopiedLink(false);
      try {
        const data = await scenariosApi.get(id);
        if (loadSeq.current !== seq) return;
        shownIdRef.current = data.scenario_id;
        setDetail(data);
        const base: Values = {};
        for (const inp of data.document.inputs) base[inp.name] = inp.default;
        setValues(base);
        setActiveCaseName("Base case");
        setDetailTab("working");
        refreshRoomList(data.space_id);
      } catch (err) {
        if (loadSeq.current !== seq) return;
        shownIdRef.current = null;
        setDetail(null);
        if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
          setErrorKind("access");
          setErrorMsg(
            "This calculator is unavailable. It may have been removed, or you may no longer have access to its room.",
          );
        } else {
          setErrorKind("error");
          setErrorMsg((err as Error).message || "Could not load this calculator.");
        }
      } finally {
        if (loadSeq.current === seq) setLoading(false);
      }
    },
    [refreshRoomList],
  );
  useEffect(() => {
    if (shownIdRef.current === scenarioId) {
      loadSeq.current++;
      setLoading(false);
      return;
    }
    void loadScenario(scenarioId);
  }, [scenarioId, loadScenario]);
  useEffect(() => {
    if (saveModalMode !== "closed" || templateModalOpen || versionConflict) closeEvidencePanel();
  }, [saveModalMode, templateModalOpen, versionConflict]);
  const engine = useMemo(() => {
    if (!detail) return null;
    try {
      return new Engine(detail.document, detail.order);
    } catch {
      return null;
    }
  }, [detail]);
  return {
    versionConflict,
    setVersionConflict,
    copiedLink,
    setCopiedLink,
    templateModalOpen,
    setTemplateModalOpen,
    shownIdRef,
    loadScenario,
    engine,
  };
}

function useScenarioInputs(
  detail: ScenarioDetail | null,
  values: Values,
  setValues: Dispatch<SetStateAction<Values>>,
  setActiveCaseName: Dispatch<SetStateAction<string>>,
) {
  const changedInputs = useMemo(() => {
    const out = new Set<string>();
    for (const inp of detail?.document.inputs ?? []) {
      if (!valuesEqual(values[inp.name], inp.default)) out.add(inp.name);
    }
    return out;
  }, [detail, values]);
  const hasChanges = changedInputs.size > 0;
  const groupedInputs = useMemo(() => {
    const groups: { name: string; items: ScenarioInputDoc[] }[] = [];
    for (const inp of detail?.document.inputs ?? []) {
      const g = inp.group || "Inputs";
      const last = groups[groups.length - 1];
      if (last && last.name === g) last.items.push(inp);
      else groups.push({ name: g, items: [inp] });
    }
    return groups;
  }, [detail]);
  const applyCase = (name: string, overrides: Values) => {
    if (!detail) return;
    const next: Values = {};
    for (const inp of detail.document.inputs)
      next[inp.name] = inp.name in overrides ? overrides[inp.name]! : inp.default;
    setValues(next);
    setActiveCaseName(name);
  };
  return { changedInputs, hasChanges, groupedInputs, applyCase };
}

type UseScenarioSaveOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  refreshRoomList: (spaceId: string) => void;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  setErrorKind: Dispatch<SetStateAction<"none" | "error" | "access">>;
  setErrorMsg: Dispatch<SetStateAction<string>>;
  activeCaseName: string;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  setSaveModalMode: Dispatch<SetStateAction<"base" | "closed" | "case">>;
  scenarioLoader: ReturnType<typeof useScenarioLoader>;
  resetToBase: () => void;
};

function useScenarioSave({
  navigate,
  refreshRoomList,
  detail,
  setDetail,
  setErrorKind,
  setErrorMsg,
  activeCaseName,
  setActiveCaseName,
  setSaveModalMode,
  scenarioLoader,
  resetToBase,
}: UseScenarioSaveOptions) {
  const { versionConflict, setVersionConflict, shownIdRef, loadScenario } = scenarioLoader;

  const [saving, setSaving] = useState(false);
  const executeSave = async (pending: PendingSave, overwriteNewer = false) => {
    setSaving(true);
    const before = shownIdRef.current;
    try {
      const created = await scenariosApi.saveVersion(pending.scenarioId, {
        ...pending.payload,
        ...(overwriteNewer ? { overwrite_newer: true } : {}),
      });
      setVersionConflict(null);
      if (shownIdRef.current !== before) return void toast.success(`Saved as v${created.version}`);
      setSaveModalMode("closed");
      shownIdRef.current = created.scenario_id;
      setDetail(created);
      refreshRoomList(created.space_id);
      if (pending.kind === "case") {
        toast.success(`Saved "${pending.caseName}" as v${created.version}`);
        setActiveCaseName(pending.caseName || "Base case");
      } else if (pending.kind === "base") {
        toast.success(`Saved starting assumptions as v${created.version}`);
        setActiveCaseName("Base case");
      } else {
        toast.success(`Removed "${pending.caseName}" (v${created.version})`);
        if (pending.caseName && activeCaseName.toLowerCase() === pending.caseName.toLowerCase())
          resetToBase();
      }
      navigate({ view: "scenario", scenarioId: created.scenario_id }, true);
    } catch (err) {
      const conflict = parseScenarioVersionConflict(err);
      if (conflict) return setVersionConflict({ conflict, pending });
      if (err instanceof ApiError && err.status === 404) {
        shownIdRef.current = null;
        setSaveModalMode("closed");
        setVersionConflict(null);
        setDetail(null);
        setErrorKind("access");
        setErrorMsg("This calculator was removed from the room.");
        toast.error("This calculator was removed from the room.");
        return;
      }
      toast.error(
        (err as Error).message ||
          (pending.kind === "case"
            ? "Could not save case."
            : pending.kind === "base"
              ? "Could not save new version."
              : "Could not remove case."),
      );
    } finally {
      setSaving(false);
    }
  };
  const [openingConflictVersion, setOpeningConflictVersion] = useState(false);
  const handleOpenConflictVersion = async () => {
    if (!detail || !versionConflict || openingConflictVersion) return;
    setOpeningConflictVersion(true);
    try {
      let targetId = versionConflict.conflict.scenario_id;
      if (!targetId) {
        const fresh = await scenariosApi.get(detail.scenario_id);
        targetId =
          fresh.versions.find((v) => v.version === versionConflict.conflict.version)?.scenario_id ||
          fresh.latest_scenario_id;
      }
      setVersionConflict(null);
      setSaveModalMode("closed");
      if (targetId && targetId !== detail.scenario_id) navigate({ view: "scenario", scenarioId: targetId });
      else if (targetId) void loadScenario(targetId);
    } catch (err) {
      toast.error((err as Error).message || "Could not open newer version.");
    } finally {
      setOpeningConflictVersion(false);
    }
  };
  return { saving, executeSave, openingConflictVersion, handleOpenConflictVersion };
}

type UseSaveVersionOptions = {
  detail: ScenarioDetail | null;
  values: Values;
  saveModalMode: "base" | "closed" | "case";
  caseName: string;
  saveNote: string;
  postToRoom: boolean;
  saving: boolean;
  executeSave: (pending: PendingSave, overwriteNewer?: boolean) => Promise<void>;
};

function useSaveVersion({
  detail,
  values,
  saveModalMode,
  caseName,
  saveNote,
  postToRoom,
  saving,
  executeSave,
}: UseSaveVersionOptions) {
  const handleSaveVersion = async () => {
    if (!detail || saving) return;
    if (saveModalMode === "case") {
      const trimmed = caseName.trim();
      if (!trimmed) return void toast.error("Enter a name for this case.");
      if (trimmed.toLowerCase() === "base case")
        return void toast.error("Choose a name other than Base case.");
      const overrides: Values = {};
      for (const inp of detail.document.inputs) {
        if (!valuesEqual(values[inp.name], inp.default)) overrides[inp.name] = values[inp.name]!;
      }
      const existing = [...(detail.document.cases ?? [])];
      const idx = existing.findIndex((c) => c.name.toLowerCase() === trimmed.toLowerCase());
      const nextCase: ScenarioCaseDoc = {
        name: trimmed,
        values: overrides,
        ...(saveNote.trim() ? { note: saveNote.trim() } : {}),
      };
      if (idx >= 0) existing[idx] = nextCase;
      else existing.push(nextCase);
      await executeSave({
        scenarioId: detail.scenario_id,
        kind: "case",
        caseName: trimmed,
        payload: {
          cases: existing,
          note: saveNote.trim() || `Saved case "${trimmed}"`,
          post_message: postToRoom,
          base_version: detail.version,
        },
      });
      return;
    }
    await executeSave({
      scenarioId: detail.scenario_id,
      kind: "base",
      payload: {
        defaults: values,
        note: saveNote.trim() || "Updated starting assumptions",
        post_message: postToRoom,
        base_version: detail.version,
      },
    });
  };
  return handleSaveVersion;
}

type UseCaseActionsOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  values: Values;
  activeCaseName: string;
  setCopiedLink: Dispatch<SetStateAction<boolean>>;
  engine: Engine | null;
  liveRun: Run | null;
  liveResults: Result[];
  hasChanges: boolean;
  saving: boolean;
  executeSave: (pending: PendingSave, overwriteNewer?: boolean) => Promise<void>;
};

function useCaseActions({
  navigate,
  detail,
  setDetail,
  values,
  activeCaseName,
  setCopiedLink,
  engine,
  liveRun,
  liveResults,
  hasChanges,
  saving,
  executeSave,
}: UseCaseActionsOptions) {
  const handleDeleteCase = async (nameToDelete: string) => {
    if (!detail || saving) return;
    if (
      !(await confirmDialog({
        title: `Remove saved case “${nameToDelete}”?`,
        body: "This creates a new version of the calculator.",
        confirm: "Remove",
        danger: true,
      }))
    )
      return;
    const remaining = (detail.document.cases ?? []).filter(
      (c) => c.name.toLowerCase() !== nameToDelete.toLowerCase(),
    );
    await executeSave({
      scenarioId: detail.scenario_id,
      kind: "delete_case",
      caseName: nameToDelete,
      payload: { cases: remaining, note: `Removed case "${nameToDelete}"`, base_version: detail.version },
    });
  };
  const [removing, setRemoving] = useState(false);
  const handleRemoveFromRoom = async () => {
    if (!detail || saving || removing) return;
    const ok = await confirmDialog({
      title: `Remove “${detail.title}” from ${detail.space_name}?`,
      body: "It will be removed from this room and agents here will no longer be able to use this room copy. Library calculators and exported Excel files are not removed.",
      confirm: "Remove",
      danger: true,
    });
    if (!ok) return;
    setRemoving(true);
    try {
      await scenariosApi.remove(detail.scenario_id);
      invalidateSpaceCache(detail.space_id);
      toast.success(`Removed “${detail.title}” from ${detail.space_name}`);
      navigate({ view: "space", spaceId: detail.space_id }, true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        invalidateSpaceCache(detail.space_id);
        toast.success(`Removed “${detail.title}” from ${detail.space_name}`);
        navigate({ view: "space", spaceId: detail.space_id }, true);
        return;
      }
      toast.error((err as Error).message || "Could not remove calculator.");
    } finally {
      setRemoving(false);
    }
  };
  const handleCopyLink = async () => {
    if (!detail) return;
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/scenarios/${encodeURIComponent(detail.scenario_id)}`,
      );
      setCopiedLink(true);
      toast.success(`Link copied — teammates in ${detail.space_name} can open it`);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      toast.error("Could not copy link.");
    }
  };
  const [exporting, setExporting] = useState(false);
  const handleExportExcel = async () => {
    if (!detail || exporting) return;
    setExporting(true);
    try {
      const res = await scenariosApi.exportExcel(detail.scenario_id, {
        values,
        note: activeCaseName !== "Base case" ? activeCaseName : hasChanges ? "Custom adjustments" : "",
        post_message: true,
      });
      if (res.saved) {
        toast.success(`Downloaded ${res.filename} and saved a copy in ${detail.space_name}`);
      } else {
        toast.success(
          res.saveReason ? `Downloaded ${res.filename}. ${res.saveReason}` : `Downloaded ${res.filename}`,
        );
        if (res.saveReason)
          setDetail((prev) =>
            prev ? { ...prev, can_save_export: false, export_save_reason: res.saveReason } : prev,
          );
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not export to Excel.");
    } finally {
      setExporting(false);
    }
  };
  const comparisonColumns = useMemo(() => {
    if (!detail || !engine) return [];
    const baseValues: Values = Object.fromEntries(
      detail.document.inputs.map((inp) => [inp.name, inp.default]),
    );
    const cols: {
      key: string;
      label: string;
      sub?: string;
      values: Values;
      results: ReturnType<Engine["results"]>;
    }[] = [
      {
        key: "__base__",
        label: "Base case",
        values: baseValues,
        results: engine.results(engine.run(baseValues)),
      },
      ...(detail.document.cases ?? []).map((c) => {
        const merged = { ...baseValues, ...c.values };
        return {
          key: c.name,
          label: c.name,
          sub: c.by?.name ? `Saved by ${plainAuthor(c.by.name)}` : c.note,
          values: merged,
          results: engine.results(engine.run(merged)),
        };
      }),
    ];
    const matchesSaved = cols.some((col) =>
      detail.document.inputs.every((inp) => valuesEqual(col.values[inp.name], values[inp.name])),
    );
    if (!matchesSaved && liveRun)
      cols.push({ key: "__current__", label: "Your sliders", sub: "Unsaved", values, results: liveResults });
    return cols;
  }, [detail, engine, values, liveRun, liveResults]);
  const variedComparisonInputs = useMemo(
    () =>
      !detail || comparisonColumns.length <= 1
        ? []
        : detail.document.inputs.filter((inp) =>
            comparisonColumns.some((col) => !valuesEqual(col.values[inp.name], inp.default)),
          ),
    [detail, comparisonColumns],
  );
  return {
    handleDeleteCase,
    removing,
    handleRemoveFromRoom,
    handleCopyLink,
    exporting,
    handleExportExcel,
    comparisonColumns,
    variedComparisonInputs,
  };
}

type ScenarioProblemProps = {
  scenarioId: string;
  navigate: (route: AppRoute, replace?: boolean) => void;
  errorKind: "none" | "error" | "access";
  errorMsg: string;
  loadScenario: (id: string) => Promise<void>;
};

function ScenarioProblem({ scenarioId, navigate, errorKind, errorMsg, loadScenario }: ScenarioProblemProps) {
  return (
    <div className={SC_PAGE}>
      <div className={SC_INNER}>
        <div className={cn(SC_PANEL, "max-w-[560px] mt-4")}>
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle size={17} className="text-[var(--alert-ink)]" />
            <strong className="text-[15px]">
              {errorKind === "access" ? "Calculator unavailable" : "Could not load calculator"}
            </strong>
          </div>
          <p className="lbl text-[13.5px] leading-normal mt-0 mb-3.5">
            {errorMsg || "This calculator could not be opened."}
          </p>
          <div className="flex gap-2 flex-wrap">
            <Button variant="accent" onClick={() => navigate({ view: "scenarios" })}>
              All calculators
            </Button>
            {errorKind === "error" && (
              <Button variant="outline" onClick={() => void loadScenario(scenarioId)}>
                Try again
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

type ScenarioBreadcrumbProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  roomScenarios: ScenarioSummary[];
  detail: ScenarioDetail;
};

function ScenarioBreadcrumb({ navigate, roomScenarios, detail }: ScenarioBreadcrumbProps) {
  return (
    <div className="flex items-center justify-between gap-2.5 flex-wrap">
      <div className="flex items-center gap-2 flex-wrap min-w-0 max-w-full">
        <Button
          size="sm"
          variant="ghost"
          className="max-w-full min-w-0"
          title={detail.space_name}
          onClick={() => navigate({ view: "space", spaceId: detail.space_id })}
        >
          <ArrowLeft size={13} className="shrink-0" />
          <span className="truncate">{detail.space_name}</span>
        </Button>
        {roomScenarios.length > 1 && (
          <select
            aria-label="Switch calculator in this room"
            className="sc-select !w-auto !max-w-[min(240px,100%)] !h-[30px] !text-[12.5px]"
            value={detail.series_id}
            onChange={(e) => {
              const picked = roomScenarios.find((s) => s.series_id === e.target.value);
              if (picked) navigate({ view: "scenario", scenarioId: picked.scenario_id });
            }}
          >
            {roomScenarios.map((s) => (
              <option key={s.series_id} value={s.series_id}>
                {s.title} (v{s.version})
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

type ScenarioTitleProps = { navigate: (route: AppRoute, replace?: boolean) => void; detail: ScenarioDetail };

function ScenarioTitle({ navigate, detail }: ScenarioTitleProps) {
  return (
    <div className="min-w-0 flex-[1_1_240px] max-w-full">
      <div className="flex items-center gap-2 flex-wrap">
        <h1 className="m-0 text-[22px] max-sm:text-[19px] font-[650] tracking-[-0.02em] leading-[1.25] [overflow-wrap:anywhere]">
          {detail.title}
        </h1>
        {detail.versions.length > 1 && (
          <select
            aria-label="Select calculator version"
            className="sc-select !w-auto !max-w-full !h-[26px] !text-xs"
            value={detail.scenario_id}
            onChange={(e) => navigate({ view: "scenario", scenarioId: e.target.value })}
          >
            {detail.versions.map((v) => (
              <option key={v.scenario_id} value={v.scenario_id}>
                v{v.version}
                {v.saved_by_name ? ` · ${plainAuthor(v.saved_by_name)}` : ""}
                {v.save_note ? ` — ${v.save_note.slice(0, 36)}` : ""}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

type ExportExcelButtonProps = {
  exporting: boolean;
  handleExportExcel: () => Promise<void>;
  exportSaveReason: string;
  canSaveExport: boolean;
};

function ExportExcelButton({
  exporting,
  handleExportExcel,
  exportSaveReason,
  canSaveExport,
}: ExportExcelButtonProps) {
  return (
    <Button
      size="sm"
      variant="accent"
      disabled={exporting}
      title={exportSaveReason || "Export calculator to Excel with live formulas"}
      data-testid="scenario-export-excel"
      onClick={() => void handleExportExcel()}
    >
      {exporting ? (
        <Loader2 size={13} className="animate-spin" />
      ) : canSaveExport ? (
        <FileSpreadsheet size={13} />
      ) : (
        <Download size={13} />
      )}
      {exporting ? "Building Excel…" : canSaveExport ? "Save to Excel" : "Download Excel"}
    </Button>
  );
}

type ScenarioOptionsMenuProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  canUserAuthor: boolean;
  detail: ScenarioDetail;
  copiedLink: boolean;
  setTemplateModalOpen: Dispatch<SetStateAction<boolean>>;
  hasChanges: boolean;
  resetToBase: () => void;
  saving: boolean;
  caseActions: ReturnType<typeof useCaseActions>;
  canEdit: boolean;
  canRemove: boolean;
};

function ScenarioOptionsMenu({
  navigate,
  canUserAuthor,
  detail,
  copiedLink,
  setTemplateModalOpen,
  hasChanges,
  resetToBase,
  saving,
  caseActions,
  canEdit,
  canRemove,
}: ScenarioOptionsMenuProps) {
  const { removing, handleRemoveFromRoom, handleCopyLink } = caseActions;

  return (
    <Menu
      label="More for this calculator"
      align="end"
      className="max-sm:ml-auto"
      triggerClassName="head-icon-btn"
    >
      <MenuItem
        className="hidden max-sm:flex"
        icon={<RotateCcw size={14} />}
        disabled={!hasChanges}
        onClick={resetToBase}
      >
        Reset inputs
      </MenuItem>
      <MenuItem
        className="hidden max-sm:flex"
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
          {removing ? "Removing…" : "Remove from room"}
        </MenuItem>
      )}
    </Menu>
  );
}

type ScenarioDescriptionProps = { detail: ScenarioDetail };

function ScenarioDescription({ detail }: ScenarioDescriptionProps) {
  return (
    <div className="flex-[1_1_100%] min-w-0 -mt-2">
      {detail.description && (
        <p className="mt-1.5 mb-0 text-[13.5px] text-[var(--muted-text)] leading-normal max-w-[78ch]">
          {detail.description}
        </p>
      )}
      <div className="flex items-center flex-wrap gap-x-4 gap-y-0.5 mt-2 text-xs text-[var(--muted-text)] [overflow-wrap:anywhere]">
        <span>
          Version {detail.version}
          {detail.saved_by_name && `, saved by ${plainAuthor(detail.saved_by_name)}`}
        </span>
        <span>{dateTime(detail.created_at)}</span>
        {detail.save_note && <span>{detail.save_note}</span>}
      </div>
    </div>
  );
}

type OldVersionBannerProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: ScenarioDetail;
};

function OldVersionBanner({ navigate, detail }: OldVersionBannerProps) {
  return (
    <ScBanner
      tone="warn"
      action={
        <Button
          size="sm"
          variant="outline"
          onClick={() => navigate({ view: "scenario", scenarioId: detail.latest_scenario_id })}
        >
          Open latest version
        </Button>
      }
    >
      <span>You are viewing an earlier version (v{detail.version}) of this calculator.</span>
    </ScBanner>
  );
}

type VersionConflictBannerProps = {
  changedInputs: Set<string>;
  resetToBase: () => void;
  openSaveModal: (mode: "case" | "base") => void;
  canEdit: boolean;
};

function VersionConflictBanner({
  changedInputs,
  resetToBase,
  openSaveModal,
  canEdit,
}: VersionConflictBannerProps) {
  return (
    <ScBanner
      action={
        <div className="flex gap-1.5 flex-wrap">
          {canEdit && (
            <>
              <Button size="sm" variant="accent" onClick={() => openSaveModal("case")}>
                <BookmarkPlus size={12} /> Save as named case
              </Button>
              <Button size="sm" variant="outline" onClick={() => openSaveModal("base")}>
                <Save size={12} /> Save as new base
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={resetToBase}>
            Reset
          </Button>
        </div>
      }
    >
      <span>
        Your adjustments ({changedInputs.size} {changedInputs.size === 1 ? "input" : "inputs"} changed) are
        private to your screen{canEdit ? " until you save" : ""}.
      </span>
    </ScBanner>
  );
}

type ScenarioInputsPanelProps = {
  detail: ScenarioDetail;
  values: Values;
  setValues: Dispatch<SetStateAction<Values>>;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  scenarioInputs: ReturnType<typeof useScenarioInputs>;
  resetToBase: () => void;
  doc: ScenarioDocument;
  periodLabels: string[];
};

function ScenarioInputsPanel({
  detail,
  values,
  setValues,
  setActiveCaseName,
  scenarioInputs,
  resetToBase,
  doc,
  periodLabels,
}: ScenarioInputsPanelProps) {
  const { changedInputs, hasChanges, groupedInputs } = scenarioInputs;

  return (
    <section className={SC_PANEL} aria-label="Adjustable inputs">
      <div className={SC_PANEL_HEAD}>
        <h2 className={SC_PANEL_TITLE}>Inputs</h2>
        {hasChanges && (
          <button type="button" className="link-btn text-xs" onClick={resetToBase}>
            Reset all
          </button>
        )}
      </div>

      <div className="flex flex-col gap-3.5">
        {groupedInputs.map((grp, gIdx) => (
          <div key={grp.name} className="flex flex-col gap-2">
            {groupedInputs.length > 1 && (
              <div
                className={cn(
                  "text-[11px] font-semibold text-[var(--muted-text)]",
                  gIdx > 0 && "pt-2 border-t border-[var(--line)]",
                )}
              >
                {grp.name}
              </div>
            )}
            {grp.items.map((inp) =>
              inp.per_period ? (
                <PerPeriodInputControl
                  key={`${detail.scenario_id}:${inp.name}`}
                  input={inp}
                  value={values[inp.name] ?? inp.default}
                  labels={periodLabels}
                  isChanged={changedInputs.has(inp.name)}
                  spaceId={detail.space_id}
                  onChange={(next) => {
                    setValues((p) => ({ ...p, [inp.name]: next }));
                    setActiveCaseName("Custom");
                  }}
                />
              ) : (
                <ScalarInputControl
                  key={`${detail.scenario_id}:${inp.name}`}
                  input={inp}
                  value={values[inp.name] ?? inp.default}
                  isChanged={changedInputs.has(inp.name)}
                  spaceId={detail.space_id}
                  onChange={(next) => {
                    setValues((p) => ({ ...p, [inp.name]: next }));
                    setActiveCaseName("Custom");
                  }}
                />
              ),
            )}
          </div>
        ))}
      </div>

      {(doc.tables?.length ?? 0) > 0 && (
        <details className="mt-3.5">
          <summary className="lbl cursor-pointer font-semibold">
            Reference tables ({doc.tables!.length})
          </summary>
          <div className="flex flex-col gap-2.5 mt-2">
            {doc.tables!.map((tbl) => (
              <div key={tbl.name} className={SC_TABLE_WRAP}>
                <div className="text-[12.5px] font-semibold mb-1">{tbl.label}</div>
                <table className={SC_TABLE}>
                  <thead>
                    <tr>
                      <th>{tbl.key_label || "Key"}</th>
                      <th className={SC_NUM_CELL}>{tbl.label}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tbl.keys.map((k, idx) => (
                      <tr key={idx}>
                        <td>{String(k)}</td>
                        <td className={SC_NUM_CELL}>{formatInput(tbl, tbl.values[idx]!)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

type ScenarioResultsPanelProps = { liveResults: Result[]; doc: ScenarioDocument };

function ScenarioResultsPanel({ liveResults, doc }: ScenarioResultsPanelProps) {
  return (
    <section aria-label="Results">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(185px,1fr))] max-sm:grid-cols-2 gap-2.5">
        {doc.outputs.map((out, idx) => {
          const res = liveResults[idx];
          if (!res) return null;
          return (
            <div key={out.name} className={SC_KPI} data-testid={`scenario-output-${out.name}`}>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-[550] text-[var(--muted-text)] [overflow-wrap:anywhere]">
                  {res.label}
                </span>
                {res.tone === "good" && (
                  <span className="text-[10.5px] font-semibold px-[7px] py-px rounded-full border border-[var(--ok-line)] bg-[var(--card)] text-[var(--ok-ink)] whitespace-nowrap">
                    Target met
                  </span>
                )}
                {res.tone === "bad" && (
                  <span className="text-[10.5px] font-semibold px-[7px] py-px rounded-full border border-[var(--alert-line)] bg-[var(--card)] text-[var(--alert-ink)] whitespace-nowrap">
                    Attention
                  </span>
                )}
              </div>
              <div
                className={cn(
                  "text-[22px] max-sm:text-lg font-[620] tracking-[-0.02em] tabular-nums leading-[1.2]",
                  res.tone === "bad" ? "text-[var(--alert-ink)]" : "text-[var(--text)]",
                )}
              >
                {res.text}
              </div>
              {res.reason ? (
                <div className="text-[11.5px] text-[var(--alert-ink)] leading-[1.4]">{res.reason}</div>
              ) : out.note ? (
                <div className="text-[11.5px] text-[var(--muted-text)] leading-[1.4]">{out.note}</div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

type SavedCasesPanelProps = {
  activeCaseName: string;
  hasChanges: boolean;
  applyCase: (name: string, overrides: Values) => void;
  resetToBase: () => void;
  openSaveModal: (mode: "case" | "base") => void;
  caseActions: ReturnType<typeof useCaseActions>;
  compareOpen: boolean;
  setCompareOpen: Dispatch<SetStateAction<boolean>>;
  doc: ScenarioDocument;
  canEdit: boolean;
  toneCellCls: (
    tone: string | null | undefined,
  ) =>
    | ""
    | "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
    | "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold";
};

function SavedCasesPanel({
  activeCaseName,
  hasChanges,
  applyCase,
  resetToBase,
  openSaveModal,
  caseActions,
  compareOpen,
  setCompareOpen,
  doc,
  canEdit,
  toneCellCls,
}: SavedCasesPanelProps) {
  const { handleDeleteCase, comparisonColumns, variedComparisonInputs } = caseActions;

  return (
    <section className={SC_PANEL} aria-label="Saved cases">
      <div className={SC_PANEL_HEAD}>
        <h2 className={SC_PANEL_TITLE}>Saved cases</h2>
        <div className="flex gap-1.5 flex-wrap">
          <Button size="sm" variant="ghost" onClick={() => setCompareOpen((o) => !o)}>
            <GitCompare size={13} /> {compareOpen ? "Hide comparison" : "Compare side by side"}
          </Button>
          {canEdit && (
            <Button size="sm" variant="outline" onClick={() => openSaveModal("case")}>
              <Plus size={12} /> Save current as case
            </Button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-[7px] flex-wrap">
        <button
          type="button"
          className={cn(SC_CASE_PILL, activeCaseName === "Base case" && !hasChanges && SC_CASE_PILL_ON)}
          onClick={resetToBase}
        >
          Base case
        </button>
        {(doc.cases ?? []).map((c) => {
          const active = activeCaseName.toLowerCase() === c.name.toLowerCase();
          return (
            <span key={c.name} className="inline-flex items-center gap-0.5">
              <button
                type="button"
                className={cn(SC_CASE_PILL, active && SC_CASE_PILL_ON)}
                title={c.note || undefined}
                onClick={() => applyCase(c.name, c.values)}
              >
                {c.name}
              </button>
              {canEdit && (
                <button
                  type="button"
                  className="icon-tiny"
                  aria-label={`Remove saved case ${c.name}`}
                  title={`Remove "${c.name}"`}
                  onClick={() => void handleDeleteCase(c.name)}
                >
                  <Trash2 size={11} />
                </button>
              )}
            </span>
          );
        })}
      </div>

      {compareOpen && comparisonColumns.length > 1 && (
        <div className={cn(SC_TABLE_WRAP, "mt-3")}>
          <table className={SC_TABLE}>
            <thead>
              <tr>
                <th>Metric</th>
                {comparisonColumns.map((col) => (
                  <th key={col.key} className={SC_NUM_CELL} title={col.sub || undefined}>
                    <div>{col.label}</div>
                    {col.sub && (
                      <div className="lbl font-normal text-[10.5px] max-w-[130px] ml-auto truncate">
                        {col.sub}
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {variedComparisonInputs.length > 0 && (
                <>
                  <tr className="[&_td]:bg-[var(--surface-subtle)] [&_td]:text-[11px] [&_td]:font-[650] [&_td]:text-[var(--muted-text)] [&_td]:py-1.5">
                    <td colSpan={comparisonColumns.length + 1}>Changed inputs</td>
                  </tr>
                  {variedComparisonInputs.map((inp) => (
                    <tr key={`in-${inp.name}`}>
                      <td>{inp.label}</td>
                      {comparisonColumns.map((col) => (
                        <td key={col.key} className={SC_NUM_CELL}>
                          {formatInput(inp, col.values[inp.name] ?? inp.default)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </>
              )}
              <tr className="[&_td]:bg-[var(--surface-subtle)] [&_td]:text-[11px] [&_td]:font-[650] [&_td]:text-[var(--muted-text)] [&_td]:py-1.5">
                <td colSpan={comparisonColumns.length + 1}>Outputs</td>
              </tr>
              {doc.outputs.map((out, oi) => (
                <tr key={`out-${out.name}`}>
                  <td className="font-[550]">{out.label}</td>
                  {comparisonColumns.map((col) => {
                    const r = col.results[oi];
                    return (
                      <td key={col.key} className={cn(SC_NUM_CELL, toneCellCls(r?.tone))}>
                        {r?.text ?? CANT}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type SensitivityPanelProps = {
  values: Values;
  liveGrid: Value[][];
  sens: {
    output: string;
    rows: { input: string; values: InputValue[] };
    columns: { input: string; values: InputValue[] };
  };
  sensRowInput: ScenarioInputDoc;
  sensColInput: ScenarioInputDoc;
  sensOutput: ScenarioOutputDoc;
  toneCellCls: (
    tone: string | null | undefined,
  ) =>
    | ""
    | "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
    | "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold";
};

function SensitivityPanel({
  values,
  liveGrid,
  sens,
  sensRowInput,
  sensColInput,
  sensOutput,
  toneCellCls,
}: SensitivityPanelProps) {
  return (
    <section className={SC_PANEL} aria-label="Sensitivity table">
      <div className={SC_PANEL_HEAD}>
        <div>
          <h2 className={SC_PANEL_TITLE}>Sensitivity: {sensOutput.label}</h2>
          <div className="lbl mt-0.5">
            Rows: {sensRowInput.label} · Columns: {sensColInput.label}
          </div>
        </div>
      </div>
      <div className={SC_TABLE_WRAP}>
        <table className={SC_TABLE} data-testid="scenario-sensitivity-table">
          <thead>
            <tr>
              <th>
                {sensRowInput.label} \ {sensColInput.label}
              </th>
              {sens.columns.values.map((cv, ci) => (
                <th key={ci} className={SC_NUM_CELL}>
                  {formatInput(sensColInput, cv)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sens.rows.values.map((rv, ri) => (
              <tr key={ri}>
                <th scope="row">{formatInput(sensRowInput, rv)}</th>
                {sens.columns.values.map((cv, ci) => {
                  const cellVal = liveGrid[ri]?.[ci] ?? null;
                  const isCurrent =
                    valuesEqual(values[sensRowInput.name], rv) && valuesEqual(values[sensColInput.name], cv);
                  return (
                    <td
                      key={ci}
                      className={cn(
                        SC_NUM_CELL,
                        toneCellCls(toneOf(sensOutput, cellVal)),
                        isCurrent && "outline-2 outline-[var(--brand-accent)] -outline-offset-2 font-bold",
                      )}
                    >
                      {formatValue(cellVal, sensOutput.format, sensOutput.unit, sensOutput.decimals)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type ModelDetailsPanelProps = {
  detail: ScenarioDetail;
  detailTab: "working" | "sources" | "periods";
  setDetailTab: Dispatch<SetStateAction<"working" | "sources" | "periods">>;
  engine: Engine;
  liveRun: Run;
  doc: ScenarioDocument;
  periodLabels: string[];
  perPeriodFormulas: ScenarioFormulaDoc[];
};

type ScenarioSourcesProps = { detail: ScenarioDetail; doc: ScenarioDocument };

function ScenarioSources({ detail, doc }: ScenarioSourcesProps) {
  return (
    <div className={SC_TABLE_WRAP} data-testid="scenario-sources">
      <table className={SC_TABLE}>
        <thead>
          <tr>
            <th>Input</th>
            <th className={SC_NUM_CELL}>Starting value</th>
            <th>Basis</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {doc.inputs.map((inp) => (
            <tr key={inp.name}>
              <td className="font-[550]">{inp.label}</td>
              <td className={SC_NUM_CELL}>{formatInput(inp, inp.default)}</td>
              <td>
                {inp.source ? (
                  <div className="flex flex-col gap-1">
                    <EvidenceLink evidence={inp.source} context={{ spaceId: detail.space_id }} />
                    {inp.source.quote && <span className="lbl italic">“{inp.source.quote}”</span>}
                  </div>
                ) : (
                  <AssumptionTag setByName={inp.set_by?.name} spaceId={detail.space_id} />
                )}
              </td>
              <td className="lbl">{inp.note || "—"}</td>
            </tr>
          ))}
          {(doc.tables ?? []).map((tbl) => (
            <tr key={`tbl-${tbl.name}`}>
              <td className="font-[550]">{tbl.label} (table)</td>
              <td className={SC_NUM_CELL}>{tbl.keys.length} rows</td>
              <td>
                <AssumptionTag source={tbl.source} spaceId={detail.space_id} />
              </td>
              <td className="lbl">{tbl.note || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ModelDetailsPanel({
  detail,
  detailTab,
  setDetailTab,
  engine,
  liveRun,
  doc,
  periodLabels,
  perPeriodFormulas,
}: ModelDetailsPanelProps) {
  return (
    <section className={SC_PANEL} aria-label="Model details">
      <div className={SC_TABS} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={detailTab === "working"}
          className={cn(SC_TAB, detailTab === "working" && SC_TAB_ON)}
          onClick={() => setDetailTab("working")}
        >
          Show the working ({detail.working.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={detailTab === "sources"}
          className={cn(SC_TAB, detailTab === "sources" && SC_TAB_ON)}
          onClick={() => setDetailTab("sources")}
        >
          Sources &amp; assumptions ({doc.inputs.length + (doc.tables?.length ?? 0)})
        </button>
        {perPeriodFormulas.length > 0 && (
          <button
            type="button"
            role="tab"
            aria-selected={detailTab === "periods"}
            className={cn(SC_TAB, detailTab === "periods" && SC_TAB_ON)}
            onClick={() => setDetailTab("periods")}
          >
            By period ({periodLabels.length})
          </button>
        )}
      </div>

      {detailTab === "working" && (
        <div className="flex flex-col gap-2" data-testid="scenario-working">
          {detail.working.map((w) => {
            const liveVal = liveRun.values[w.name];
            const formatted = Array.isArray(liveVal)
              ? liveVal.map((item) => formatValue(item, w.format, w.unit)).join(" · ")
              : formatValue(liveVal ?? null, w.format, w.unit);
            return (
              <div key={w.name} className={SC_WORKING_ROW}>
                <div className="text-[13px] leading-[1.55] text-[var(--soft)] flex-[1_1_260px] min-w-0">
                  <strong className="text-[var(--text)]">{w.label}</strong>
                  {w.per_period && <span className="lbl ml-[5px]">(each period)</span>}
                  <span> = </span>
                  {w.parts.map((part, idx) =>
                    typeof part === "string" ? (
                      <span key={idx}>{part}</span>
                    ) : (
                      <span
                        key={idx}
                        className="inline-block px-[5px] mx-px rounded-[5px] bg-[var(--card)] border border-[var(--line)] text-[var(--text)] font-[550] text-[12.5px]"
                      >
                        {engine.label(part.name)}
                      </span>
                    ),
                  )}
                  {w.note && <div className="lbl mt-[3px]">{w.note}</div>}
                </div>
                <div className="font-mono text-[13px] font-semibold text-[var(--text)] whitespace-nowrap">
                  {formatted}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {detailTab === "sources" && <ScenarioSources detail={detail} doc={doc} />}

      {detailTab === "periods" && perPeriodFormulas.length > 0 && (
        <div className={SC_TABLE_WRAP}>
          <table className={SC_TABLE}>
            <thead>
              <tr>
                <th>Line item</th>
                {periodLabels.map((lbl, idx) => (
                  <th key={idx} className={SC_NUM_CELL}>
                    {lbl}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {perPeriodFormulas.map((f) => {
                const arr = liveRun.values[f.name];
                return (
                  <tr key={f.name}>
                    <td className="font-[550]">{f.label}</td>
                    {periodLabels.map((_, idx) => {
                      const v = Array.isArray(arr) ? arr[idx] : null;
                      return (
                        <td
                          key={idx}
                          className={SC_NUM_CELL}
                          title={v instanceof Failure ? v.reason : undefined}
                        >
                          {formatValue(v ?? null, f.format, f.unit, f.decimals)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type SaveCaseDialogProps = {
  detail: ScenarioDetail;
  saveModalMode: "base" | "closed" | "case";
  setSaveModalMode: Dispatch<SetStateAction<"base" | "closed" | "case">>;
  versionConflict: { conflict: ScenarioVersionConflict; pending: PendingSave } | null;
  caseName: string;
  setCaseName: Dispatch<SetStateAction<string>>;
  saveNote: string;
  setSaveNote: Dispatch<SetStateAction<string>>;
  postToRoom: boolean;
  setPostToRoom: Dispatch<SetStateAction<boolean>>;
  saving: boolean;
  handleSaveVersion: () => Promise<undefined>;
  isOlderVersion: boolean;
};

function SaveCaseDialog({
  detail,
  saveModalMode,
  setSaveModalMode,
  versionConflict,
  caseName,
  setCaseName,
  saveNote,
  setSaveNote,
  postToRoom,
  setPostToRoom,
  saving,
  handleSaveVersion,
  isOlderVersion,
}: SaveCaseDialogProps) {
  return (
    <ScDialog
      open={saveModalMode !== "closed" && !versionConflict}
      onClose={() => setSaveModalMode("closed")}
      title={saveModalMode === "case" ? "Save named case" : "Save as new starting values"}
      ariaLabel={saveModalMode === "case" ? "Save named case" : "Save starting values"}
      widthClass="max-w-[440px]"
    >
      <p className="lbl mt-1.5">
        {saveModalMode === "case"
          ? "Creates a new version of this calculator with your current slider positions saved as a named case everyone in the room can compare."
          : "Creates a new version of this calculator using your current slider values as the default base case."}
      </p>
      {isOlderVersion && (
        <ScBanner tone="warn" className="mt-2.5">
          <span>You are saving from an earlier version (v{detail.version}).</span>
        </ScBanner>
      )}
      <div className="flex flex-col gap-3 mt-3">
        {saveModalMode === "case" && (
          <ScField label="Case name" htmlFor="sc-case-name">
            <Input
              id="sc-case-name"
              autoFocus
              value={caseName}
              onChange={(e) => setCaseName(e.target.value)}
              placeholder="e.g. Downside, Upside, Committee stress"
              maxLength={60}
            />
          </ScField>
        )}
        <ScField label="Note (optional)" htmlFor="sc-save-note">
          <Input
            id="sc-save-note"
            value={saveNote}
            onChange={(e) => setSaveNote(e.target.value)}
            placeholder="Short rationale recorded with this version"
            maxLength={300}
          />
        </ScField>
        <label className="lbl inline-flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={postToRoom} onChange={(e) => setPostToRoom(e.target.checked)} />
          Post a summary card in {detail.space_name}
        </label>
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="ghost" onClick={() => setSaveModalMode("closed")}>
          Cancel
        </Button>
        <Button variant="accent" disabled={saving} onClick={() => void handleSaveVersion()}>
          <Calculator size={13} />
          {saving
            ? "Saving…"
            : isOlderVersion
              ? `Save from v${detail.version}`
              : `Save v${detail.version + 1}`}
        </Button>
      </div>
    </ScDialog>
  );
}

type VersionConflictDialogProps = {
  versionConflict: { conflict: ScenarioVersionConflict; pending: PendingSave } | null;
  setVersionConflict: Dispatch<
    SetStateAction<{ conflict: ScenarioVersionConflict; pending: PendingSave } | null>
  >;
  scenarioSave: ReturnType<typeof useScenarioSave>;
  executeSave: (pending: PendingSave, overwriteNewer?: boolean) => Promise<void>;
};

function VersionConflictDialog({
  versionConflict,
  setVersionConflict,
  scenarioSave,
  executeSave,
}: VersionConflictDialogProps) {
  const { saving, openingConflictVersion, handleOpenConflictVersion } = scenarioSave;

  return (
    <ScDialog
      open={Boolean(versionConflict)}
      onClose={() => setVersionConflict(null)}
      title="Newer version saved"
      ariaLabel="Newer calculator version exists"
      testId="scenario-version-conflict-dialog"
      widthClass="max-w-[460px]"
      icon={<AlertTriangle size={16} className="text-[var(--warn-ink)]" />}
    >
      {versionConflict && (
        <>
          <p className="mt-2.5 text-[13.5px] leading-normal text-[var(--text)]">
            {versionConflict.conflict.message}
          </p>
          {versionConflict.conflict.saved_at && (
            <p className="lbl mt-1">Saved {dateTime(versionConflict.conflict.saved_at)}</p>
          )}
          <p className="lbl mt-2 leading-[1.45]">
            Your adjustments are still on screen. You can open version {versionConflict.conflict.version} to
            review it, or save your version on top as version {versionConflict.conflict.version + 1}.
          </p>
          <div className="flex justify-end gap-2 mt-4 flex-wrap">
            <Button
              variant="ghost"
              disabled={saving || openingConflictVersion}
              onClick={() => setVersionConflict(null)}
            >
              Keep editing
            </Button>
            <Button
              variant="outline"
              disabled={saving || openingConflictVersion}
              onClick={() => void handleOpenConflictVersion()}
            >
              {openingConflictVersion ? "Opening…" : `Open version ${versionConflict.conflict.version}`}
            </Button>
            <Button
              variant="accent"
              disabled={saving || openingConflictVersion}
              onClick={() => void executeSave(versionConflict.pending, true)}
            >
              <Calculator size={13} />
              {saving ? "Saving…" : `Save mine as version ${versionConflict.conflict.version + 1}`}
            </Button>
          </div>
        </>
      )}
    </ScDialog>
  );
}

type ScenarioHeaderProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  canUserAuthor: boolean;
  detail: ScenarioDetail;
  copiedLink: boolean;
  setTemplateModalOpen: Dispatch<SetStateAction<boolean>>;
  hasChanges: boolean;
  resetToBase: () => void;
  scenarioSaving: ReturnType<typeof useScenarioSaving>;
  canEdit: boolean;
  canRemove: boolean;
  exportSaveReason: string;
  canSaveExport: boolean;
};

function ScenarioHeader({
  navigate,
  canUserAuthor,
  detail,
  copiedLink,
  setTemplateModalOpen,
  hasChanges,
  resetToBase,
  scenarioSaving,
  canEdit,
  canRemove,
  exportSaveReason,
  canSaveExport,
}: ScenarioHeaderProps) {
  const { openSaveModal, saving, caseActions } = scenarioSaving;

  const { handleCopyLink, exporting, handleExportExcel } = caseActions;

  return (
    <header className="flex items-start justify-between gap-4 flex-wrap pb-3.5 border-b border-[var(--line)]">
      <ScenarioTitle navigate={navigate} detail={detail} />

      <div className="flex items-center gap-2 flex-wrap max-sm:w-full max-sm:flex-nowrap">
        <Button
          size="sm"
          variant="outline"
          className="max-sm:hidden"
          disabled={!hasChanges}
          onClick={resetToBase}
          title="Restore all inputs to starting values"
        >
          <RotateCcw size={13} /> Reset
        </Button>
        {canEdit && (
          <Button size="sm" variant="outline" onClick={() => openSaveModal("case")}>
            <BookmarkPlus size={13} /> Save case
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="max-sm:hidden"
          onClick={() => void handleCopyLink()}
          title="Copy link to share within this room"
        >
          {copiedLink ? <Check size={13} /> : <Copy size={13} />} {copiedLink ? "Copied" : "Share link"}
        </Button>
        <ExportExcelButton
          exporting={exporting}
          handleExportExcel={handleExportExcel}
          exportSaveReason={exportSaveReason}
          canSaveExport={canSaveExport}
        />
        <ScenarioOptionsMenu
          navigate={navigate}
          canUserAuthor={canUserAuthor}
          detail={detail}
          copiedLink={copiedLink}
          setTemplateModalOpen={setTemplateModalOpen}
          hasChanges={hasChanges}
          resetToBase={resetToBase}
          saving={saving}
          caseActions={caseActions}
          canEdit={canEdit}
          canRemove={canRemove}
        />
      </div>

      <ScenarioDescription detail={detail} />
    </header>
  );
}

type UseScenarioSavingOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  refreshRoomList: (spaceId: string) => void;
  saveModalMode: "closed" | "base" | "case";
  setSaveModalMode: Dispatch<SetStateAction<"closed" | "base" | "case">>;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  setErrorKind: Dispatch<SetStateAction<"none" | "error" | "access">>;
  setErrorMsg: Dispatch<SetStateAction<string>>;
  values: Values;
  activeCaseName: string;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  scenarioLoader: ReturnType<typeof useScenarioLoader>;
  liveRun: Run | null;
  liveResults: Result[];
  hasChanges: boolean;
  resetToBase: () => void;
  postToRoom: boolean;
  setPostToRoom: Dispatch<SetStateAction<boolean>>;
  caseName: string;
  setCaseName: Dispatch<SetStateAction<string>>;
  saveNote: string;
  setSaveNote: Dispatch<SetStateAction<string>>;
};

function useScenarioSaving({
  navigate,
  refreshRoomList,
  saveModalMode,
  setSaveModalMode,
  detail,
  setDetail,
  setErrorKind,
  setErrorMsg,
  values,
  activeCaseName,
  setActiveCaseName,
  scenarioLoader,
  liveRun,
  liveResults,
  hasChanges,
  resetToBase,
  postToRoom,
  setPostToRoom,
  caseName,
  setCaseName,
  saveNote,
  setSaveNote,
}: UseScenarioSavingOptions) {
  const { setVersionConflict, setCopiedLink, engine } = scenarioLoader;

  const openSaveModal = (mode: "case" | "base") => {
    setVersionConflict(null);
    setSaveModalMode(mode);
    setCaseName(mode === "case" && activeCaseName !== "Base case" ? activeCaseName : "");
    setSaveNote("");
    setPostToRoom(false);
  };
  const scenarioSave = useScenarioSave({
    navigate,
    refreshRoomList,
    detail,
    setDetail,
    setErrorKind,
    setErrorMsg,
    activeCaseName,
    setActiveCaseName,
    setSaveModalMode,
    scenarioLoader,
    resetToBase,
  });
  const { saving, executeSave } = scenarioSave;
  const handleSaveVersion = useSaveVersion({
    detail,
    values,
    saveModalMode,
    caseName,
    saveNote,
    postToRoom,
    saving,
    executeSave,
  });
  const caseActions = useCaseActions({
    navigate,
    detail,
    setDetail,
    values,
    activeCaseName,
    setCopiedLink,
    engine,
    liveRun,
    liveResults,
    hasChanges,
    saving,
    executeSave,
  });
  return { openSaveModal, scenarioSave, saving, executeSave, handleSaveVersion, caseActions };
}

type ScenarioPanelsProps = {
  detail: ScenarioDetail;
  values: Values;
  setValues: Dispatch<SetStateAction<Values>>;
  activeCaseName: string;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  detailTab: "working" | "periods" | "sources";
  setDetailTab: Dispatch<SetStateAction<"working" | "periods" | "sources">>;
  engine: Engine;
  liveRun: Run;
  liveResults: Result[];
  liveGrid: Value[][] | null;
  scenarioInputs: {
    changedInputs: Set<string>;
    hasChanges: boolean;
    groupedInputs: { name: string; items: ScenarioInputDoc[] }[];
    applyCase: (name: string, overrides: Values) => void;
  };
  resetToBase: () => void;
  openSaveModal: (mode: "case" | "base") => void;
  caseActions: ReturnType<typeof useCaseActions>;
  compareOpen: boolean;
  setCompareOpen: Dispatch<SetStateAction<boolean>>;
  doc: ScenarioDocument;
  canEdit: boolean;
  sens:
    | {
        output: string;
        rows: { input: string; values: InputValue[] };
        columns: { input: string; values: InputValue[] };
      }
    | undefined;
  sensRowInput: ScenarioInputDoc | undefined;
  sensColInput: ScenarioInputDoc | undefined;
  sensOutput: ScenarioOutputDoc | undefined;
  periodLabels: string[];
  perPeriodFormulas: ScenarioFormulaDoc[];
  toneCellCls: (
    tone: string | null | undefined,
  ) =>
    | ""
    | "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
    | "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold";
};

function ScenarioPanels({
  detail,
  values,
  setValues,
  activeCaseName,
  setActiveCaseName,
  detailTab,
  setDetailTab,
  engine,
  liveRun,
  liveResults,
  liveGrid,
  scenarioInputs,
  resetToBase,
  openSaveModal,
  caseActions,
  compareOpen,
  setCompareOpen,
  doc,
  canEdit,
  sens,
  sensRowInput,
  sensColInput,
  sensOutput,
  periodLabels,
  perPeriodFormulas,
  toneCellCls,
}: ScenarioPanelsProps) {
  const { hasChanges, applyCase } = scenarioInputs;

  return (
    <div className="grid grid-cols-[minmax(320px,410px)_minmax(0,1fr)] max-[920px]:grid-cols-1 gap-5 items-start">
      <ScenarioInputsPanel
        detail={detail}
        values={values}
        setValues={setValues}
        setActiveCaseName={setActiveCaseName}
        scenarioInputs={scenarioInputs}
        resetToBase={resetToBase}
        doc={doc}
        periodLabels={periodLabels}
      />

      <div className="flex flex-col gap-[18px] min-w-0">
        <ScenarioResultsPanel liveResults={liveResults} doc={doc} />

        <SavedCasesPanel
          activeCaseName={activeCaseName}
          hasChanges={hasChanges}
          applyCase={applyCase}
          resetToBase={resetToBase}
          openSaveModal={openSaveModal}
          caseActions={caseActions}
          compareOpen={compareOpen}
          setCompareOpen={setCompareOpen}
          doc={doc}
          canEdit={canEdit}
          toneCellCls={toneCellCls}
        />

        {(doc.charts?.length ?? 0) > 0 && (
          <section aria-label="Charts">
            <ScenarioCharts doc={doc} engine={engine} run={liveRun} values={values} />
          </section>
        )}

        {sens && sensRowInput && sensColInput && sensOutput && liveGrid && (
          <SensitivityPanel
            values={values}
            liveGrid={liveGrid}
            sens={sens}
            sensRowInput={sensRowInput}
            sensColInput={sensColInput}
            sensOutput={sensOutput}
            toneCellCls={toneCellCls}
          />
        )}

        <ModelDetailsPanel
          detail={detail}
          detailTab={detailTab}
          setDetailTab={setDetailTab}
          engine={engine}
          liveRun={liveRun}
          doc={doc}
          periodLabels={periodLabels}
          perPeriodFormulas={perPeriodFormulas}
        />
      </div>
    </div>
  );
}

export function ScenarioView({ scenarioId, spaces, navigate }: FeatureViewProps & { scenarioId: string }) {
  const canUserAuthor = useFeature("calculators");
  const [roomScenarios, setRoomScenarios] = useState<ScenarioSummary[]>([]);
  const roomListSeq = useRef(0);
  const refreshRoomList = useCallback((spaceId: string) => {
    const seq = ++roomListSeq.current;
    void scenariosApi
      .listForSpace(spaceId)
      .then((list) => roomListSeq.current === seq && setRoomScenarios(list))
      .catch(() => roomListSeq.current === seq && setRoomScenarios([]));
  }, []);
  const [saveModalMode, setSaveModalMode] = useState<"closed" | "case" | "base">("closed");
  const [detail, setDetail] = useState<ScenarioDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorKind, setErrorKind] = useState<"none" | "access" | "error">("none");
  const [errorMsg, setErrorMsg] = useState("");
  const [values, setValues] = useState<Values>({});
  const [activeCaseName, setActiveCaseName] = useState("Base case");
  const [detailTab, setDetailTab] = useState<"working" | "sources" | "periods">("working");
  const scenarioLoader = useScenarioLoader({
    scenarioId,
    refreshRoomList,
    detail,
    setDetail,
    setLoading,
    setErrorKind,
    setErrorMsg,
    setValues,
    setActiveCaseName,
    setDetailTab,
    saveModalMode,
    setSaveModalMode,
  });
  const {
    versionConflict,
    setVersionConflict,
    copiedLink,
    templateModalOpen,
    setTemplateModalOpen,
    loadScenario,
    engine,
  } = scenarioLoader;
  const liveRun = useMemo(() => (engine ? engine.run(values) : null), [engine, values]);
  const liveResults = useMemo(() => (engine && liveRun ? engine.results(liveRun) : []), [engine, liveRun]);
  const liveGrid = useMemo(
    () => (engine && liveRun && detail?.document.sensitivity ? engine.grid(liveRun) : null),
    [engine, liveRun, detail],
  );
  const scenarioInputs = useScenarioInputs(detail, values, setValues, setActiveCaseName);
  const { changedInputs, hasChanges, applyCase } = scenarioInputs;
  const resetToBase = () => applyCase("Base case", {});
  const [postToRoom, setPostToRoom] = useState(false);
  const [caseName, setCaseName] = useState("");
  const [saveNote, setSaveNote] = useState("");
  const scenarioSaving = useScenarioSaving({
    navigate,
    refreshRoomList,
    saveModalMode,
    setSaveModalMode,
    detail,
    setDetail,
    setErrorKind,
    setErrorMsg,
    values,
    activeCaseName,
    setActiveCaseName,
    scenarioLoader,
    liveRun,
    liveResults,
    hasChanges,
    resetToBase,
    postToRoom,
    setPostToRoom,
    caseName,
    setCaseName,
    saveNote,
    setSaveNote,
  });
  const { openSaveModal, scenarioSave, saving, executeSave, handleSaveVersion, caseActions } = scenarioSaving;

  const [compareOpen, setCompareOpen] = useState(true);
  if (loading) {
    return (
      <div className={SC_PAGE}>
        <div className={SC_INNER}>
          <div className="lbl flex items-center gap-2 pt-6">
            <Loader2 size={15} className="animate-spin" /> Loading calculator…
          </div>
        </div>
      </div>
    );
  }
  if (errorKind !== "none" || !detail || !engine || !liveRun) {
    return (
      <ScenarioProblem
        scenarioId={scenarioId}
        navigate={navigate}
        errorKind={errorKind}
        errorMsg={errorMsg}
        loadScenario={loadScenario}
      />
    );
  }
  const doc = detail.document;
  const isOlderVersion = Boolean(
    detail.latest_scenario_id && detail.latest_scenario_id !== detail.scenario_id,
  );
  const canEdit = detail.can_edit !== false && !detail.archived;
  const canRemove = detail.can_remove === true && !detail.archived;
  const exportSaveReason = detail.export_save_reason || "";
  const canSaveExport = detail.can_save_export !== false && !exportSaveReason;
  const sens = doc.sensitivity;
  const sensRowInput = sens ? doc.inputs.find((i) => i.name === sens.rows.input) : undefined;
  const sensColInput = sens ? doc.inputs.find((i) => i.name === sens.columns.input) : undefined;
  const sensOutput = sens ? doc.outputs.find((o) => o.name === sens.output) : undefined;
  const periodLabels = doc.periods?.labels ?? [];
  const perPeriodFormulas = doc.formulas.filter((f) => f.per_period);
  const toneCellCls = (tone: string | null | undefined) =>
    tone === "good"
      ? "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
      : tone === "bad"
        ? "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold"
        : "";
  return (
    <div className={SC_PAGE} data-testid="scenario-view">
      <div className={SC_INNER}>
        <ScenarioBreadcrumb navigate={navigate} roomScenarios={roomScenarios} detail={detail} />

        <ScenarioHeader
          navigate={navigate}
          canUserAuthor={canUserAuthor}
          detail={detail}
          copiedLink={copiedLink}
          setTemplateModalOpen={setTemplateModalOpen}
          hasChanges={hasChanges}
          resetToBase={resetToBase}
          scenarioSaving={scenarioSaving}
          canEdit={canEdit}
          canRemove={canRemove}
          exportSaveReason={exportSaveReason}
          canSaveExport={canSaveExport}
        />

        {exportSaveReason && (
          <ScBanner tone="warn" testId="scenario-export-notice">
            <span className="inline-flex items-start gap-2 min-w-0">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>{exportSaveReason}</span>
            </span>
          </ScBanner>
        )}

        {isOlderVersion && <OldVersionBanner navigate={navigate} detail={detail} />}

        {hasChanges && (
          <VersionConflictBanner
            changedInputs={changedInputs}
            resetToBase={resetToBase}
            openSaveModal={openSaveModal}
            canEdit={canEdit}
          />
        )}

        <ScenarioPanels
          detail={detail}
          values={values}
          setValues={setValues}
          activeCaseName={activeCaseName}
          setActiveCaseName={setActiveCaseName}
          detailTab={detailTab}
          setDetailTab={setDetailTab}
          engine={engine}
          liveRun={liveRun}
          liveResults={liveResults}
          liveGrid={liveGrid}
          scenarioInputs={scenarioInputs}
          resetToBase={resetToBase}
          openSaveModal={openSaveModal}
          caseActions={caseActions}
          compareOpen={compareOpen}
          setCompareOpen={setCompareOpen}
          doc={doc}
          canEdit={canEdit}
          sens={sens}
          sensRowInput={sensRowInput}
          sensColInput={sensColInput}
          sensOutput={sensOutput}
          periodLabels={periodLabels}
          perPeriodFormulas={perPeriodFormulas}
          toneCellCls={toneCellCls}
        />
      </div>

      <SaveCaseDialog
        detail={detail}
        saveModalMode={saveModalMode}
        setSaveModalMode={setSaveModalMode}
        versionConflict={versionConflict}
        caseName={caseName}
        setCaseName={setCaseName}
        saveNote={saveNote}
        setSaveNote={setSaveNote}
        postToRoom={postToRoom}
        setPostToRoom={setPostToRoom}
        saving={saving}
        handleSaveVersion={handleSaveVersion}
        isOlderVersion={isOlderVersion}
      />

      <VersionConflictDialog
        versionConflict={versionConflict}
        setVersionConflict={setVersionConflict}
        scenarioSave={scenarioSave}
        executeSave={executeSave}
      />

      {templateModalOpen && (
        <TemplatePickerModal
          spaceId={detail.space_id}
          spaces={spaces}
          onClose={() => setTemplateModalOpen(false)}
          onCreated={(id) => navigate({ view: "scenario", scenarioId: id })}
        />
      )}
    </div>
  );
}
