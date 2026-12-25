import { CheckCircle2, Stamp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import type { Artifact } from "@/lib/api";
import { dateTime } from "@/lib/utils";
import { verificationApi, type DeskApprovalList } from "@/lib/verification";
import { Button } from "../ui/primitives";
import "./verification.css";

/** Desk-approval control mounted in the artifact drawer toolbar for the current file version. */
export function ArtifactDeskApproval({ artifact }: { artifact: Artifact }) {
  // A fresh control per version, so the sign-off of one version is never shown on another.
  return <VersionDeskApproval key={artifact.artifact_id} artifact={artifact} />;
}

function VersionDeskApproval({ artifact }: { artifact: Artifact }) {
  const [data, setData] = useState<DeskApprovalList | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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
    if (!(await confirmDialog({ title: "Withdraw your desk approval?", body: "This file version will no longer show your approval.", confirm: "Withdraw", danger: true }))) return;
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
    <div ref={rootRef} className="verif-desk-anchor" data-testid="conclave-artifact-desk-approval">
      <Button
        size="sm"
        variant={approvals.length > 0 ? "secondary" : "outline"}
        aria-expanded={open}
        title={
          approvals.length > 0
            ? `Desk-approved by ${approvals.map((a) => a.approved_by_name).join(", ")}`
            : data.why_not || "Mark this file version as desk-approved"
        }
        onClick={() => setOpen((o) => !o)}
      >
        {approvals.length > 0 ? (
          <>
            <CheckCircle2 size={13} style={{ color: "var(--ok)" }} />
            Desk-approved{approvals.length > 1 ? ` (${approvals.length})` : ""}
          </>
        ) : (
          <>
            <Stamp size={13} />
            Desk-approve
          </>
        )}
      </Button>

      {open && (
        <div className="verif-desk-pop" role="dialog" aria-label="File desk approval">
          <strong style={{ fontSize: 12.5 }}>
            Desk sign-off{artifact.version ? ` · v${artifact.version}` : ""}
          </strong>

          {approvals.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {approvals.map((a) => (
                <div
                  key={a.desk_approval_id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 6,
                    padding: "6px 8px",
                    borderRadius: 6,
                    background: "var(--ok-bg)",
                    border: "1px solid var(--ok-line)",
                  }}
                >
                  <div style={{ fontSize: 12 }}>
                    <strong>{a.approved_by_name}</strong>
                    <div className="lbl">{dateTime(a.created_at)}</div>
                    {a.note && <div style={{ marginTop: 2 }}>{a.note}</div>}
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
            <form onSubmit={(e) => void approve(e)} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <input
                className="verif-inline-input"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note (e.g. Verified tabs & totals)…"
                aria-label="Desk approval note"
              />
              <div className="verif-inline-actions">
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
            <div className="lbl" style={{ color: "var(--warn-ink)" }}>
              {data.why_not}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
