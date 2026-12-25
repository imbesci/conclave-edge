import { Check, Shield } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { api, type CitationEvidence, type SourceCitation } from "@/lib/api";
import { findQuote } from "@/lib/quote";
import { dateTime, exactNumber, sourceLabel } from "@/lib/utils";
import { ReportCitationAction } from "../verification/ReportCitationAction";

export type CitationTarget = {
  source: SourceCitation;
  allSources?: SourceCitation[];
  label?: string;
  artifactId?: string;
  messageId?: string | null;
  taskId?: string | null;
  /** The exact words cited; marked instead of the search terms. */
  quote?: string | null;
  /** The citing sentence/bullet from the answer, used to locate & highlight the supporting sentence in the passage. */
  claimContext?: string | null;
};

type HighlightSeg = { text: string; hit: boolean };

const STOPWORDS = new Set([
  "that", "this", "with", "from", "have", "been", "were", "will", "into", "over", "under",
  "about", "after", "before", "their", "there", "these", "those", "which", "where", "while",
  "would", "could", "should", "against", "between", "through", "during", "gives", "applies",
  "other", "also", "more", "most", "than", "then", "they", "them", "when", "what", "your",
  "ours", "management", "company", "quarter", "total", "year",
]);

function normalizeNum(raw: string): string {
  const cleaned = raw.replace(/,/g, "");
  if (!cleaned.includes(".")) return cleaned;
  return cleaned.replace(/\.?0+$/, "");
}

function extractMatchSignals(claim: string): { nums: Set<string>; words: Set<string> } {
  const nums = new Set<string>();
  for (const m of claim.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = normalizeNum(m[0]);
    if (n.length >= 2 || m[0].includes(".")) nums.add(n);
  }
  const words = new Set<string>();
  for (const m of claim.toLowerCase().matchAll(/[a-z][a-z0-9-]{3,}/g)) {
    const w = m[0];
    if (!STOPWORDS.has(w)) {
      words.add(w);
      if (w.includes("-")) {
        for (const part of w.split("-")) {
          if (part.length >= 4 && !STOPWORDS.has(part)) words.add(part);
        }
      }
    }
  }
  return { nums, words };
}

/** Find the 1–2 best-supporting sentence spans in `passage` for a cited claim sentence. */
export function highlightSupportingSentences(passage: string, claimContext?: string | null): HighlightSeg[] | null {
  const raw = passage || "";
  const claim = (claimContext || "").trim();
  if (!raw || claim.length < 6) return null;

  const { nums, words } = extractMatchSignals(claim);
  if (nums.size === 0 && words.size === 0) return null;

  // Split passage into sentence/line spans preserving exact offsets (never breaking inside decimals like 9.5 or 18.0%).
  const spans: { start: number; end: number; score: number }[] = [];
  const lines = raw.split("\n");
  let offset = 0;
  for (const line of lines) {
    if (line.trim() && !/^[=\-_]{4,}$/.test(line.trim())) {
      const sentStarts: Array<[number, number]> = [];
      let segStart = 0;
      const boundaryRe = /[.!?]+(?=\s+|$)/g;
      let bm: RegExpExecArray | null;
      while ((bm = boundaryRe.exec(line)) !== null) {
        const segEnd = bm.index + bm[0].length;
        sentStarts.push([segStart, segEnd]);
        segStart = segEnd;
      }
      if (segStart < line.length) {
        sentStarts.push([segStart, line.length]);
      }

      for (const [s0, s1] of sentStarts) {
        const piece = line.slice(s0, s1);
        const trimmed = piece.trim();
        if (trimmed.length < 8) continue;
        const leadWs = piece.length - piece.trimStart().length;
        const start = offset + s0 + leadWs;
        const end = start + trimmed.length;
        const lower = trimmed.toLowerCase();
        const spanNums = new Set<string>();
        for (const nm of trimmed.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
          spanNums.add(normalizeNum(nm[0]));
        }
        let numHits = 0;
        for (const n of nums) {
          if (spanNums.has(n)) numHits++;
        }
        let wordHits = 0;
        for (const w of words) {
          if (lower.includes(w)) wordHits++;
        }
        const score = numHits * 4 + wordHits * 1.5;
        if (score >= 3.5) {
          spans.push({ start, end, score });
        }
      }
    }
    offset += line.length + 1;
  }

  if (!spans.length) return null;
  const maxScore = Math.max(...spans.map((s) => s.score));
  const picked = spans
    .filter((s) => s.score >= Math.max(3.5, maxScore * 0.72))
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .sort((a, b) => a.start - b.start);

  const out: HighlightSeg[] = [];
  let cursor = 0;
  for (const s of picked) {
    if (s.start < cursor) continue;
    if (s.start > cursor) out.push({ text: raw.slice(cursor, s.start), hit: false });
    out.push({ text: raw.slice(s.start, s.end), hit: true });
    cursor = s.end;
  }
  if (cursor < raw.length) out.push({ text: raw.slice(cursor), hit: false });
  return out;
}

