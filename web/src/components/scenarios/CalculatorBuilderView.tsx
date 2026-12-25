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

import { useFeature } from "@/lib/feature-flags";
import type { FeatureViewProps } from "@/lib/features";
import {
  Engine,
  formatInput,
  type Format,
  type InputType,
  type Values,
} from "@/lib/scenario-engine";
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

import "./scenarios.css";

type BuilderSection = "basics" | "inputs" | "tables" | "formulas" | "outputs" | "extras" | "tests" | "json";

const INPUT_TYPES: InputType[] = ["currency", "percent", "bps", "multiple", "number", "date", "choice", "switch"];
const OUTPUT_FORMATS: Format[] = ["currency", "percent", "bps", "multiple", "number", "date", "yes_no"];
const DSL_SNIPPETS = [
  "if(cond, a, b)",
  "min(a, b)",
  "max(a, b)",
  "sum(series)",
  "avg(series)",
  "round(x, 2)",
  "lookup(table, key)",
  "prev(name, start)",
  "at(series, 1)",
  "last(series)",
  "npv(rate, flows)",
  "irr(flows)",
  "xirr(flows, dates)",
  "pmt(rate, n, pv)",
  "pv(rate, n, pmt, fv)",
  "yearfrac(d1, d2)",
];

function toIdentifier(raw: string, fallback = "item"): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!clean) return fallback;
  return /^[a-z]/.test(clean) ? clean.slice(0, 40) : `v_${clean}`.slice(0, 40);
}

/** Permissive sanitizer while typing so snake_case trailing underscores are preserved until blur. */
function toIdentifierDraft(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+/, "")
    .slice(0, 40);
}

/** M11: Safely coerce imported/applied JSON so missing arrays never crash React render. */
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

function toSlug(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return (clean.length >= 2 ? clean : "custom-calculator").slice(0, 48);
}

function starterDocument(): ScenarioDocument {
  return {
    format: 1,
    title: "Custom fund calculation",
    description: "",
    inputs: [
      {
        name: "gross_return",
        label: "Gross return",
        type: "percent",
        default: 14,
        min: -20,
        max: 40,
        step: 0.5,
        group: "Assumptions",
      },
      {
        name: "mgmt_fee",
        label: "Management fee",
        type: "percent",
        default: 1.5,
        min: 0,
        max: 5,
        step: 0.25,
        group: "Fees",
      },
      {
        name: "carry_rate",
        label: "Carry rate",
        type: "percent",
        default: 20,
        min: 0,
        max: 30,
        step: 1,
        group: "Fees",
      },
      {
        name: "hurdle_rate",
        label: "Preferred hurdle",
        type: "percent",
        default: 8,
        min: 0,
        max: 15,
        step: 0.5,
        group: "Fees",
      },
    ],
    formulas: [
      {
        name: "after_fee",
        label: "Return after management fee",
        formula: "gross_return - mgmt_fee",
        format: "percent",
        decimals: 2,
      },
      {
        name: "carry_drag",
        label: "Carry drag",
        formula: "max(after_fee - hurdle_rate, 0) * carry_rate",
        format: "percent",
        decimals: 2,
      },
      {
        name: "net_return",
        label: "Net LP return",
        formula: "after_fee - carry_drag",
        format: "percent",
        decimals: 2,
      },
    ],
    outputs: [
      {
        name: "net_return",
        label: "Net LP return",
        format: "percent",
        decimals: 2,
        good: { op: ">=", value: 10 },
        bad: { op: "<", value: 6 },
        headline: true,
      },
      {
        name: "carry_drag",
        label: "Carry drag",
        format: "percent",
        decimals: 2,
        headline: true,
      },
    ],
  };
}

function thresholdToString(rule?: { op: string; value: number | boolean } | null): string {
  if (!rule) return "";
  if (typeof rule.value === "boolean") return rule.value ? "true" : "false";
  return `${rule.op} ${rule.value}`;
}

function parseThresholdInput(raw: string, isBool: boolean): { op: "=" | "!=" | "<" | "<=" | ">" | ">="; value: number | boolean } | undefined {
  const txt = raw.trim();
  if (!txt) return undefined;
  if (isBool) {
    if (txt.toLowerCase() === "true" || txt.toLowerCase() === "yes") return { op: "=", value: true };
    if (txt.toLowerCase() === "false" || txt.toLowerCase() === "no") return { op: "=", value: false };
    return undefined;
  }
  const m = /^(>=|<=|!=|=|>|<)\s*(-?\d+(?:\.\d+)?)$/.exec(txt);
  if (!m) return undefined;
  return { op: m[1] as "=" | "!=" | "<" | "<=" | ">" | ">=", value: Number(m[2]) };
}

