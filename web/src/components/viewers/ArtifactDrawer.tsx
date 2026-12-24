import {
  ArrowDownUp,
  Check,
  Download,
  FileText,
  GitCompare,
  GitFork,
  Maximize2,
  MessageSquare,
  Minimize2,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import {
  api,
  type Artifact,
  type ArtifactComment,
  type ArtifactDetail,
  type ChartSpec,
} from "@/lib/api";
import { parseChartSpec } from "@/lib/chart-spec";
import { cn, dateTime, formatBytes } from "@/lib/utils";
import { ArtifactActionSlots } from "../slots/artifact-slots";
import { Badge, Button } from "../ui/primitives";
import { InlineChart } from "./InlineChart";
import { Markdown } from "./Markdown";
import { MermaidDiagram } from "./MermaidDiagram";
import { findQuote, WithQuote } from "@/lib/quote";
import { OfficeViewer, type OfficeKind, type OfficeViewerHandle } from "./OfficeViewer";
import { SandboxedArtifactFrame } from "./SandboxedArtifactFrame";
import { WorkbookCheckPanel } from "../verification/WorkbookCheckPanel";

export type ArtifactDrawerHandle = {
  confirmDiscardIfDirty: () => boolean;
};

type ArtifactDrawerProps = {
  spaceId: string;
  artifactId: string;
  initialPage?: number | null;
  /** Words to mark in the extracted text, when a citation opened this file. */
  highlight?: string | null;
  escapeDisabled?: boolean;
  onClose: () => void;
  onSelectArtifact: (artifactId: string) => void;
  onCompareVersions?: (pair: { leftId: string; rightId: string }) => void;
  onRevised?: (ev: { task_id: string }) => void;
  onVersionSaved?: (created: Artifact) => void;
  onLineage?: (artifactId: string) => void;
};

const WIDTH_STORAGE_KEY = "conclave.artifactWidth";
const DEFAULT_WIDTH = 640;
const MIN_WIDTH = 380;

const QUICK_REVISIONS = [
  { label: "Tighten summary", prompt: "Tighten the executive summary to be punchier and decision-ready." },
  { label: "Audit citations", prompt: "Verify all numbers and claims against our cited sources and flag any gaps." },
  { label: "Add sensitivity", prompt: "Add a downside / base / upside sensitivity breakdown with clear assumptions." },
  { label: "Polish formatting", prompt: "Improve structure, tables, and visual hierarchy for an executive audience." },
];

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function effectiveRenderMode(artifact?: Artifact): string {
  if (!artifact) return "file";
  const explicit = (artifact.render_mode || "").toLowerCase();
  if (explicit && explicit !== "file") return explicit;
  const name = (artifact.name || "").toLowerCase();
  const kind = (artifact.kind || "").toLowerCase();
  if (kind === "chart" || name.endsWith(".chart.json")) return "chart";
  if (kind === "mermaid" || name.endsWith(".mmd") || name.endsWith(".mermaid")) return "mermaid";
  if (kind === "html" || name.endsWith(".html") || name.endsWith(".htm")) return "html";
  if (kind === "svg" || name.endsWith(".svg")) return "svg";
  if (kind === "markdown" || name.endsWith(".md") || name.endsWith(".markdown")) return "markdown";
  if (kind === "docx" || name.endsWith(".docx")) return "docx";
  if (kind === "xlsx" || name.endsWith(".xlsx")) return "xlsx";
  if (kind === "pptx" || name.endsWith(".pptx")) return "pptx";
  if (kind === "pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    kind === "image" ||
    /\.(png|jpe?g|gif|webp|bmp)$/i.test(name) ||
    (artifact.mime_type || "").startsWith("image/")
  ) {
    return "image";
  }
  if (kind === "csv" || name.endsWith(".csv")) return "csv";
  if (kind === "json" || name.endsWith(".json")) return "json";
  if (kind === "text" || /\.(txt|log|py|ts|js|sql|yaml|yml)$/i.test(name)) return "text";
  return "file";
}

function readInitialWidth(): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_WIDTH && raw <= 1400) return raw;
  } catch {
    /* ignore */
  }
  return DEFAULT_WIDTH;
}

