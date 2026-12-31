import { CheckCircle2, Stamp } from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/interface/confirm";
import type { Artifact } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { verificationApi } from "@/lib/verification/verification-api";
import { type DeskApproval, type DeskApprovalList } from "@/lib/verification/verification-types";
import { Button } from "../../ui/Button";
import { VERIF_INLINE_ACTIONS_CLS, VERIF_INLINE_INPUT_CLS } from "../shared/verification-shared-constants";

export function ArtifactDeskApproval({ artifact }: { artifact: Artifact }) {
  return <VersionDeskApproval key={artifact.artifact_id} artifact={artifact} />;
}

type DeskApprovalPanelProps = {
  artifact: Artifact;
  data: DeskApprovalList;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  rootRef: RefObject<HTMLDivElement | null>;
  note: string;
  setNote: Dispatch<SetStateAction<string>>;
  busy: boolean;
  approvals: DeskApproval[];
  mine: DeskApproval | undefined;
  canApprove: boolean;
  approve: (e: React.FormEvent) => Promise<void>;
  withdraw: (id: string) => Promise<void>;
};

type DeskApprovalFormProps = {
  artifact: Artifact;
  data: DeskApprovalList;
  setOpen: Dispatch<SetStateAction<boolean>>;
  note: string;
  setNote: Dispatch<SetStateAction<string>>;
  busy: boolean;
  approvals: DeskApproval[];
  mine: DeskApproval | undefined;
  canApprove: boolean;
  approve: (e: React.FormEvent) => Promise<void>;
  withdraw: (id: string) => Promise<void>;
};

function DeskApprovalForm({
  artifact,
  data,
  setOpen,
  note,
  setNote,
  busy,
  approvals,
  mine,
  canApprove,
  approve,
  withdraw,
}: DeskApprovalFormProps) {
  return (
    <div
      className="absolute top-[calc(100%+6px)] right-0 z-[60] flex w-[min(320px,90vw)] flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 py-2.5 shadow-[var(--shadow-float)] max-sm:fixed max-sm:inset-x-3 max-sm:top-[calc(94px+env(safe-area-inset-top))] max-sm:right-auto max-sm:w-auto"
      role="dialog"
      aria-label="File desk approval"
    >
      <strong className="text-[12.5px]">
        Desk sign-off{artifact.version ? ` · v${artifact.version}` : ""}
      </strong>

      {approvals.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {approvals.map((a) => (
            <div
              key={a.desk_approval_id}
              className="flex items-start justify-between gap-1.5 rounded-md border border-[var(--ok-line)] bg-[var(--ok-bg)] px-2 py-1.5"
            >
              <div className="text-[12px]">
                <strong>{a.approved_by_name}</strong>
                <div className="lbl">{dateTime(a.created_at)}</div>
                {a.note && <div className="mt-0.5">{a.note}</div>}
              </div>
              {a.mine && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void withdraw(a.desk_approval_id)}
                >
                  Withdraw
                </Button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="lbl">No desk approval on this version yet.</div>
      )}

      {canApprove ? (
        <form onSubmit={(e) => void approve(e)} className="flex flex-col gap-1.5">
          <input
            className={VERIF_INLINE_INPUT_CLS}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note (e.g. Verified tabs & totals)…"
            aria-label="Desk approval note"
          />
          <div className={VERIF_INLINE_ACTIONS_CLS}>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Close
            </Button>
            <Button type="submit" size="sm" variant="accent" disabled={busy}>
              <Stamp size={12} />
              {busy ? "Saving…" : "Desk-approve"}
            </Button>
          </div>
        </form>
      ) : !mine && data.why_not ? (
        <div className="lbl text-[var(--warn-ink)]">{data.why_not}</div>
      ) : null}
    </div>
  );
}

function DeskApprovalPanel({
  artifact,
  data,
  open,
  setOpen,
  rootRef,
  note,
  setNote,
  busy,
  approvals,
  mine,
  canApprove,
  approve,
  withdraw,
}: DeskApprovalPanelProps) {
  return (
    <div
      ref={rootRef}
      className="relative inline-flex items-center"
      data-testid="conclave-artifact-desk-approval"
    >
      <Button
        size="sm"
        variant={approvals.length > 0 ? "secondary" : "ghost"}
        className="max-sm:h-7 max-sm:w-7 max-sm:px-0"
        aria-expanded={open}
        aria-label={approvals.length > 0 ? "Desk-approved" : "Desk-approve"}
        title={
          approvals.length > 0
            ? `Desk-approved by ${approvals.map((a) => a.approved_by_name).join(", ")}`
            : data.why_not || "Mark this file version as desk-approved"
        }
        onClick={() => setOpen((o) => !o)}
      >
        {approvals.length > 0 ? (
          <>
            <CheckCircle2 size={13} className="text-[var(--ok)]" />
            <span className="max-sm:hidden">
              Desk-approved{approvals.length > 1 ? ` (${approvals.length})` : ""}
            </span>
          </>
        ) : (
          <>
            <Stamp size={13} className="hidden max-sm:inline" />
            <span className="max-sm:hidden">Desk-approve</span>
          </>
        )}
      </Button>

      {open && (
        <DeskApprovalForm
          artifact={artifact}
          data={data}
          setOpen={setOpen}
          note={note}
          setNote={setNote}
          busy={busy}
          approvals={approvals}
          mine={mine}
          canApprove={canApprove}
          approve={approve}
          withdraw={withdraw}
        />
      )}
    </div>
  );
}

function VersionDeskApproval({ artifact }: { artifact: Artifact }) {
  const [data, setData] = useState<DeskApprovalList | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await verificationApi.getDeskApprovals("artifact", artifact.artifact_id);
      setData(res);
    } catch {
      setData(null);
    }
  }, [artifact.artifact_id]);
  useEffect(() => {
    void load();
  }, [load]);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const approvals = data.approvals ?? [];
  const mine = approvals.find((a) => a.mine);
  const canApprove = data.can_approve && !mine;
  const approve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !canApprove) return;
    setBusy(true);
    try {
      await verificationApi.deskApprove("artifact", artifact.artifact_id, note.trim());
      setNote("");
      await load();
      toast.success("File version marked as desk-approved");
    } catch (err) {
      toast.error((err as Error).message || "Could not desk-approve file");
    } finally {
      setBusy(false);
    }
  };
  const withdraw = async (id: string) => {
    if (
      !(await confirmDialog({
        title: "Withdraw your desk approval?",
        body: "This file version will no longer show your approval.",
        confirm: "Withdraw",
        danger: true,
      }))
    )
      return;
    setBusy(true);
    try {
      await verificationApi.withdrawDeskApproval(id);
      await load();
      toast.success("Desk approval withdrawn");
    } catch (err) {
      toast.error((err as Error).message || "Could not withdraw desk approval");
    } finally {
      setBusy(false);
    }
  };
  return (
    <DeskApprovalPanel
      artifact={artifact}
      data={data}
      open={open}
      setOpen={setOpen}
      rootRef={rootRef}
      note={note}
      setNote={setNote}
      busy={busy}
      approvals={approvals}
      mine={mine}
      canApprove={canApprove}
      approve={approve}
      withdraw={withdraw}
    />
  );
}