export function CalculatorBuilderView({
  calcId,
  scenarioId,
  fromCalcId,
  spaces,
  navigate,
}: FeatureViewProps & {
  calcId?: string;
  scenarioId?: string;
  fromCalcId?: string;
}) {
  const canAgentUse = useFeature("calculators.agents");
  const canUserAuthor = useFeature("calculators.user_authoring");

  const [section, setSection] = useState<BuilderSection>("basics");
  const [loading, setLoading] = useState(Boolean(calcId || scenarioId || fromCalcId));
  const [saving, setSaving] = useState(false);

  // Loaded context (if editing an existing personal library calculator or room scenario)
  const [existingCalc, setExistingCalc] = useState<LibraryCalculatorDetail | null>(null);
  const [roomVersion, setRoomVersion] = useState<number | null>(null);
  const [libMeta, setLibMeta] = useState<CalculatorTargetsResponse | null>(null);

  // Builder state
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
  const [savedSig, setSavedSig] = useState<string>("");

  // JSON editor state
  const [jsonDraft, setJsonDraft] = useState("");
  const [jsonErr, setJsonErr] = useState<string | null>(null);

  // Live validation & interactive preview state
  const [validation, setValidation] = useState<CalculatorValidateResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [previewValues, setPreviewValues] = useState<Values>({});
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [activeFormulaIdx, setActiveFormulaIdx] = useState<number>(0);

  const validateSeq = useRef(0);

  const currentSig = useMemo(
    () =>
      JSON.stringify({
        doc,
        slug: slug.trim(),
        category: category.trim(),
        tagsText: tagsText.trim(),
        whenToUse: whenToUse.trim(),
        agentDiscoverable,
        testCases,
      }),
    [doc, slug, category, tagsText, whenToUse, agentDiscoverable, testCases],
  );
  const isDirty = Boolean(savedSig) && currentSig !== savedSig;
  const isEditingPersonal = Boolean(existingCalc && existingCalc.scope === "personal");
  const isCopyingShared = Boolean(existingCalc && existingCalc.scope !== "personal");

  // M10: Fetch lightweight divisions/groups targets without loading 250 full calculator docs.
  useEffect(() => {
    void calculatorLibraryApi
      .targets()
      .then((res) => setLibMeta(res))
      .catch(() => undefined);
  }, []);

  // Load existing calculator/scenario/template if editing or forking
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (calcId) {
        setLoading(true);
        try {
          const detail = await calculatorLibraryApi.get(calcId);
          if (!alive) return;
          setExistingCalc(detail);
          setDoc(detail.document);
          const initSlug = detail.scope === "personal" ? detail.slug : toSlug(`${detail.title} custom`);
          const initCat = detail.category || "Custom";
          const initTags = (detail.tags || []).join(", ");
          const initWhen = detail.when_to_use || "";
          const initDisc = detail.scope === "personal" ? detail.agent_discoverable : false;
          const initTests = detail.test_cases || [];
          setSlug(initSlug);
          setSlugTouched(true);
          setCategory(initCat);
          setTagsText(initTags);
          setWhenToUse(initWhen);
          setAgentDiscoverable(initDisc);
          setTestCases(initTests);
          setTestInputsDraft({});
          setThresholdDrafts({});
          setJsonDraft(JSON.stringify(detail.document, null, 2));
          setSavedSig(
            JSON.stringify({
              doc: detail.document,
              slug: initSlug.trim(),
              category: initCat.trim(),
              tagsText: initTags.trim(),
              whenToUse: initWhen.trim(),
              agentDiscoverable: initDisc,
              testCases: initTests,
            }),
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
    return () => {
      alive = false;
    };
  }, [calcId, scenarioId, fromCalcId]);

  // Keep preview values aligned with inputs defaults
  useEffect(() => {
    setPreviewValues((prev) => {
      const next: Values = {};
      for (const inp of doc.inputs) {
        next[inp.name] = inp.name in prev ? prev[inp.name]! : inp.default;
      }
      return next;
    });
  }, [doc.inputs]);

  // Debounced server-side authoritative validation
  useEffect(() => {
    if (loading) return;
    const seq = ++validateSeq.current;
    const timer = window.setTimeout(() => {
      setValidating(true);
      void calculatorLibraryApi
        .validate(doc, testCases)
        .then((res) => {
          if (validateSeq.current === seq) setValidation(res);
        })
        .catch(() => {
          /* ignore transient validation errors */
        })
        .finally(() => {
          if (validateSeq.current === seq) setValidating(false);
        });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [doc, testCases, loading]);

  const previewEngine = useMemo(() => {
    if (!validation?.valid || !validation.document || !validation.order) return null;
    try {
      return new Engine(validation.document, validation.order);
    } catch {
      return null;
    }
  }, [validation]);

  const previewRun = useMemo(() => {
    if (!previewEngine) return null;
    return previewEngine.run(previewValues);
  }, [previewEngine, previewValues]);

  const previewResults = useMemo(() => {
    if (!previewEngine || !previewRun) return validation?.results ?? [];
    return previewEngine.results(previewRun);
  }, [previewEngine, previewRun, validation]);

  const definedNames = useMemo(
    () => [
      ...doc.inputs.map((i) => i.name),
      ...(doc.tables ?? []).map((t) => t.name),
      ...doc.formulas.map((f) => f.name),
    ],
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
      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      // M11: Atomic single-call save (version + metadata + agent_discoverable in one server transaction).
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
        setExistingCalc(saved);
        setDoc(saved.document);
        setSlug(saved.slug);
        setTestCases(saved.test_cases || []);
        setTestInputsDraft({});
        setThresholdDrafts({});
        setChangeNote("");
        setSavedSig(
          JSON.stringify({
            doc: saved.document,
            slug: saved.slug.trim(),
            category: (saved.category || "Custom").trim(),
            tagsText: (saved.tags || []).join(", ").trim(),
            whenToUse: (saved.when_to_use || "").trim(),
            agentDiscoverable: saved.agent_discoverable,
            testCases: saved.test_cases || [],
          }),
        );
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
        setExistingCalc(created);
        setDoc(created.document);
        setSlug(created.slug);
        setTestCases(created.test_cases || []);
        setTestInputsDraft({});
        setThresholdDrafts({});
        setSavedSig(
          JSON.stringify({
            doc: created.document,
            slug: created.slug.trim(),
            category: (created.category || "Custom").trim(),
            tagsText: (created.tags || []).join(", ").trim(),
            whenToUse: (created.when_to_use || "").trim(),
            agentDiscoverable: created.agent_discoverable,
            testCases: created.test_cases || [],
          }),
        );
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
      if (!coerced) {
        setJsonErr("JSON must be a calculator object.");
        return;
      }
      setJsonErr(null);
      setDoc(coerced);
      setJsonDraft(JSON.stringify(coerced, null, 2));
      toast.success("Applied JSON to builder");
    } catch (err) {
      setJsonErr((err as Error).message || "Invalid JSON");
    }
  };

  const exportJsonFile = () => {
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), {
      href: url,
      download: `${toSlug(doc.title)}.scenario.json`,
    });
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const importJsonFile = (file: File) => {
    void file.text().then((txt) => {
      try {
        const coerced = coerceDocumentShape(JSON.parse(txt));
        if (!coerced) {
          toast.error("JSON file must contain a calculator object.");
          return;
        }
        setDoc(coerced);
        setJsonDraft(JSON.stringify(coerced, null, 2));
        setJsonErr(null);
        toast.success(`Imported ${file.name}`);
      } catch {
        toast.error("Could not parse JSON file.");
      }
    });
  };

  if (!canUserAuthor) {
    return (
      <div className="sc-page">
        <div className="sc-inner">
          <div className="sc-panel" style={{ maxWidth: 560, marginTop: 16 }}>
            <strong>User-created calculators are disabled</strong>
            <p className="lbl" style={{ marginTop: 6 }}>
              Your administrator has disabled the <code>calculators.user_authoring</code> feature flag. You can still use approved calculators from the library.
            </p>
            <Button variant="accent" onClick={() => navigate({ view: "scenarios" })}>
              Back to Calculators
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="sc-page">
        <div className="sc-inner">
          <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, paddingTop: 24 }}>
            <Loader2 size={15} className="animate-spin" /> Loading calculator builder…
          </div>
        </div>
      </div>
    );
  }

  const periodsCount = doc.periods?.count ?? 0;

  return (
    <div className="sc-page" data-testid="calculator-builder-view">
      <div className="sc-inner" style={{ maxWidth: 1280 }}>
        {/* Header */}
        <div className="sc-topbar" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                scenarioId
                  ? navigate({ view: "scenario", scenarioId })
                  : navigate({ view: "scenarios" })
              }
            >
              <ArrowLeft size={13} /> {scenarioId ? "Back to calculator" : "Calculators"}
            </Button>
            <strong style={{ fontSize: 16 }}>
              {scenarioId
                ? `Edit room model: ${doc.title}`
                : isEditingPersonal && existingCalc
                  ? `Edit: ${existingCalc.title} (v${existingCalc.active_version})`
                  : isCopyingShared && existingCalc
                    ? `Copy of ${existingCalc.title}`
                    : "Build calculator from scratch"}
            </strong>
            {!scenarioId && (
              <Badge variant="outline">
                {isCopyingShared ? "Draft copy → saves to My Calculators" : "Personal (only you)"}
              </Badge>
            )}
            {isDirty && <Badge variant="secondary">Unsaved changes</Badge>}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {isEditingPersonal && existingCalc && (
              <Button
                size="sm"
                variant="outline"
                data-testid="builder-promote-btn"
                onClick={() => {
                  if (isDirty) {
                    toast.error("Save your latest changes first so the promotion snapshot includes them.");
                    return;
                  }
                  setPromoteOpen(true);
                }}
              >
                <Send size={13} /> Share / Promote
              </Button>
            )}
            {scenarioId ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving || validation?.valid === false}
                  onClick={() => void handleSavePersonal()}
                >
                  <Plus size={13} /> Save copy to My Calculators
                </Button>
                <Button
                  size="sm"
                  variant="accent"
                  disabled={saving || validation?.valid === false}
                  data-testid="builder-save-room-btn"
                  onClick={() => void handleSaveRoomVersion()}
                >
                  <Save size={13} /> {saving ? "Saving…" : "Save room version"}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="accent"
                disabled={saving || validation?.valid === false}
                data-testid="builder-save-btn"
                onClick={() => void handleSavePersonal()}
              >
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

        {/* Section Tabs */}
        <div className="sc-tabs" role="tablist" style={{ marginBottom: 14 }}>
          {(
            [
              ["basics", "1. Basics & Discovery"],
              ["inputs", `2. Inputs (${doc.inputs.length})`],
              ["tables", `3. Tables (${doc.tables?.length ?? 0})`],
              ["formulas", `4. Formulas (${doc.formulas.length})`],
              ["outputs", `5. Outputs (${doc.outputs.length})`],
              ["extras", "6. Sensitivity & Charts"],
              ["tests", `7. Test Cases (${testCases.length})`],
              ["json", "JSON"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              className={cn("sc-tab", section === id && "on")}
              onClick={() => setSection(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Split workspace: Editor (left) + Live Preview & Validation (right) */}
        <div className="sc-layout" style={{ gridTemplateColumns: "minmax(0, 1.35fr) minmax(300px, 0.9fr)" }}>
          {/* LEFT: Editor */}
          <section className="sc-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* 1. BASICS */}
            {section === "basics" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="sc-field">
                  <label htmlFor="cb-title">Calculator title</label>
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
                </div>
                {!scenarioId && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <div className="sc-field">
                      <label htmlFor="cb-slug">Slug</label>
                      <Input
                        id="cb-slug"
                        value={slug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setSlug(e.target.value);
                        }}
                        placeholder="fund-net-irr"
                        maxLength={48}
                      />
                    </div>
                    <div className="sc-field">
                      <label htmlFor="cb-category">Category</label>
                      <Input
                        id="cb-category"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        placeholder="Funds, Credit, Valuation…"
                        maxLength={60}
                      />
                    </div>
                  </div>
                )}
                <div className="sc-field">
                  <label htmlFor="cb-desc">Description</label>
                  <textarea
                    id="cb-desc"
                    rows={2}
                    value={doc.description || ""}
                    onChange={(e) => updateDoc((d) => ({ ...d, description: e.target.value }))}
                    placeholder="What this calculator computes and which business methodology it represents"
                    style={{
                      borderRadius: 6,
                      border: "1px solid var(--input)",
                      background: "var(--card)",
                      color: "var(--text)",
                      padding: "8px 10px",
                      fontSize: 13,
                      fontFamily: "inherit",
                    }}
                  />
                </div>

                {!scenarioId && (
                  <div
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: "10px 12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                    }}
                  >
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        fontSize: 13,
                        fontWeight: 550,
                        cursor: "pointer",
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <Bot size={14} style={{ color: "var(--brand-accent)" }} />
                        Discoverable by agents (in your personal chats)
                      </span>
                      <input
                        type="checkbox"
                        checked={agentDiscoverable}
                        onChange={(e) => setAgentDiscoverable(e.target.checked)}
                      />
                    </label>
                    {!canAgentUse && (
                      <span className="lbl" style={{ fontSize: 11.5 }}>
                        Admin flag <code>calculators.agents</code> is currently OFF; this preference will activate once enabled.
                      </span>
                    )}
                    <div className="sc-field">
                      <label htmlFor="cb-when">When should an agent call this calculator?</label>
                      <Input
                        id="cb-when"
                        value={whenToUse}
                        onChange={(e) => setWhenToUse(e.target.value)}
                        placeholder="e.g. Use whenever calculating net LP returns or carry drag for Fund IV"
                        maxLength={400}
                      />
                    </div>
                    <div className="sc-field">
                      <label htmlFor="cb-tags">Tags (comma-separated)</label>
                      <Input
                        id="cb-tags"
                        value={tagsText}
                        onChange={(e) => setTagsText(e.target.value)}
                        placeholder="fund, waterfall, carry"
                      />
                    </div>
                  </div>
                )}

                {/* Optional Periods */}
                <div style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>Multi-period schedule (optional)</strong>
                    <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={periodsCount > 0}
                        onChange={(e) => {
                          if (e.target.checked) {
                            updateDoc((d) => ({
                              ...d,
                              periods: { count: 5, labels: ["Year 1", "Year 2", "Year 3", "Year 4", "Year 5"] },
                            }));
                          } else {
                            updateDoc((d) => {
                              const copy = { ...d };
                              delete copy.periods;
                              return {
                                ...copy,
                                inputs: copy.inputs.map((i) => ({ ...i, per_period: false })),
                              };
                            });
                          }
                        }}
                      />
                      Enable periods
                    </label>
                  </div>
                  {periodsCount > 0 && (
                    <div style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 10, marginTop: 10 }}>
                      <div className="sc-field">
                        <label htmlFor="cb-pcount">Period count</label>
                        <Input
                          id="cb-pcount"
                          type="number"
                          min={1}
                          max={60}
                          value={periodsCount}
                          onChange={(e) => {
                            const n = Math.max(1, Math.min(60, Number(e.target.value) || 1));
                            const curLabels = doc.periods?.labels ?? [];
                            const nextLabels = Array.from({ length: n }, (_, idx) => curLabels[idx] || `Period ${idx + 1}`);
                            updateDoc((d) => ({
                              ...d,
                              periods: { count: n, labels: nextLabels },
                              inputs: d.inputs.map((inp) => {
                                if (!inp.per_period || !Array.isArray(inp.default)) return inp;
                                const arr = inp.default as unknown[];
                                const fill = arr.length > 0 ? arr[arr.length - 1] : 0;
                                const resized = Array.from({ length: n }, (_, i) => (i < arr.length ? arr[i] : fill));
                                return { ...inp, default: resized as ScenarioInputDoc["default"] };
                              }),
                            }));
                          }}
                        />
                      </div>
                      <div className="sc-field">
                        <label htmlFor="cb-plabels">Labels (comma-separated)</label>
                        <Input
                          id="cb-plabels"
                          value={(doc.periods?.labels ?? []).join(", ")}
                          onChange={(e) => {
                            const parts = e.target.value.split(",").map((s) => s.trim());
                            const nextLabels = Array.from(
                              { length: periodsCount },
                              (_, idx) => parts[idx] || `Period ${idx + 1}`,
                            );
                            updateDoc((d) => ({ ...d, periods: { count: periodsCount, labels: nextLabels } }));
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="sc-field">
                  <label htmlFor="cb-note">Version note (optional)</label>
                  <Input
                    id="cb-note"
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="What changed in this version?"
                    maxLength={500}
                  />
                </div>
              </div>
            )}

            {/* 2. INPUTS */}
            {section === "inputs" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="lbl">Define inputs users and agents pass into this calculator.</span>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="builder-add-input-btn"
                    onClick={() =>
                      updateDoc((d) => ({
                        ...d,
                        inputs: [
                          ...d.inputs,
                          {
                            name: `input_${d.inputs.length + 1}`,
                            label: `Input ${d.inputs.length + 1}`,
                            type: "number",
                            default: 10,
                            min: 0,
                            max: 100,
                            step: 1,
                          },
                        ],
                      }))
                    }
                  >
                    <Plus size={12} /> Add input
                  </Button>
                </div>

                {doc.inputs.map((inp, idx) => {
                  const isNumeric = ["number", "percent", "bps", "multiple", "currency"].includes(inp.type);
                  const setInp = (patch: Partial<ScenarioInputDoc>) =>
                    updateDoc((d) => ({
                      ...d,
                      inputs: d.inputs.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
                    }));
                  return (
                    <div key={idx} className="aside-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 120px auto", gap: 8, alignItems: "end" }}>
                        <div className="sc-field">
                          <label>Label</label>
                          <Input
                            value={inp.label}
                            onChange={(e) => setInp({ label: e.target.value })}
                          />
                        </div>
                        <div className="sc-field">
                          <label>Variable name</label>
                          <Input
                            value={inp.name}
                            onChange={(e) => setInp({ name: toIdentifierDraft(e.target.value) })}
                            onBlur={(e) => setInp({ name: toIdentifier(e.target.value, `input_${idx + 1}`) })}
                          />
                        </div>
                        <div className="sc-field">
                          <label>Type</label>
                          <select
                            className="sc-select"
                            value={inp.type}
                            onChange={(e) => {
                              const nextType = e.target.value as InputType;
                              const nextDefault =
                                nextType === "switch"
                                  ? false
                                  : nextType === "choice"
                                    ? "Option A"
                                    : nextType === "date"
                                      ? "2026-12-31"
                                      : 0;
                              setInp({
                                type: nextType,
                                default: nextDefault,
                                ...(nextType === "choice" ? { options: ["Option A", "Option B"] } : { options: undefined }),
                              });
                            }}
                          >
                            {INPUT_TYPES.map((t) => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Remove input"
                          disabled={doc.inputs.length <= 1}
                          onClick={() =>
                            updateDoc((d) => ({ ...d, inputs: d.inputs.filter((_, i) => i !== idx) }))
                          }
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
                        <div className="sc-field">
                          <label>Default</label>
                          {inp.type === "switch" ? (
                            <select
                              className="sc-select"
                              value={inp.default ? "true" : "false"}
                              onChange={(e) => setInp({ default: e.target.value === "true" })}
                            >
                              <option value="true">On (true)</option>
                              <option value="false">Off (false)</option>
                            </select>
                          ) : inp.type === "choice" ? (
                            <select
                              className="sc-select"
                              value={String(inp.default)}
                              onChange={(e) => setInp({ default: e.target.value })}
                            >
                              {(inp.options ?? []).map((o) => (
                                <option key={o} value={o}>{o}</option>
                              ))}
                            </select>
                          ) : (
                            <Input
                              type={inp.type === "date" ? "date" : "number"}
                              step="any"
                              value={Array.isArray(inp.default) ? String(inp.default[0] ?? 0) : String(inp.default)}
                              onChange={(e) => {
                                const val = inp.type === "date" ? e.target.value : Number(e.target.value);
                                setInp({
                                  default: inp.per_period && periodsCount > 0 ? Array(periodsCount).fill(val) : val,
                                });
                              }}
                            />
                          )}
                        </div>
                        {isNumeric && (
                          <>
                            <div className="sc-field">
                              <label>Min</label>
                              <Input
                                type="number"
                                step="any"
                                value={inp.min ?? ""}
                                onChange={(e) => setInp({ min: e.target.value === "" ? undefined : Number(e.target.value) })}
                              />
                            </div>
                            <div className="sc-field">
                              <label>Max</label>
                              <Input
                                type="number"
                                step="any"
                                value={inp.max ?? ""}
                                onChange={(e) => setInp({ max: e.target.value === "" ? undefined : Number(e.target.value) })}
                              />
                            </div>
                            <div className="sc-field">
                              <label>Step</label>
                              <Input
                                type="number"
                                step="any"
                                value={inp.step ?? ""}
                                onChange={(e) => setInp({ step: e.target.value === "" ? undefined : Number(e.target.value) })}
                              />
                            </div>
                          </>
                        )}
                        {inp.type === "choice" && (
                          <div className="sc-field" style={{ gridColumn: "span 3" }}>
                            <label>Options (comma-separated)</label>
                            <Input
                              value={(inp.options ?? []).join(", ")}
                              onChange={(e) => {
                                const opts = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
                                setInp({ options: opts, default: opts.includes(String(inp.default)) ? inp.default : (opts[0] || "") });
                              }}
                            />
                          </div>
                        )}
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "100px 140px 1fr auto", gap: 8, alignItems: "center" }}>
                        <div className="sc-field">
                          <label>Unit</label>
                          <Input
                            value={inp.unit || ""}
                            placeholder="$m, yrs…"
                            disabled={!["currency", "number"].includes(inp.type)}
                            onChange={(e) => setInp({ unit: e.target.value || undefined })}
                          />
                        </div>
                        <div className="sc-field">
                          <label>Group</label>
                          <Input
                            value={inp.group || ""}
                            placeholder="Assumptions"
                            onChange={(e) => setInp({ group: e.target.value || undefined })}
                          />
                        </div>
                        <div className="sc-field">
                          <label>Note</label>
                          <Input
                            value={inp.note || ""}
                            placeholder="Optional definition or guidance"
                            onChange={(e) => setInp({ note: e.target.value || undefined })}
                          />
                        </div>
                        {periodsCount > 0 && (isNumeric || inp.type === "date") && (
                          <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 14 }}>
                            <input
                              type="checkbox"
                              checked={Boolean(inp.per_period)}
                              onChange={(e) => {
                                const on = e.target.checked;
                                const baseVal = Array.isArray(inp.default) ? inp.default[0] ?? 0 : inp.default;
                                setInp({
                                  per_period: on || undefined,
                                  default: on ? Array(periodsCount).fill(baseVal) : baseVal,
                                });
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

            {/* 3. LOOKUP TABLES */}
            {section === "tables" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="lbl">
                    Reference tables for tiered fees, spreads, or rating schedules. Use <code>lookup(table_name, key)</code> in formulas.
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      updateDoc((d) => ({
                        ...d,
                        tables: [
                          ...(d.tables ?? []),
                          {
                            name: `tier_table_${(d.tables?.length ?? 0) + 1}`,
                            label: `Tier Schedule ${(d.tables?.length ?? 0) + 1}`,
                            type: "percent",
                            key_label: "Threshold",
                            keys: [0, 100, 500],
                            values: [2.0, 1.75, 1.5],
                          },
                        ],
                      }))
                    }
                  >
                    <Plus size={12} /> Add table
                  </Button>
                </div>

                {(doc.tables ?? []).length === 0 && (
                  <div className="lbl" style={{ padding: "12px 0" }}>
                    No lookup tables yet. Add one for tiered fees, covenant grids, or choice-based rates.
                  </div>
                )}

                {(doc.tables ?? []).map((tbl, tidx) => {
                  const setTbl = (patch: Partial<ScenarioTableDoc>) =>
                    updateDoc((d) => ({
                      ...d,
                      tables: (d.tables ?? []).map((item, i) => (i === tidx ? { ...item, ...patch } : item)),
                    }));
                  const isTextKeys = typeof tbl.keys[0] === "string";
                  return (
                    <div key={tidx} className="aside-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 110px auto", gap: 8, alignItems: "end" }}>
                        <div className="sc-field">
                          <label>Label</label>
                          <Input value={tbl.label} onChange={(e) => setTbl({ label: e.target.value })} />
                        </div>
                        <div className="sc-field">
                          <label>Table name</label>
                          <Input
                            value={tbl.name}
                            onChange={(e) => setTbl({ name: toIdentifierDraft(e.target.value) })}
                            onBlur={(e) => setTbl({ name: toIdentifier(e.target.value, `table_${tidx + 1}`) })}
                          />
                        </div>
                        <div className="sc-field">
                          <label>Value type</label>
                          <select
                            className="sc-select"
                            value={tbl.type}
                            onChange={(e) => setTbl({ type: e.target.value as InputType })}
                          >
                            {["number", "percent", "bps", "multiple", "currency"].map((t) => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Remove table"
                          onClick={() =>
                            updateDoc((d) => ({
                              ...d,
                              tables: (d.tables ?? []).filter((_, i) => i !== tidx),
                            }))
                          }
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {tbl.keys.map((k, ridx) => (
                          <div key={ridx} style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 6 }}>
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
                              onChange={(e) => {
                                const nextVals = [...tbl.values];
                                nextVals[ridx] = Number(e.target.value);
                                setTbl({ values: nextVals });
                              }}
                            />
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={tbl.keys.length <= 1}
                              onClick={() =>
                                setTbl({
                                  keys: tbl.keys.filter((_, i) => i !== ridx),
                                  values: tbl.values.filter((_, i) => i !== ridx),
                                })
                              }
                            >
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

            {/* 4. FORMULAS */}
            {section === "formulas" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="lbl">
                    Percent &amp; bps inputs are automatically fractions inside formulas (<code>debt * rate</code> needs no <code>/ 100</code>).
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="builder-add-formula-btn"
                    onClick={() => {
                      const nextIdx = doc.formulas.length;
                      setActiveFormulaIdx(nextIdx);
                      updateDoc((d) => ({
                        ...d,
                        formulas: [
                          ...d.formulas,
                          {
                            name: `step_${d.formulas.length + 1}`,
                            label: `Step ${d.formulas.length + 1}`,
                            formula: d.inputs[0]?.name || "0",
                            format: "number",
                          },
                        ],
                      }));
                    }}
                  >
                    <Plus size={12} /> Add formula
                  </Button>
                </div>

                {/* Quick-insert helper bar */}
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="lbl" style={{ fontSize: 11 }}>Insert into active formula:</span>
                  {definedNames.slice(0, 14).map((n) => (
                    <button
                      key={n}
                      type="button"
                      className="sc-case-pill"
                      style={{ fontSize: 11, padding: "2px 7px" }}
                      onClick={() => {
                        const target = doc.formulas[activeFormulaIdx];
                        if (!target) return;
                        updateDoc((d) => ({
                          ...d,
                          formulas: d.formulas.map((f, i) =>
                            i === activeFormulaIdx
                              ? { ...f, formula: f.formula ? `${f.formula} ${n}` : n }
                              : f,
                          ),
                        }));
                      }}
                    >
                      {n}
                    </button>
                  ))}
                  {DSL_SNIPPETS.slice(0, 8).map((fn) => (
                    <button
                      key={fn}
                      type="button"
                      className="sc-case-pill"
                      style={{ fontSize: 11, padding: "2px 7px", opacity: 0.85 }}
                      onClick={() => {
                        const target = doc.formulas[activeFormulaIdx];
                        if (!target) return;
                        updateDoc((d) => ({
                          ...d,
                          formulas: d.formulas.map((f, i) =>
                            i === activeFormulaIdx
                              ? { ...f, formula: f.formula ? `${f.formula} + ${fn}` : fn }
                              : f,
                          ),
                        }));
                      }}
                    >
                      {fn}
                    </button>
                  ))}
                </div>

                {doc.formulas.map((f, idx) => {
                  const setF = (patch: Partial<ScenarioFormulaDoc>) =>
                    updateDoc((d) => ({
                      ...d,
                      formulas: d.formulas.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
                    }));
                  const workingHit = validation?.working?.find((w) => w.name === f.name);
                  return (
                    <div
                      key={idx}
                      className="aside-card"
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        borderColor: activeFormulaIdx === idx ? "var(--brand-accent)" : undefined,
                      }}
                      onClick={() => setActiveFormulaIdx(idx)}
                    >
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 120px 80px auto", gap: 8, alignItems: "end" }}>
                        <div className="sc-field">
                          <label>Label</label>
                          <Input value={f.label} onChange={(e) => setF({ label: e.target.value })} />
                        </div>
                        <div className="sc-field">
                          <label>Name</label>
                          <Input
                            value={f.name}
                            onChange={(e) => setF({ name: toIdentifierDraft(e.target.value) })}
                            onBlur={(e) => setF({ name: toIdentifier(e.target.value, `step_${idx + 1}`) })}
                          />
                        </div>
                        <div className="sc-field">
                          <label>Format</label>
                          <select
                            className="sc-select"
                            value={f.format}
                            onChange={(e) => setF({ format: e.target.value as Format })}
                          >
                            {OUTPUT_FORMATS.map((fmt) => (
                              <option key={fmt} value={fmt}>{fmt}</option>
                            ))}
                          </select>
                        </div>
                        <div className="sc-field">
                          <label>Unit</label>
                          <Input
                            value={f.unit || ""}
                            disabled={!["currency", "number"].includes(f.format)}
                            onChange={(e) => setF({ unit: e.target.value || undefined })}
                          />
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Remove formula"
                          disabled={doc.formulas.length <= 1}
                          onClick={() =>
                            updateDoc((d) => ({
                              ...d,
                              formulas: d.formulas.filter((_, i) => i !== idx),
                              outputs: d.outputs.filter((o) => o.name !== f.name),
                            }))
                          }
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                      <div className="sc-field">
                        <label>Formula expression</label>
                        <Input
                          value={f.formula}
                          style={{ fontFamily: "var(--mono, monospace)", fontSize: 12.5 }}
                          onFocus={() => setActiveFormulaIdx(idx)}
                          onChange={(e) => setF({ formula: e.target.value })}
                          placeholder="e.g. max(ebitda - interest, 0) / total_debt"
                        />
                      </div>
                      {workingHit && (
                        <div className="lbl" style={{ fontSize: 11.5 }}>
                          Reads as: <em>{workingHit.plain}</em>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 5. OUTPUTS */}
            {section === "outputs" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="lbl">Pick formulas to display as KPI results and set optional target thresholds.</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const unused = doc.formulas.find((f) => !doc.outputs.some((o) => o.name === f.name));
                      if (!unused) {
                        toast.error("All formulas are already listed as outputs.");
                        return;
                      }
                      updateDoc((d) => ({
                        ...d,
                        outputs: [
                          ...d.outputs,
                          {
                            name: unused.name,
                            label: unused.label,
                            format: unused.format,
                            ...(unused.unit ? { unit: unused.unit } : {}),
                            ...(unused.decimals !== undefined ? { decimals: unused.decimals } : {}),
                          },
                        ],
                      }));
                    }}
                  >
                    <Plus size={12} /> Add output
                  </Button>
                </div>

                {doc.outputs.map((out, idx) => {
                  const setOut = (patch: Partial<ScenarioOutputDoc>) =>
                    updateDoc((d) => ({
                      ...d,
                      outputs: d.outputs.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
                    }));
                  const isBool = out.format === "yes_no";
                  return (
                    <div key={idx} className="aside-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 120px auto", gap: 8, alignItems: "end" }}>
                        <div className="sc-field">
                          <label>Formula</label>
                          <select
                            className="sc-select"
                            value={out.name}
                            onChange={(e) => {
                              const f = doc.formulas.find((x) => x.name === e.target.value);
                              setOut({
                                name: e.target.value,
                                label: f?.label || e.target.value,
                                format: f?.format || out.format,
                                unit: f?.unit,
                              });
                            }}
                          >
                            {doc.formulas.map((f) => (
                              <option key={f.name} value={f.name}>
                                {f.label} ({f.name})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sc-field">
                          <label>Display label</label>
                          <Input value={out.label} onChange={(e) => setOut({ label: e.target.value })} />
                        </div>
                        <div className="sc-field">
                          <label>Format</label>
                          <select
                            className="sc-select"
                            value={out.format}
                            onChange={(e) => setOut({ format: e.target.value as Format })}
                          >
                            {OUTPUT_FORMATS.map((fmt) => (
                              <option key={fmt} value={fmt}>{fmt}</option>
                            ))}
                          </select>
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Remove output"
                          disabled={doc.outputs.length <= 1}
                          onClick={() =>
                            updateDoc((d) => ({ ...d, outputs: d.outputs.filter((_, i) => i !== idx) }))
                          }
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr auto", gap: 8, alignItems: "center" }}>
                        <div className="sc-field">
                          <label>Good threshold (e.g. &gt;= 10)</label>
                          <Input
                            value={thresholdDrafts[out.name]?.good ?? thresholdToString(out.good)}
                            placeholder={isBool ? "true" : ">= 10"}
                            onChange={(e) =>
                              setThresholdDrafts((prev) => ({
                                ...prev,
                                [out.name]: { ...prev[out.name], good: e.target.value },
                              }))
                            }
                            onBlur={(e) => {
                              setOut({ good: parseThresholdInput(e.target.value, isBool) });
                              setThresholdDrafts((prev) => {
                                const next = { ...prev };
                                if (next[out.name]) {
                                  const { good: _, ...rest } = next[out.name]!;
                                  next[out.name] = rest;
                                }
                                return next;
                              });
                            }}
                          />
                        </div>
                        <div className="sc-field">
                          <label>Attention threshold (e.g. &lt; 6)</label>
                          <Input
                            value={thresholdDrafts[out.name]?.bad ?? thresholdToString(out.bad)}
                            placeholder={isBool ? "false" : "< 6"}
                            onChange={(e) =>
                              setThresholdDrafts((prev) => ({
                                ...prev,
                                [out.name]: { ...prev[out.name], bad: e.target.value },
                              }))
                            }
                            onBlur={(e) => {
                              setOut({ bad: parseThresholdInput(e.target.value, isBool) });
                              setThresholdDrafts((prev) => {
                                const next = { ...prev };
                                if (next[out.name]) {
                                  const { bad: _, ...rest } = next[out.name]!;
                                  next[out.name] = rest;
                                }
                                return next;
                              });
                            }}
                          />
                        </div>
                        <div className="sc-field">
                          <label>Decimals</label>
                          <Input
                            type="number"
                            min={0}
                            max={6}
                            value={out.decimals ?? ""}
                            onChange={(e) =>
                              setOut({ decimals: e.target.value === "" ? undefined : Number(e.target.value) })
                            }
                          />
                        </div>
                        <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 14 }}>
                          <input
                            type="checkbox"
                            checked={Boolean(out.headline)}
                            onChange={(e) => setOut({ headline: e.target.checked || undefined })}
                          />
                          Headline
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 6. SENSITIVITY & CHARTS */}
            {section === "extras" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div className="aside-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: 13 }}>Two-way sensitivity table</strong>
                    <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(doc.sensitivity)}
                        onChange={(e) => {
                          if (e.target.checked && doc.inputs.length >= 2 && doc.outputs.length >= 1) {
                            const scalar = doc.inputs.filter((i) => !i.per_period);
                            if (scalar.length < 2) {
                              toast.error("Need at least two scalar inputs for sensitivity.");
                              return;
                            }
                            updateDoc((d) => ({
                              ...d,
                              sensitivity: {
                                output: d.outputs[0]!.name,
                                rows: { input: scalar[0]!.name, values: [] },
                                columns: { input: scalar[1]!.name, values: [] },
                              },
                            }));
                          } else {
                            updateDoc((d) => {
                              const copy = { ...d };
                              delete copy.sensitivity;
                              return copy;
                            });
                          }
                        }}
                      />
                      Enable sensitivity
                    </label>
                  </div>
                  {doc.sensitivity && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                      <div className="sc-field">
                        <label>Output</label>
                        <select
                          className="sc-select"
                          value={doc.sensitivity.output}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              sensitivity: d.sensitivity ? { ...d.sensitivity, output: e.target.value } : undefined,
                            }))
                          }
                        >
                          {doc.outputs.map((o) => (
                            <option key={o.name} value={o.name}>{o.label}</option>
                          ))}
                        </select>
                      </div>
                      <div className="sc-field">
                        <label>Row input</label>
                        <select
                          className="sc-select"
                          value={doc.sensitivity.rows.input}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              sensitivity: d.sensitivity
                                ? { ...d.sensitivity, rows: { input: e.target.value, values: [] } }
                                : undefined,
                            }))
                          }
                        >
                          {doc.inputs.filter((i) => !i.per_period).map((i) => (
                            <option key={i.name} value={i.name}>{i.label}</option>
                          ))}
                        </select>
                      </div>
                      <div className="sc-field">
                        <label>Column input</label>
                        <select
                          className="sc-select"
                          value={doc.sensitivity.columns.input}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              sensitivity: d.sensitivity
                                ? { ...d.sensitivity, columns: { input: e.target.value, values: [] } }
                                : undefined,
                            }))
                          }
                        >
                          {doc.inputs.filter((i) => !i.per_period).map((i) => (
                            <option key={i.name} value={i.name}>{i.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                <div className="aside-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: 13 }}>Charts ({doc.charts?.length ?? 0})</strong>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={(doc.charts?.length ?? 0) >= 4 || doc.outputs.length === 0}
                      onClick={() => {
                        const firstNum = doc.inputs.find(
                          (i) => !i.per_period && ["number", "percent", "bps", "multiple", "currency"].includes(i.type),
                        );
                        const over = periodsCount > 0 ? "periods" : (firstNum?.name ?? "");
                        if (!over) return;
                        const nextChart: ScenarioChartDoc = {
                          title: `${doc.outputs[0]!.label} chart`,
                          type: "line",
                          over,
                          show: [doc.outputs[0]!.name],
                        };
                        updateDoc((d) => ({ ...d, charts: [...(d.charts ?? []), nextChart] }));
                      }}
                    >
                      <Plus size={12} /> Add chart
                    </Button>
                  </div>
                  {(doc.charts ?? []).map((ch, idx) => (
                    <div key={idx} style={{ display: "grid", gridTemplateColumns: "1fr 90px 140px 140px auto", gap: 8, alignItems: "end" }}>
                      <div className="sc-field">
                        <label>Title</label>
                        <Input
                          value={ch.title}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              charts: (d.charts ?? []).map((c, i) => (i === idx ? { ...c, title: e.target.value } : c)),
                            }))
                          }
                        />
                      </div>
                      <div className="sc-field">
                        <label>Type</label>
                        <select
                          className="sc-select"
                          value={ch.type}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              charts: (d.charts ?? []).map((c, i) =>
                                i === idx ? { ...c, type: e.target.value as "line" | "bar" } : c,
                              ),
                            }))
                          }
                        >
                          <option value="line">Line</option>
                          <option value="bar">Bar</option>
                        </select>
                      </div>
                      <div className="sc-field">
                        <label>X-axis</label>
                        <select
                          className="sc-select"
                          value={ch.over}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              charts: (d.charts ?? []).map((c, i) => (i === idx ? { ...c, over: e.target.value } : c)),
                            }))
                          }
                        >
                          {periodsCount > 0 && <option value="periods">Periods</option>}
                          {doc.inputs
                            .filter((i) => !i.per_period && ["number", "percent", "bps", "multiple", "currency"].includes(i.type))
                            .map((i) => (
                              <option key={i.name} value={i.name}>{i.label}</option>
                            ))}
                        </select>
                      </div>
                      <div className="sc-field">
                        <label>Series</label>
                        <select
                          className="sc-select"
                          value={ch.show[0] || ""}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              charts: (d.charts ?? []).map((c, i) =>
                                i === idx ? { ...c, show: [e.target.value] } : c,
                              ),
                            }))
                          }
                        >
                          {doc.outputs.map((o) => (
                            <option key={o.name} value={o.name}>{o.label}</option>
                          ))}
                        </select>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          updateDoc((d) => ({ ...d, charts: (d.charts ?? []).filter((_, i) => i !== idx) }))
                        }
                      >
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 7. GOLDEN TEST CASES */}
            {section === "tests" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="lbl">
                    Golden test cases prove known benchmark inputs match your group&apos;s expected outputs before promotion approval.
                  </span>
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
                            ? Number(
                                (
                                  currentVal *
                                  (firstOut.format === "percent" ? 100 : firstOut.format === "bps" ? 10000 : 1)
                                ).toFixed(4),
                              )
                            : 0;
                      setTestCases((prev) => [
                        ...prev,
                        {
                          name: `Benchmark ${prev.length + 1}`,
                          inputs: {},
                          expect: { [firstOut.name]: { value: shown, tolerance: 0.01 } },
                        },
                      ]);
                    }}
                  >
                    <FlaskConical size={12} /> Add test case
                  </Button>
                </div>

                {testCases.length === 0 && (
                  <div className="lbl" style={{ padding: "12px 0" }}>
                    No golden test cases yet. Add at least one benchmark case to give approvers mathematical proof.
                  </div>
                )}

                {testCases.map((tc, idx) => {
                  const tcRes = validation?.test_results?.cases?.[idx];
                  const expectEntries = Object.entries(tc.expect);
                  const fallbackOut = doc.outputs[0]?.name || "";
                  const rows =
                    expectEntries.length > 0
                      ? expectEntries
                      : fallbackOut
                        ? ([[fallbackOut, { value: 0 }]] as [string, { value: number | boolean; tolerance?: number }][])
                        : [];
                  const unusedOutputs = doc.outputs.filter((o) => !(o.name in tc.expect));
                  const inputsJsonText = testInputsDraft[idx] ?? JSON.stringify(tc.inputs);
                  return (
                    <div key={`${tc.name}-${idx}`} className="aside-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1 }}>
                          {tcRes ? (
                            tcRes.passed ? (
                              <CheckCircle2 size={14} style={{ color: "var(--ok-ink)" }} />
                            ) : (
                              <XCircle size={14} style={{ color: "var(--alert-ink)" }} />
                            )
                          ) : null}
                          <Input
                            value={tc.name}
                            onChange={(e) =>
                              setTestCases((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                              )
                            }
                          />
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => {
                            setTestCases((prev) => prev.filter((_, i) => i !== idx));
                            setTestInputsDraft({});
                          }}
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                      {rows.map(([expectKey, expectSpec]) => {
                        const outDef = doc.outputs.find((o) => o.name === expectKey);
                        const updateExpect = (nextKey: string, nextSpec: { value: number | boolean; tolerance?: number }) => {
                          setTestCases((prev) =>
                            prev.map((item, i) => {
                              if (i !== idx) return item;
                              const nextMap = { ...item.expect };
                              if (nextKey !== expectKey) delete nextMap[expectKey];
                              nextMap[nextKey] = nextSpec;
                              return { ...item, expect: nextMap };
                            }),
                          );
                        };
                        return (
                          <div key={expectKey} style={{ display: "grid", gridTemplateColumns: "1fr 120px 115px auto", gap: 8, alignItems: "end" }}>
                            <div className="sc-field">
                              <label>Expected output</label>
                              <select
                                className="sc-select"
                                value={expectKey}
                                onChange={(e) => updateExpect(e.target.value, expectSpec)}
                              >
                                {doc.outputs.map((o) => (
                                  <option key={o.name} value={o.name}>{o.label}</option>
                                ))}
                              </select>
                            </div>
                            <div className="sc-field">
                              <label>Expected value</label>
                              {outDef?.format === "yes_no" ? (
                                <select
                                  className="sc-select"
                                  value={expectSpec.value ? "true" : "false"}
                                  onChange={(e) => updateExpect(expectKey, { value: e.target.value === "true" })}
                                >
                                  <option value="true">Yes (true)</option>
                                  <option value="false">No (false)</option>
                                </select>
                              ) : (
                                <Input
                                  type="number"
                                  step="any"
                                  value={String(expectSpec.value)}
                                  onChange={(e) =>
                                    updateExpect(expectKey, { ...expectSpec, value: Number(e.target.value) })
                                  }
                                />
                              )}
                            </div>
                            {outDef?.format !== "yes_no" ? (
                              <div className="sc-field">
                                <label>Tolerance</label>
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
                              </div>
                            ) : (
                              <div />
                            )}
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={rows.length <= 1}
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
                                  i === idx
                                    ? {
                                        ...item,
                                        expect: {
                                          ...item.expect,
                                          [nextOut.name]: { value: nextOut.format === "yes_no" ? false : 0 },
                                        },
                                      }
                                    : item,
                                ),
                              );
                            }}
                          >
                            <Plus size={12} /> Add output assertion
                          </Button>
                        </div>
                      )}
                      <div className="sc-field">
                        <label>Input overrides (JSON object, leave &#123;&#125; for defaults)</label>
                        <Input
                          value={inputsJsonText}
                          style={{ fontFamily: "var(--mono, monospace)", fontSize: 12 }}
                          onChange={(e) =>
                            setTestInputsDraft((prev) => ({ ...prev, [idx]: e.target.value }))
                          }
                          onBlur={(e) => {
                            try {
                              const parsed = JSON.parse(e.target.value || "{}") as Values;
                              if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                                throw new Error("must be object");
                              }
                              setTestCases((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, inputs: parsed } : item)),
                              );
                              setTestInputsDraft((prev) => {
                                const next = { ...prev };
                                delete next[idx];
                                return next;
                              });
                            } catch {
                              toast.error("Test case input overrides must be a valid JSON object.");
                            }
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 8. RAW JSON */}
            {section === "json" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <span className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Code2 size={13} /> Full calculator JSON document
                  </span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <label className="link-btn" style={{ fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <Upload size={12} /> Import JSON
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="sr-only"
                        onChange={(e) => {
                          if (e.target.files?.[0]) importJsonFile(e.target.files[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <Button size="sm" variant="outline" onClick={exportJsonFile}>
                      <Download size={12} /> Export JSON
                    </Button>
                    <Button size="sm" variant="accent" onClick={applyJsonDraft}>
                      Apply JSON
                    </Button>
                  </div>
                </div>
                {jsonErr && <div className="alert-box">{jsonErr}</div>}
                <textarea
                  rows={22}
                  value={jsonDraft}
                  onChange={(e) => setJsonDraft(e.target.value)}
                  style={{
                    fontFamily: "var(--mono, monospace)",
                    fontSize: 12,
                    borderRadius: 8,
                    border: "1px solid var(--input)",
                    background: "var(--card)",
                    color: "var(--text)",
                    padding: 10,
                    lineHeight: 1.45,
                  }}
                />
              </div>
            )}
          </section>

          {/* RIGHT: Live Validation & Interactive Preview */}
          <aside className="sc-panel" style={{ display: "flex", flexDirection: "column", gap: 14, alignSelf: "start" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <strong style={{ fontSize: 14 }}>Live preview &amp; checks</strong>
              {validating ? (
                <span className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Loader2 size={12} className="animate-spin" /> Checking…
                </span>
              ) : !validation ? (
                <Badge variant="outline">Pending check…</Badge>
              ) : validation.valid ? (
                <Badge variant="accent">
                  <CheckCircle2 size={11} /> Valid
                </Badge>
              ) : (
                <Badge variant="destructive">
                  <AlertTriangle size={11} /> {validation.problems.length} {validation.problems.length === 1 ? "issue" : "issues"}
                </Badge>
              )}
            </div>

            {validation && !validation.valid && validation.problems.length > 0 && (
              <div className="alert-box" role="alert" style={{ fontSize: 12.5 }}>
                <strong>Fix before saving:</strong>
                <ul style={{ margin: "6px 0 0 16px", padding: 0 }}>
                  {validation.problems.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </div>
            )}

            {validation && validation.warnings.length > 0 && (
              <div className="sc-banner warn" style={{ fontSize: 12 }}>
                <span>{validation.warnings.join(" · ")}</span>
              </div>
            )}

            {/* Live KPI Outputs */}
            {previewResults.length > 0 && (
              <div className="sc-kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))" }}>
                {previewResults.map((r) => (
                  <div key={r.name} className={cn("sc-kpi", r.tone && `tone-${r.tone}`)}>
                    <div className="sc-kpi-head">
                      <span className="sc-kpi-label">{r.label}</span>
                    </div>
                    <div className="sc-kpi-val" style={{ fontSize: 20 }}>
                      {r.text}
                    </div>
                    {r.reason && (
                      <div className="sc-kpi-note" style={{ color: "var(--alert-ink)" }}>
                        {r.reason}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Quick interactive test sliders */}
            {previewEngine && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="lbl" style={{ fontWeight: 600 }}>Test your sliders</div>
                {doc.inputs
                  .filter((i) => !i.per_period && ["number", "percent", "bps", "multiple", "currency"].includes(i.type))
                  .slice(0, 6)
                  .map((inp) => {
                    const val = Number(previewValues[inp.name] ?? inp.default ?? 0);
                    return (
                      <div key={inp.name} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                          <span>{inp.label}</span>
                          <strong>{formatInput(inp, val)}</strong>
                        </div>
                        <input
                          type="range"
                          className="sc-range"
                          min={Number(inp.min ?? 0)}
                          max={Number(inp.max ?? Math.max(100, val * 2 || 100))}
                          step={inp.step ?? "any"}
                          value={val}
                          onChange={(e) =>
                            setPreviewValues((prev) => ({ ...prev, [inp.name]: Number(e.target.value) }))
                          }
                        />
                      </div>
                    );
                  })}
              </div>
            )}

            {/* Test Cases live status */}
            {validation?.test_results && validation.test_results.total > 0 && (
              <div className="aside-card">
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {validation.test_results.all_passed ? (
                    <CheckCircle2 size={14} style={{ color: "var(--ok-ink)" }} />
                  ) : (
                    <XCircle size={14} style={{ color: "var(--alert-ink)" }} />
                  )}
                  <strong style={{ fontSize: 12.5 }}>
                    Tests: {validation.test_results.passed}/{validation.test_results.total} passing
                  </strong>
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
          onSubmitted={() => {
            void calculatorLibraryApi.get(existingCalc.calc_id).then(setExistingCalc).catch(() => undefined);
          }}
        />
      )}
    </div>
  );
}
