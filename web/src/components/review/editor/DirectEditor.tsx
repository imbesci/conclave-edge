import { GitCompare } from "lucide-react";
import {
  type Dispatch,
  type ForwardedRef,
  forwardRef,
  type SetStateAction,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import { type Artifact, type ChartSpec, type DiffResult } from "@/lib/api";
import { parseChartSpec } from "@/lib/files/chart-spec";
import { registerUnsavedSource } from "@/lib/interface/unsaved-guard";
import { Button } from "@/components/ui/Button";
import { ChartDataEditor } from "./ChartDataEditor";
import { DEFAULT_COLORS } from "./direct-editor-constants";
import { MarkdownToolbar } from "./MarkdownToolbar";
import { useEditorSave } from "./useEditorSave";
import { EditorToolbar } from "./EditorToolbar";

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

type UseEditorDraftOptions = {
  props: DirectEditorProps;
  ref: ForwardedRef<DirectEditorHandle>;
  isChart: boolean;
  content: string;
  setContent: Dispatch<SetStateAction<string>>;
};

function useEditorDraft({ props, ref, isChart, content, setContent }: UseEditorDraftOptions) {
  const { spaceId, artifact, initialContent, onSaved, onShowDiff } = props;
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
  const editorSave = useEditorSave({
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
  return {
    chart,
    setChart,
    title,
    setTitle,
    dirty,
    dirtyRef,
    textAreaRef,
    wrapSelection,
    note,
    setNote,
    saving,
    error,
    editorSave,
    removeRow,
  };
}

export const DirectEditor = forwardRef<DirectEditorHandle, DirectEditorProps>(
  function DirectEditor(props, ref) {
    const { artifact, mode, initialContent, onCancel, onOpenVersion } = props;
    const isChart = mode === "chart";
    const [content, setContent] = useState(initialContent);
    const {
      chart,
      setChart,
      title,
      setTitle,
      dirty,
      dirtyRef,
      textAreaRef,
      wrapSelection,
      note,
      setNote,
      saving,
      error,
      editorSave,
      removeRow,
    } = useEditorDraft({ props, ref, isChart, content, setContent });
    const { conflict, save, comparing, compareWithLatest } = editorSave;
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
              <Button
                size="sm"
                variant="outline"
                disabled={comparing}
                onClick={() => void compareWithLatest()}
              >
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
            editorSave={editorSave}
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
  },
);
