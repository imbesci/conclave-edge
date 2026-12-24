import { Check, Shield } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { api, type CitationEvidence, type SourceCitation } from "@/lib/api";
import { findQuote } from "@/lib/quote";
import { dateTime, sourceLabel } from "@/lib/utils";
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
};

type HighlightSeg = { text: string; hit: boolean };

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

  const allSources = useMemo(
    () => (target.allSources && target.allSources.length > 0 ? target.allSources : [target.source]),
    [target],
  );
  const activeSource = allSources[Math.max(0, Math.min(selectedIdx, allSources.length - 1))] ?? target.source;

  useEffect(() => {
    setSelectedIdx(0);
  }, [target]);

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

  const passageParts = useMemo(
    () => {
      const passage = String(citation?.evidence["text"] ?? "");
      const hit = findQuote(passage, target.quote);
      if (hit)
        return [
          { text: passage.slice(0, hit[0]), hit: false },
          { text: passage.slice(hit[0], hit[1]), hit: true },
          { text: passage.slice(hit[1]), hit: false },
        ];
      return citation
        ? highlightSegments(
            String(citation.evidence["text"] ?? ""),
            typeof citation.evidence["query"] === "string" ? citation.evidence["query"] : undefined,
          )
        : [];
    },
    [citation, target.quote],
  );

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
                  style={{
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
                          padding: "0 2px",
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
                                      ? `${(raw * 100).toFixed(1)}%`
                                      : Math.abs(raw) >= 1000
                                        ? raw.toLocaleString(undefined, { maximumFractionDigits: 2 })
                                        : Number.isInteger(raw)
                                          ? String(raw)
                                          : raw.toFixed(3).replace(/\.?0+$/, "")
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