export const ArtifactDrawer = forwardRef<ArtifactDrawerHandle, ArtifactDrawerProps>(
  function ArtifactDrawer(
    {
      spaceId,
      artifactId,
      initialPage = null,
      highlight = null,
      escapeDisabled = false,
      onClose,
      onSelectArtifact,
      onCompareVersions,
      onRevised,
      onVersionSaved,
      onLineage,
    },
    ref,
  ) {
    const drawerRef = useRef<HTMLElement>(null);
    const officeRef = useRef<OfficeViewerHandle>(null);
    const loadSeqRef = useRef(0);

    const [detail, setDetail] = useState<ArtifactDetail | undefined>(undefined);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | undefined>(undefined);
    const [tab, setTab] = useState<"preview" | "extracted" | "comments" | "formulas">("preview");

    const [textContent, setTextContent] = useState<string>("");
    const [blobUrl, setBlobUrl] = useState<string | null>(null);
    const [contentLoading, setContentLoading] = useState(false);

    // Resizable drawer width (clamped to keep >= 360px chat column or overlay cleanly)
    const [drawerWidth, setDrawerWidth] = useState<number>(readInitialWidth);
    const [maxDrawerWidth, setMaxDrawerWidth] = useState<number>(1100);
    const [overlayMode, setOverlayMode] = useState<boolean>(false);
    const [resizing, setResizing] = useState(false);

    // CSV sorting
    const [csvSortCol, setCsvSortCol] = useState<number | null>(null);
    const [csvSortDir, setCsvSortDir] = useState<"asc" | "desc">("asc");

    // Comments
    const [commentText, setCommentText] = useState("");
    const [commentAnchor, setCommentAnchor] = useState("");
    const [postingComment, setPostingComment] = useState(false);

    // Agent revise bar
    const [reviseOpen, setReviseOpen] = useState(false);
    const [revisePrompt, setRevisePrompt] = useState("");
    const [reviseRole, setReviseRole] = useState<"lead" | "analyst" | "reviewer">("analyst");
    const [includeComments, setIncludeComments] = useState(true);
    const [revising, setRevising] = useState(false);

    const confirmDiscardIfDirty = useCallback((): boolean => {
      if (officeRef.current?.hasUnsavedChanges()) {
        return window.confirm(
          "You have unsaved edits in the Office document. Discard your changes?",
        );
      }
      return true;
    }, []);

    useImperativeHandle(ref, () => ({ confirmDiscardIfDirty }), [confirmDiscardIfDirty]);

    const computeBounds = useCallback(() => {
      const shellW =
        drawerRef.current?.parentElement?.clientWidth ||
        Math.max(320, window.innerWidth - (window.innerWidth > 960 ? 244 : 0));
      const minChatW = 360;
      const shouldOverlay = window.innerWidth <= 960 || shellW < MIN_WIDTH + minChatW;
      const maxW = shouldOverlay
        ? Math.max(MIN_WIDTH, Math.min(960, window.innerWidth))
        : Math.max(MIN_WIDTH, Math.min(1200, shellW - minChatW));
      return { maxW, shouldOverlay };
    }, []);

    const persistWidth = useCallback(
      (w: number) => {
        const { maxW } = computeBounds();
        const clamped = Math.max(MIN_WIDTH, Math.min(maxW, Math.round(w)));
        setMaxDrawerWidth(maxW);
        setDrawerWidth(clamped);
        try {
          localStorage.setItem(WIDTH_STORAGE_KEY, String(clamped));
        } catch {
          /* ignore */
        }
      },
      [computeBounds],
    );

    // Re-clamp drawer width when window or parent space-shell resizes (e.g., nav sidebar drag)
    useEffect(() => {
      const syncBounds = () => {
        const { maxW, shouldOverlay } = computeBounds();
        setOverlayMode(shouldOverlay);
        setMaxDrawerWidth(maxW);
        setDrawerWidth((prev) => Math.max(MIN_WIDTH, Math.min(maxW, prev)));
      };
      syncBounds();
      window.addEventListener("resize", syncBounds);
      const parent = drawerRef.current?.parentElement;
      const ro =
        typeof ResizeObserver !== "undefined" && parent
          ? new ResizeObserver(syncBounds)
          : null;
      if (ro && parent) ro.observe(parent);
      return () => {
        window.removeEventListener("resize", syncBounds);
        ro?.disconnect();
      };
    }, [computeBounds]);

    const startResize = (e: React.PointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = drawerWidth;
      setResizing(true);
      const onMove = (ev: PointerEvent) => {
        persistWidth(startW + (startX - ev.clientX));
      };
      const onUp = () => {
        setResizing(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };

    const requestClose = useCallback(() => {
      if (!confirmDiscardIfDirty()) return;
      onClose();
    }, [confirmDiscardIfDirty, onClose]);

    // Escape key handling (ignore inside Office editor canvas so editor Escape stays intact)
    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        if (escapeDisabled) return;
        if (e.key !== "Escape") return;
        if (e.target instanceof Element && e.target.closest(".office-canvas")) return;
        e.preventDefault();
        requestClose();
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [escapeDisabled, requestClose]);

    // Load artifact detail + binary/text content
    useEffect(() => {
      if (!spaceId || !artifactId) return;
      const seq = ++loadSeqRef.current;
      let createdBlobUrl: string | null = null;

      setLoading(true);
      setError(undefined);
      setTextContent("");
      setCsvSortCol(null);
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      if ((initialPage && initialPage >= 1) || highlight) {
        setTab("extracted");
      } else {
        setTab("preview");
      }

      void (async () => {
        try {
          const d = await api.artifactDetail(spaceId, artifactId);
          if (loadSeqRef.current !== seq) return;
          setDetail(d);
          setLoading(false);

          const mode = effectiveRenderMode(d.artifact);
          if (mode === "docx" || mode === "xlsx" || mode === "pptx") {
            return; // OfficeViewer loads bytes directly
          }
          if (d.artifact.inline_content && ["chart", "mermaid", "html", "svg", "markdown", "csv", "json", "text"].includes(mode)) {
            setTextContent(d.artifact.inline_content);
            return;
          }
          if (["chart", "mermaid", "html", "svg", "markdown", "csv", "json", "text", "pdf", "image"].includes(mode)) {
            setContentLoading(true);
            try {
              const { bytes, contentType } = await api.artifactBytes(artifactId);
              if (loadSeqRef.current !== seq) return;
              if (mode === "pdf" || mode === "image") {
                const mime =
                  mode === "pdf"
                    ? "application/pdf"
                    : d.artifact.mime_type || contentType || "image/png";
                createdBlobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
                setBlobUrl(createdBlobUrl);
              } else {
                const decoded = new TextDecoder("utf-8").decode(bytes);
                setTextContent(decoded);
              }
            } finally {
              if (loadSeqRef.current === seq) setContentLoading(false);
            }
          }
        } catch (err) {
          if (loadSeqRef.current === seq) {
            setLoading(false);
            setError((err as Error).message || "Could not load artifact.");
          }
        }
      })();

      return () => {
        if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
      };
    }, [spaceId, artifactId, initialPage, highlight]);

    const artifact = detail?.artifact;
    const versions = detail?.versions ?? [];
    const chunks = detail?.chunks ?? [];
    const comments = detail?.comments ?? [];
    const targetChunkId = useMemo(() => {
      if (!initialPage && !highlight) return undefined;
      const onPage = initialPage ? chunks.filter((c) => c.page === initialPage) : chunks;
      return (onPage.find((c) => findQuote(c.text, highlight)) ?? chunks.find((c) => findQuote(c.text, highlight)) ?? (initialPage ? onPage[0] : undefined))
        ?.chunk_id;
    }, [detail, initialPage, highlight]);
    const targetChunkRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
      if (tab === "extracted") targetChunkRef.current?.scrollIntoView({ block: "center" });
    }, [tab, targetChunkId]);
    const openComments = useMemo(
      () => comments.filter((c) => c.status === "open"),
      [comments],
    );
    const mode = effectiveRenderMode(artifact);
    const isOffice = mode === "docx" || mode === "xlsx" || mode === "pptx";

    const chartSpec: ChartSpec | undefined = useMemo(() => {
      if (mode !== "chart" || !textContent) return undefined;
      return parseChartSpec(textContent) ?? undefined;
    }, [mode, textContent]);

    const csvData = useMemo(() => {
      if (mode !== "csv" || !textContent) return null;
      const rows = parseCsvRows(textContent);
      if (!rows.length) return null;
      const header = rows[0]!;
      const body = rows.slice(1);
      if (csvSortCol !== null) {
        const col = csvSortCol;
        const dir = csvSortDir === "asc" ? 1 : -1;
        body.sort((a, b) => {
          const av = (a[col] ?? "").trim();
          const bv = (b[col] ?? "").trim();
          const an = Number(av.replace(/[$,%]/g, ""));
          const bn = Number(bv.replace(/[$,%]/g, ""));
          if (Number.isFinite(an) && Number.isFinite(bn) && av !== "" && bv !== "") {
            return (an - bn) * dir;
          }
          return av.localeCompare(bv) * dir;
        });
      }
      return { header, body };
    }, [mode, textContent, csvSortCol, csvSortDir]);

    const prettyJson = useMemo(() => {
      if (mode !== "json" || !textContent) return textContent;
      try {
        return JSON.stringify(JSON.parse(textContent), null, 2);
      } catch {
        return textContent;
      }
    }, [mode, textContent]);

    const prevVersion = useMemo(() => {
      if (!artifact || versions.length < 2) return undefined;
      const sorted = [...versions].sort((a, b) => a.version - b.version);
      const idx = sorted.findIndex((v) => v.artifact_id === artifact.artifact_id);
      if (idx > 0) return sorted[idx - 1];
      return undefined;
    }, [artifact, versions]);

    const handleSwitchVersion = (nextId: string) => {
      if (nextId === artifactId) return;
      if (!confirmDiscardIfDirty()) return;
      onSelectArtifact(nextId);
    };

    const handleAddComment = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!commentText.trim() || postingComment) return;
      setPostingComment(true);
      try {
        const anchor = commentAnchor.trim() ? { ref: commentAnchor.trim() } : {};
        const created = await api.addArtifactComment(
          spaceId,
          artifactId,
          commentText.trim(),
          anchor,
        );
        setDetail((d) => (d ? { ...d, comments: [...d.comments, created] } : d));
        setCommentText("");
        setCommentAnchor("");
        toast.success("Comment added");
      } catch (err) {
        toast.error((err as Error).message || "Could not add comment");
      } finally {
        setPostingComment(false);
      }
    };

    const toggleCommentStatus = async (c: ArtifactComment) => {
      const next = c.status === "open" ? "resolved" : "open";
      try {
        const updated = await api.updateArtifactComment(
          spaceId,
          artifactId,
          c.comment_id,
          next,
        );
        setDetail((d) =>
          d
            ? {
                ...d,
                comments: d.comments.map((x) =>
                  x.comment_id === c.comment_id ? updated : x,
                ),
              }
            : d,
        );
      } catch (err) {
        toast.error((err as Error).message || "Could not update comment");
      }
    };

    const submitRevision = async (instructionOverride?: string) => {
      const instruction = (instructionOverride ?? revisePrompt).trim();
      if (!instruction || revising) return;
      setRevising(true);
      try {
        const res = await api.reviseArtifactWithAgent(spaceId, artifactId, {
          instruction,
          role: reviseRole,
          include_open_comments: includeComments && openComments.length > 0,
        });
        setRevisePrompt("");
        setReviseOpen(false);
        toast.success("Revision task started");
        onRevised?.(res);
      } catch (err) {
        toast.error((err as Error).message || "Could not start revision");
      } finally {
        setRevising(false);
      }
    };

    const toggleExpand = () => {
      const { maxW } = computeBounds();
      const wide = Math.max(MIN_WIDTH, maxW);
      persistWidth(drawerWidth >= wide - 40 ? Math.min(DEFAULT_WIDTH, maxW) : wide);
    };

    return (
      <aside
        ref={drawerRef}
        className={cn(
          "drawer artifact-drawer",
          overlayMode && "is-overlay",
          resizing && "sidebar-resizing",
        )}
        data-testid="conclave-artifact-drawer"
        style={
          {
            "--art-drawer-w": `${drawerWidth}px`,
            "--artifact-w": `${drawerWidth}px`,
            width: drawerWidth,
          } as React.CSSProperties
        }
        aria-label="Artifact workspace"
      >
        <div
          className="aside-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize artifact viewer"
          onPointerDown={startResize}
          title="Drag to resize viewer"
        />

        <div className="artifact-head">
          <div style={{ minWidth: 0, flex: 1, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              <FileText size={14} className="text-muted-foreground shrink-0" />
              <strong
                style={{
                  fontSize: 13.5,
                  minWidth: 0,
                  flex: "0 1 auto",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
                title={artifact?.title || artifact?.name}
              >
                {artifact?.title || artifact?.name || "Loading artifact…"}
              </strong>
              {artifact?.version && (
                <Badge variant="accent" className="shrink-0">v{artifact.version}</Badge>
              )}
              {artifact && (
                <Badge variant="outline" className="shrink-0">{mode.toUpperCase()}</Badge>
              )}
            </div>
            {artifact && (
              <div className="lbl truncate" style={{ marginTop: 2 }} title={artifact.name}>
                {artifact.name}
                {artifact.size_bytes ? ` · ${formatBytes(artifact.size_bytes)}` : ""}
                {artifact.created_at ? ` · ${dateTime(artifact.created_at)}` : ""}
              </div>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <input
              type="range"
              className="art-width-slider hide-sm"
              aria-label="Artifact preview width"
              min={MIN_WIDTH}
              max={Math.max(MIN_WIDTH + 20, maxDrawerWidth)}
              step={10}
              value={Math.min(drawerWidth, Math.max(MIN_WIDTH + 20, maxDrawerWidth))}
              onChange={(e) => persistWidth(Number(e.target.value))}
              style={{ width: 84, accentColor: "var(--brand-accent)" }}
            />
            <Button
              size="icon"
              variant="ghost"
              className="hide-sm"
              title={drawerWidth > 800 ? "Compact width" : "Expand split pane"}
              aria-label={drawerWidth > 800 ? "Compact width" : "Expand split pane"}
              onClick={toggleExpand}
            >
              {drawerWidth > 800 ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              title="Close viewer (Esc)"
              aria-label="Close artifact drawer"
              onClick={requestClose}
            >
              <X size={15} />
            </Button>
          </div>
        </div>

        {/* Action toolbar */}
        {artifact && (
          <div className="artifact-toolbar">
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <div className="tab-strip compact">
                <button
                  type="button"
                  className={cn(tab === "preview" && "on")}
                  onClick={() => setTab("preview")}
                >
                  Preview
                </button>
                {chunks.length > 0 && (
                  <button
                    type="button"
                    className={cn(tab === "extracted" && "on")}
                    onClick={() => setTab("extracted")}
                  >
                    Extracted text ({chunks.length})
                  </button>
                )}
                {mode === "xlsx" && (
                  <button
                    type="button"
                    className={cn(tab === "formulas" && "on")}
                    onClick={() => setTab("formulas")}
                  >
                    Formula check
                  </button>
                )}
                <button
                  type="button"
                  className={cn(tab === "comments" && "on")}
                  onClick={() => setTab("comments")}
                >
                  <MessageSquare size={12} />
                  Comments{openComments.length ? ` (${openComments.length})` : ""}
                </button>
              </div>

              {versions.length > 1 && (
                <select
                  aria-label="Select artifact version"
                  className="version-select"
                  value={artifact.artifact_id}
                  onChange={(e) => handleSwitchVersion(e.target.value)}
                >
                  {[...versions]
                    .sort((a, b) => b.version - a.version)
                    .map((v) => (
                      <option key={v.artifact_id} value={v.artifact_id}>
                        v{v.version} · {dateTime(v.created_at)}
                      </option>
                    ))}
                </select>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Button
                size="sm"
                variant={reviseOpen ? "accent" : "outline"}
                onClick={() => setReviseOpen((o) => !o)}
              >
                <Sparkles size={13} />
                Revise with agent
              </Button>
              {prevVersion && onCompareVersions && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onCompareVersions({
                      leftId: prevVersion.artifact_id,
                      rightId: artifact.artifact_id,
                    })
                  }
                >
                  <GitCompare size={13} />
                  v{prevVersion.version}→v{artifact.version ?? 1}
                </Button>
              )}
              {onLineage && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onLineage(artifact.artifact_id)}
                >
                  <GitFork size={13} />
                  Lineage
                </Button>
              )}
              <ArtifactActionSlots artifact={artifact} />
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void api.download(artifact)}
              >
                <Download size={13} />
                Download
              </Button>
            </div>
          </div>
        )}

        {/* Agentic quick-revise panel */}
        {reviseOpen && artifact && (
          <div className="artifact-revise-panel">
            <div className="artifact-quick-chips">
              {QUICK_REVISIONS.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  className="chip"
                  disabled={revising}
                  onClick={() => setRevisePrompt(q.prompt)}
                >
                  <Sparkles size={11} />
                  {q.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitRevision();
              }}
              style={{ display: "flex", flexDirection: "column", gap: 8 }}
            >
              <textarea
                rows={2}
                value={revisePrompt}
                onChange={(e) => setRevisePrompt(e.target.value)}
                placeholder="Tell the agent how to revise this artifact (creates a new version)…"
                style={{
                  width: "100%",
                  borderRadius: 8,
                  border: "1px solid var(--input)",
                  background: "var(--card)",
                  color: "var(--text)",
                  padding: "7px 10px",
                  fontSize: 13,
                  fontFamily: "inherit",
                  resize: "vertical",
                }}
              />
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    Agent:
                    <select
                      value={reviseRole}
                      onChange={(e) => setReviseRole(e.target.value as any)}
                      className="version-select"
                    >
                      <option value="analyst">@analyst</option>
                      <option value="lead">@lead</option>
                      <option value="reviewer">@reviewer</option>
                    </select>
                  </label>
                  {openComments.length > 0 && (
                    <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <input
                        type="checkbox"
                        checked={includeComments}
                        onChange={(e) => setIncludeComments(e.target.checked)}
                      />
                      Address {openComments.length} open comment{openComments.length === 1 ? "" : "s"}
                    </label>
                  )}
                </div>
                <Button
                  type="submit"
                  size="sm"
                  variant="accent"
                  disabled={!revisePrompt.trim() || revising}
                >
                  {revising ? "Starting…" : "Run revision"}
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* Main body */}
        <div className={cn("artifact-body", isOffice && tab === "preview" && "is-office")}>
          {loading && (
            <div className="office-loading">
              <span className="dot running" />
              <span>Loading artifact…</span>
            </div>
          )}
          {error && (
            <div className="alert-box" style={{ margin: 14 }}>
              {error}
            </div>
          )}

          {!loading && !error && artifact && tab === "preview" && (
            <>
              {isOffice ? (
                <OfficeViewer
                  ref={officeRef}
                  spaceId={spaceId}
                  artifactId={artifact.artifact_id}
                  fileName={artifact.name}
                  kind={mode as OfficeKind}
                  version={artifact.version ?? 1}
                  onSaved={(created) => {
                    toast.success(`Saved ${created.name} as v${created.version ?? ""}`);
                    onVersionSaved?.(created);
                    onSelectArtifact(created.artifact_id);
                  }}
                />
              ) : contentLoading ? (
                <div className="office-loading">
                  <span className="dot running" />
                  <span>Loading preview…</span>
                </div>
              ) : mode === "chart" ? (
                <div style={{ padding: 14 }}>
                  {chartSpec ? (
                    <InlineChart spec={chartSpec} />
                  ) : (
                    <pre className="mono">{textContent}</pre>
                  )}
                </div>
              ) : mode === "mermaid" ? (
                <div style={{ padding: 14 }}>
                  <MermaidDiagram code={textContent} />
                </div>
              ) : mode === "html" || mode === "svg" ? (
                <div style={{ padding: 12, height: "100%" }}>
                  <SandboxedArtifactFrame
                    content={textContent}
                    mode={mode === "svg" ? "svg" : "html"}
                    title={artifact.title || artifact.name}
                  />
                </div>
              ) : mode === "markdown" ? (
                <div style={{ padding: "14px 18px" }}>
                  <Markdown content={textContent} />
                </div>
              ) : mode === "pdf" && blobUrl ? (
                <iframe
                  className="pdf-iframe artifact-pdf-frame"
                  src={initialPage ? `${blobUrl}#page=${initialPage}` : blobUrl}
                  title={artifact.name}
                  style={{ width: "100%", height: "100%", minHeight: 540, border: 0 }}
                />
              ) : mode === "image" && blobUrl ? (
                <div
                  style={{
                    padding: 16,
                    display: "flex",
                    justifyContent: "center",
                    alignItems: "flex-start",
                  }}
                >
                  <img
                    src={blobUrl}
                    alt={artifact.title || artifact.name}
                    style={{
                      maxWidth: "100%",
                      borderRadius: 10,
                      border: "1px solid var(--line)",
                    }}
                  />
                </div>
              ) : mode === "csv" && csvData ? (
                <div style={{ padding: 12, overflowX: "auto" }}>
                  <table className="md-table data-table">
                    <thead>
                      <tr>
                        {csvData.header.map((col, idx) => (
                          <th key={idx}>
                            <button
                              type="button"
                              className="link-btn"
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                fontWeight: 600,
                                color: "inherit",
                              }}
                              onClick={() => {
                                if (csvSortCol === idx) {
                                  setCsvSortDir((d) => (d === "asc" ? "desc" : "asc"));
                                } else {
                                  setCsvSortCol(idx);
                                  setCsvSortDir("asc");
                                }
                              }}
                            >
                              {col}
                              <ArrowDownUp size={11} />
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {csvData.body.slice(0, 500).map((row, ri) => (
                        <tr key={ri}>
                          {csvData.header.map((_, ci) => (
                            <td key={ci}>{row[ci] ?? ""}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {csvData.body.length > 500 && (
                    <div className="lbl" style={{ marginTop: 8 }}>
                      Showing first 500 of {csvData.body.length} rows. Download CSV for full data.
                    </div>
                  )}
                </div>
              ) : mode === "json" ? (
                <pre className="mono" style={{ padding: 14, margin: 0 }}>
                  {prettyJson}
                </pre>
              ) : mode === "text" ? (
                <pre className="mono" style={{ padding: 14, margin: 0 }}>
                  {textContent}
                </pre>
              ) : chunks.length > 0 ? (
                <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div className="safe-note">
                    Showing extracted text passages for this {artifact.kind} file.
                  </div>
                  {chunks.map((c) => (
                    <div key={c.chunk_id} className="cite-passage">
                      <div className="lbl" style={{ marginBottom: 4 }}>
                        {c.heading ? <b>{c.heading}</b> : `Section ${c.ord + 1}`}
                        {c.page ? ` · Page ${c.page}` : ""}
                      </div>
                      <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{c.text}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ padding: 24, textAlign: "center" }} className="lbl">
                  Preview is not available for this file type. Use Download above to open it locally.
                </div>
              )}
            </>
          )}

          {!loading && !error && artifact && tab === "extracted" && (
            <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              {chunks.map((c) => {
                const isTargetPage = targetChunkId ? c.chunk_id === targetChunkId : initialPage != null && c.page === initialPage;
                return (
                  <div
                    key={c.chunk_id}
                    ref={c.chunk_id === targetChunkId ? targetChunkRef : undefined}
                    className="cite-passage"
                    style={
                      isTargetPage
                        ? { borderColor: "var(--brand-accent)", background: "var(--accent-bg)" }
                        : undefined
                    }
                  >
                    <div className="lbl" style={{ marginBottom: 4 }}>
                      {c.heading ? <b>{c.heading}</b> : `Passage ${c.ord + 1}`}
                      {c.page ? ` · Page ${c.page}` : ""}
                      {isTargetPage && " · Jumped here"}
                    </div>
                    <div style={{ whiteSpace: "pre-wrap", fontSize: 13, lineHeight: 1.55 }}>
                      {c.chunk_id === targetChunkId ? <WithQuote text={c.text} quote={highlight} /> : c.text}
                    </div>
                  </div>
                );
              })}
              {!chunks.length && (
                <div className="lbl">No extracted text chunks available for this artifact.</div>
              )}
            </div>
          )}

          {!loading && !error && artifact && tab === "formulas" && mode === "xlsx" && (
            <WorkbookCheckPanel artifactId={artifact.artifact_id} />
          )}

          {!loading && !error && artifact && tab === "comments" && (
            <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
              {openComments.length > 0 && (
                <div
                  className="safe-note"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span>
                    {openComments.length} open comment{openComments.length === 1 ? "" : "s"} ready for revision.
                  </span>
                  <Button
                    size="sm"
                    variant="accent"
                    disabled={revising}
                    onClick={() =>
                      void submitRevision(
                        "Address all open review comments on this artifact and publish an updated version.",
                      )
                    }
                  >
                    <Sparkles size={12} />
                    Send {openComments.length} open to agent
                  </Button>
                </div>
              )}

              <form
                onSubmit={(e) => void handleAddComment(e)}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  padding: 12,
                  borderRadius: 10,
                  border: "1px solid var(--line)",
                  background: "var(--surface-subtle)",
                }}
              >
                <input
                  value={commentAnchor}
                  onChange={(e) => setCommentAnchor(e.target.value)}
                  placeholder="Optional section / page / cell reference (e.g. Page 3, B14)"
                  style={{
                    height: 32,
                    borderRadius: 6,
                    border: "1px solid var(--input)",
                    background: "var(--card)",
                    color: "var(--text)",
                    padding: "0 10px",
                    fontSize: 12.5,
                  }}
                />
                <textarea
                  rows={2}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Leave feedback or a revision request on this artifact…"
                  style={{
                    borderRadius: 6,
                    border: "1px solid var(--input)",
                    background: "var(--card)",
                    color: "var(--text)",
                    padding: "7px 10px",
                    fontSize: 13,
                    fontFamily: "inherit",
                  }}
                />
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <Button
                    type="submit"
                    size="sm"
                    variant="default"
                    disabled={!commentText.trim() || postingComment}
                  >
                    {postingComment ? "Posting…" : "Add comment"}
                  </Button>
                </div>
              </form>

              {comments.length === 0 ? (
                <div className="lbl">No comments on this artifact yet.</div>
              ) : (
                comments.map((c) => (
                  <div
                    key={c.comment_id}
                    className="cite-passage"
                    style={{ opacity: c.status === "resolved" ? 0.65 : 1 }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 4,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 12.5 }}>
                          {c.author_name || c.author}
                        </strong>
                        {c.anchor?.ref && <Badge variant="outline">{c.anchor.ref}</Badge>}
                        <Badge variant={c.status === "open" ? "warning" : "success"}>
                          {c.status}
                        </Badge>
                        <span className="lbl">{dateTime(c.created_at)}</span>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void toggleCommentStatus(c)}
                      >
                        {c.status === "open" ? (
                          <>
                            <Check size={12} /> Resolve
                          </>
                        ) : (
                          <>
                            <RotateCcw size={12} /> Reopen
                          </>
                        )}
                      </Button>
                    </div>
                    <div style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{c.body}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </aside>
    );
  },
);
