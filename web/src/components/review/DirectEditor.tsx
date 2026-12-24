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
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ApiError, type Artifact, type ChartSpec, type DiffResult } from "@/lib/api";
import { parseChartSpec } from "@/lib/chart-spec";
import { reviewApi } from "@/lib/review";
import { confirmDiscardUnsaved, registerUnsavedSource } from "@/lib/unsaved-guard";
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

const DEFAULT_COLORS = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#e11d48", "#0891b2", "#4f46e5", "#65a30d"];

function normalizeChartForEditor(raw: string): ChartSpec {
  const parsed = parseChartSpec(raw);
  if (parsed) {
    return {
      ...parsed,
      xKey: parsed.xKey || "label",
      series: parsed.series.map((s, i) => ({ ...s, color: s.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length]! })),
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

export const DirectEditor = forwardRef<DirectEditorHandle, DirectEditorProps>(function DirectEditor(
  { spaceId, artifact, mode, initialContent, onSaved, onCancel, onOpenVersion, onShowDiff },
  ref,
) {
  const isChart = mode === "chart";
  const textAreaRef = useRef<HTMLTextAreaElement>(null);

  const [title, setTitle] = useState(artifact.title || artifact.name);
  const [content, setContent] = useState(initialContent);
  const [chart, setChart] = useState<ChartSpec>(() => (isChart ? normalizeChartForEditor(initialContent) : normalizeChartForEditor("")));
  const [view, setView] = useState<"split" | "write" | "preview">(() =>
    typeof window !== "undefined" && window.innerWidth <= 760 ? "write" : "split",
  );
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ reason: string; artifactId: string; version: number } | null>(null);
  const [comparing, setComparing] = useState(false);

  const serialized = useMemo(() => {
    if (!isChart) return content;
    return JSON.stringify(chart, null, 2);
  }, [isChart, content, chart]);

  const initialSerialized = useMemo(() => {
    if (!isChart) return initialContent;
    return JSON.stringify(normalizeChartForEditor(initialContent), null, 2);
  }, [isChart, initialContent]);

  const dirty = serialized !== initialSerialized || title.trim() !== (artifact.title || artifact.name).trim();
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useImperativeHandle(ref, () => ({ hasUnsavedChanges: () => dirtyRef.current }), []);

  useEffect(
    () =>
      registerUnsavedSource(() =>
        dirtyRef.current ? "You have unsaved edits to this document." : null,
      ),
    [],
  );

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
    while (chart.series.some((s) => s.key === key) || key === xKey) key = `series_${idx}_${chart.series.length}`;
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

  const removeRow = (rowIdx: number) => {
    if (chart.data.length <= 1) return;
    setChart((prev) => ({ ...prev, data: prev.data.filter((_, i) => i !== rowIdx) }));
  };

  return (
    <div className="editor-wrap" data-testid="direct-editor">
      <div className="editor-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
          <input
            className="review-input"
            style={{ width: 190, maxWidth: "100%", fontWeight: 600 }}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Document title"
            placeholder="Title"
          />
          {!isChart && (
            <div className="tab-strip compact">
              <button type="button" className={cn(view === "write" && "on")} onClick={() => setView("write")}>
                Edit
              </button>
              <button type="button" className={cn(view === "split" && "on")} onClick={() => setView("split")}>
                Split
              </button>
              <button type="button" className={cn(view === "preview" && "on")} onClick={() => setView("preview")}>
                Preview
              </button>
            </div>
          )}
          {dirty && (
            <span className="lbl" style={{ color: "var(--warn-ink)", fontWeight: 600 }}>
              Unsaved edits
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <input
            className="review-input"
            style={{ width: 160 }}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Change note (optional)"
            aria-label="Change note"
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (
                confirmDiscardUnsaved(() =>
                  dirtyRef.current ? "You have unsaved edits to this document." : null,
                )
              ) {
                onCancel();
              }
            }}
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

      {conflict && (
        <div className="alert-box" role="alert" style={{ margin: "8px 12px 0", display: "flex", flexDirection: "column", gap: 8 }}>
          <div>
            <strong>Version conflict:</strong> {conflict.reason}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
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
        <div className="alert-box" role="alert" style={{ margin: "8px 12px 0" }}>
          {error}
        </div>
      )}

      {isChart ? (
        <div style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column" }}>
          <div style={{ padding: 12, borderBottom: "1px solid var(--line)" }}>
            <InlineChart spec={chart} />
          </div>

          <div className="chart-editor-grid">
            <label className="chart-editor-field">
              <span className="lbl">Chart title</span>
              <input
                className="review-input"
                value={chart.title ?? ""}
                onChange={(e) => {
                  const val = e.target.value;
                  setChart((prev) => ({ ...prev, title: val }));
                  setTitle(val || artifact.name);
                }}
              />
            </label>
            <label className="chart-editor-field">
              <span className="lbl">Subtitle</span>
              <input
                className="review-input"
                value={chart.subtitle ?? ""}
                onChange={(e) => setChart((prev) => ({ ...prev, subtitle: e.target.value }))}
              />
            </label>
            <label className="chart-editor-field">
              <span className="lbl">Chart type</span>
              <select
                className="review-input"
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
            <label className="chart-editor-field">
              <span className="lbl">Y-axis label</span>
              <input
                className="review-input"
                value={chart.yLabel ?? ""}
                onChange={(e) => setChart((prev) => ({ ...prev, yLabel: e.target.value }))}
              />
            </label>
            <label className="chart-editor-field">
              <span className="lbl">Value prefix (e.g. $)</span>
              <input
                className="review-input"
                value={chart.valuePrefix ?? ""}
                onChange={(e) => setChart((prev) => ({ ...prev, valuePrefix: e.target.value }))}
              />
            </label>
            <label className="chart-editor-field">
              <span className="lbl">Value suffix (e.g. x, %)</span>
              <input
                className="review-input"
                value={chart.valueSuffix ?? ""}
                onChange={(e) => setChart((prev) => ({ ...prev, valueSuffix: e.target.value }))}
              />
            </label>
          </div>

          {/* Series editor */}
          <div style={{ padding: 12, borderBottom: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <strong style={{ fontSize: 12.5 }}>Series</strong>
              <Button size="sm" variant="outline" onClick={addSeries}>
                <Plus size={12} />
                Add series
              </Button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {chart.series.map((s, i) => (
                <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 8 }}>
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
                    style={{ width: 28, height: 28, border: 0, background: "transparent", cursor: "pointer" }}
                  />
                  <input
                    className="review-input"
                    style={{ flex: 1 }}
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

          {/* Data table */}
          <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <strong style={{ fontSize: 12.5 }}>Data points</strong>
              <Button size="sm" variant="outline" onClick={addRow}>
                <Plus size={12} />
                Add row
              </Button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="chart-editor-table">
                <thead>
                  <tr>
                    <th>{xKey}</th>
                    {chart.series.map((s) => (
                      <th key={s.key}>{s.label}</th>
                    ))}
                    <th style={{ width: 32 }} />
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
        </div>
      ) : (
        <>
          {mode === "markdown" && view !== "preview" && (
            <div className="editor-fmt-bar" role="toolbar" aria-label="Markdown formatting">
              <button
                type="button"
                className="editor-fmt-btn"
                title="Heading"
                onClick={() => wrapSelection("## ", "", "Section heading")}
              >
                <Heading2 size={13} />
                Heading
              </button>
              <button
                type="button"
                className="editor-fmt-btn"
                title="Bold"
                onClick={() => wrapSelection("**", "**", "bold text")}
              >
                <Bold size={13} />
                Bold
              </button>
              <button
                type="button"
                className="editor-fmt-btn"
                title="Italic"
                onClick={() => wrapSelection("*", "*", "italic text")}
              >
                <Italic size={13} />
                Italic
              </button>
              <button
                type="button"
                className="editor-fmt-btn"
                title="Bullet list"
                onClick={() => wrapSelection("\n- ", "", "List item")}
              >
                <List size={13} />
                List
              </button>
              <button
                type="button"
                className="editor-fmt-btn"
                title="Code"
                onClick={() => wrapSelection("`", "`", "code")}
              >
                <Code size={13} />
                Code
              </button>
              <button
                type="button"
                className="editor-fmt-btn"
                title="Link"
                onClick={() => wrapSelection("[", "](https://)", "link text")}
              >
                <Link2 size={13} />
                Link
              </button>
              <button
                type="button"
                className="editor-fmt-btn"
                title="Table"
                onClick={() =>
                  wrapSelection(
                    "\n| Column A | Column B |\n| --- | --- |\n| ",
                    " | Value |\n",
                    "Item",
                  )
                }
              >
                <Table size={13} />
                Table
              </button>
            </div>
          )}

          <div className={cn("editor-split", view !== "split" && "is-single")}>
            {view !== "preview" && (
              <div className="editor-pane">
                <textarea
                  ref={textAreaRef}
                  className="editor-code-area"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  aria-label="Document source editor"
                  spellCheck={mode === "markdown" || mode === "text"}
                />
              </div>
            )}
            {view !== "write" && (
              <div className="editor-pane" style={{ padding: mode === "html" || mode === "svg" ? 10 : 16 }}>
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
                  <pre className="mono" style={{ margin: 0 }}>
                    {content}
                  </pre>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
});
