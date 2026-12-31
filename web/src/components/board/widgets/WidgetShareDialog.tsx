import { LayoutTemplate, Link2, Plug } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/interface/confirm";
import type { ShareTarget } from "@/lib/pages/pages-api";
import { cn } from "@/lib/utils";
import { shareLink, widgetsApi } from "@/lib/widgets/widgets-api";
import { type Widget, type WidgetShare } from "@/lib/widgets/widget-types";
import { AudiencePicker, ShareRow } from "../../share/AudiencePicker";
import { Modal } from "../../ui/Modal";
import { Input } from "../../ui/Input";
import { Button } from "../../ui/Button";

const KINDS = [
  {
    kind: "layout",
    icon: LayoutTemplate,
    label: "Just the look",
    body: "The chart, its size and its shape. They choose what it shows. No approval needed.",
  },
  {
    kind: "connected",
    icon: Plug,
    label: "The whole widget",
    body: "What it reads as well, ready to use. Someone else checks it first.",
  },
] as const;
const loadTeams = () => widgetsApi.shareTargets();

type ShareKindSectionProps = {
  me: string;
  busy: boolean;
  kind: "layout" | "connected";
  setKind: Dispatch<SetStateAction<"layout" | "connected">>;
  picked: ShareTarget[];
  setPicked: Dispatch<SetStateAction<ShareTarget[]>>;
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  share: () => Promise<void>;
  waiting: boolean;
};

function ShareKindSection({
  me,
  busy,
  kind,
  setKind,
  picked,
  setPicked,
  reason,
  setReason,
  share,
  waiting,
}: ShareKindSectionProps) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="widget-gallery" role="radiogroup" aria-label="What to share">
        {KINDS.map(({ kind: k, icon: Icon, label, body }) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            className={cn(kind === k && "is-on")}
            onClick={() => setKind(k)}
          >
            <Icon size={16} />
            <strong>{label}</strong>
            <span>{body}</span>
          </button>
        ))}
      </div>
      {waiting ? (
        <p className="lbl leading-[1.5]">
          A request to share this widget is already waiting. Withdraw it below to ask again.
        </p>
      ) : (
        <>
          <AudiencePicker load={loadTeams} picked={picked} onPick={setPicked} except={me} />
          {picked.length > 0 && (
            <>
              {kind === "connected" && (
                <Input
                  className="!h-9"
                  aria-label="Why they need it"
                  placeholder="Why do they need it? (optional)"
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
              <Button variant="accent" className="self-start" disabled={busy} onClick={() => void share()}>
                {kind === "layout" ? "Share the look" : "Ask for approval"}
              </Button>
            </>
          )}
          <p className="lbl leading-[1.5]">
            {kind === "layout"
              ? "Nothing about your data goes along: no figures, field names, conditions or title."
              : "Your figures don't go along. It reads with their own access, so they see only what they are allowed to see. Changes you make later aren't shared."}
          </p>
        </>
      )}
    </section>
  );
}

function useWidgetSharing(
  widget: Widget,
  setShares: Dispatch<SetStateAction<WidgetShare[] | null>>,
  setProblem: Dispatch<SetStateAction<string>>,
): {
  busy: boolean;
  kind: "layout" | "connected";
  setKind: Dispatch<SetStateAction<"layout" | "connected">>;
  picked: ShareTarget[];
  setPicked: Dispatch<SetStateAction<ShareTarget[]>>;
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  share: () => Promise<void>;
  end: (s: WidgetShare) => Promise<void>;
  copy: (s: WidgetShare) => Promise<string | number>;
} {
  const load = useCallback(async () => {
    try {
      setShares(await widgetsApi.shares(widget.widget_id));
      setProblem("");
    } catch (err) {
      setProblem((err as Error).message || "Couldn't load who this is shared with.");
    }
  }, [widget.widget_id]);
  useEffect(() => void load(), [load]);
  const [busy, setBusy] = useState(false);
  const run = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await what();
      toast.success(done);
      return true;
    } catch (err) {
      toast.error((err as Error).message || "That didn't work. Try again.");
      return false;
    } finally {
      await load();
      setBusy(false);
    }
  };
  const [kind, setKind] = useState<(typeof KINDS)[number]["kind"]>("layout");
  const [picked, setPicked] = useState<ShareTarget[]>([]);
  const [reason, setReason] = useState("");
  const share = async () => {
    const body = { kind, targets: picked.map((t) => t.target), reason: reason.trim() };
    if (
      await run(
        () => widgetsApi.share(widget.widget_id, body),
        kind === "layout" ? "Look shared" : "Sent for approval",
      )
    ) {
      setPicked([]);
      setReason("");
    }
  };
  const end = async (s: WidgetShare) => {
    const live = s.status === "approved";
    const yes = await confirmDialog({
      title: live
        ? `Stop sharing with ${s.targets.map((t) => t.name).join(", ")}?`
        : "Withdraw this request?",
      body: live
        ? "Nobody else can add it from now on. People who already added it keep their own copy."
        : undefined,
      confirm: live ? "Stop sharing" : "Withdraw",
      danger: live,
    });
    if (yes)
      await run(() => widgetsApi.endShare(s.share_id), live ? "No longer shared" : "Request withdrawn");
  };
  const copy = (s: WidgetShare) =>
    navigator.clipboard.writeText(shareLink(s.share_id)).then(
      () => toast.success("Link copied"),
      () => toast.error("Could not copy the link."),
    );
  return { busy, kind, setKind, picked, setPicked, reason, setReason, share, end, copy };
}

export function WidgetShareDialog({
  widget,
  me,
  onClose,
}: {
  widget: Widget;
  me: string;
  onClose: () => void;
}) {
  const [shares, setShares] = useState<WidgetShare[] | null>(null);
  const [problem, setProblem] = useState("");
  const { busy, kind, setKind, picked, setPicked, reason, setReason, share, end, copy } = useWidgetSharing(
    widget,
    setShares,
    setProblem,
  );
  const current = (shares ?? []).filter((s) => s.status === "pending" || s.status === "approved");
  const past = (shares ?? []).filter((s) => s.status === "declined" || s.status === "expired").slice(0, 3);
  const waiting = kind === "connected" && current.some((s) => s.status === "pending");
  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Share “${widget.title}”`}
      size="md"
      bodyClassName="!gap-5"
    >
      {problem && (
        <div className="alert-box" role="alert">
          {problem}
        </div>
      )}
      <ShareKindSection
        me={me}
        busy={busy}
        kind={kind}
        setKind={setKind}
        picked={picked}
        setPicked={setPicked}
        reason={reason}
        setReason={setReason}
        share={share}
        waiting={waiting}
      />
      {current.length + past.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold">Shared with</h3>
          {[...current, ...past].map((s) => (
            <ShareRow
              key={s.share_id}
              share={s}
              note={s.kind === "layout" ? "Just the look" : "The whole widget"}
            >
              {current.includes(s) && (
                <div className="flex flex-none items-center gap-1">
                  {s.status === "approved" && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Copy link"
                      title="Copy link"
                      onClick={() => void copy(s)}
                    >
                      <Link2 size={14} />
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void end(s)}>
                    {s.status === "approved" ? "Stop sharing" : "Withdraw"}
                  </Button>
                </div>
              )}
            </ShareRow>
          ))}
        </section>
      )}
    </Modal>
  );
}
