import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Code2,
  Download,
  FlaskConical,
  Loader2,
  Plus,
  Save,
  Send,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { MatrixLoader, ShimmerText } from "@/components/affectui/thinking-state";
import { useFeature } from "@/lib/feature-flags";
import type { FeatureViewProps } from "@/lib/features";
import { Engine, formatInput, type Format, type InputType, type Values } from "@/lib/scenario-engine";
import {
  calculatorLibraryApi,
  scenariosApi,
  type CalculatorTargetsResponse,
  type CalculatorTestCase,
  type CalculatorValidateResult,
  type LibraryCalculatorDetail,
  type ScenarioChartDoc,
  type ScenarioDocument,
  type ScenarioFormulaDoc,
  type ScenarioInputDoc,
  type ScenarioOutputDoc,
  type ScenarioTableDoc,
} from "@/lib/scenarios";
import { cn } from "@/lib/utils";
import { Badge, Button, Input } from "../ui/primitives";
import { PromoteCalculatorModal } from "./PromoteCalculatorModal";
import {
  CB_GRID,
  SC_CASE_PILL,
  SC_INNER,
  SC_KPI,
  SC_PAGE,
  SC_PANEL,
  SC_RANGE,
  SC_TAB,
  SC_TAB_ON,
  SC_TABS,
  SC_TEXTAREA,
  ScBanner,
  ScField,
} from "./ui";

type BuilderSection = "basics" | "inputs" | "tables" | "formulas" | "outputs" | "extras" | "tests" | "json";

const INPUT_TYPES: InputType[] = ["currency", "percent", "bps", "multiple", "number", "date", "choice", "switch"];
const OUTPUT_FORMATS: Format[] = ["currency", "percent", "bps", "multiple", "number", "date", "yes_no"];
const NUMERIC_INPUT_TYPES = new Set<string>(["number", "percent", "bps", "multiple", "currency"]);
const DSL_SNIPPETS = [
  "if(cond, a, b)", "min(a, b)", "max(a, b)", "sum(series)",
  "avg(series)", "round(x, 2)", "lookup(table, key)", "prev(name, start)",
];

const toIdentifier = (raw: string, fallback = "item") => {
  const clean = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return !clean ? fallback : /^[a-z]/.test(clean) ? clean.slice(0, 40) : `v_${clean}`.slice(0, 40);
};
const toIdentifierDraft = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+/, "").slice(0, 40);
const toSlug = (raw: string) => {
  const clean = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (clean.length >= 2 ? clean : "custom-calculator").slice(0, 48);
};

function coerceDocumentShape(raw: unknown): ScenarioDocument | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  return {
    ...(obj as ScenarioDocument),
    format: 1,
    title: typeof obj.title === "string" ? obj.title : "Untitled calculator",
    description: typeof obj.description === "string" ? obj.description : "",
    inputs: Array.isArray(obj.inputs) ? (obj.inputs as ScenarioInputDoc[]) : [],
    formulas: Array.isArray(obj.formulas) ? (obj.formulas as ScenarioFormulaDoc[]) : [],
    outputs: Array.isArray(obj.outputs) ? (obj.outputs as ScenarioOutputDoc[]) : [],
    ...(Array.isArray(obj.tables) ? { tables: obj.tables as ScenarioTableDoc[] } : {}),
    ...(Array.isArray(obj.charts) ? { charts: obj.charts as ScenarioChartDoc[] } : {}),
    ...(Array.isArray(obj.cases) ? { cases: obj.cases as ScenarioDocument["cases"] } : {}),
  };
}

function starterDocument(): ScenarioDocument {
  return {
    format: 1,
    title: "Custom fund calculation",
    description: "",
    inputs: [
      { name: "gross_return", label: "Gross return", type: "percent", default: 14, min: -20, max: 40, step: 0.5, group: "Assumptions" },
      { name: "mgmt_fee", label: "Management fee", type: "percent", default: 1.5, min: 0, max: 5, step: 0.25, group: "Fees" },
      { name: "carry_rate", label: "Carry rate", type: "percent", default: 20, min: 0, max: 30, step: 1, group: "Fees" },
      { name: "hurdle_rate", label: "Preferred hurdle", type: "percent", default: 8, min: 0, max: 15, step: 0.5, group: "Fees" },
    ],
    formulas: [
      { name: "after_fee", label: "Return after management fee", formula: "gross_return - mgmt_fee", format: "percent", decimals: 2 },
      { name: "carry_drag", label: "Carry drag", formula: "max(after_fee - hurdle_rate, 0) * carry_rate", format: "percent", decimals: 2 },
      { name: "net_return", label: "Net LP return", formula: "after_fee - carry_drag", format: "percent", decimals: 2 },
    ],
    outputs: [
      { name: "net_return", label: "Net LP return", format: "percent", decimals: 2, good: { op: ">=", value: 10 }, bad: { op: "<", value: 6 }, headline: true },
      { name: "carry_drag", label: "Carry drag", format: "percent", decimals: 2, headline: true },
    ],
  };
}

const thresholdToString = (rule?: { op: string; value: number | boolean } | null) =>
  !rule ? "" : typeof rule.value === "boolean" ? (rule.value ? "true" : "false") : `${rule.op} ${rule.value}`;

function parseThresholdInput(raw: string, isBool: boolean): { op: "=" | "!=" | "<" | "<=" | ">" | ">="; value: number | boolean } | undefined {
  const txt = raw.trim();
  if (!txt) return undefined;
  if (isBool) {
    if (txt.toLowerCase() === "true" || txt.toLowerCase() === "yes") return { op: "=", value: true };
    if (txt.toLowerCase() === "false" || txt.toLowerCase() === "no") return { op: "=", value: false };
    return undefined;
  }
  const m = /^(>=|<=|!=|=|>|<)\s*(-?\d+(?:\.\d+)?)$/.exec(txt);
  return m ? { op: m[1] as "=" | "!=" | "<" | "<=" | ">" | ">=", value: Number(m[2]) } : undefined;
}

const buildSig = (s: {
  doc: ScenarioDocument;
  slug: string;
  category: string;
  tagsText: string;
  whenToUse: string;
  agentDiscoverable: boolean;
  testCases: CalculatorTestCase[];
}) =>
  JSON.stringify({
    doc: s.doc,
    slug: s.slug.trim(),
    category: s.category.trim(),
    tagsText: s.tagsText.trim(),
    whenToUse: s.whenToUse.trim(),
    agentDiscoverable: s.agentDiscoverable,
    testCases: s.testCases,
  });

const patchAt = <T,>(arr: T[], idx: number, patch: Partial<T>) => arr.map((it, i) => (i === idx ? { ...it, ...patch } : it));
const removeAt = <T,>(arr: T[], idx: number) => arr.filter((_, i) => i !== idx);

