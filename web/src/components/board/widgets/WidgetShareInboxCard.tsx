import { useEffect, useState } from "react";
import { toast } from "sonner";

import { dateTime } from "@/lib/format/times";
import { describeSpec } from "@/lib/widgets/describe-spec";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type WidgetDraft, type WidgetShare, type WidgetSources } from "@/lib/widgets/widget-types";
import { Modal } from "../../ui/Modal";
import { Input } from "../../ui/Input";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Preview } from "../widget-dialog/WidgetFields";

export function WidgetShareInboxCard({ share, onDecided }: { share: WidgetShare; onDecided: () => void }) {
  const [open, setOpen] = useState(false);
  const board = share.kind === "board";
  return (
    <div
      className="policy-card flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]"
      data-testid={`widget-share-card-${share.share_id}`}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{board ? "Board" : "Widget"}</Badge>
          <strong className="text-[13.5px] [overflow-wrap:anywhere]">{share.title}</strong>
        </div>
        <span className="text-[13px] text-[var(--soft)]">
          {share.requested_by_name} wants to {board && share.replaces ? "change it for" : "share it with"}{" "}
          {share.targets.map((t) => t.name).join(", ")}
        </span>
        {share.reason && <span className="text-[13px]">“{share.reason}”</span>}
        <span className="lbl">{dateTime(share.created_at)}</span>
      </div>
      <Button variant="accent" onClick={() => setOpen(true)}>
        {board ? "Check board" : "Check widget"}
      </Button>
      {open && <CheckDialog share={share} onClose={() => setOpen(false)} onDecided={onDecided} />}
    </div>
  );
}

function CheckDialog({
  share,
  onClose,
  onDecided,
}: {
  share: WidgetShare;
  onClose: () => void;
  onDecided: () => void;
}) {
  const [sources, setSources] = useState<WidgetSources | null>(null);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    widgetsApi
      .sources()
      .then(setSources)
      .catch((err) => setProblem((err as Error).message || "Couldn't load what this reads."));
  }, []);

  const decide = async (allow: boolean) => {
    setBusy(true);
    try {
      await widgetsApi.decide(share.share_id, {
        allow,
        reviewed_sha256: share.content_sha256,
        reason: note.trim(),
      });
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
      title={share.kind === "board" ? "Check this board" : "Check this widget"}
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
        <strong>{share.requested_by_name}</strong> wants to{" "}
        {share.kind === "board" && share.replaces
          ? "change this board for"
          : `share this ${share.kind === "board" ? "board" : "widget"} with`}{" "}
        <strong>{share.targets.map((t) => t.name).join(", ")}</strong>.
        {share.reason && <> “{share.reason}”</>}
      </p>
      {problem && (
        <div className="alert-box" role="alert">
          {problem}
        </div>
      )}
      {sources && share.kind === "connected" && share.content && (
        <div className="widget-editor">
          <div>
            <Facts widget={share.content} sources={sources} />
            <NoFigures />
          </div>
          <Preview spec={share.content.spec} title={share.content.title} />
        </div>
      )}
      {sources && share.kind === "board" && share.content && (
        <>
          <NoFigures />
          <BoardChanges share={share} />
          {share.content.widgets.map((w) => (
            <BoardWidget key={w.source} widget={w} was={share.replaces?.content.widgets} sources={sources} />
          ))}
        </>
      )}
    </Modal>
  );
}

function NoFigures() {
  return (
    <p className="lbl leading-[1.5]">
      Previews read with your access. No figures are shared: whoever opens it sees only what they are allowed
      to see.
    </p>
  );
}

function Facts({ widget, sources }: { widget: WidgetDraft; sources: WidgetSources }) {
  return (
    <dl className="widget-facts" aria-label={`What ${widget.title} reads`}>
      {describeSpec(widget.spec, sources).map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function BoardChanges({ share }: { share: Extract<WidgetShare, { kind: "board" }> }) {
  const was = share.replaces;
  if (!was) return null;
  const names = (targets: typeof share.targets) => targets.map((t) => t.name).join(", ");
  const gone = was.content.widgets
    .filter((w) => !share.content!.widgets.some((x) => x.source === w.source))
    .map((w) => w.title);
  const lines = [
    was.title !== share.title && `Its name was “${was.title}”.`,
    names(was.targets) !== names(share.targets) && `Until now it was for ${names(was.targets)}.`,
    gone.length > 0 && `Taken off: ${gone.join(", ")}.`,
    was.hidden &&
      `It also had ${was.hidden === 1 ? "a widget" : `${was.hidden} widgets`} that you may not see.`,
  ].filter(Boolean);
  return lines.length ? <p className="text-[13px] leading-[1.5]">{lines.join(" ")}</p> : null;
}

const plain = ({ title, spec, size, refresh_minutes }: WidgetDraft) =>
  JSON.stringify([title, spec, size, refresh_minutes]);

function BoardWidget({
  widget,
  was,
  sources,
}: {
  widget: WidgetDraft & { source: string };
  was?: (WidgetDraft & { source: string })[];
  sources: WidgetSources;
}) {
  const [shown, setShown] = useState(false);
  const before = was?.find((w) => w.source === widget.source);
  const tag = !was ? "" : !before ? "New" : plain(before) !== plain(widget) ? "Changed" : "";
  return (
    <section className="board-check" aria-label={widget.title}>
      <div>
        <h3>
          {widget.title} {tag && <Badge variant="warning">{tag}</Badge>}
        </h3>
        <Facts widget={widget} sources={sources} />
      </div>
      {shown ? (
        <Preview spec={widget.spec} title={widget.title} />
      ) : (
        <Button className="justify-self-end self-start" onClick={() => setShown(true)}>
          Show preview
        </Button>
      )}
    </section>
  );
}
