import {
  Bold,
  Code,
  GitCompare,
  Heading2,
  Italic,
  Link2,
  List,
  Plus,
  Save,
  Table,
  Trash2,
  X,
} from "lucide-react";
import {
  type Dispatch,
  forwardRef,
  type RefObject,
  type SetStateAction,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { ApiError, type Artifact, type ChartSpec, type DiffResult } from "@/lib/api";
import { parseChartSpec } from "@/lib/chart-spec";
import { reviewApi } from "@/lib/review";
import { ifDiscardable, registerUnsavedSource } from "@/lib/unsaved-guard";
import { cn } from "@/lib/utils";
import { Button } from "../ui/primitives";
import { InlineChart } from "../viewers/InlineChart";
import { Markdown } from "../viewers/Markdown";
import { MermaidDiagram } from "../viewers/MermaidDiagram";
import { SandboxedArtifactFrame } from "../viewers/SandboxedArtifactFrame";

export type DirectEditorHandle = {
  hasUnsavedChanges: () => boolean;
};

type DirectEditorProps = {
  spaceId: string;
  artifact: Artifact;
  mode: string;
  initialContent: string;
  onSaved: (created: Artifact) => void;
  onCancel: () => void;
  onOpenVersion: (artifactId: string) => void;
  onShowDiff: (diff: DiffResult) => void;
};

const CHART_TYPES: { id: ChartSpec["type"]; label: string }[] = [
  { id: "bar", label: "Bar" },
  { id: "grouped_bar", label: "Grouped bar" },
  { id: "stacked_bar", label: "Stacked bar" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "waterfall", label: "Waterfall" },
  { id: "scatter", label: "Scatter" },
  { id: "donut", label: "Donut" },
];

const DEFAULT_COLORS = [
  "#2563eb",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#e11d48",
  "#0891b2",
  "#4f46e5",
  "#65a30d",
];
const INPUT_CLS =
  "h-8 rounded-md border border-[var(--input)] bg-[var(--card)] px-[9px] font-[inherit] text-[12.5px] text-[var(--text)] box-border";
const FMT_BTN_CLS =
  "inline-flex h-[26px] cursor-pointer items-center justify-center gap-1 rounded-[5px] border border-transparent bg-transparent px-[7px] text-[12px] text-[var(--text)] hover:border-[var(--line)] hover:bg-[var(--panel)]";

const MD_TOOLS: { label: string; Icon: typeof Bold; before: string; after: string; fallback: string }[] = [
  { label: "Heading", Icon: Heading2, before: "## ", after: "", fallback: "Section heading" },
  { label: "Bold", Icon: Bold, before: "**", after: "**", fallback: "bold text" },
  { label: "Italic", Icon: Italic, before: "*", after: "*", fallback: "italic text" },
  { label: "List", Icon: List, before: "\n- ", after: "", fallback: "List item" },
  { label: "Code", Icon: Code, before: "`", after: "`", fallback: "code" },
  { label: "Link", Icon: Link2, before: "[", after: "](https://)", fallback: "link text" },
  {
    label: "Table",
    Icon: Table,
    before: "\n| Column A | Column B |\n| --- | --- |\n| ",
    after: " | Value |\n",
    fallback: "Item",
  },
];

function normalizeChartForEditor(raw: string): ChartSpec {
  const parsed = parseChartSpec(raw);
  if (parsed) {
    return {
      ...parsed,
      xKey: parsed.xKey || "label",
      series: parsed.series.map((s, i) => ({
        ...s,
        color: s.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length]!,
      })),
      data: parsed.data.map((row) => ({ ...row })),
    };
  }
  return {
    type: "bar",
    title: "Chart",
    subtitle: "",
    xKey: "label",
    yLabel: "",
    valuePrefix: "",
    valueSuffix: "",
    series: [{ key: "value", label: "Value", color: DEFAULT_COLORS[0] }],
    data: [{ label: "Item 1", value: 0 }],
  };
}

type UseEditorSaveOptions = {
  spaceId: string;
  artifact: Artifact;
  onSaved: (created: Artifact) => void;
  onShowDiff: (diff: DiffResult) => void;
  isChart: boolean;
  content: string;
  chart: ChartSpec;
  setChart: Dispatch<SetStateAction<ChartSpec>>;
  title: string;
  dirtyRef: RefObject<boolean>;
  note: string;
  saving: boolean;
  setSaving: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
};