function highlightSegments(text: string, query?: string): HighlightSeg[] {
  const raw = text || "";
  if (!query || !query.trim()) return [{ text: raw, hit: false }];
  const terms = [
    ...new Set(
      query
        .split(/[^A-Za-z0-9_-]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3),
    ),
  ].slice(0, 8);
  if (!terms.length) return [{ text: raw, hit: false }];
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  const out: HighlightSeg[] = [];
  let last = 0;
  for (const m of raw.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ text: raw.slice(last, idx), hit: false });
    out.push({ text: m[0], hit: true });
    last = idx + m[0].length;
  }
  if (last < raw.length) out.push({ text: raw.slice(last), hit: false });
  return out.length ? out : [{ text: raw, hit: false }];
}

function kindBadge(kind: string): string {
  const map: Record<string, string> = {
    passage: "Highlighted passage",
    sql_row: "SQL warehouse row",
    sql_aggregate: "SQL aggregate",
    crm_note: "Client note",
    sandbox_cell: "Python sandbox cell",
  };
  return map[kind] ?? kind;
}

function sectionNum(src: SourceCitation, idx: number): number {
  if (src.object_ref.includes("#")) {
    const n = Number(src.object_ref.split("#")[1]);
    if (Number.isFinite(n)) return n + 1;
  }
  return idx + 1;
}

type CitationDrawerProps = {
  target: CitationTarget;
  onClose: () => void;
  onOpenLineage?: (messageId: string) => void;
  onOpenArtifact?: (
    artifactId: string,
    opts?: { page?: number | null; highlight?: string | null; ord?: number | null },
  ) => void;
};

