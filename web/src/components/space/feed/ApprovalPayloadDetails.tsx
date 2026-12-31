import { CodeBlock as AffectCodeBlock } from "@/components/affectui/code-block";
import { Button } from "@/components/ui/Button";
import type { Approval } from "@/lib/api";
import { X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type ApprovalPayloadDetailsProps = {
  approval: Approval;
  paused: boolean;
  title: string;
  showDecision: boolean;
  busy: boolean;
  decide: (allow: boolean) => Promise<void>;
  setPreviewOpen: Dispatch<SetStateAction<boolean>>;
  sendCheckBlocked: boolean;
  blockTitle: "Must pass source verification before approving" | undefined;
};

export function ApprovalPayloadDetails({
  approval,
  paused,
  title,
  showDecision,
  busy,
  decide,
  setPreviewOpen,
  sendCheckBlocked,
  blockTitle,
}: ApprovalPayloadDetailsProps) {
  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Approval payload details"
      onClick={() => setPreviewOpen(false)}
    >
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 10,
          }}
        >
          <strong>{title}</strong>
          <Button size="icon" variant="ghost" onClick={() => setPreviewOpen(false)}>
            <X size={14} />
          </Button>
        </div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Tool: <code>{approval.tool}</code> · Approval ID: <code>{approval.approval_id}</code>
        </div>
        <AffectCodeBlock
          code={JSON.stringify(approval.summary, null, 2)}
          language="json"
          filename={`${approval.tool || "approval"}.json`}
          showLineNumbers
          maxHeight={360}
        />
        {showDecision && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || paused}
              onClick={() => {
                setPreviewOpen(false);
                void decide(false);
              }}
            >
              Decline
            </Button>
            <Button
              size="sm"
              variant="accent"
              disabled={busy || paused || sendCheckBlocked}
              title={blockTitle}
              onClick={() => {
                setPreviewOpen(false);
                void decide(true);
              }}
            >
              Approve
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