function useEditorSave({
  spaceId,
  artifact,
  onSaved,
  onShowDiff,
  isChart,
  content,
  chart,
  setChart,
  title,
  dirtyRef,
  note,
  saving,
  setSaving,
  setError,
}: UseEditorSaveOptions) {
  const [conflict, setConflict] = useState<{ reason: string; artifactId: string; version: number } | null>(
    null,
  );
  const save = async (overwrite = false) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    if (!overwrite) setConflict(null);
    try {
      const payloadContent = isChart ? JSON.stringify(chart) : content;
      const created = await reviewApi.saveDirectEdit(spaceId, artifact.artifact_id, {
        content: payloadContent,
        title: title.trim() || undefined,
        note: note.trim(),
        overwrite,
      });
      dirtyRef.current = false;
      toast.success(`Saved as v${created.version ?? (artifact.version ?? 1) + 1}`);
      onSaved(created);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.detail?.error === "newer_version") {
        setConflict({
          reason: err.detail.reason || "Someone saved a newer version while you were editing.",
          artifactId: err.detail.artifact_id,
          version: err.detail.version,
        });
      } else {
        const msg = (err as Error).message || "Could not save edits";
        setError(msg);
        toast.error(msg);
      }
    } finally {
      setSaving(false);
    }
  };
  const [comparing, setComparing] = useState(false);
  const compareWithLatest = async () => {
    if (!conflict || comparing) return;
    setComparing(true);
    try {
      const diff = await reviewApi.compareDraft(
        spaceId,
        conflict.artifactId,
        isChart ? JSON.stringify(chart) : content,
      );
      onShowDiff(diff);
    } catch (err) {
      toast.error((err as Error).message || "Could not compare versions");
    } finally {
      setComparing(false);
    }
  };
  const xKey = chart.xKey || "label";
  const addSeries = () => {
    if (chart.series.length >= 8) {
      toast.error("Charts support up to 8 series.");
      return;
    }
    const idx = chart.series.length + 1;
    let key = `series_${idx}`;
    while (chart.series.some((s) => s.key === key) || key === xKey)
      key = `series_${idx}_${chart.series.length}`;
    const color = DEFAULT_COLORS[chart.series.length % DEFAULT_COLORS.length]!;
    setChart((prev) => ({
      ...prev,
      series: [...prev.series, { key, label: `Series ${idx}`, color }],
      data: prev.data.map((row) => ({ ...row, [key]: 0 })),
    }));
  };
  const removeSeries = (key: string) => {
    if (chart.series.length <= 1) return;
    setChart((prev) => ({
      ...prev,
      series: prev.series.filter((s) => s.key !== key),
      data: prev.data.map((row) => {
        const copy = { ...row };
        delete copy[key];
        return copy;
      }),
    }));
  };
  const addRow = () => {
    if (chart.data.length >= 200) {
      toast.error("Charts support up to 200 data points.");
      return;
    }
    const row: Record<string, any> = { [xKey]: `Point ${chart.data.length + 1}` };
    for (const s of chart.series) row[s.key] = 0;
    setChart((prev) => ({ ...prev, data: [...prev.data, row] }));
  };
  return { conflict, save, comparing, compareWithLatest, xKey, addSeries, removeSeries, addRow };
}

type EditorToolbarProps = {
  artifact: Artifact;
  onCancel: () => void;
  isChart: boolean;
  title: string;
  setTitle: Dispatch<SetStateAction<string>>;
  dirty: boolean;
  dirtyRef: RefObject<boolean>;
  note: string;
  setNote: Dispatch<SetStateAction<string>>;
  saving: boolean;
  save: (overwrite?: boolean) => Promise<void>;
  view: "split" | "preview" | "write";
  setView: Dispatch<SetStateAction<"split" | "preview" | "write">>;
};

