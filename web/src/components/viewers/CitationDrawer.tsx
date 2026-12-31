import { ChevronLeft, ChevronRight, LayoutGrid, X } from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { api, type SourceCitation, type CitationEvidence } from "@/lib/api";
import { locateCitation, passageOrd, placeOf, type CitationTarget, type Located } from "@/lib/cite-locate";
import { isTitleDerivedFromBody } from "@/lib/memories";
import { claimHasNumber, segmentsOf } from "@/lib/passage-match";
import { useFeature } from "@/lib/feature-flags";
import type { ReviewAnchor } from "@/lib/review";
import { useSpace } from "@/lib/space-context";
import { dateTime, exactNumber, fieldLabel, rawFieldValue, sourceLabel } from "@/lib/utils";
import { schedulePrefetchDocument } from "@/lib/viewer-preload";
import { AddToHome } from "../board/AddToHome";
import { ReportCitationAction } from "../verification/ReportCitationAction";
import { Button } from "../ui/primitives";
import "../verification/verification.css";

export type { CitationTarget };

export type OpenAt = {
  page?: number | null;
  highlight?: string | null;
  ord?: number | null;
  anchor?: ReviewAnchor | null;
};

export const openAt = (at: Located): OpenAt => ({
  page: at.page,
  highlight: at.quote,
  ord: at.ord,
  anchor: at.anchor,
});

type TotalsColumn = { key: string; label: string; unit?: string };

function aggFigure(value: number, col: TotalsColumn, sql: unknown): string {
  const isShare = () =>
    /^\w+$/.test(col.key) &&
    new RegExp(` over \\([^()]*\\), 0\\)\\) as "${col.key}"`).test(String(sql ?? ""));
  const isFraction = col.unit
    ? col.unit === "fraction"
    : String(col.label ?? "").endsWith(" % change") || isShare();
  if (isFraction) return `${exactNumber(Number((value * 100).toFixed(4)))}%`;
  return col.unit === "percent" ? `${exactNumber(value)}%` : exactNumber(value);
}