export function CalculatorBuilderView({
  calcId, scenarioId, fromCalcId, spaces, navigate,
}: FeatureViewProps & { calcId?: string; scenarioId?: string; fromCalcId?: string }) {
  const canAgentUse = useFeature("calculators.agents");
  const canUserAuthor = useFeature("calculators.user_authoring");

  const [section, setSection] = useState<BuilderSection>("basics");
  const [loading, setLoading] = useState(Boolean(calcId || scenarioId || fromCalcId));
  const [saving, setSaving] = useState(false);

  const [existingCalc, setExistingCalc] = useState<LibraryCalculatorDetail | null>(null);
  const [roomVersion, setRoomVersion] = useState<number | null>(null);
  const [libMeta, setLibMeta] = useState<CalculatorTargetsResponse | null>(null);

  const [doc, setDoc] = useState<ScenarioDocument>(() => starterDocument());
  const [slug, setSlug] = useState("custom-fund-calculation");
  const [slugTouched, setSlugTouched] = useState(false);
  const [category, setCategory] = useState("Custom");
  const [tagsText, setTagsText] = useState("");
  const [whenToUse, setWhenToUse] = useState("");
  const [agentDiscoverable, setAgentDiscoverable] = useState(false);
  const [changeNote, setChangeNote] = useState("");
  const [testCases, setTestCases] = useState<CalculatorTestCase[]>([]);
  const [testInputsDraft, setTestInputsDraft] = useState<Record<number, string>>({});
  const [thresholdDrafts, setThresholdDrafts] = useState<Record<string, { good?: string; bad?: string }>>({});
  const [savedSig, setSavedSig] = useState("");
  const [jsonDraft, setJsonDraft] = useState("");
  const [jsonErr, setJsonErr] = useState<string | null>(null);
  const [validation, setValidation] = useState<CalculatorValidateResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [previewValues, setPreviewValues] = useState<Values>({});
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [activeFormulaIdx, setActiveFormulaIdx] = useState(0);
  const validateSeq = useRef(0);

  const currentSig = useMemo(
    () => buildSig({ doc, slug, category, tagsText, whenToUse, agentDiscoverable, testCases }),
    [doc, slug, category, tagsText, whenToUse, agentDiscoverable, testCases],
  );
  const isDirty = Boolean(savedSig) && currentSig !== savedSig;
  const isEditingPersonal = Boolean(existingCalc && existingCalc.scope === "personal");
  const isCopyingShared = Boolean(existingCalc && existingCalc.scope !== "personal");

  const applySavedCalc = useCallback((saved: LibraryCalculatorDetail, customSlug?: string, customDisc?: boolean) => {
    const nextSlug = customSlug ?? saved.slug;
    const nextCat = saved.category || "Custom";
    const nextTags = (saved.tags || []).join(", ");
    const nextWhen = saved.when_to_use || "";
    const nextDisc = customDisc ?? saved.agent_discoverable;
    const nextTests = saved.test_cases || [];
    setExistingCalc(saved);
    setDoc(saved.document);
    setSlug(nextSlug);
    setSlugTouched(true);
    setCategory(nextCat);
    setTagsText(nextTags);
    setWhenToUse(nextWhen);
    setAgentDiscoverable(nextDisc);
    setTestCases(nextTests);
    setTestInputsDraft({});
    setThresholdDrafts({});
    setJsonDraft(JSON.stringify(saved.document, null, 2));
    setSavedSig(buildSig({ doc: saved.document, slug: nextSlug, category: nextCat, tagsText: nextTags, whenToUse: nextWhen, agentDiscoverable: nextDisc, testCases: nextTests }));
  }, []);

  useEffect(() => { void calculatorLibraryApi.targets().then(setLibMeta).catch(() => undefined); }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (calcId) {
        setLoading(true);
        try {
          const detail = await calculatorLibraryApi.get(calcId);
          if (!alive) return;
          applySavedCalc(
            detail,
            detail.scope === "personal" ? detail.slug : toSlug(`${detail.title} custom`),
            detail.scope === "personal" ? detail.agent_discoverable : false,
          );
        } catch (err) {
          if (alive) toast.error((err as Error).message || "Could not load calculator.");
        } finally {
          if (alive) setLoading(false);
        }
      } else if (scenarioId) {
        setLoading(true);
        try {
          const sc = await scenariosApi.get(scenarioId);
          if (!alive) return;
          setRoomVersion(sc.version);
          setDoc(sc.document);
          setSlug(toSlug(sc.document.title));
          setJsonDraft(JSON.stringify(sc.document, null, 2));
        } catch (err) {
          if (alive) toast.error((err as Error).message || "Could not load room calculator.");
        } finally {
          if (alive) setLoading(false);
        }
      } else if (fromCalcId) {
        setLoading(true);
        try {
          const src = await calculatorLibraryApi.get(fromCalcId);
          if (!alive) return;
          const copied = { ...src.document, title: `${src.document.title} (Custom)` };
          setDoc(copied);
          setSlug(toSlug(copied.title));
          setCategory(src.category || "Custom");
          setTagsText((src.tags || []).join(", "));
          setWhenToUse(src.when_to_use || "");
          setTestCases(src.test_cases || []);
          setJsonDraft(JSON.stringify(copied, null, 2));
        } catch (err) {
          if (alive) toast.error((err as Error).message || "Could not load template calculator.");
        } finally {
          if (alive) setLoading(false);
        }
      } else {
        const init = starterDocument();
        setDoc(init);
        setJsonDraft(JSON.stringify(init, null, 2));
      }
    };
    void load();
    return () => { alive = false; };
  }, [calcId, scenarioId, fromCalcId, applySavedCalc]);

  useEffect(() => {
    setPreviewValues((prev) => Object.fromEntries(doc.inputs.map((inp) => [inp.name, inp.name in prev ? prev[inp.name]! : inp.default])));
  }, [doc.inputs]);

  useEffect(() => {
    if (loading) return;
    const seq = ++validateSeq.current;
    const timer = window.setTimeout(() => {
      setValidating(true);
      void calculatorLibraryApi
        .validate(doc, testCases)
        .then((res) => { if (validateSeq.current === seq) setValidation(res); })
        .catch(() => undefined)
        .finally(() => { if (validateSeq.current === seq) setValidating(false); });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [doc, testCases, loading]);

  const previewEngine = useMemo(() => {
    if (!validation?.valid || !validation.document || !validation.order) return null;
    try { return new Engine(validation.document, validation.order); } catch { return null; }
  }, [validation]);
  const previewRun = useMemo(() => (previewEngine ? previewEngine.run(previewValues) : null), [previewEngine, previewValues]);
  const previewResults = useMemo(() => (previewEngine && previewRun ? previewEngine.results(previewRun) : validation?.results ?? []), [previewEngine, previewRun, validation]);
  const definedNames = useMemo(
    () => [...doc.inputs.map((i) => i.name), ...(doc.tables ?? []).map((t) => t.name), ...doc.formulas.map((f) => f.name)],
    [doc.inputs, doc.tables, doc.formulas],
  );

  const updateDoc = useCallback((updater: (prev: ScenarioDocument) => ScenarioDocument) => {
    setDoc((prev) => {
      const next = updater(prev);
      setJsonDraft(JSON.stringify(next, null, 2));
      return next;
    });
  }, []);

  const handleSavePersonal = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const tags = tagsText.split(",").map((t) => t.trim()).filter(Boolean);
      if (isEditingPersonal && existingCalc) {
        const saved = await calculatorLibraryApi.saveVersion(existingCalc.calc_id, {
          document: doc,
          test_cases: testCases,
          change_note: changeNote.trim() || "Updated model",
          slug: slug.trim() || existingCalc.slug,
          when_to_use: whenToUse.trim(),
          category: category.trim() || "Custom",
          tags,
          agent_discoverable: agentDiscoverable,
        });
        applySavedCalc(saved);
        setChangeNote("");
        toast.success(`Saved "${saved.title}" (v${saved.active_version})`);
      } else {
        const created = await calculatorLibraryApi.create({
          slug: slug.trim() || toSlug(doc.title),
          title: doc.title,
          description: doc.description || "",
          when_to_use: whenToUse.trim(),
          category: category.trim() || "Custom",
          tags,
          document: doc,
          test_cases: testCases,
          change_note: changeNote.trim() || (isCopyingShared ? `Copied from ${existingCalc?.slug}` : "Initial version"),
          agent_discoverable: agentDiscoverable,
        });
        applySavedCalc(created);
        toast.success(`Created personal calculator "${created.title}"`);
        navigate({ view: "calculator-builder", calcId: created.calc_id }, true);
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not save calculator.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRoomVersion = async () => {
    if (!scenarioId || saving) return;
    setSaving(true);
    try {
      const saved = await scenariosApi.saveVersion(scenarioId, {
        document: doc,
        note: changeNote.trim() || "Updated calculator model",
        ...(roomVersion ? { base_version: roomVersion } : {}),
      });
      toast.success(`Saved room calculator v${saved.version}`);
      navigate({ view: "scenario", scenarioId: saved.scenario_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not save room calculator version.");
    } finally {
      setSaving(false);
    }
  };

  const applyJsonDraft = () => {
    try {
      const coerced = coerceDocumentShape(JSON.parse(jsonDraft));
      if (!coerced) return setJsonErr("JSON must be a calculator object.");
      setJsonErr(null);
      setDoc(coerced);
      setJsonDraft(JSON.stringify(coerced, null, 2));
      toast.success("Applied JSON to builder");
    } catch (err) {
      setJsonErr((err as Error).message || "Invalid JSON");
    }
  };

  const exportJsonFile = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: `${toSlug(doc.title)}.scenario.json` }).click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const importJsonFile = (file: File) => {
    void file.text().then((txt) => {
      try {
        const coerced = coerceDocumentShape(JSON.parse(txt));
        if (!coerced) return void toast.error("JSON file must contain a calculator object.");
        setDoc(coerced);
        setJsonDraft(JSON.stringify(coerced, null, 2));
        setJsonErr(null);
        toast.success(`Imported ${file.name}`);
      } catch {
        toast.error("Could not parse JSON file.");
      }
    });
  };

  const insertIntoActiveFormula = (token: string, joiner = " ") => {
    if (!doc.formulas[activeFormulaIdx]) return;
    updateDoc((d) => ({
      ...d,
      formulas: d.formulas.map((f, i) => (i === activeFormulaIdx ? { ...f, formula: f.formula ? `${f.formula}${joiner}${token}` : token } : f)),
    }));
  };

  if (!canUserAuthor) {
    return (
      <div className={SC_PAGE}><div className={SC_INNER}>
        <div className={cn(SC_PANEL, "max-w-[560px] mt-4")}>
          <strong>User-created calculators are disabled</strong>
          <p className="lbl mt-1.5">
            Your administrator has disabled the <code>calculators.user_authoring</code> feature flag. You can still use approved calculators from the library.
          </p>
          <Button variant="accent" onClick={() => navigate({ view: "scenarios" })}>Back to Calculators</Button>
        </div>
      </div></div>
    );
  }

  if (loading) {
    return (
      <div className={SC_PAGE}><div className={SC_INNER}>
        <div className="lbl flex items-center gap-2 pt-6"><Loader2 size={15} className="animate-spin" /> Loading calculator builder…</div>
      </div></div>
    );
  }

  const periodsCount = doc.periods?.count ?? 0;
  const scalarNumericInputs = doc.inputs.filter((i) => !i.per_period && NUMERIC_INPUT_TYPES.has(i.type));

  return (
    <div className={SC_PAGE} data-testid="calculator-builder-view">
      <div className={SC_INNER}>
        <div className="flex items-center justify-between gap-2.5 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <Button size="sm" variant="ghost" onClick={() => (scenarioId ? navigate({ view: "scenario", scenarioId }) : navigate({ view: "scenarios" }))}>
              <ArrowLeft size={13} /> {scenarioId ? "Back to calculator" : "Calculators"}
            </Button>
            <strong className="text-base">
              {scenarioId
                ? `Edit room model: ${doc.title}`
                : isEditingPersonal && existingCalc
                  ? `Edit: ${existingCalc.title} (v${existingCalc.active_version})`
                  : isCopyingShared && existingCalc
                    ? `Copy of ${existingCalc.title}`
                    : "Build calculator from scratch"}
            </strong>
            {!scenarioId && <Badge variant="outline">{isCopyingShared ? "Draft copy → saves to My Calculators" : "Personal (only you)"}</Badge>}
            {isDirty && <Badge variant="secondary">Unsaved changes</Badge>}
          </div>

          <div className="flex gap-2 flex-wrap">
            {isEditingPersonal && existingCalc && (
              <Button
                size="sm"
                variant="outline"
                data-testid="builder-promote-btn"
                onClick={() => (isDirty ? toast.error("Save your latest changes first so the promotion snapshot includes them.") : setPromoteOpen(true))}
              >
                <Send size={13} /> Share / Promote
              </Button>
            )}
            {scenarioId ? (
              <>
                <Button size="sm" variant="outline" disabled={saving || validation?.valid === false} onClick={() => void handleSavePersonal()}>
                  <Plus size={13} /> Save copy to My Calculators
                </Button>
                <Button size="sm" variant="accent" disabled={saving || validation?.valid === false} data-testid="builder-save-room-btn" onClick={() => void handleSaveRoomVersion()}>
                  <Save size={13} /> {saving ? "Saving…" : "Save room version"}
                </Button>
              </>
            ) : (
              <Button size="sm" variant="accent" disabled={saving || validation?.valid === false} data-testid="builder-save-btn" onClick={() => void handleSavePersonal()}>
                <Save size={13} />
                {saving
                  ? "Saving…"
                  : isEditingPersonal && existingCalc
                    ? `Save v${existingCalc.active_version + 1}`
                    : isCopyingShared
                      ? "Save personal copy"
                      : "Save to My Calculators"}
              </Button>
            )}
          </div>
        </div>

        <div className={cn(SC_TABS, "mb-3.5")} role="tablist">
          {([
            ["basics", "1. Basics & Discovery"],
            ["inputs", `2. Inputs (${doc.inputs.length})`],
            ["tables", `3. Tables (${doc.tables?.length ?? 0})`],
            ["formulas", `4. Formulas (${doc.formulas.length})`],
            ["outputs", `5. Outputs (${doc.outputs.length})`],
            ["extras", "6. Sensitivity & Charts"],
            ["tests", `7. Test Cases (${testCases.length})`],
            ["json", "JSON"],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={section === id} className={cn(SC_TAB, section === id && SC_TAB_ON)} onClick={() => setSection(id)}>
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(300px,0.9fr)] max-[920px]:grid-cols-1 gap-5 items-start">
          <section className={cn(SC_PANEL, "flex flex-col gap-3.5")}>
            {section === "basics" && (
              <div className="flex flex-col gap-3">
                <ScField label="Calculator title" htmlFor="cb-title">
                  <Input
                    id="cb-title"
                    value={doc.title}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      updateDoc((d) => ({ ...d, title: nextTitle }));
                      if (!slugTouched) setSlug(toSlug(nextTitle));
                    }}
                    maxLength={160}
                  />
                </ScField>
                {!scenarioId && (
                  <div className={CB_GRID.cols2}>
                    <ScField label="Slug" htmlFor="cb-slug">
                      <Input id="cb-slug" value={slug} onChange={(e) => { setSlugTouched(true); setSlug(e.target.value); }} placeholder="fund-net-irr" maxLength={48} />
                    </ScField>
                    <ScField label="Category" htmlFor="cb-category">
                      <Input id="cb-category" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Funds, Credit, Valuation…" maxLength={60} />
                    </ScField>
                  </div>
                )}
                <ScField label="Description" htmlFor="cb-desc">
                  <textarea
                    id="cb-desc"
                    rows={2}
                    value={doc.description || ""}
                    onChange={(e) => updateDoc((d) => ({ ...d, description: e.target.value }))}
                    placeholder="What this calculator computes and which business methodology it represents"
                    className={cn(SC_TEXTAREA, "text-[13px]")}
                  />
                </ScField>

                {!scenarioId && (
                  <div className="border border-[var(--line)] rounded-lg px-3 py-2.5 flex flex-col gap-2.5">
                    <label className="flex items-center justify-between gap-2 text-[13px] font-[550] cursor-pointer">
                      <span className="inline-flex items-center gap-1.5"><Bot size={14} className="text-[var(--brand-accent)]" /> Discoverable by agents (in your personal chats)</span>
                      <input type="checkbox" checked={agentDiscoverable} onChange={(e) => setAgentDiscoverable(e.target.checked)} />
                    </label>
                    {!canAgentUse && (
                      <span className="lbl text-[11.5px]">Admin flag <code>calculators.agents</code> is currently OFF; this preference will activate once enabled.</span>
                    )}
                    <ScField label="When should an agent call this calculator?" htmlFor="cb-when">
                      <Input id="cb-when" value={whenToUse} onChange={(e) => setWhenToUse(e.target.value)} placeholder="e.g. Use whenever calculating net LP returns or carry drag for Fund IV" maxLength={400} />
                    </ScField>
                    <ScField label="Tags (comma-separated)" htmlFor="cb-tags">
                      <Input id="cb-tags" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="fund, waterfall, carry" />
                    </ScField>
                  </div>
                )}

                <div className="border border-[var(--line)] rounded-lg px-3 py-2.5">
                  <div className="flex justify-between items-center gap-2">
                    <strong className="text-[13px]">Multi-period schedule (optional)</strong>
                    <label className="lbl inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={periodsCount > 0}
                        onChange={(e) =>
                          updateDoc((d) => {
                            if (e.target.checked) return { ...d, periods: { count: 5, labels: ["Year 1", "Year 2", "Year 3", "Year 4", "Year 5"] } };
                            const copy = { ...d };
                            delete copy.periods;
                            return { ...copy, inputs: copy.inputs.map((i) => ({ ...i, per_period: false })) };
                          })
                        }
                      />
                      Enable periods
                    </label>
                  </div>
                  {periodsCount > 0 && (
                    <div className={cn(CB_GRID.period, "mt-2.5")}>
                      <ScField label="Period count" htmlFor="cb-pcount">
                        <Input
                          id="cb-pcount"
                          type="number"
                          min={1}
                          max={60}
                          value={periodsCount}
                          onChange={(e) => {
                            const n = Math.max(1, Math.min(60, Number(e.target.value) || 1));
                            const curLabels = doc.periods?.labels ?? [];
                            updateDoc((d) => ({
                              ...d,
                              periods: { count: n, labels: Array.from({ length: n }, (_, idx) => curLabels[idx] || `Period ${idx + 1}`) },
                              inputs: d.inputs.map((inp) => {
                                if (!inp.per_period || !Array.isArray(inp.default)) return inp;
                                const arr = inp.default as unknown[];
                                const fill = arr.length > 0 ? arr[arr.length - 1] : 0;
                                return { ...inp, default: Array.from({ length: n }, (_, i) => (i < arr.length ? arr[i] : fill)) as ScenarioInputDoc["default"] };
                              }),
                            }));
                          }}
                        />
                      </ScField>
                      <ScField label="Labels (comma-separated)" htmlFor="cb-plabels">
                        <Input
                          id="cb-plabels"
                          value={(doc.periods?.labels ?? []).join(", ")}
                          onChange={(e) => {
                            const parts = e.target.value.split(",").map((s) => s.trim());
                            updateDoc((d) => ({ ...d, periods: { count: periodsCount, labels: Array.from({ length: periodsCount }, (_, idx) => parts[idx] || `Period ${idx + 1}`) } }));
                          }}
                        />
                      </ScField>
                    </div>
                  )}
                </div>

                <ScField label="Version note (optional)" htmlFor="cb-note">
                  <Input id="cb-note" value={changeNote} onChange={(e) => setChangeNote(e.target.value)} placeholder="What changed in this version?" maxLength={500} />
                </ScField>
              </div>
            )}

            {section === "inputs" && (
              <div className="flex flex-col gap-2.5">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <span className="lbl">Define inputs users and agents pass into this calculator.</span>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="builder-add-input-btn"
                    onClick={() =>
                      updateDoc((d) => ({
                        ...d,
                        inputs: [...d.inputs, { name: `input_${d.inputs.length + 1}`, label: `Input ${d.inputs.length + 1}`, type: "number", default: 10, min: 0, max: 100, step: 1 }],
                      }))
                    }
                  >
                    <Plus size={12} /> Add input
                  </Button>
                </div>

                {doc.inputs.map((inp, idx) => {
                  const isNumeric = NUMERIC_INPUT_TYPES.has(inp.type);
                  const setInp = (patch: Partial<ScenarioInputDoc>) => updateDoc((d) => ({ ...d, inputs: patchAt(d.inputs, idx, patch) }));
                  return (
                    <div key={idx} className="aside-card flex flex-col gap-2">
                      <div className={CB_GRID.threeAct}>
                        <ScField label="Label"><Input value={inp.label} onChange={(e) => setInp({ label: e.target.value })} /></ScField>
                        <ScField label="Variable name">
                          <Input value={inp.name} onChange={(e) => setInp({ name: toIdentifierDraft(e.target.value) })} onBlur={(e) => setInp({ name: toIdentifier(e.target.value, `input_${idx + 1}`) })} />
                        </ScField>
                        <ScField label="Type">
                          <select
                            className="sc-select !w-full !max-w-none"
                            value={inp.type}
                            onChange={(e) => {
                              const nextType = e.target.value as InputType;
                              setInp({
                                type: nextType,
                                default: nextType === "switch" ? false : nextType === "choice" ? "Option A" : nextType === "date" ? "2026-12-31" : 0,
                                options: nextType === "choice" ? ["Option A", "Option B"] : undefined,
                              });
                            }}
                          >
                            {INPUT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                        </ScField>
                        <Button size="icon" variant="ghost" aria-label="Remove input" disabled={doc.inputs.length <= 1} onClick={() => updateDoc((d) => ({ ...d, inputs: removeAt(d.inputs, idx) }))}>
                          <Trash2 size={13} />
                        </Button>
                      </div>

                      <div className={CB_GRID.cols4}>
                        <ScField label="Default">
                          {inp.type === "switch" ? (
                            <select className="sc-select !w-full !max-w-none" value={inp.default ? "true" : "false"} onChange={(e) => setInp({ default: e.target.value === "true" })}>
                              <option value="true">On (true)</option><option value="false">Off (false)</option>
                            </select>
                          ) : inp.type === "choice" ? (
                            <select className="sc-select !w-full !max-w-none" value={String(inp.default)} onChange={(e) => setInp({ default: e.target.value })}>
                              {(inp.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                            </select>
                          ) : (
                            <Input
                              type={inp.type === "date" ? "date" : "number"}
                              step="any"
                              value={Array.isArray(inp.default) ? String(inp.default[0] ?? 0) : String(inp.default)}
                              onChange={(e) => {
                                const val = inp.type === "date" ? e.target.value : Number(e.target.value);
                                setInp({ default: inp.per_period && periodsCount > 0 ? Array(periodsCount).fill(val) : val });
                              }}
                            />
                          )}
                        </ScField>
                        {isNumeric && (
                          <>
                            {(["min", "max", "step"] as const).map((k) => (
                              <ScField key={k} label={k[0]!.toUpperCase() + k.slice(1)}>
                                <Input
                                  type="number"
                                  step="any"
                                  value={inp[k] ?? ""}
                                  onChange={(e) => setInp({ [k]: e.target.value === "" ? undefined : Number(e.target.value) })}
                                />
                              </ScField>
                            ))}
                          </>
                        )}
                        {inp.type === "choice" && (
                          <ScField label="Options (comma-separated)" className="col-span-3 max-sm:col-span-full">
                            <Input
                              value={(inp.options ?? []).join(", ")}
                              onChange={(e) => {
                                const opts = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
                                setInp({ options: opts, default: opts.includes(String(inp.default)) ? inp.default : (opts[0] || "") });
                              }}
                            />
                          </ScField>
                        )}
                      </div>

                      <div className={CB_GRID.meta}>
                        <ScField label="Unit">
                          <Input value={inp.unit || ""} placeholder="$m, yrs…" disabled={!["currency", "number"].includes(inp.type)} onChange={(e) => setInp({ unit: e.target.value || undefined })} />
                        </ScField>
                        <ScField label="Group">
                          <Input value={inp.group || ""} placeholder="Assumptions" onChange={(e) => setInp({ group: e.target.value || undefined })} />
                        </ScField>
                        <ScField label="Note">
                          <Input value={inp.note || ""} placeholder="Optional definition or guidance" onChange={(e) => setInp({ note: e.target.value || undefined })} />
                        </ScField>
                        {periodsCount > 0 && (isNumeric || inp.type === "date") && (
                          <label className="lbl inline-flex items-center gap-1 mt-3.5 max-sm:mt-0">
                            <input
                              type="checkbox"
                              checked={Boolean(inp.per_period)}
                              onChange={(e) => {
                                const on = e.target.checked;
                                const baseVal = Array.isArray(inp.default) ? inp.default[0] ?? 0 : inp.default;
                                setInp({ per_period: on || undefined, default: on ? Array(periodsCount).fill(baseVal) : baseVal });
                              }}
                            />
                            Per period
                          </label>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {section === "tables" && (
              <div className="flex flex-col gap-2.5">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <span className="lbl">Reference tables for tiered fees, spreads, or rating schedules. Use <code>lookup(table_name, key)</code> in formulas.</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      updateDoc((d) => ({
                        ...d,
                        tables: [...(d.tables ?? []), { name: `tier_table_${(d.tables?.length ?? 0) + 1}`, label: `Tier Schedule ${(d.tables?.length ?? 0) + 1}`, type: "percent", key_label: "Threshold", keys: [0, 100, 500], values: [2.0, 1.75, 1.5] }],
                      }))
                    }
                  >
                    <Plus size={12} /> Add table
                  </Button>
                </div>

                {(doc.tables ?? []).length === 0 && (
                  <div className="lbl py-3">No lookup tables yet. Add one for tiered fees, covenant grids, or choice-based rates.</div>
                )}

                {(doc.tables ?? []).map((tbl, tidx) => {
                  const setTbl = (patch: Partial<ScenarioTableDoc>) => updateDoc((d) => ({ ...d, tables: patchAt(d.tables ?? [], tidx, patch) }));
                  const isTextKeys = typeof tbl.keys[0] === "string";
                  return (
                    <div key={tidx} className="aside-card flex flex-col gap-2">
                      <div className={CB_GRID.threeAct}>
                        <ScField label="Label"><Input value={tbl.label} onChange={(e) => setTbl({ label: e.target.value })} /></ScField>
                        <ScField label="Table name">
                          <Input value={tbl.name} onChange={(e) => setTbl({ name: toIdentifierDraft(e.target.value) })} onBlur={(e) => setTbl({ name: toIdentifier(e.target.value, `table_${tidx + 1}`) })} />
                        </ScField>
                        <ScField label="Value type">
                          <select className="sc-select !w-full !max-w-none" value={tbl.type} onChange={(e) => setTbl({ type: e.target.value as InputType })}>
                            {["number", "percent", "bps", "multiple", "currency"].map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                        </ScField>
                        <Button size="icon" variant="ghost" aria-label="Remove table" onClick={() => updateDoc((d) => ({ ...d, tables: removeAt(d.tables ?? [], tidx) }))}>
                          <Trash2 size={13} />
                        </Button>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        {tbl.keys.map((k, ridx) => (
                          <div key={ridx} className={CB_GRID.twoAct}>
                            <Input
                              value={String(k)}
                              placeholder="Key (text or ascending number)"
                              onChange={(e) => {
                                const raw = e.target.value;
                                const nextKeys = [...tbl.keys];
                                nextKeys[ridx] = isTextKeys ? raw : (raw === "" || Number.isNaN(Number(raw)) ? raw : Number(raw));
                                setTbl({ keys: nextKeys });
                              }}
                            />
                            <Input
                              type="number"
                              step="any"
                              value={tbl.values[ridx] ?? 0}
                              onChange={(e) => { const nextVals = [...tbl.values]; nextVals[ridx] = Number(e.target.value); setTbl({ values: nextVals }); }}
                            />
                            <Button size="icon" variant="ghost" disabled={tbl.keys.length <= 1} onClick={() => setTbl({ keys: removeAt(tbl.keys, ridx), values: removeAt(tbl.values, ridx) })}>
                              <Trash2 size={12} />
                            </Button>
                          </div>
                        ))}
                        <div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setTbl({
                                keys: [...tbl.keys, isTextKeys ? `Tier ${tbl.keys.length + 1}` : Number(tbl.keys[tbl.keys.length - 1] ?? 0) + 100],
                                values: [...tbl.values, tbl.values[tbl.values.length - 1] ?? 0],
                              })
                            }
                          >
                            <Plus size={12} /> Add row
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {section === "formulas" && (
              <div className="flex flex-col gap-2.5">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <span className="lbl">Percent &amp; bps inputs are automatically fractions inside formulas (<code>debt * rate</code> needs no <code>/ 100</code>).</span>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="builder-add-formula-btn"
                    onClick={() => {
                      setActiveFormulaIdx(doc.formulas.length);
                      updateDoc((d) => ({
                        ...d,
                        formulas: [...d.formulas, { name: `step_${d.formulas.length + 1}`, label: `Step ${d.formulas.length + 1}`, formula: d.inputs[0]?.name || "0", format: "number" }],
                      }));
                    }}
                  >
                    <Plus size={12} /> Add formula
                  </Button>
                </div>

                <div className="flex gap-[5px] flex-wrap items-center">
                  <span className="lbl text-[11px]">Insert into active formula:</span>
                  {definedNames.slice(0, 14).map((n) => (
                    <button key={n} type="button" className={cn(SC_CASE_PILL, "!text-[11px] !px-[7px] !py-0.5")} onClick={() => insertIntoActiveFormula(n, " ")}>{n}</button>
                  ))}
                  {DSL_SNIPPETS.map((fn) => (
                    <button key={fn} type="button" className={cn(SC_CASE_PILL, "!text-[11px] !px-[7px] !py-0.5 opacity-85")} onClick={() => insertIntoActiveFormula(fn, " + ")}>{fn}</button>
                  ))}
                </div>

                {doc.formulas.map((f, idx) => {
                  const setF = (patch: Partial<ScenarioFormulaDoc>) => updateDoc((d) => ({ ...d, formulas: patchAt(d.formulas, idx, patch) }));
                  const workingHit = validation?.working?.find((w) => w.name === f.name);
                  return (
                    <div
                      key={idx}
                      className={cn("aside-card flex flex-col gap-2", activeFormulaIdx === idx && "!border-[var(--brand-accent)]")}
                      onClick={() => setActiveFormulaIdx(idx)}
                    >
                      <div className={CB_GRID.formula}>
                        <ScField label="Label"><Input value={f.label} onChange={(e) => setF({ label: e.target.value })} /></ScField>
                        <ScField label="Name">
                          <Input value={f.name} onChange={(e) => setF({ name: toIdentifierDraft(e.target.value) })} onBlur={(e) => setF({ name: toIdentifier(e.target.value, `step_${idx + 1}`) })} />
                        </ScField>
                        <ScField label="Format">
                          <select className="sc-select !w-full !max-w-none" value={f.format} onChange={(e) => setF({ format: e.target.value as Format })}>
                            {OUTPUT_FORMATS.map((fmt) => <option key={fmt} value={fmt}>{fmt}</option>)}
                          </select>
                        </ScField>
                        <ScField label="Unit">
                          <Input value={f.unit || ""} disabled={!["currency", "number"].includes(f.format)} onChange={(e) => setF({ unit: e.target.value || undefined })} />
                        </ScField>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Remove formula"
                          disabled={doc.formulas.length <= 1}
                          onClick={() => updateDoc((d) => ({ ...d, formulas: removeAt(d.formulas, idx), outputs: d.outputs.filter((o) => o.name !== f.name) }))}
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                      <ScField label="Formula expression">
                        <Input value={f.formula} className="font-mono text-[12.5px]" onFocus={() => setActiveFormulaIdx(idx)} onChange={(e) => setF({ formula: e.target.value })} placeholder="e.g. max(ebitda - interest, 0) / total_debt" />
                      </ScField>
                      {workingHit && <div className="lbl text-[11.5px]">Reads as: <em>{workingHit.plain}</em></div>}
                    </div>
                  );
                })}
              </div>
            )}

            {section === "outputs" && (
              <div className="flex flex-col gap-2.5">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <span className="lbl">Pick formulas to display as KPI results and set optional target thresholds.</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const unused = doc.formulas.find((f) => !doc.outputs.some((o) => o.name === f.name));
                      if (!unused) return void toast.error("All formulas are already listed as outputs.");
                      updateDoc((d) => ({
                        ...d,
                        outputs: [...d.outputs, { name: unused.name, label: unused.label, format: unused.format, ...(unused.unit ? { unit: unused.unit } : {}), ...(unused.decimals !== undefined ? { decimals: unused.decimals } : {}) }],
                      }));
                    }}
                  >
                    <Plus size={12} /> Add output
                  </Button>
                </div>

                {doc.outputs.map((out, idx) => {
                  const setOut = (patch: Partial<ScenarioOutputDoc>) => updateDoc((d) => ({ ...d, outputs: patchAt(d.outputs, idx, patch) }));
                  const isBool = out.format === "yes_no";
                  const bindThreshold = (key: "good" | "bad") => ({
                    value: thresholdDrafts[out.name]?.[key] ?? thresholdToString(out[key]),
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                      setThresholdDrafts((prev) => ({ ...prev, [out.name]: { ...prev[out.name], [key]: e.target.value } })),
                    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
                      setOut({ [key]: parseThresholdInput(e.target.value, isBool) });
                      setThresholdDrafts((prev) => {
                        const next = { ...prev };
                        if (next[out.name]) { const copy = { ...next[out.name] }; delete copy[key]; next[out.name] = copy; }
                        return next;
                      });
                    },
                  });
                  return (
                    <div key={idx} className="aside-card flex flex-col gap-2">
                      <div className={CB_GRID.threeAct}>
                        <ScField label="Formula">
                          <select
                            className="sc-select !w-full !max-w-none"
                            value={out.name}
                            onChange={(e) => {
                              const f = doc.formulas.find((x) => x.name === e.target.value);
                              setOut({ name: e.target.value, label: f?.label || e.target.value, format: f?.format || out.format, unit: f?.unit });
                            }}
                          >
                            {doc.formulas.map((f) => <option key={f.name} value={f.name}>{f.label} ({f.name})</option>)}
                          </select>
                        </ScField>
                        <ScField label="Display label"><Input value={out.label} onChange={(e) => setOut({ label: e.target.value })} /></ScField>
                        <ScField label="Format">
                          <select className="sc-select !w-full !max-w-none" value={out.format} onChange={(e) => setOut({ format: e.target.value as Format })}>
                            {OUTPUT_FORMATS.map((fmt) => <option key={fmt} value={fmt}>{fmt}</option>)}
                          </select>
                        </ScField>
                        <Button size="icon" variant="ghost" aria-label="Remove output" disabled={doc.outputs.length <= 1} onClick={() => updateDoc((d) => ({ ...d, outputs: removeAt(d.outputs, idx) }))}>
                          <Trash2 size={13} />
                        </Button>
                      </div>
                      <div className={CB_GRID.outOpts}>
                        <ScField label="Good threshold (e.g. >= 10)"><Input placeholder={isBool ? "true" : ">= 10"} {...bindThreshold("good")} /></ScField>
                        <ScField label="Attention threshold (e.g. < 6)"><Input placeholder={isBool ? "false" : "< 6"} {...bindThreshold("bad")} /></ScField>
                        <ScField label="Decimals">
                          <Input type="number" min={0} max={6} value={out.decimals ?? ""} onChange={(e) => setOut({ decimals: e.target.value === "" ? undefined : Number(e.target.value) })} />
                        </ScField>
                        <label className="lbl inline-flex items-center gap-1 mt-3.5 max-sm:mt-0">
                          <input type="checkbox" checked={Boolean(out.headline)} onChange={(e) => setOut({ headline: e.target.checked || undefined })} />
                          Headline
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {section === "extras" && (
              <div className="flex flex-col gap-3.5">
                <div className="aside-card flex flex-col gap-2.5">
                  <div className="flex justify-between items-center">
                    <strong className="text-[13px]">Two-way sensitivity table</strong>
                    <label className="lbl inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={Boolean(doc.sensitivity)}
                        onChange={(e) => {
                          if (e.target.checked && doc.inputs.length >= 2 && doc.outputs.length >= 1) {
                            const scalar = doc.inputs.filter((i) => !i.per_period);
                            if (scalar.length < 2) return void toast.error("Need at least two scalar inputs for sensitivity.");
                            updateDoc((d) => ({ ...d, sensitivity: { output: d.outputs[0]!.name, rows: { input: scalar[0]!.name, values: [] }, columns: { input: scalar[1]!.name, values: [] } } }));
                          } else {
                            updateDoc((d) => { const copy = { ...d }; delete copy.sensitivity; return copy; });
                          }
                        }}
                      />
                      Enable sensitivity
                    </label>
                  </div>
                  {doc.sensitivity && (
                    <div className={CB_GRID.cols3}>
                      <ScField label="Output">
                        <select className="sc-select !w-full !max-w-none" value={doc.sensitivity.output} onChange={(e) => updateDoc((d) => ({ ...d, sensitivity: d.sensitivity ? { ...d.sensitivity, output: e.target.value } : undefined }))}>
                          {doc.outputs.map((o) => <option key={o.name} value={o.name}>{o.label}</option>)}
                        </select>
                      </ScField>
                      {(["rows", "columns"] as const).map((axis) => (
                        <ScField key={axis} label={axis === "rows" ? "Row input" : "Column input"}>
                          <select
                            className="sc-select !w-full !max-w-none"
                            value={doc.sensitivity![axis].input}
                            onChange={(e) => updateDoc((d) => ({ ...d, sensitivity: d.sensitivity ? { ...d.sensitivity, [axis]: { input: e.target.value, values: [] } } : undefined }))}
                          >
                            {doc.inputs.filter((i) => !i.per_period).map((i) => <option key={i.name} value={i.name}>{i.label}</option>)}
                          </select>
                        </ScField>
                      ))}
                    </div>
                  )}
                </div>

                <div className="aside-card flex flex-col gap-2.5">
                  <div className="flex justify-between items-center">
                    <strong className="text-[13px]">Charts ({doc.charts?.length ?? 0})</strong>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={(doc.charts?.length ?? 0) >= 4 || doc.outputs.length === 0}
                      onClick={() => {
                        const over = periodsCount > 0 ? "periods" : (scalarNumericInputs[0]?.name ?? "");
                        if (!over) return;
                        const nextChart: ScenarioChartDoc = { title: `${doc.outputs[0]!.label} chart`, type: "line", over, show: [doc.outputs[0]!.name] };
                        updateDoc((d) => ({ ...d, charts: [...(d.charts ?? []), nextChart] }));
                      }}
                    >
                      <Plus size={12} /> Add chart
                    </Button>
                  </div>
                  {(doc.charts ?? []).map((ch, idx) => {
                    const setCh = (patch: Partial<ScenarioChartDoc>) => updateDoc((d) => ({ ...d, charts: patchAt(d.charts ?? [], idx, patch) }));
                    return (
                      <div key={idx} className={CB_GRID.chart}>
                        <ScField label="Title"><Input value={ch.title} onChange={(e) => setCh({ title: e.target.value })} /></ScField>
                        <ScField label="Type">
                          <select className="sc-select !w-full !max-w-none" value={ch.type} onChange={(e) => setCh({ type: e.target.value as "line" | "bar" })}>
                            <option value="line">Line</option><option value="bar">Bar</option>
                          </select>
                        </ScField>
                        <ScField label="X-axis">
                          <select className="sc-select !w-full !max-w-none" value={ch.over} onChange={(e) => setCh({ over: e.target.value })}>
                            {periodsCount > 0 && <option value="periods">Periods</option>}
                            {scalarNumericInputs.map((i) => <option key={i.name} value={i.name}>{i.label}</option>)}
                          </select>
                        </ScField>
                        <ScField label="Series">
                          <select className="sc-select !w-full !max-w-none" value={ch.show[0] || ""} onChange={(e) => setCh({ show: [e.target.value] })}>
                            {doc.outputs.map((o) => <option key={o.name} value={o.name}>{o.label}</option>)}
                          </select>
                        </ScField>
                        <Button size="icon" variant="ghost" onClick={() => updateDoc((d) => ({ ...d, charts: removeAt(d.charts ?? [], idx) }))}>
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {section === "tests" && (
              <div className="flex flex-col gap-2.5">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <span className="lbl">Golden test cases prove known benchmark inputs match your group&apos;s expected outputs before promotion approval.</span>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="builder-add-test-btn"
                    onClick={() => {
                      const firstOut = doc.outputs[0];
                      if (!firstOut) return;
                      const currentVal = previewResults[0]?.value;
                      const shown =
                        typeof currentVal === "boolean"
                          ? currentVal
                          : typeof currentVal === "number"
                            ? Number((currentVal * (firstOut.format === "percent" ? 100 : firstOut.format === "bps" ? 10000 : 1)).toFixed(4))
                            : 0;
                      setTestCases((prev) => [...prev, { name: `Benchmark ${prev.length + 1}`, inputs: {}, expect: { [firstOut.name]: { value: shown, tolerance: 0.01 } } }]);
                    }}
                  >
                    <FlaskConical size={12} /> Add test case
                  </Button>
                </div>

                {testCases.length === 0 && (
                  <div className="lbl py-3">No golden test cases yet. Add at least one benchmark case to give approvers mathematical proof.</div>
                )}

                {testCases.map((tc, idx) => {
                  const tcRes = validation?.test_results?.cases?.[idx];
                  const expectEntries = Object.entries(tc.expect);
                  const fallbackOut = doc.outputs[0]?.name || "";
                  const expectRows = expectEntries.length > 0 ? expectEntries : fallbackOut ? ([[fallbackOut, { value: 0 }]] as [string, { value: number | boolean; tolerance?: number }][]) : [];
                  const unusedOutputs = doc.outputs.filter((o) => !(o.name in tc.expect));
                  const inputsJsonText = testInputsDraft[idx] ?? JSON.stringify(tc.inputs);
                  return (
                    <div key={`${tc.name}-${idx}`} className="aside-card flex flex-col gap-2">
                      <div className="flex justify-between items-center gap-2">
                        <div className="flex items-center gap-2 flex-1">
                          {tcRes && (tcRes.passed ? <CheckCircle2 size={14} className="text-[var(--ok-ink)]" /> : <XCircle size={14} className="text-[var(--alert-ink)]" />)}
                          <Input value={tc.name} onChange={(e) => setTestCases((p) => patchAt(p, idx, { name: e.target.value }))} />
                        </div>
                        <Button size="icon" variant="ghost" onClick={() => { setTestCases((p) => removeAt(p, idx)); setTestInputsDraft({}); }}>
                          <Trash2 size={13} />
                        </Button>
                      </div>

                      {expectRows.map(([expectKey, expectSpec]) => {
                        const outDef = doc.outputs.find((o) => o.name === expectKey);
                        const updateExpect = (nextKey: string, nextSpec: { value: number | boolean; tolerance?: number }) =>
                          setTestCases((prev) =>
                            prev.map((item, i) => {
                              if (i !== idx) return item;
                              const nextMap = { ...item.expect };
                              if (nextKey !== expectKey) delete nextMap[expectKey];
                              nextMap[nextKey] = nextSpec;
                              return { ...item, expect: nextMap };
                            }),
                          );
                        return (
                          <div key={expectKey} className={CB_GRID.testExpect}>
                            <ScField label="Expected output">
                              <select className="sc-select !w-full !max-w-none" value={expectKey} onChange={(e) => updateExpect(e.target.value, expectSpec)}>
                                {doc.outputs.map((o) => <option key={o.name} value={o.name}>{o.label}</option>)}
                              </select>
                            </ScField>
                            <ScField label="Expected value">
                              {outDef?.format === "yes_no" ? (
                                <select className="sc-select !w-full !max-w-none" value={expectSpec.value ? "true" : "false"} onChange={(e) => updateExpect(expectKey, { value: e.target.value === "true" })}>
                                  <option value="true">Yes (true)</option><option value="false">No (false)</option>
                                </select>
                              ) : (
                                <Input type="number" step="any" value={String(expectSpec.value)} onChange={(e) => updateExpect(expectKey, { ...expectSpec, value: Number(e.target.value) })} />
                              )}
                            </ScField>
                            {outDef?.format !== "yes_no" ? (
                              <ScField label="Tolerance">
                                <Input
                                  type="number"
                                  step="any"
                                  placeholder="1e-6 (default)"
                                  value={expectSpec.tolerance === undefined ? "" : String(expectSpec.tolerance)}
                                  onChange={(e) => {
                                    const raw = e.target.value.trim();
                                    const nextSpec = { ...expectSpec };
                                    if (raw === "") delete nextSpec.tolerance;
                                    else nextSpec.tolerance = Number(raw);
                                    updateExpect(expectKey, nextSpec);
                                  }}
                                />
                              </ScField>
                            ) : <div />}
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={expectRows.length <= 1}
                              aria-label="Remove expected output check"
                              onClick={() =>
                                setTestCases((prev) =>
                                  prev.map((item, i) => {
                                    if (i !== idx) return item;
                                    const nextMap = { ...item.expect };
                                    delete nextMap[expectKey];
                                    return { ...item, expect: nextMap };
                                  }),
                                )
                              }
                            >
                              <Trash2 size={12} />
                            </Button>
                          </div>
                        );
                      })}

                      {unusedOutputs.length > 0 && (
                        <div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              const nextOut = unusedOutputs[0]!;
                              setTestCases((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, expect: { ...item.expect, [nextOut.name]: { value: nextOut.format === "yes_no" ? false : 0 } } } : item,
                                ),
                              );
                            }}
                          >
                            <Plus size={12} /> Add output assertion
                          </Button>
                        </div>
                      )}

                      <ScField label="Input overrides (JSON object, leave {} for defaults)">
                        <Input
                          value={inputsJsonText}
                          className="font-mono text-xs"
                          onChange={(e) => setTestInputsDraft((prev) => ({ ...prev, [idx]: e.target.value }))}
                          onBlur={(e) => {
                            try {
                              const parsed = JSON.parse(e.target.value || "{}") as Values;
                              if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("must be object");
                              setTestCases((p) => patchAt(p, idx, { inputs: parsed }));
                              setTestInputsDraft((prev) => { const next = { ...prev }; delete next[idx]; return next; });
                            } catch {
                              toast.error("Test case input overrides must be a valid JSON object.");
                            }
                          }}
                        />
                      </ScField>
                    </div>
                  );
                })}
              </div>
            )}

            {section === "json" && (
              <div className="flex flex-col gap-2.5">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <span className="lbl inline-flex items-center gap-[5px]"><Code2 size={13} /> Full calculator JSON document</span>
                  <div className="flex gap-1.5 items-center">
                    <label className="link-btn text-xs cursor-pointer inline-flex items-center gap-1">
                      <Upload size={12} /> Import JSON
                      <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => { if (e.target.files?.[0]) importJsonFile(e.target.files[0]); e.target.value = ""; }} />
                    </label>
                    <Button size="sm" variant="outline" onClick={exportJsonFile}><Download size={12} /> Export JSON</Button>
                    <Button size="sm" variant="accent" onClick={applyJsonDraft}>Apply JSON</Button>
                  </div>
                </div>
                {jsonErr && <div className="alert-box">{jsonErr}</div>}
                <textarea rows={22} value={jsonDraft} onChange={(e) => setJsonDraft(e.target.value)} className={cn(SC_TEXTAREA, "font-mono text-xs rounded-lg p-2.5 leading-[1.45]")} />
              </div>
            )}
          </section>

          <aside className={cn(SC_PANEL, "flex flex-col gap-3.5 self-start")}>
            <div className="flex justify-between items-center gap-2">
              <strong className="text-sm">Live preview &amp; checks</strong>
              {validating ? (
                <span className="lbl inline-flex items-center gap-1.5">
                  <MatrixLoader size={11} active />
                  <ShimmerText active>Checking…</ShimmerText>
                </span>
              ) : !validation ? (
                <Badge variant="outline">Pending check…</Badge>
              ) : validation.valid ? (
                <Badge variant="accent"><CheckCircle2 size={11} /> Valid</Badge>
              ) : (
                <Badge variant="destructive"><AlertTriangle size={11} /> {validation.problems.length} {validation.problems.length === 1 ? "issue" : "issues"}</Badge>
              )}
            </div>

            {validation && !validation.valid && validation.problems.length > 0 && (
              <div className="alert-box text-[12.5px]" role="alert">
                <strong>Fix before saving:</strong>
                <ul className="mt-1.5 mb-0 ml-4 p-0">{validation.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
              </div>
            )}

            {validation && validation.warnings.length > 0 && (
              <ScBanner tone="warn" className="text-xs"><span>{validation.warnings.join(" · ")}</span></ScBanner>
            )}

            {previewResults.length > 0 && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5">
                {previewResults.map((r) => (
                  <div key={r.name} className={SC_KPI}>
                    <span className="text-xs font-[550] text-[var(--muted-text)] [overflow-wrap:anywhere]">{r.label}</span>
                    <div className={cn("text-xl font-[620] tracking-[-0.02em] tabular-nums leading-[1.2]", r.tone === "bad" ? "text-[var(--alert-ink)]" : "text-[var(--text)]")}>
                      {r.text}
                    </div>
                    {r.reason && <div className="text-[11.5px] text-[var(--alert-ink)] leading-[1.4]">{r.reason}</div>}
                  </div>
                ))}
              </div>
            )}

            {previewEngine && (
              <div className="flex flex-col gap-2">
                <div className="lbl font-semibold">Test your sliders</div>
                {scalarNumericInputs.slice(0, 6).map((inp) => {
                  const val = Number(previewValues[inp.name] ?? inp.default ?? 0);
                  return (
                    <div key={inp.name} className="flex flex-col gap-[3px]">
                      <div className="flex justify-between text-xs">
                        <span>{inp.label}</span>
                        <strong>{formatInput(inp, val)}</strong>
                      </div>
                      <input
                        type="range"
                        className={SC_RANGE}
                        min={Number(inp.min ?? 0)}
                        max={Number(inp.max ?? Math.max(100, val * 2 || 100))}
                        step={inp.step ?? "any"}
                        value={val}
                        onChange={(e) => setPreviewValues((prev) => ({ ...prev, [inp.name]: Number(e.target.value) }))}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {validation?.test_results && validation.test_results.total > 0 && (
              <div className="aside-card">
                <div className="flex items-center gap-1.5">
                  {validation.test_results.all_passed ? <CheckCircle2 size={14} className="text-[var(--ok-ink)]" /> : <XCircle size={14} className="text-[var(--alert-ink)]" />}
                  <strong className="text-[12.5px]">Tests: {validation.test_results.passed}/{validation.test_results.total} passing</strong>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>

      {promoteOpen && existingCalc && (
        <PromoteCalculatorModal
          calculator={existingCalc}
          spaces={spaces}
          divisions={libMeta?.divisions ?? []}
          groups={libMeta?.groups ?? []}
          agentsEnabled={canAgentUse && (libMeta?.agents_enabled ?? true)}
          onClose={() => setPromoteOpen(false)}
          onSubmitted={() => void calculatorLibraryApi.get(existingCalc.calc_id).then(setExistingCalc).catch(() => undefined)}
        />
      )}
    </div>
  );
}