function EditorToolbar({
  artifact,
  onCancel,
  isChart,
  title,
  setTitle,
  dirty,
  dirtyRef,
  note,
  setNote,
  saving,
  save,
  view,
  setView,
}: EditorToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--panel)] px-3 py-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <input
          className={`${INPUT_CLS} w-[190px] max-w-full font-semibold`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Document title"
          placeholder="Title"
        />
        {!isChart && (
          <div className="tab-strip compact">
            {(
              [
                ["write", "Edit"],
                ["split", "Split"],
                ["preview", "Preview"],
              ] as const
            ).map(([v, lbl]) => (
              <button key={v} type="button" className={cn(view === v && "on")} onClick={() => setView(v)}>
                {lbl}
              </button>
            ))}
          </div>
        )}
        {dirty && <span className="lbl font-semibold text-[var(--warn-ink)]">Unsaved edits</span>}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          className={`${INPUT_CLS} w-[160px]`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Change note (optional)"
          aria-label="Change note"
        />
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            ifDiscardable(onCancel, () =>
              dirtyRef.current ? "You have unsaved edits to this document." : null,
            )
          }
        >
          <X size={13} />
          Cancel
        </Button>
        <Button size="sm" variant="accent" disabled={saving || !dirty} onClick={() => void save(false)}>
          <Save size={13} />
          {saving ? "Saving…" : `Save as v${(artifact.version ?? 1) + 1}`}
        </Button>
      </div>
    </div>
  );
}

type ChartDataEditorProps = {
  artifact: Artifact;
  chart: ChartSpec;
  setChart: Dispatch<SetStateAction<ChartSpec>>;
  setTitle: Dispatch<SetStateAction<string>>;
  xKey: string;
  addSeries: () => void;
  removeSeries: (key: string) => void;
  addRow: () => void;
  removeRow: (rowIdx: number) => void;
};

type DataPointsTableProps = {
  chart: ChartSpec;
  setChart: Dispatch<SetStateAction<ChartSpec>>;
  xKey: string;
  addRow: () => void;
  removeRow: (rowIdx: number) => void;
};

