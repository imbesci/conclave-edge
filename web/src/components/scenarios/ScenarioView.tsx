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
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import { ApiError } from "@/lib/api";
import { useFeature } from "@/lib/feature-flags";
import type { FeatureViewProps } from "@/lib/features";
import {
  CANT,
  Engine,
  Failure,
  formatInput,
  formatValue,
  readValue,
  snap,
  toneOf,
  type InputValue,
  type Values,
} from "@/lib/scenario-engine";
import {
  calculatorLibraryApi,
  parseScenarioVersionConflict,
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

import "./scenarios.css";

/** How much of a slider's track is behind its handle, in percent. */
function fillOf(value: number, min: number, max: number): number {
  return max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
}

function valuesEqual(a: InputValue | undefined, b: InputValue | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return a === b;
}

function NumberField({
  id,
  input,
  value,
  ariaLabel,
  className,
  style,
  onChange,
  onProblemChange,
}: {
  id: string;
  input: ScenarioInputDoc;
  value: number;
  ariaLabel?: string;
  className?: string;
  style?: React.CSSProperties;
  onChange: (next: number) => void;
  onProblemChange?: (problem: string | null) => void;
}) {
  const [draft, setDraft] = useState<string>(() => String(value));
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const beforeEditRef = useRef<number>(value);
  const lastOwnValueRef = useRef<number>(value);
  const cancelledRef = useRef(false);
  const onProblemRef = useRef(onProblemChange);
  onProblemRef.current = onProblemChange;

  const reportProblem = useCallback((next: string | null) => {
    setProblem(next);
    onProblemRef.current?.(next);
  }, []);

  const commitModel = useCallback(
    (next: number) => {
      if (lastOwnValueRef.current === next && value === next) return;
      lastOwnValueRef.current = next;
      onChange(next);
    },
    [onChange, value],
  );

  useEffect(() => {
    if (value !== lastOwnValueRef.current) {
      lastOwnValueRef.current = value;
      if (!editing) setDraft(String(value));
      reportProblem(null);
    }
  }, [value, editing, reportProblem]);

  const scalarSpec = useMemo(() => ({ ...input, per_period: false }), [input]);

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      className={cn("sc-num-input", problem && "is-invalid", className)}
      style={style}
      aria-label={ariaLabel}
      aria-invalid={Boolean(problem)}
      value={editing ? draft : String(value)}
      onFocus={() => {
        cancelledRef.current = false;
        beforeEditRef.current = value;
        lastOwnValueRef.current = value;
        setEditing(true);
        setDraft(String(value));
        reportProblem(null);
      }}
      onChange={(e) => {
        const txt = e.target.value;
        setDraft(txt);
        const parsed = readValue(scalarSpec, txt);
        if ("problem" in parsed) {
          reportProblem(parsed.problem);
          commitModel(beforeEditRef.current);
          return;
        }
        reportProblem(null);
        commitModel(parsed.value as number);
      }}
      onBlur={() => {
        setEditing(false);
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        const parsed = readValue(scalarSpec, draft);
        if ("problem" in parsed) {
          reportProblem(parsed.problem);
          setDraft(String(beforeEditRef.current));
          commitModel(beforeEditRef.current);
          return;
        }
        reportProblem(null);
        const committed = parsed.value as number;
        setDraft(String(committed));
        commitModel(committed);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          cancelledRef.current = true;
          setEditing(false);
          setDraft(String(beforeEditRef.current));
          reportProblem(null);
          commitModel(beforeEditRef.current);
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
  style,
  onChange,
  onProblemChange,
}: {
  id: string;
  input: ScenarioInputDoc;
  value: string;
  ariaLabel?: string;
  className?: string;
  style?: React.CSSProperties;
  onChange: (next: string) => void;
  onProblemChange?: (problem: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const editingRef = useRef(false);
  const beforeEditRef = useRef<string>(value);
  const lastOwnValueRef = useRef<string>(value);
  const cancelledRef = useRef(false);
  const onProblemRef = useRef(onProblemChange);
  onProblemRef.current = onProblemChange;

  const reportProblem = useCallback((next: string | null) => {
    setProblem(next);
    onProblemRef.current?.(next);
  }, []);

  const commitModel = useCallback(
    (next: string) => {
      if (lastOwnValueRef.current === next && value === next) return;
      lastOwnValueRef.current = next;
      onChange(next);
    },
    [onChange, value],
  );

  useEffect(() => {
    if (value !== lastOwnValueRef.current) {
      lastOwnValueRef.current = value;
      if (!editingRef.current && inputRef.current && inputRef.current.value !== value) {
        inputRef.current.value = value;
      }
      reportProblem(null);
    }
  }, [value, reportProblem]);

  const scalarSpec = useMemo(() => ({ ...input, per_period: false }), [input]);

  return (
    <input
      ref={inputRef}
      id={id}
      type="date"
      className={cn(className, problem && "is-invalid")}
      style={style}
      aria-label={ariaLabel}
      aria-invalid={Boolean(problem)}
      min={typeof input.min === "string" ? input.min : undefined}
      max={typeof input.max === "string" ? input.max : undefined}
      defaultValue={value}
      onFocus={() => {
        cancelledRef.current = false;
        editingRef.current = true;
        beforeEditRef.current = value;
        lastOwnValueRef.current = value;
        reportProblem(null);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        const parsed = readValue(scalarSpec, raw);
        if ("problem" in parsed) {
          reportProblem(parsed.problem);
          commitModel(beforeEditRef.current);
          return;
        }
        reportProblem(null);
        commitModel(String(parsed.value));
      }}
      onBlur={(e) => {
        editingRef.current = false;
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        const raw = e.currentTarget.value;
        const parsed = readValue(scalarSpec, raw);
        if ("problem" in parsed) {
          reportProblem(parsed.problem);
          e.currentTarget.value = beforeEditRef.current;
          commitModel(beforeEditRef.current);
          return;
        }
        reportProblem(null);
        const committed = String(parsed.value);
        commitModel(committed);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          cancelledRef.current = true;
          editingRef.current = false;
          e.currentTarget.value = beforeEditRef.current;
          reportProblem(null);
          commitModel(beforeEditRef.current);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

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
  const [problem, setProblem] = useState<string | null>(null);

  const id = `sc-in-${input.name}`;
  const isNumeric = ["number", "percent", "bps", "multiple", "currency"].includes(input.type);
  const unitSuffix =
    input.type === "percent"
      ? "%"
      : input.type === "bps"
        ? "bps"
        : input.type === "multiple"
          ? "x"
          : input.unit || "";

  return (
    <div className={cn("sc-input-row", isChanged && "is-changed")}>
      <div className="sc-input-top">
        <label htmlFor={id} className="sc-input-label">
          {input.label}
        </label>
        <span className="lbl" style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
          {formatInput(input, value)}
        </span>
      </div>

      {isNumeric && (
        <div className="sc-input-controls">
          <input
            type="range"
            className="sc-range"
            aria-label={`${input.label} slider`}
            min={Number(input.min ?? 0)}
            max={Number(input.max ?? 100)}
            step={input.step ?? "any"}
            value={Number(value)}
            style={{ "--at": `${fillOf(Number(value), Number(input.min ?? 0), Number(input.max ?? 100))}%` } as React.CSSProperties}
            onChange={(e) => {
              const v = snap(input, Number(e.target.value));
              setProblem(null);
              onChange(v);
            }}
          />
          <div style={{ position: "relative" }}>
            <NumberField
              id={id}
              input={input}
              value={Number(value)}
              ariaLabel={`${input.label} value${unitSuffix ? ` (${unitSuffix})` : ""}`}
              onChange={(v) => onChange(v)}
              onProblemChange={setProblem}
            />
          </div>
        </div>
      )}

      {input.type === "choice" && (
        <select
          id={id}
          className="sc-select"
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
            className="sc-switch"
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
          className="sc-text-input"
          onChange={(v) => onChange(v)}
          onProblemChange={setProblem}
        />
      )}

      {problem && (
        <div className="sc-input-err" role="alert">
          {problem}
        </div>
      )}

      <div className="sc-input-foot">
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {input.source ? (
            <EvidenceLink evidence={input.source} context={{ spaceId }} />
          ) : input.set_by?.name ? (
            <span className="sc-assumption-tag is-human">Set by {input.set_by.name}</span>
          ) : (
            <span className="sc-assumption-tag">Assumption</span>
          )}
          {isChanged && (
            <span className="lbl">Base: {formatInput(input, input.default)}</span>
          )}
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
    <div className={cn("sc-input-row", isChanged && "is-changed")}>
      <div className="sc-input-top">
        <span className="sc-input-label">{input.label}</span>
        <span className="lbl">{input.unit || (input.type === "percent" ? "%" : input.type === "bps" ? "bps" : "")}</span>
      </div>
      <div className="sc-period-inputs">
        {labels.map((lbl, idx) => (
          <div key={idx} className="sc-period-cell">
            <label htmlFor={`sc-pp-${input.name}-${idx}`}>{lbl}</label>
            {input.type === "date" ? (
              <DateField
                id={`sc-pp-${input.name}-${idx}`}
                input={input}
                value={String(arr[idx] ?? "")}
                className="sc-num-input"
                style={{ textAlign: "left" }}
                onChange={(nextVal) => {
                  const next = [...arr];
                  next[idx] = nextVal;
                  onChange(next);
                }}
                onProblemChange={(p) => setCellProblem(idx, p)}
              />
            ) : (
              <NumberField
                id={`sc-pp-${input.name}-${idx}`}
                input={input}
                value={Number(arr[idx] ?? 0)}
                style={{ textAlign: "right" }}
                onChange={(nextVal) => {
                  const next = [...arr];
                  next[idx] = nextVal;
                  onChange(next);
                }}
                onProblemChange={(p) => setCellProblem(idx, p)}
              />
            )}
          </div>
        ))}
      </div>
      {activeProblem && (
        <div className="sc-input-err" role="alert">
          {activeProblem}
        </div>
      )}
      <div className="sc-input-foot">
        {input.source ? (
          <EvidenceLink evidence={input.source} context={{ spaceId }} />
        ) : input.set_by?.name ? (
          <span className="sc-assumption-tag is-human">Set by {input.set_by.name}</span>
        ) : (
          <span className="sc-assumption-tag">Assumption</span>
        )}
      </div>
    </div>
  );
}

export function ScenarioView({
  scenarioId,
  spaces,
  navigate,
}: FeatureViewProps & { scenarioId: string }) {
  const canUserAuthor = useFeature("calculators.user_authoring");
  const [detail, setDetail] = useState<ScenarioDetail | null>(null);
  const [roomScenarios, setRoomScenarios] = useState<ScenarioSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorKind, setErrorKind] = useState<"none" | "access" | "error">("none");
  const [errorMsg, setErrorMsg] = useState("");

  // Local slider values — personal to this viewer until saved as a new version
  const [values, setValues] = useState<Values>({});
  const [activeCaseName, setActiveCaseName] = useState<string>("Base case");
  const [detailTab, setDetailTab] = useState<"working" | "sources" | "periods">("working");
  const [compareOpen, setCompareOpen] = useState(true);

  // Modals & busy flags
  const [saveModalMode, setSaveModalMode] = useState<"closed" | "case" | "base">("closed");
  const [caseName, setCaseName] = useState("");
  const [saveNote, setSaveNote] = useState("");
  const [postToRoom, setPostToRoom] = useState(false);
  const [saving, setSaving] = useState(false);
  const [openingConflictVersion, setOpeningConflictVersion] = useState(false);
  const [versionConflict, setVersionConflict] = useState<{
    conflict: ScenarioVersionConflict;
    pending: {
      scenarioId: string;
      payload: SaveScenarioVersionPayload;
      kind: "case" | "base" | "delete_case";
      caseName?: string;
    };
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);

  // The calculator on screen, and the newest one asked for: a slow answer for one the reader has left is dropped.
  const shownIdRef = useRef<string | null>(null);
  const loadSeq = useRef(0);

  const roomListSeq = useRef(0);
  const refreshRoomList = useCallback((spaceId: string) => {
    const seq = ++roomListSeq.current;
    void scenariosApi
      .listForSpace(spaceId)
      .then((list) => roomListSeq.current === seq && setRoomScenarios(list))
      .catch(() => roomListSeq.current === seq && setRoomScenarios([]));
  }, []);

  const loadScenario = useCallback(async (id: string) => {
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
        setErrorMsg("This calculator is unavailable. It may have been removed, or you may no longer have access to its room.");
      } else {
        setErrorKind("error");
        setErrorMsg((err as Error).message || "Could not load this calculator.");
      }
    } finally {
      if (loadSeq.current === seq) setLoading(false);
    }
  }, [refreshRoomList]);

  useEffect(() => {
    if (shownIdRef.current === scenarioId) {
      // Just saved here, or back before another one had loaded: it is already on screen, with the reader's case and tab.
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

  const liveRun = useMemo(() => {
    if (!engine) return null;
    return engine.run(values);
  }, [engine, values]);

  const liveResults = useMemo(() => {
    if (!engine || !liveRun) return [];
    return engine.results(liveRun);
  }, [engine, liveRun]);

  const liveGrid = useMemo(() => {
    if (!engine || !liveRun || !detail?.document.sensitivity) return null;
    return engine.grid(liveRun);
  }, [engine, liveRun, detail]);

  const changedInputs = useMemo(() => {
    if (!detail) return new Set<string>();
    const out = new Set<string>();
    for (const inp of detail.document.inputs) {
      if (!valuesEqual(values[inp.name], inp.default)) out.add(inp.name);
    }
    return out;
  }, [detail, values]);

  const hasChanges = changedInputs.size > 0;

  // Group inputs preserving declaration order
  const groupedInputs = useMemo(() => {
    if (!detail) return [];
    const groups: { name: string; items: ScenarioInputDoc[] }[] = [];
    for (const inp of detail.document.inputs) {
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
    for (const inp of detail.document.inputs) {
      next[inp.name] = inp.name in overrides ? overrides[inp.name]! : inp.default;
    }
    setValues(next);
    setActiveCaseName(name);
  };

  const resetToBase = () => {
    applyCase("Base case", {});
  };

  const openSaveModal = (mode: "case" | "base") => {
    setVersionConflict(null);
    setSaveModalMode(mode);
    setCaseName(mode === "case" && activeCaseName !== "Base case" ? activeCaseName : "");
    setSaveNote("");
    setPostToRoom(false);
  };

  const executeSave = async (
    pending: {
      scenarioId: string;
      payload: SaveScenarioVersionPayload;
      kind: "case" | "base" | "delete_case";
      caseName?: string;
    },
    overwriteNewer = false,
  ) => {
    setSaving(true);
    const before = shownIdRef.current;
    try {
      const created = await scenariosApi.saveVersion(pending.scenarioId, {
        ...pending.payload,
        ...(overwriteNewer ? { overwrite_newer: true } : {}),
      });
      setVersionConflict(null);
      // Another calculator was opened while this was saving: stay there.
      if (shownIdRef.current !== before) {
        toast.success(`Saved as v${created.version}`);
        return;
      }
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
        if (pending.caseName && activeCaseName.toLowerCase() === pending.caseName.toLowerCase()) {
          resetToBase();
        }
      }
      navigate({ view: "scenario", scenarioId: created.scenario_id }, true);
    } catch (err) {
      const conflict = parseScenarioVersionConflict(err);
      if (conflict) {
        setVersionConflict({ conflict, pending });
        return;
      }
      const fallback =
        pending.kind === "case"
          ? "Could not save case."
          : pending.kind === "base"
            ? "Could not save new version."
            : "Could not remove case.";
      toast.error((err as Error).message || fallback);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenConflictVersion = async () => {
    if (!detail || !versionConflict || openingConflictVersion) return;
    setOpeningConflictVersion(true);
    try {
      let targetId = versionConflict.conflict.scenario_id;
      if (!targetId) {
        const fresh = await scenariosApi.get(detail.scenario_id);
        const match = fresh.versions.find((v) => v.version === versionConflict.conflict.version);
        targetId = match?.scenario_id || fresh.latest_scenario_id;
      }
      setVersionConflict(null);
      setSaveModalMode("closed");
      if (targetId && targetId !== detail.scenario_id) {
        navigate({ view: "scenario", scenarioId: targetId });
      } else if (targetId) {
        void loadScenario(targetId);
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not open newer version.");
    } finally {
      setOpeningConflictVersion(false);
    }
  };

  const handleSaveVersion = async () => {
    if (!detail || saving) return;
    if (saveModalMode === "case") {
      const trimmed = caseName.trim();
      if (!trimmed) {
        toast.error("Enter a name for this case.");
        return;
      }
      if (trimmed.toLowerCase() === "base case") {
        toast.error("Choose a name other than Base case.");
        return;
      }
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

    // Save current slider values as the new starting (base) values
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

  const handleDeleteCase = async (nameToDelete: string) => {
    if (!detail || saving) return;
    if (!(await confirmDialog({ title: `Remove saved case “${nameToDelete}”?`, body: "This creates a new version of the calculator.", confirm: "Remove", danger: true }))) {
      return;
    }
    const remaining = (detail.document.cases ?? []).filter(
      (c) => c.name.toLowerCase() !== nameToDelete.toLowerCase(),
    );
    await executeSave({
      scenarioId: detail.scenario_id,
      kind: "delete_case",
      caseName: nameToDelete,
      payload: {
        cases: remaining,
        note: `Removed case "${nameToDelete}"`,
        base_version: detail.version,
      },
    });
  };

  const handleCopyLink = async () => {
    if (!detail) return;
    const url = `${window.location.origin}/scenarios/${encodeURIComponent(detail.scenario_id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      toast.success(`Link copied — teammates in ${detail.space_name} can open it`);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      toast.error("Could not copy link.");
    }
  };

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
        toast.success(res.saveReason ? `Downloaded ${res.filename}. ${res.saveReason}` : `Downloaded ${res.filename}`);
        if (res.saveReason) {
          setDetail((prev) =>
            prev ? { ...prev, can_save_export: false, export_save_reason: res.saveReason } : prev,
          );
        }
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not export to Excel.");
    } finally {
      setExporting(false);
    }
  };

  // Side-by-side comparison columns: Base case + saved cases + Current unsaved sliders
  const comparisonColumns = useMemo(() => {
    if (!detail || !engine) return [];
    const baseValues: Values = {};
    for (const inp of detail.document.inputs) baseValues[inp.name] = inp.default;

    const cols: { key: string; label: string; sub?: string; values: Values; results: ReturnType<Engine["results"]> }[] = [
      { key: "__base__", label: "Base case", values: baseValues, results: engine.results(engine.run(baseValues)) },
    ];
    for (const c of detail.document.cases ?? []) {
      const merged = { ...baseValues, ...c.values };
      cols.push({
        key: c.name,
        label: c.name,
        sub: c.by?.name ? `Saved by ${plainAuthor(c.by.name)}` : c.note,
        values: merged,
        results: engine.results(engine.run(merged)),
      });
    }
    const matchesSaved = cols.some((col) =>
      detail.document.inputs.every((inp) => valuesEqual(col.values[inp.name], values[inp.name])),
    );
    if (!matchesSaved && liveRun) {
      cols.push({
        key: "__current__",
        label: "Your sliders",
        sub: "Unsaved",
        values,
        results: liveResults,
      });
    }
    return cols;
  }, [detail, engine, values, liveRun, liveResults]);

  const variedComparisonInputs = useMemo(() => {
    if (!detail || comparisonColumns.length <= 1) return [];
    return detail.document.inputs.filter((inp) =>
      comparisonColumns.some((col) => !valuesEqual(col.values[inp.name], inp.default)),
    );
  }, [detail, comparisonColumns]);

  if (loading) {
    return (
      <div className="sc-page">
        <div className="sc-inner">
          <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, paddingTop: 24 }}>
            <Loader2 size={15} className="animate-spin" /> Loading calculator…
          </div>
        </div>
      </div>
    );
  }

  if (errorKind !== "none" || !detail || !engine || !liveRun) {
    return (
      <div className="sc-page">
        <div className="sc-inner">
          <div className="sc-panel" style={{ maxWidth: 560, marginTop: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <AlertTriangle size={17} style={{ color: "var(--alert-ink)" }} />
              <strong style={{ fontSize: 15 }}>
                {errorKind === "access" ? "Calculator unavailable" : "Could not load calculator"}
              </strong>
            </div>
            <p className="lbl" style={{ fontSize: 13.5, lineHeight: 1.5, margin: "0 0 14px" }}>
              {errorMsg || "This calculator could not be opened."}
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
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

  const doc = detail.document;
  const isOlderVersion = detail.latest_scenario_id && detail.latest_scenario_id !== detail.scenario_id;
  const canEdit = detail.can_edit !== false && !detail.archived;
  const exportSaveReason = detail.export_save_reason || "";
  const canSaveExport = detail.can_save_export !== false && !exportSaveReason;
  const sens = doc.sensitivity;
  const sensRowInput = sens ? doc.inputs.find((i) => i.name === sens.rows.input) : undefined;
  const sensColInput = sens ? doc.inputs.find((i) => i.name === sens.columns.input) : undefined;
  const sensOutput = sens ? doc.outputs.find((o) => o.name === sens.output) : undefined;
  const periodLabels = doc.periods?.labels ?? [];
  const perPeriodFormulas = doc.formulas.filter((f) => f.per_period);

  return (
    <div className="sc-page" data-testid="scenario-view">
      <div className="sc-inner">
        {/* Top bar: back to room + room calculator switcher + new from template */}
        <div className="sc-topbar">
          <div className="sc-crumbs">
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
                className="sc-select"
                style={{ width: "auto", maxWidth: "min(240px, 100%)", height: 30, fontSize: 12.5 }}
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

        {/* Header */}
        <header className="sc-head">
          <div className="sc-title-wrap">
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h1 className="sc-title">{detail.title}</h1>
              {detail.versions.length > 1 && (
                <select
                  aria-label="Select calculator version"
                  className="sc-select"
                  style={{ width: "auto", maxWidth: "100%", height: 26, fontSize: 12 }}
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

          <div className="sc-actions">
            <Button
              size="sm"
              variant="outline"
              disabled={!hasChanges}
              onClick={resetToBase}
              title="Restore all inputs to starting values"
            >
              <RotateCcw size={13} />
              Reset
            </Button>
            {canEdit && (
              <Button size="sm" variant="outline" onClick={() => openSaveModal("case")}>
                <BookmarkPlus size={13} />
                Save case
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleCopyLink()}
              title="Copy link to share within this room"
            >
              {copiedLink ? <Check size={13} /> : <Copy size={13} />}
              {copiedLink ? "Copied" : "Share link"}
            </Button>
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
            <Menu label="More for this calculator" align="end" triggerClassName="head-icon-btn">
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
                  onClick={() => {
                    void calculatorLibraryApi
                      .create({ from_scenario_id: detail.scenario_id })
                      .then((created) => {
                        toast.success(`Saved personal copy "${created.title}" to My Calculators`);
                        navigate({ view: "calculator-builder", calcId: created.calc_id });
                      })
                      .catch((err) =>
                        toast.error((err as Error).message || "Could not save copy to My Calculators."),
                      );
                  }}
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
            </Menu>
          </div>

          <div className="sc-about">
            {detail.description && <p className="sc-desc">{detail.description}</p>}
            <div className="sc-meta-row">
              <span>
                Version {detail.version}
                {detail.saved_by_name && `, saved by ${plainAuthor(detail.saved_by_name)}`}
              </span>
              <span>{dateTime(detail.created_at)}</span>
              {detail.save_note && <span>{detail.save_note}</span>}
            </div>
          </div>
        </header>

        {/* Export-only notice when workbook can't be saved into the room */}
        {exportSaveReason && (
          <div className="sc-banner warn" role="status" data-testid="scenario-export-notice">
            <span style={{ display: "inline-flex", alignItems: "flex-start", gap: 8, minWidth: 0 }}>
              <AlertTriangle size={14} className="shrink-0" style={{ marginTop: 2 }} />
              <span>{exportSaveReason}</span>
            </span>
          </div>
        )}

        {/* Older version banner */}
        {isOlderVersion && (
          <div className="sc-banner warn" role="status">
            <span>You are viewing an earlier version (v{detail.version}) of this calculator.</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate({ view: "scenario", scenarioId: detail.latest_scenario_id })}
            >
              Open latest version
            </Button>
          </div>
        )}

        {/* Personal unsaved changes bar */}
        {hasChanges && (
          <div className="sc-banner" role="status">
            <span>
              Your adjustments ({changedInputs.size} {changedInputs.size === 1 ? "input" : "inputs"} changed) are private to your screen{canEdit ? " until you save" : ""}.
            </span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {canEdit && (
                <>
                  <Button size="sm" variant="accent" onClick={() => openSaveModal("case")}>
                    <BookmarkPlus size={12} />
                    Save as named case
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => openSaveModal("base")}>
                    <Save size={12} />
                    Save as new base
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" onClick={resetToBase}>
                Reset
              </Button>
            </div>
          </div>
        )}

        {/* Main 2-column workspace */}
        <div className="sc-layout">
          {/* Left column: Adjustable Inputs */}
          <section className="sc-panel" aria-label="Adjustable inputs">
            <div className="sc-panel-head">
              <h2 className="sc-panel-title">Inputs</h2>
              {hasChanges && (
                <button type="button" className="link-btn" style={{ fontSize: 12 }} onClick={resetToBase}>
                  Reset all
                </button>
              )}
            </div>

            <div className="sc-inputs-col">
              {groupedInputs.map((grp) => (
                <div key={grp.name} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {groupedInputs.length > 1 && <div className="sc-group-label">{grp.name}</div>}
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
                          setValues((prev) => ({ ...prev, [inp.name]: next }));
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
                          setValues((prev) => ({ ...prev, [inp.name]: next }));
                          setActiveCaseName("Custom");
                        }}
                      />
                    ),
                  )}
                </div>
              ))}
            </div>

            {(doc.tables?.length ?? 0) > 0 && (
              <details style={{ marginTop: 14 }}>
                <summary className="lbl" style={{ cursor: "pointer", fontWeight: 600 }}>
                  Reference tables ({doc.tables!.length})
                </summary>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
                  {doc.tables!.map((tbl) => (
                    <div key={tbl.name} className="sc-table-wrap">
                      <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>{tbl.label}</div>
                      <table className="sc-table">
                        <thead>
                          <tr>
                            <th>{tbl.key_label || "Key"}</th>
                            <th className="num">{tbl.label}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tbl.keys.map((k, idx) => (
                            <tr key={idx}>
                              <td>{String(k)}</td>
                              <td className="num">{formatInput(tbl, tbl.values[idx]!)}</td>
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

          {/* Right column: Outputs, Cases, Charts, Sensitivity, Working & Sources */}
          <div className="sc-main-col">
            {/* Live KPI Output Cards */}
            <section aria-label="Results">
              <div className="sc-kpi-grid">
                {doc.outputs.map((out, idx) => {
                  const res = liveResults[idx];
                  if (!res) return null;
                  return (
                    <div
                      key={out.name}
                      className={cn("sc-kpi", res.tone && `tone-${res.tone}`)}
                      data-testid={`scenario-output-${out.name}`}
                    >
                      <div className="sc-kpi-head">
                        <span className="sc-kpi-label">{res.label}</span>
                        {res.tone === "good" && <span className="sc-tone-pill tone-good">Target met</span>}
                        {res.tone === "bad" && <span className="sc-tone-pill tone-bad">Attention</span>}
                      </div>
                      <div className="sc-kpi-val">{res.text}</div>
                      {res.reason ? (
                        <div className="sc-kpi-note" style={{ color: "var(--alert-ink)" }}>
                          {res.reason}
                        </div>
                      ) : out.note ? (
                        <div className="sc-kpi-note">{out.note}</div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Saved Cases & Side-by-Side Comparison */}
            <section className="sc-panel" aria-label="Saved cases">
              <div className="sc-panel-head">
                <h2 className="sc-panel-title">Saved cases</h2>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setCompareOpen((o) => !o)}
                  >
                    <GitCompare size={13} />
                    {compareOpen ? "Hide comparison" : "Compare side by side"}
                  </Button>
                  {canEdit && (
                    <Button size="sm" variant="outline" onClick={() => openSaveModal("case")}>
                      <Plus size={12} />
                      Save current as case
                    </Button>
                  )}
                </div>
              </div>

              <div className="sc-cases-strip">
                <button
                  type="button"
                  className={cn("sc-case-pill", activeCaseName === "Base case" && !hasChanges && "is-active")}
                  onClick={resetToBase}
                >
                  Base case
                </button>
                {(doc.cases ?? []).map((c) => {
                  const active = activeCaseName.toLowerCase() === c.name.toLowerCase();
                  return (
                    <span key={c.name} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                      <button
                        type="button"
                        className={cn("sc-case-pill", active && "is-active")}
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
                <div className="sc-table-wrap" style={{ marginTop: 12 }}>
                  <table className="sc-table">
                    <thead>
                      <tr>
                        <th>Metric</th>
                        {comparisonColumns.map((col) => (
                          <th key={col.key} className="num" title={col.sub || undefined}>
                            <div>{col.label}</div>
                            {col.sub && (
                              <div
                                className="lbl"
                                style={{
                                  fontWeight: 400,
                                  fontSize: 10.5,
                                  maxWidth: 130,
                                  marginLeft: "auto",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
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
                          <tr className="sc-sec-row">
                            <td colSpan={comparisonColumns.length + 1}>Changed inputs</td>
                          </tr>
                          {variedComparisonInputs.map((inp) => (
                            <tr key={`in-${inp.name}`}>
                              <td>{inp.label}</td>
                              {comparisonColumns.map((col) => (
                                <td key={col.key} className="num">
                                  {formatInput(inp, col.values[inp.name] ?? inp.default)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </>
                      )}
                      <tr className="sc-sec-row">
                        <td colSpan={comparisonColumns.length + 1}>Outputs</td>
                      </tr>
                      {doc.outputs.map((out, oi) => (
                        <tr key={`out-${out.name}`}>
                          <td style={{ fontWeight: 550 }}>{out.label}</td>
                          {comparisonColumns.map((col) => {
                            const r = col.results[oi];
                            return (
                              <td
                                key={col.key}
                                className={cn("num", r?.tone && `tone-${r.tone}`)}
                              >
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

            {/* Live Charts */}
            {(doc.charts?.length ?? 0) > 0 && (
              <section aria-label="Charts">
                <ScenarioCharts doc={doc} engine={engine} run={liveRun} values={values} />
              </section>
            )}

            {/* Two-Way Sensitivity Table */}
            {sens && sensRowInput && sensColInput && sensOutput && liveGrid && (
              <section className="sc-panel" aria-label="Sensitivity table">
                <div className="sc-panel-head">
                  <div>
                    <h2 className="sc-panel-title">
                      Sensitivity: {sensOutput.label}
                    </h2>
                    <div className="lbl" style={{ marginTop: 2 }}>
                      Rows: {sensRowInput.label} · Columns: {sensColInput.label}
                    </div>
                  </div>
                </div>
                <div className="sc-table-wrap">
                  <table className="sc-table" data-testid="scenario-sensitivity-table">
                    <thead>
                      <tr>
                        <th>
                          {sensRowInput.label} \ {sensColInput.label}
                        </th>
                        {sens.columns.values.map((cv, ci) => (
                          <th key={ci} className="num">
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
                            const tone = toneOf(sensOutput, cellVal);
                            const isCurrent =
                              valuesEqual(values[sensRowInput.name], rv) &&
                              valuesEqual(values[sensColInput.name], cv);
                            return (
                              <td
                                key={ci}
                                className={cn(
                                  "num",
                                  tone && `tone-${tone}`,
                                  isCurrent && "is-current-cell",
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
            )}

            {/* Working, Sources & Assumptions, and Per-Period Schedule */}
            <section className="sc-panel" aria-label="Model details">
              <div className="sc-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === "working"}
                  className={cn("sc-tab", detailTab === "working" && "on")}
                  onClick={() => setDetailTab("working")}
                >
                  Show the working ({detail.working.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === "sources"}
                  className={cn("sc-tab", detailTab === "sources" && "on")}
                  onClick={() => setDetailTab("sources")}
                >
                  Sources &amp; assumptions ({doc.inputs.length + (doc.tables?.length ?? 0)})
                </button>
                {perPeriodFormulas.length > 0 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={detailTab === "periods"}
                    className={cn("sc-tab", detailTab === "periods" && "on")}
                    onClick={() => setDetailTab("periods")}
                  >
                    By period ({periodLabels.length})
                  </button>
                )}
              </div>

              {detailTab === "working" && (
                <div className="sc-working-list" data-testid="scenario-working">
                  {detail.working.map((w) => {
                    const liveVal = liveRun.values[w.name];
                    const formatted = Array.isArray(liveVal)
                      ? liveVal
                          .map((item) => formatValue(item, w.format, w.unit))
                          .join(" · ")
                      : formatValue(liveVal ?? null, w.format, w.unit);
                    return (
                      <div key={w.name} className="sc-working-row">
                        <div className="sc-working-expr">
                          <strong style={{ color: "var(--text)" }}>{w.label}</strong>
                          {w.per_period && (
                            <span className="lbl" style={{ marginLeft: 5 }}>
                              (each period)
                            </span>
                          )}
                          <span> = </span>
                          {w.parts.map((part, idx) =>
                            typeof part === "string" ? (
                              <span key={idx}>{part}</span>
                            ) : (
                              <span key={idx} className="sc-working-ref">
                                {engine.label(part.name)}
                              </span>
                            ),
                          )}
                          {w.note && <div className="lbl" style={{ marginTop: 3 }}>{w.note}</div>}
                        </div>
                        <div className="sc-working-val">{formatted}</div>
                      </div>
                    );
                  })}
                </div>
              )}

              {detailTab === "sources" && (
                <div className="sc-table-wrap" data-testid="scenario-sources">
                  <table className="sc-table">
                    <thead>
                      <tr>
                        <th>Input</th>
                        <th className="num">Starting value</th>
                        <th>Basis</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {doc.inputs.map((inp) => (
                        <tr key={inp.name}>
                          <td style={{ fontWeight: 550 }}>{inp.label}</td>
                          <td className="num">{formatInput(inp, inp.default)}</td>
                          <td>
                            {inp.source ? (
                              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                                <EvidenceLink evidence={inp.source} context={{ spaceId: detail.space_id }} />
                                {inp.source.quote && (
                                  <span className="lbl" style={{ fontStyle: "italic" }}>
                                    “{inp.source.quote}”
                                  </span>
                                )}
                              </div>
                            ) : inp.set_by?.name ? (
                              <span className="sc-assumption-tag is-human">Set by {inp.set_by.name}</span>
                            ) : (
                              <span className="sc-assumption-tag">Assumption</span>
                            )}
                          </td>
                          <td className="lbl">{inp.note || "—"}</td>
                        </tr>
                      ))}
                      {(doc.tables ?? []).map((tbl) => (
                        <tr key={`tbl-${tbl.name}`}>
                          <td style={{ fontWeight: 550 }}>{tbl.label} (table)</td>
                          <td className="num">{tbl.keys.length} rows</td>
                          <td>
                            {tbl.source ? (
                              <EvidenceLink evidence={tbl.source} context={{ spaceId: detail.space_id }} />
                            ) : (
                              <span className="sc-assumption-tag">Assumption</span>
                            )}
                          </td>
                          <td className="lbl">{tbl.note || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {detailTab === "periods" && perPeriodFormulas.length > 0 && (
                <div className="sc-table-wrap">
                  <table className="sc-table">
                    <thead>
                      <tr>
                        <th>Line item</th>
                        {periodLabels.map((lbl, idx) => (
                          <th key={idx} className="num">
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
                            <td style={{ fontWeight: 550 }}>{f.label}</td>
                            {periodLabels.map((_, idx) => {
                              const v = Array.isArray(arr) ? arr[idx] : null;
                              const isErr = v instanceof Failure;
                              return (
                                <td key={idx} className="num" title={isErr ? v.reason : undefined}>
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
          </div>
        </div>
      </div>

      {/* Save Case / Save Base Version Modal */}
      {saveModalMode !== "closed" && !versionConflict && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label={saveModalMode === "case" ? "Save named case" : "Save starting values"}
          onClick={() => setSaveModalMode("closed")}
        >
          <div className="dialog" style={{ width: "min(440px, calc(100vw - 24px))" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 15 }}>
                {saveModalMode === "case" ? "Save named case" : "Save as new starting values"}
              </strong>
              <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setSaveModalMode("closed")}>
                <X size={15} />
              </Button>
            </div>
            <p className="lbl" style={{ marginTop: 6 }}>
              {saveModalMode === "case"
                ? "Creates a new version of this calculator with your current slider positions saved as a named case everyone in the room can compare."
                : "Creates a new version of this calculator using your current slider values as the default base case."}
            </p>
            {isOlderVersion && (
              <div className="sc-banner warn" role="status" style={{ marginTop: 10 }}>
                <span>You are saving from an earlier version (v{detail.version}).</span>
              </div>
            )}
            <div className="sc-modal-fields">
              {saveModalMode === "case" && (
                <div className="sc-field">
                  <label htmlFor="sc-case-name">Case name</label>
                  <Input
                    id="sc-case-name"
                    autoFocus
                    value={caseName}
                    onChange={(e) => setCaseName(e.target.value)}
                    placeholder="e.g. Downside, Upside, Committee stress"
                    maxLength={60}
                  />
                </div>
              )}
              <div className="sc-field">
                <label htmlFor="sc-save-note">Note (optional)</label>
                <Input
                  id="sc-save-note"
                  value={saveNote}
                  onChange={(e) => setSaveNote(e.target.value)}
                  placeholder="Short rationale recorded with this version"
                  maxLength={300}
                />
              </div>
              <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={postToRoom}
                  onChange={(e) => setPostToRoom(e.target.checked)}
                />
                Post a summary card in {detail.space_name}
              </label>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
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
          </div>
        </div>
      )}

      {/* Newer Version Conflict Dialog (A17) */}
      {versionConflict && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Newer calculator version exists"
          data-testid="scenario-version-conflict-dialog"
          onClick={() => setVersionConflict(null)}
        >
          <div className="dialog" style={{ width: "min(460px, calc(100vw - 24px))" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 7 }}>
                <AlertTriangle size={16} style={{ color: "var(--warn-ink, var(--alert-ink))" }} />
                Newer version saved
              </strong>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Close"
                onClick={() => setVersionConflict(null)}
              >
                <X size={15} />
              </Button>
            </div>
            <p style={{ marginTop: 10, fontSize: 13.5, lineHeight: 1.5, color: "var(--text)" }}>
              {versionConflict.conflict.message}
            </p>
            {versionConflict.conflict.saved_at && (
              <p className="lbl" style={{ marginTop: 4 }}>
                Saved {dateTime(versionConflict.conflict.saved_at)}
              </p>
            )}
            <p className="lbl" style={{ marginTop: 8, lineHeight: 1.45 }}>
              Your adjustments are still on screen. You can open version {versionConflict.conflict.version} to review it, or save your version on top as version {versionConflict.conflict.version + 1}.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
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
          </div>
        </div>
      )}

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