export function CitationDrawer({
  target,
  onClose,
  onOpenLineage,
  onOpenArtifact,
}: CitationDrawerProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [citation, setCitation] = useState<CitationEvidence | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const reqSeqRef = useRef(0);
  const passageBoxRef = useRef<HTMLDivElement>(null);

  const allSources = useMemo(
    () => (target.allSources && target.allSources.length > 0 ? target.allSources : [target.source]),
    [target],
  );
  const activeSource = allSources[Math.max(0, Math.min(selectedIdx, allSources.length - 1))] ?? target.source;

  useEffect(() => {
    const idx = allSources.findIndex((s) => s.object_ref === target.source.object_ref);
    setSelectedIdx(idx >= 0 ? idx : 0);
  }, [target, allSources]);

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    let cancelled = false;
    setCitation(undefined);
    setError(undefined);
    void api
      .citation({
        server: activeSource.server,
        object_ref: activeSource.object_ref,
        message_id: target.messageId ?? undefined,
        task_id: target.taskId ?? undefined,
      })
      .then((res) => {
        if (!cancelled && seq === reqSeqRef.current) setCitation(res);
      })
      .catch((err) => {
        if (!cancelled && seq === reqSeqRef.current) {
          setError(
            (err as Error).message || "You do not have current entitlements to inspect this source.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeSource.server, activeSource.object_ref, target.messageId, target.taskId]);

  const passageParts = useMemo(() => {
    const passage = String(citation?.evidence["text"] ?? "");
    const hit = findQuote(passage, target.quote);
    if (hit)
      return [
        { text: passage.slice(0, hit[0]), hit: false },
        { text: passage.slice(hit[0], hit[1]), hit: true },
        { text: passage.slice(hit[1]), hit: false },
      ];
    const sentenceHit = highlightSupportingSentences(passage, target.claimContext);
    if (sentenceHit) return sentenceHit;
    return citation
      ? highlightSegments(
          passage,
          typeof citation.evidence["query"] === "string" ? citation.evidence["query"] : undefined,
        )
      : [];
  }, [citation, target.quote, target.claimContext]);

  const firstMatchedSnippet = useMemo(
    () => passageParts.find((p) => p.hit)?.text.trim() ?? "",
    [passageParts],
  );

  // Scroll the passage box directly to the highlighted sentence so the user sees the match immediately.
  useEffect(() => {
    if (!firstMatchedSnippet) return;
    const id = window.requestAnimationFrame(() => {
      const box = passageBoxRef.current;
      const mark = box?.querySelector<HTMLElement>("mark");
      if (!box || !mark) return;
      const targetTop = Math.max(0, mark.offsetTop - Math.round(box.clientHeight * 0.3));
      box.scrollTop = targetTop;
    });
    return () => window.cancelAnimationFrame(id);
  }, [citation, firstMatchedSnippet]);

  const sqlFields = useMemo(() => {
    const fields = citation?.evidence["fields"];
    if (!fields || typeof fields !== "object") return [];
    return Object.entries(fields as Record<string, unknown>).map(([key, value]) => ({
      key,
      value: typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? ""),
    }));
  }, [citation]);

  const aggRows = useMemo(() => {
    const rows = citation?.evidence["rows"];
    return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
  }, [citation]);

  const sandboxInputs = useMemo(() => {
    const inputs = citation?.evidence["inputs"];
    return Array.isArray(inputs) ? inputs.map((x) => String(x)) : [];
  }, [citation]);

  return (
    <aside
      className="drawer wide"
      data-testid="conclave-citation-drawer"
      role="dialog"
      aria-label="Click-to-verify citation"
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }}>
          <Shield size={16} color="var(--ok)" />
          Verify source citation
        </h2>
        <button className="btn small" type="button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="lbl" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", minWidth: 0 }}>
        <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{target.label || sourceLabel(activeSource)}</span>
        {target.artifactId && onOpenArtifact && (
          <button
            className="link-btn"
            type="button"
            style={{ fontSize: 12 }}
            onClick={() => {
              const rawPage = citation?.evidence["page"];
              const page = typeof rawPage === "number" && Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : null;
              const hashIdx = activeSource.object_ref.indexOf("#");
              const rawOrd = hashIdx >= 0 ? Number(activeSource.object_ref.slice(hashIdx + 1)) : NaN;
              const ord = Number.isInteger(rawOrd) && rawOrd >= 0 ? rawOrd : null;
              const passage = typeof citation?.evidence["text"] === "string" ? citation.evidence["text"] : "";
              const highlight =
                target.quote?.trim() ||
                firstMatchedSnippet.slice(0, 140) ||
                (typeof citation?.evidence["query"] === "string" ? citation.evidence["query"].trim() : "") ||
                passage.trim().slice(0, 140) ||
                null;
              onOpenArtifact(target.artifactId!, { page, highlight, ord });
            }}
          >
            Open file →
          </button>
        )}
      </div>

      {allSources.length > 1 && (
        <div className="chips" role="tablist" aria-label="Cited sections" style={{ gap: 5 }}>
          {allSources.map((s, idx) => (
            <button
              key={s.object_ref}
              className="chip"
              type="button"
              role="tab"
              style={{
                borderColor: selectedIdx === idx ? "var(--brand-accent)" : undefined,
                background: selectedIdx === idx ? "var(--accent-bg)" : undefined,
              }}
              aria-selected={selectedIdx === idx}
              onClick={() => setSelectedIdx(idx)}
            >
              Section {sectionNum(s, idx)}
            </button>
          ))}
        </div>
      )}

      {error ? (
        <div className="alert-box" role="alert">
          <b>Source unavailable</b>
          <div style={{ marginTop: 4 }}>{error}</div>
        </div>
      ) : citation ? (
        <>
          <div className="safe-note" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
            <Check size={15} color="var(--ok)" />
            <span>
              Verified live against your current entitlements · <b>{citation.space_name}</b> (epoch{" "}
              {citation.epoch})
            </span>
          </div>

          <div className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="pill done">{kindBadge(citation.kind)}</span>
                <span className="mono" style={{ fontSize: 12 }}>
                  {citation.server}:{citation.object_ref}
                </span>
              </div>
              <div style={{ fontSize: 16, fontWeight: 600, marginTop: 6, overflowWrap: "anywhere" }}>{citation.title}</div>
              <div className="lbl" style={{ marginTop: 2 }}>
                Read at {dateTime(citation.read_at)}
              </div>
            </div>

            {citation.kind === "passage" || citation.kind === "crm_note" ? (
              <>
                {citation.evidence["query"] && (
                  <div className="lbl">
                    Matched query: <span className="mono">{citation.evidence["query"]}</span>
                  </div>
                )}
                {(citation.evidence["heading"] ||
                  citation.evidence["page"] !== undefined ||
                  citation.evidence["passage"] !== undefined ||
                  citation.evidence["score"] !== undefined) && (
                  <div className="lbl">
                    {citation.evidence["heading"] ? <b>{citation.evidence["heading"]} · </b> : null}
                    {citation.evidence["page"] !== undefined ? `Page ${citation.evidence["page"]} ` : ""}
                    {citation.evidence["passage"] !== undefined ? `· Passage #${citation.evidence["passage"]} ` : ""}
                    {citation.evidence["score"] !== undefined ? `· relevance ${citation.evidence["score"]}` : ""}
                  </div>
                )}
                {(citation.evidence["client"] || citation.evidence["date"]) && (
                  <div className="lbl">
                    {citation.evidence["client"] ? `Client: ${citation.evidence["client"]}` : ""}
                    {citation.evidence["date"] ? ` · ${citation.evidence["date"]}` : ""}
                  </div>
                )}
                <div
                  ref={passageBoxRef}
                  style={{
                    position: "relative",
                    padding: 12,
                    borderRadius: 8,
                    background: "var(--bg)",
                    fontSize: 13.5,
                    lineHeight: 1.6,
                    whiteSpace: "pre-wrap",
                    maxHeight: 360,
                    overflowY: "auto",
                  }}
                >
                  {passageParts.map((seg, i) =>
                    seg.hit ? (
                      <mark
                        key={i}
                        style={{
                          background: "var(--highlight-bg)",
                          color: "var(--text)",
                          padding: "1px 3px",
                          borderRadius: 3,
                        }}
                      >
                        {seg.text}
                      </mark>
                    ) : (
                      <span key={i}>{seg.text}</span>
                    ),
                  )}
                </div>
                {target.claimContext && !firstMatchedSnippet && allSources.length > 1 && (
                  <div className="lbl" style={{ fontSize: 12 }}>
                    No direct match in this section — try another Section tab above.
                  </div>
                )}
              </>
            ) : citation.kind === "sql_row" ? (
              <>
                {citation.evidence["query"] && (
                  <div className="lbl">
                    Search query: <span className="mono">{citation.evidence["query"]}</span>
                  </div>
                )}
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <tbody>
                    {sqlFields.map((entry) => (
                      <tr key={entry.key} style={{ borderBottom: "1px solid var(--line)" }}>
                        <td
                          className="mono"
                          style={{
                            padding: "6px 8px 6px 0",
                            color: "var(--muted-text)",
                            verticalAlign: "top",
                            maxWidth: "42vw",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {entry.key}
                        </td>
                        <td style={{ padding: "6px 0", fontWeight: 500, overflowWrap: "anywhere" }}>
                          {entry.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : citation.kind === "sql_aggregate" ? (
              <>
                {typeof citation.evidence["plain_query"] === "string" && citation.evidence["plain_query"] && (
                  <div style={{ fontSize: 13, lineHeight: 1.5, color: "var(--text)" }}>
                    {citation.evidence["plain_query"]}
                  </div>
                )}
                {(citation.evidence["as_of"] || citation.evidence["compare_to"] || citation.evidence["series_by"]) && (
                  <div className="lbl" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {citation.evidence["as_of"] ? <span>As of {String(citation.evidence["as_of"])}</span> : null}
                    {citation.evidence["compare_to"] ? (
                      <span>Compared to {String(citation.evidence["compare_to"])}</span>
                    ) : null}
                    {citation.evidence["series_by"] ? (
                      <span>Series by {String(citation.evidence["series_by"])}</span>
                    ) : null}
                  </div>
                )}
                {Array.isArray(citation.evidence["columns"]) && citation.evidence["columns"].length > 0 ? (
                  <div style={{ width: "100%", overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--line)" }}>
                          {(citation.evidence["columns"] as { key: string; label: string }[]).map((col) => (
                            <th
                              key={col.key}
                              style={{
                                padding: "6px 8px 6px 0",
                                textAlign: "left",
                                color: "var(--muted-text)",
                                fontWeight: 600,
                                whiteSpace: "nowrap",
                              }}
                            >
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {aggRows.map((row, rIdx) => (
                          <tr key={rIdx} style={{ borderBottom: "1px solid var(--line)" }}>
                            {(citation.evidence["columns"] as { key: string; label: string }[]).map((col) => {
                              const raw = row[col.key];
                              const formatted =
                                raw === null || raw === undefined
                                  ? "—"
                                  : typeof raw === "number"
                                    ? col.key.endsWith("_share") || col.key.endsWith("_pct_change")
                                      ? `${exactNumber(Number((raw * 100).toFixed(4)))}%`
                                      : exactNumber(raw)
                                    : String(raw);
                              return (
                                <td key={col.key} style={{ padding: "6px 8px 6px 0", whiteSpace: "nowrap" }}>
                                  {formatted}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {aggRows.length === 0 && (
                      <div className="lbl" style={{ padding: "8px 0" }}>
                        No rows matched.
                      </div>
                    )}
                  </div>
                ) : (
                  aggRows.map((row, idx) => (
                    <div key={idx} className="person-row">
                      <b>{String(row["group"] ?? "")}</b>
                      <span className="mono">
                        {String(row["total"] ?? "")} ({String(row["count"] ?? 0)} rows)
                      </span>
                    </div>
                  ))
                )}
                {citation.evidence["sql"] && (
                  <details>
                    <summary className="lbl" style={{ cursor: "pointer" }}>
                      Query SQL
                    </summary>
                    <pre className="email-body" style={{ margin: "6px 0 0", fontSize: 11.5, overflowX: "auto" }}>
                      {citation.evidence["sql"]}
                    </pre>
                  </details>
                )}
              </>
            ) : citation.kind === "sandbox_cell" ? (
              <>
                {sandboxInputs.length > 0 && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
                      Sandbox inputs
                    </div>
                    <div className="chips">
                      {sandboxInputs.map((inp) => (
                        <span key={inp} className="chip" title={inp} style={{ cursor: "default" }}>
                          <span>{inp}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {citation.evidence["code"] && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
                      Python cell {citation.evidence["cell"] || ""}
                      {citation.evidence["exit_code"] !== undefined
                        ? ` · exit ${citation.evidence["exit_code"]}`
                        : ""}
                    </div>
                    <pre className="email-body" style={{ margin: 0, fontSize: 12, maxHeight: 220 }}>
                      {citation.evidence["code"]}
                    </pre>
                  </div>
                )}
                {citation.evidence["stdout"] && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
                      Output
                    </div>
                    <pre className="email-body" style={{ margin: 0, fontSize: 12, maxHeight: 140 }}>
                      {citation.evidence["stdout"]}
                    </pre>
                  </div>
                )}
                {citation.evidence["watermark"] && (
                  <div className="lbl" style={{ fontSize: 11 }}>
                    {citation.evidence["watermark"]}
                  </div>
                )}
              </>
            ) : (
              <pre className="email-body" style={{ margin: 0, fontSize: 12 }}>
                {JSON.stringify(citation.evidence ?? {}, null, 2)}
              </pre>
            )}

            {citation.related_artifacts.length > 0 && (
              <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>
                  Deliverables &amp; exported files
                </div>
                <div className="chips">
                  {citation.related_artifacts.map((art) => (
                    <button
                      key={art.artifact_id}
                      className="chip"
                      title={art.name}
                      type="button"
                      onClick={() => void api.download(art).catch(() => undefined)}
                    >
                      <span>↓ {art.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {target.messageId && (
              <ReportCitationAction
                messageId={target.messageId}
                server={citation.server}
                objectRef={citation.object_ref}
                quote={target.quote}
              />
            )}
            {target.messageId && onOpenLineage && (
              <button
                className="btn small"
                type="button"
                onClick={() => onOpenLineage(target.messageId!)}
              >
                Open full lineage DAG
              </button>
            )}
            <button className="btn small" type="button" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      ) : (
        <div className="lbl">Re-checking entitlements and loading source evidence…</div>
      )}
    </aside>
  );
}