function DataPointsTable({ chart, setChart, xKey, addRow, removeRow }: DataPointsTableProps) {
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <strong className="text-[12.5px]">Data points</strong>
        <Button size="sm" variant="outline" onClick={addRow}>
          <Plus size={12} />
          Add row
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px] [&_th]:border [&_th]:border-[var(--line)] [&_th]:px-1.5 [&_th]:py-1 [&_td]:border [&_td]:border-[var(--line)] [&_td]:px-1.5 [&_td]:py-1 [&_input]:w-full [&_input]:border-0 [&_input]:bg-transparent [&_input]:font-[inherit] [&_input]:text-[12.5px] [&_input]:text-[var(--text)] [&_input]:outline-none">
          <thead>
            <tr>
              <th>{xKey}</th>
              {chart.series.map((s) => (
                <th key={s.key}>{s.label}</th>
              ))}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {chart.data.map((row, ri) => (
              <tr key={ri}>
                <td>
                  <input
                    value={String(row[xKey] ?? "")}
                    aria-label={`Row ${ri + 1} label`}
                    onChange={(e) => {
                      const val = e.target.value;
                      setChart((prev) => ({
                        ...prev,
                        data: prev.data.map((r, i) => (i === ri ? { ...r, [xKey]: val } : r)),
                      }));
                    }}
                  />
                </td>
                {chart.series.map((s) => (
                  <td key={s.key}>
                    <input
                      type="number"
                      step="any"
                      value={row[s.key] ?? ""}
                      aria-label={`Row ${ri + 1} ${s.label}`}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const num = raw === "" ? 0 : Number(raw);
                        if (!Number.isFinite(num)) return;
                        setChart((prev) => ({
                          ...prev,
                          data: prev.data.map((r, i) => (i === ri ? { ...r, [s.key]: num } : r)),
                        }));
                      }}
                    />
                  </td>
                ))}
                <td>
                  {chart.data.length > 1 && (
                    <button
                      type="button"
                      className="icon-tiny"
                      aria-label={`Remove row ${ri + 1}`}
                      onClick={() => removeRow(ri)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ChartDataEditor({
  artifact,
  chart,
  setChart,
  setTitle,
  xKey,
  addSeries,
  removeSeries,
  addRow,
  removeRow,
}: ChartDataEditorProps) {
  return (
    <div className="flex flex-1 flex-col overflow-auto">
      <div className="border-b border-[var(--line)] p-3">
        <InlineChart spec={chart} />
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2 border-b border-[var(--line)] p-3">
        {(
          [
            ["Chart title", "title"],
            ["Subtitle", "subtitle"],
            ["Y-axis label", "yLabel"],
            ["Value prefix (e.g. $)", "valuePrefix"],
            ["Value suffix (e.g. x, %)", "valueSuffix"],
          ] as const
        ).map(([lbl, key]) => (
          <label key={key} className="flex flex-col gap-1 text-[12px]">
            <span className="lbl">{lbl}</span>
            <input
              className={INPUT_CLS}
              value={chart[key] ?? ""}
              onChange={(e) => {
                const val = e.target.value;
                setChart((prev) => ({ ...prev, [key]: val }));
                if (key === "title") setTitle(val || artifact.name);
              }}
            />
          </label>
        ))}
        <label className="flex flex-col gap-1 text-[12px]">
          <span className="lbl">Chart type</span>
          <select
            className={INPUT_CLS}
            value={chart.type}
            onChange={(e) => setChart((prev) => ({ ...prev, type: e.target.value as ChartSpec["type"] }))}
          >
            {CHART_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-col gap-2 border-b border-[var(--line)] p-3">
        <div className="flex items-center justify-between">
          <strong className="text-[12.5px]">Series</strong>
          <Button size="sm" variant="outline" onClick={addSeries}>
            <Plus size={12} />
            Add series
          </Button>
        </div>
        <div className="flex flex-col gap-1.5">
          {chart.series.map((s, i) => (
            <div key={s.key} className="flex items-center gap-2">
              <input
                type="color"
                aria-label={`Color for ${s.label}`}
                value={s.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length]}
                onChange={(e) => {
                  const color = e.target.value;
                  setChart((prev) => ({
                    ...prev,
                    series: prev.series.map((x) => (x.key === s.key ? { ...x, color } : x)),
                  }));
                }}
                className="size-7 cursor-pointer border-0 bg-transparent"
              />
              <input
                className={`${INPUT_CLS} flex-1`}
                value={s.label}
                aria-label={`Name for series ${i + 1}`}
                onChange={(e) => {
                  const label = e.target.value;
                  setChart((prev) => ({
                    ...prev,
                    series: prev.series.map((x) => (x.key === s.key ? { ...x, label } : x)),
                  }));
                }}
              />
              {chart.series.length > 1 && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove ${s.label}`}
                  onClick={() => removeSeries(s.key)}
                >
                  <Trash2 size={13} />
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>

      <DataPointsTable chart={chart} setChart={setChart} xKey={xKey} addRow={addRow} removeRow={removeRow} />
    </div>
  );
}

type MarkdownToolbarProps = {
  mode: string;
  content: string;
  setContent: Dispatch<SetStateAction<string>>;
  title: string;
  textAreaRef: RefObject<HTMLTextAreaElement | null>;
  wrapSelection: (before: string, after?: string, fallback?: string) => void;
  view: "split" | "preview" | "write";
};

function MarkdownToolbar({
  mode,
  content,
  setContent,
  title,
  textAreaRef,
  wrapSelection,
  view,
}: MarkdownToolbarProps) {
  return (
    <>
      {mode === "markdown" && view !== "preview" && (
        <div
          className="flex flex-wrap items-center gap-1 border-b border-[var(--line)] bg-[var(--card)] px-3 py-1.5"
          role="toolbar"
          aria-label="Markdown formatting"
        >
          {MD_TOOLS.map(({ label, Icon, before, after, fallback }) => (
            <button
              key={label}
              type="button"
              className={FMT_BTN_CLS}
              title={label}
              onClick={() => wrapSelection(before, after, fallback)}
            >
              <Icon size={13} />
              {label}
            </button>
          ))}
        </div>
      )}

      <div
        className={cn(
          "grid flex-1 min-h-0",
          view === "split" ? "grid-cols-2 max-sm:grid-cols-1" : "grid-cols-1",
        )}
      >
        {view !== "preview" && (
          <div className="flex min-h-0 flex-col overflow-auto">
            <textarea
              ref={textAreaRef}
              className="min-h-[320px] w-full flex-1 resize-none border-0 bg-[var(--card)] px-3.5 py-3 font-mono text-[12.5px] leading-[1.55] text-[var(--text)] outline-none box-border"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              aria-label="Document source editor"
              spellCheck={mode === "markdown" || mode === "text"}
            />
          </div>
        )}
        {view !== "write" && (
          <div
            className={cn(
              "flex min-h-0 flex-col overflow-auto",
              view === "split" && "border-l border-[var(--line)] max-sm:border-l-0 max-sm:border-t",
              mode === "html" || mode === "svg" ? "p-2.5" : "p-4",
            )}
          >
            {mode === "markdown" ? (
              <Markdown content={content} />
            ) : mode === "html" || mode === "svg" ? (
              <SandboxedArtifactFrame
                content={content}
                mode={mode === "svg" ? "svg" : "html"}
                title={title}
              />
            ) : mode === "mermaid" ? (
              <MermaidDiagram code={content} />
            ) : (
              <pre className="mono m-0">{content}</pre>
            )}
          </div>
        )}
      </div>
    </>
  );
}

export const DirectEditor = forwardRef<DirectEditorHandle, DirectEditorProps>(function DirectEditor(
  { spaceId, artifact, mode, initialContent, onSaved, onCancel, onOpenVersion, onShowDiff },
  ref,
) {
  const isChart = mode === "chart";
  const [content, setContent] = useState(initialContent);
  const [chart, setChart] = useState<ChartSpec>(() =>
    isChart ? normalizeChartForEditor(initialContent) : normalizeChartForEditor(""),
  );
  const serialized = useMemo(() => {
    if (!isChart) return content;
    return JSON.stringify(chart, null, 2);
  }, [isChart, content, chart]);
  const initialSerialized = useMemo(() => {
    if (!isChart) return initialContent;
    return JSON.stringify(normalizeChartForEditor(initialContent), null, 2);
  }, [isChart, initialContent]);
  const [title, setTitle] = useState(artifact.title || artifact.name);
  const dirty = serialized !== initialSerialized || title.trim() !== (artifact.title || artifact.name).trim();
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useImperativeHandle(ref, () => ({ hasUnsavedChanges: () => dirtyRef.current }), []);
  useEffect(
    () => registerUnsavedSource(() => (dirtyRef.current ? "You have unsaved edits to this document." : null)),
    [],
  );
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const wrapSelection = (before: string, after = "", fallback = "text") => {
    const el = textAreaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const selected = content.slice(start, end) || fallback;
    const next = content.slice(0, start) + before + selected + after + content.slice(end);
    setContent(next);
    window.setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    }, 0);
  };
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { conflict, save, comparing, compareWithLatest, xKey, addSeries, removeSeries, addRow } =
    useEditorSave({
      spaceId,
      artifact,
      onSaved,
      onShowDiff,
      isChart,
      content,
      chart,
      setChart,
      title,
      dirtyRef,
      note,
      saving,
      setSaving,
      setError,
    });
  const removeRow = (rowIdx: number) => {
    if (chart.data.length <= 1) return;
    setChart((prev) => ({ ...prev, data: prev.data.filter((_, i) => i !== rowIdx) }));
  };
  const [view, setView] = useState<"split" | "write" | "preview">(() =>
    typeof window !== "undefined" && window.innerWidth <= 760 ? "write" : "split",
  );
  return (
    <div className="flex h-full min-h-[460px] flex-col" data-testid="direct-editor">
      <EditorToolbar
        artifact={artifact}
        onCancel={onCancel}
        isChart={isChart}
        title={title}
        setTitle={setTitle}
        dirty={dirty}
        dirtyRef={dirtyRef}
        note={note}
        setNote={setNote}
        saving={saving}
        save={save}
        view={view}
        setView={setView}
      />

      {conflict && (
        <div className="alert-box mx-3 mt-2 flex flex-col gap-2" role="alert">
          <div>
            <strong>Version conflict:</strong> {conflict.reason}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" disabled={comparing} onClick={() => void compareWithLatest()}>
              <GitCompare size={12} />
              {comparing ? "Comparing…" : `Compare with v${conflict.version}`}
            </Button>
            <Button size="sm" variant="outline" onClick={() => onOpenVersion(conflict.artifactId)}>
              Load v{conflict.version}
            </Button>
            <Button size="sm" variant="accent" disabled={saving} onClick={() => void save(true)}>
              Save mine as v{conflict.version + 1}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <div className="alert-box mx-3 mt-2" role="alert">
          {error}
        </div>
      )}

      {isChart ? (
        <ChartDataEditor
          artifact={artifact}
          chart={chart}
          setChart={setChart}
          setTitle={setTitle}
          xKey={xKey}
          addSeries={addSeries}
          removeSeries={removeSeries}
          addRow={addRow}
          removeRow={removeRow}
        />
      ) : (
        <MarkdownToolbar
          mode={mode}
          content={content}
          setContent={setContent}
          title={title}
          textAreaRef={textAreaRef}
          wrapSelection={wrapSelection}
          view={view}
        />
      )}
    </div>
  );
});