function RecordFields({ fields, claim }: { fields: Record<string, unknown>; claim?: string | null }) {
  return (
    <dl className="cite-fields">
      {Object.entries(fields).map(([key, value]) => (
        <div key={key}>
          <dt>{fieldLabel(key)}</dt>
          <dd>
            {claim && claimHasNumber(claim, value) ? (
              <mark className="quote-hit">{rawFieldValue(value)}</mark>
            ) : (
              rawFieldValue(value)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Totals({ evidence, claim }: { evidence: Record<string, any>; claim?: string | null }) {
  const aggRows = Array.isArray(evidence["rows"]) ? (evidence["rows"] as Record<string, unknown>[]) : [];
  return (
    <>
      {evidence["plain_query"] && (
        <div className="text-[13px] leading-[1.5]">{String(evidence["plain_query"])}</div>
      )}
      {(evidence["as_of"] || evidence["compare_to"] || evidence["series_by"]) && (
        <div className="lbl" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {evidence["as_of"] ? <span>As of {String(evidence["as_of"])}</span> : null}
          {evidence["compare_to"] ? <span>Compared to {String(evidence["compare_to"])}</span> : null}
          {evidence["series_by"] ? <span>Series by {String(evidence["series_by"])}</span> : null}
        </div>
      )}
      {Array.isArray(evidence["columns"]) && evidence["columns"].length > 0 ? (
        <div style={{ width: "100%", overflowX: "auto" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 12.5,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <thead>
              <tr style={{ borderBottom: "1px solid var(--line)" }}>
                {(evidence["columns"] as TotalsColumn[]).map((col) => (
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
                  {(evidence["columns"] as TotalsColumn[]).map((col) => {
                    const raw = row[col.key];
                    const formatted =
                      raw === null || raw === undefined
                        ? "—"
                        : typeof raw === "number"
                          ? aggFigure(raw, col, evidence["sql"])
                          : String(raw);
                    return (
                      <td key={col.key} style={{ padding: "6px 8px 6px 0", whiteSpace: "nowrap" }}>
                        {claim && claimHasNumber(claim, raw) ? (
                          <mark className="quote-hit">{formatted}</mark>
                        ) : (
                          formatted
                        )}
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
      {evidence["sql"] && (
        <details>
          <summary className="lbl cursor-pointer">Query</summary>
          <pre className="email-body mt-1.5 overflow-x-auto text-[11.5px]">{String(evidence["sql"])}</pre>
        </details>
      )}
    </>
  );
}

function WorkedOut({ evidence }: { evidence: Record<string, any> }) {
  const inputs = Array.isArray(evidence["inputs"]) ? evidence["inputs"].map(String) : [];
  const failed = evidence["exit_code"] !== undefined && Number(evidence["exit_code"]) !== 0;
  return (
    <>
      <div className="lbl">
        {failed ? "This step ended with an error." : "The agent worked this out with code."}
        {inputs.length > 0 && ` It used ${inputs.map((i) => i.split("/").pop()).join(", ")}.`}
      </div>
      {evidence["stdout"] && (
        <pre className="email-body m-0 max-h-[340px] text-[12px]">{String(evidence["stdout"])}</pre>
      )}
      {evidence["code"] && (
        <details>
          <summary className="lbl cursor-pointer">Code</summary>
          <pre className="email-body mt-1.5 max-h-[340px] overflow-x-auto text-[12px]">
            {String(evidence["code"])}
          </pre>
        </details>
      )}
    </>
  );
}

function MemoryCard({ evidence, onClose }: { evidence: Record<string, any>; onClose: () => void }) {
  const memTitle = String(evidence["title"] || "Agent Memory");
  const memText = evidence["text"] ? String(evidence["text"]) : "";
  const derivedMem = Boolean(memText && isTitleDerivedFromBody(memTitle, memText));
  return (
    <div className="flex flex-col gap-2">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        {!derivedMem && <strong style={{ fontSize: 14 }}>{memTitle}</strong>}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {evidence["scope"] && <span className="pill">{String(evidence["scope"])}</span>}
          {evidence["authority"] && <span className="pill">{String(evidence["authority"])}</span>}
          {evidence["memory_kind"] && <span className="pill">{String(evidence["memory_kind"])}</span>}
        </div>
      </div>
      {memText && (
        <div
          style={{
            fontSize: derivedMem ? 13.5 : 13,
            fontWeight: derivedMem ? 500 : 400,
            lineHeight: 1.55,
            whiteSpace: "pre-wrap",
          }}
        >
          {memText}
        </div>
      )}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <span className="lbl">
          {evidence["created_by"] ? `By ${String(evidence["created_by"])}` : ""}
          {evidence["memory_id"] ? ` · ${String(evidence["memory_id"])}` : ""}
        </span>
        {evidence["memory_id"] && (
          <a
            href={`/memories/${encodeURIComponent(String(evidence["memory_id"]))}`}
            className="link-btn"
            style={{ fontSize: 12 }}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              const href = `/memories/${encodeURIComponent(String(evidence["memory_id"]))}`;
              window.history.pushState(null, "", href);
              window.dispatchEvent(new PopStateEvent("popstate"));
              onClose();
            }}
          >
            Manage in Memories →
          </a>
        )}
      </div>
    </div>
  );
}

type CitationDrawerProps = {
  target: CitationTarget;
  onClose: () => void;
  onOpenLineage?: (messageId: string) => void;
  onOpenArtifact?: (artifactId: string, opts?: OpenAt) => void;
};

type CitationBodyProps = {
  target: CitationTarget;
  onClose: () => void;
  setStep: Dispatch<SetStateAction<{ target: CitationTarget; ref: string } | null>>;
  at: Located | undefined;
  passageRef: RefObject<HTMLDivElement | null>;
  passages: SourceCitation[];
  here: number;
  citation: CitationEvidence;
  evidence: Record<string, any>;
  text: string;
  isMemory: boolean;
};

function CitationBody({
  target,
  onClose,
  setStep,
  at,
  passageRef,
  passages,
  here,
  citation,
  evidence,
  text,
  isMemory,
}: CitationBodyProps) {
  return (
    <>
      {isMemory ? (
        <MemoryCard evidence={evidence} onClose={onClose} />
      ) : text ? (
        <>
          <div ref={passageRef} className="cite-panel-text">
            {segmentsOf(text, at!.ranges).map((seg, i) =>
              seg.hit ? (
                <mark key={i} className="quote-hit">
                  {seg.text}
                </mark>
              ) : (
                <span key={i}>{seg.text}</span>
              ),
            )}
          </div>
          {target.claimContext && at!.ranges.length === 0 && (
            <div className="lbl">
              This is the passage the agent read. No single sentence in it matches the statement word for
              word.
            </div>
          )}
        </>
      ) : citation.kind === "sql_row" ? (
        <RecordFields
          fields={(evidence["fields"] ?? {}) as Record<string, unknown>}
          claim={target.claimContext}
        />
      ) : citation.kind === "sql_aggregate" ? (
        <Totals evidence={evidence} claim={target.claimContext} />
      ) : citation.kind === "sandbox_cell" ? (
        <WorkedOut evidence={evidence} />
      ) : (
        <div className="lbl">
          {target.artifactId
            ? "The agent read this file."
            : "The agent read this source. No excerpt was kept."}
        </div>
      )}

      {here >= 0 && passages.length > 1 && (
        <div className="flex items-center gap-1.5">
          <Button
            size="icon"
            variant="ghost"
            aria-label="Previous passage"
            disabled={here === 0}
            onClick={() => setStep({ target, ref: passages[here - 1]!.object_ref })}
          >
            <ChevronLeft size={14} />
          </Button>
          <span className="lbl">
            Passage {here + 1} of {passages.length} the agent read
          </span>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Next passage"
            disabled={here === passages.length - 1}
            onClick={() => setStep({ target, ref: passages[here + 1]!.object_ref })}
          >
            <ChevronRight size={14} />
          </Button>
        </div>
      )}

      {citation.related_artifacts.length > 0 && (
        <div className="chips">
          {citation.related_artifacts.map((art) => (
            <button
              key={art.artifact_id}
              className="chip"
              title={`Download ${art.name}`}
              type="button"
              onClick={() => void api.download(art).catch(() => undefined)}
            >
              <span>↓ {art.name}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

type CitationActionsProps = {
  target: CitationTarget;
  onOpenLineage: ((messageId: string) => void) | undefined;
  onOpenArtifact: ((artifactId: string, opts?: OpenAt) => void) | undefined;
  hasHome: boolean;
  at: Located | undefined;
  cancelPrefetch: RefObject<((abort?: boolean) => void) | null>;
  prefetchFile: (on: boolean) => void;
  citation: CitationEvidence | undefined;
  evidence: Record<string, any>;
};

function CitationActions({
  target,
  onOpenLineage,
  onOpenArtifact,
  hasHome,
  at,
  cancelPrefetch,
  prefetchFile,
  citation,
  evidence,
}: CitationActionsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {target.artifactId && onOpenArtifact && (
        <Button
          size="sm"
          variant="outline"
          onMouseEnter={() => prefetchFile(true)}
          onMouseLeave={() => prefetchFile(false)}
          onClick={() => {
            cancelPrefetch.current?.(false);
            cancelPrefetch.current = null;
            onOpenArtifact(target.artifactId!, at ? openAt(at) : {});
          }}
        >
          Open file
        </Button>
      )}
      {hasHome && citation?.kind === "sql_aggregate" && evidence["query"] && (
        <AddToHome
          from={{
            object_ref: citation.object_ref,
            ...(target.messageId
              ? { message_id: target.messageId }
              : { task_id: target.taskId ?? citation.task_id }),
          }}
        >
          {(open) => (
            <Button size="sm" variant="outline" onClick={open}>
              <LayoutGrid size={13} /> Add to Home
            </Button>
          )}
        </AddToHome>
      )}
      {citation && target.messageId && (
        <ReportCitationAction
          messageId={target.messageId}
          server={citation.server}
          objectRef={citation.object_ref}
          quote={target.quote ?? at?.quote}
        />
      )}
      {target.messageId && onOpenLineage && (
        <button className="verif-quiet-btn" type="button" onClick={() => onOpenLineage(target.messageId!)}>
          How it was made
        </button>
      )}
      {citation && (
        <span className="lbl ml-auto" title={citation.space_name}>
          Read {dateTime(citation.read_at)}
        </span>
      )}
    </div>
  );
}

export function CitationDrawer({ target, onClose, onOpenLineage, onOpenArtifact }: CitationDrawerProps) {
  const { spaceId } = useSpace();
  const hasHome = useFeature("board");
  const [step, setStep] = useState<{ target: CitationTarget; ref: string } | null>(null);
  const wanted = useMemo<CitationTarget>(() => {
    const source =
      step?.target === target ? target.allSources?.find((s) => s.object_ref === step.ref) : undefined;
    return source ? { ...target, source, allSources: undefined } : target;
  }, [target, step]);
  const [at, setAt] = useState<Located | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setError(undefined);
    locateCitation(wanted).then(
      (found) => live && setAt(found),
      (err: Error) => {
        if (!live) return;
        setAt(undefined);
        setError(err.message || "You can't open this source.");
      },
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  const passageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = passageRef.current;
    const mark = box?.querySelector<HTMLElement>("mark");
    if (!box) return;
    box.scrollTop = mark ? Math.max(0, mark.offsetTop - Math.round(box.clientHeight * 0.3)) : 0;
  }, [at]);
  const passages = useMemo(
    () =>
      (target.allSources ?? [])
        .filter((s) => passageOrd(s.object_ref) !== null)
        .sort((a, b) => passageOrd(a.object_ref)! - passageOrd(b.object_ref)!),
    [target.allSources],
  );
  const here = at ? passages.findIndex((s) => s.object_ref === at.source.object_ref) : -1;
  const cancelPrefetch = useRef<((abort?: boolean) => void) | null>(null);
  useEffect(() => () => cancelPrefetch.current?.(true), []);
  const prefetchFile = (on: boolean) => {
    cancelPrefetch.current?.(true);
    cancelPrefetch.current =
      on && spaceId && target.artifactId
        ? schedulePrefetchDocument(spaceId, target.artifactId, { name: target.label })
        : null;
  };
  const citation: CitationEvidence | undefined = at?.citation;
  const evidence = citation?.evidence ?? {};
  const text = String(evidence["text"] ?? "");
  const isMemory = citation?.kind === "memory" || citation?.server === "memory";
  const place = at ? placeOf(at) : "";
  const about = [evidence["client"], evidence["date"]].filter(Boolean).join(" · ");
  return (
    <aside
      className="drawer wide cite-panel"
      data-testid="conclave-citation-drawer"
      role="dialog"
      aria-label="Source"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="lbl">Source</div>
          <h2 className="m-0 text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">
            {target.label || citation?.title || sourceLabel(target.source)}
          </h2>
          {(place || about) && <div className="lbl mt-0.5">{[place, about].filter(Boolean).join(" · ")}</div>}
        </div>
        <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
          <X size={15} />
        </Button>
      </div>

      {error ? (
        <div className="alert-box" role="alert">
          <b>This source can&apos;t be shown</b>
          <div className="mt-1">{error}</div>
        </div>
      ) : !citation ? (
        <div className="lbl">Finding the passage…</div>
      ) : (
        <CitationBody
          target={target}
          onClose={onClose}
          setStep={setStep}
          at={at}
          passageRef={passageRef}
          passages={passages}
          here={here}
          citation={citation}
          evidence={evidence}
          text={text}
          isMemory={isMemory}
        />
      )}

      <CitationActions
        target={target}
        onOpenLineage={onOpenLineage}
        onOpenArtifact={onOpenArtifact}
        hasHome={hasHome}
        at={at}
        cancelPrefetch={cancelPrefetch}
        prefetchFile={prefetchFile}
        citation={citation}
        evidence={evidence}
      />
    </aside>
  );
}
