import { Button } from "@/components/ui/Button";
import { type SourceCitation, type CitationEvidence, api } from "@/lib/api";
import type { Located } from "@/lib/citations/cite-locate";
import { claimHasNumber } from "@/lib/citations/passage/claim-numbers";
import { segmentsOf } from "@/lib/citations/passage/highlight-segments";
import { fieldLabel, rawFieldValue } from "@/lib/format/field-values";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { type CitationTarget } from "./CitationDrawer";
import { MemoryCard } from "./MemoryCard";
import { Totals } from "./Totals";

export function RecordFields({ fields, claim }: { fields: Record<string, unknown>; claim?: string | null }) {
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
export function WorkedOut({ evidence }: { evidence: Record<string, any> }) {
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
export function CitationBody({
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
