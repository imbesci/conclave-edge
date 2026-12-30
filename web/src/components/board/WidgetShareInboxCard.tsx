import { useEffect, useState } from "react";
import { toast } from "sonner";

import { dateTime } from "@/lib/utils";
import { describeSpec, widgetsApi, type WidgetDraft, type WidgetShare, type WidgetSources } from "@/lib/widgets";
import { Modal } from "../ui/Modal";
import { Badge, Button, Input } from "../ui/primitives";
import { Preview } from "./WidgetDialog";

/** A widget that waits for this person's check before others can add it. */
export function WidgetShareInboxCard({ share, onDecided }: { share: WidgetShare; onDecided: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="policy-card flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]"
      data-testid={`widget-share-card-${share.share_id}`}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">Widget</Badge>
          <strong className="text-[13.5px] [overflow-wrap:anywhere]">{share.title}</strong>
        </div>
        <span className="text-[13px] text-[var(--soft)]">
          {share.requested_by_name} wants to share it with {share.targets.map((t) => t.name).join(", ")}
        </span>
        {share.reason && <span className="text-[13px]">“{share.reason}”</span>}
        <span className="lbl">{dateTime(share.created_at)}</span>
      </div>
      <Button variant="accent" onClick={() => setOpen(true)}>
        Check widget
      </Button>
      {open && share.kind === "connected" && share.content && (
        <CheckDialog share={share} widget={share.content} onClose={() => setOpen(false)} onDecided={onDecided} />
      )}
    </div>
  );
}

function CheckDialog({ share, widget, onClose, onDecided }: { share: WidgetShare; widget: WidgetDraft; onClose: () => void; onDecided: () => void }) {
  const [sources, setSources] = useState<WidgetSources | null>(null);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    widgetsApi.sources().then(setSources).catch((err) => setProblem((err as Error).message || "Couldn't load what this widget reads."));
  }, []);

  const decide = async (allow: boolean) => {
    setBusy(true);
    try {
      await widgetsApi.decide(share.share_id, { allow, reviewed_sha256: share.content_sha256, reason: note.trim() });
      toast.success(allow ? `“${share.title}” is shared` : `“${share.title}” was not shared`);
      onClose();
      onDecided();
    } catch (err) {
      toast.error((err as Error).message || "Could not record your decision.");
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title="Check this widget"
      className="!max-w-[920px]"
      footer={
        <>
          <Input
            className="mr-auto !w-[280px] max-sm:!w-full"
            aria-label={`Note for ${share.requested_by_name}`}
            placeholder="Add a note (optional)"
            maxLength={500}
            value={note}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button disabled={busy} onClick={() => void decide(false)}>
            Decline
          </Button>
          <Button variant="accent" disabled={busy || !sources} onClick={() => void decide(true)}>
            Approve
          </Button>
        </>
      }
    >
      <p className="text-[13px] leading-[1.5]">
        <strong>{share.requested_by_name}</strong> wants to share this widget with <strong>{share.targets.map((t) => t.name).join(", ")}</strong>.
        {share.reason && <> “{share.reason}”</>}
      </p>
      {problem && <div className="alert-box" role="alert">{problem}</div>}
      <div className="widget-editor">
        <div>
          <dl className="widget-facts" aria-label="What it reads">
            {sources &&
              describeSpec(widget.spec, sources).map(({ label, value }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          <p className="lbl leading-[1.5]">
            The preview reads with your access. No figures are shared: whoever adds it sees only what they are allowed to see.
          </p>
        </div>
        <Preview spec={widget.spec} title={widget.title} />
      </div>
    </Modal>
  );
}
