import { isTitleDerivedFromBody } from "@/lib/memories/memory-text";
import { memoriesApi } from "@/lib/memories/memories-api";
import { type MemoryChangeRequest } from "@/lib/memories/memory-types";
import { dateTime } from "@/lib/format/times";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { Input } from "../ui/Input";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

type MemoryChangeCardProps = {
  request: MemoryChangeRequest;
  paused: boolean;
  needsAttestation: boolean;
  busy: boolean;
  note: string;
  setNote: Dispatch<SetStateAction<string>>;
  attested: boolean;
  setAttested: Dispatch<SetStateAction<boolean>>;
  decide: (allow: boolean) => Promise<void>;
  kindTitle: Record<MemoryChangeRequest["request_kind"], string>;
  derivedTitle: boolean;
};

function MemoryChangeCard({
  request,
  paused,
  needsAttestation,
  busy,
  note,
  setNote,
  attested,
  setAttested,
  decide,
  kindTitle,
  derivedTitle,
}: MemoryChangeCardProps) {
  return (
    <div
      className="policy-card grid gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]"
      data-testid={`memory-change-card-${request.request_id}`}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Badge variant="outline">Memory</Badge>
          <strong style={{ fontSize: 13.5 }}>
            {derivedTitle
              ? kindTitle[request.request_kind]
              : request.snapshot_title || kindTitle[request.request_kind]}
          </strong>
          <Badge variant={request.target_authority === "directive" ? "success" : "secondary"}>
            {request.target_authority}
          </Badge>
          <span className="lbl">
            {!derivedTitle ? kindTitle[request.request_kind] : ""}
            {request.target_division_name ? ` → ${request.target_division_name}` : ""}
            {request.target_space_name ? ` → ${request.target_space_name}` : ""}
          </span>
          {request.untrusted_source && (
            <Badge variant="warning">Warning: run read untrusted external data</Badge>
          )}
        </div>
        <span className="lbl">{dateTime(request.created_at)}</span>
      </div>
      <div className="lbl">Requested by {request.requested_by_name || request.requested_by}</div>
      {request.rationale && <p style={{ margin: 0, fontSize: 13 }}>{request.rationale}</p>}
      {request.snapshot_body && (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: 8,
            border: "1px solid var(--line)",
            background: "var(--surface-subtle)",
            fontSize: 12.5,
            lineHeight: 1.5,
            whiteSpace: "pre-wrap",
          }}
        >
          {request.snapshot_body}
        </div>
      )}
      {needsAttestation && (
        <label className="lbl" style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} />I
          reviewed this frozen memory snapshot (<code>{request.snapshot_sha256.slice(0, 12)}…</code>)
        </label>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Input
          style={{ flex: "1 1 200px", maxWidth: 320 }}
          placeholder="Optional note…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
        />
        <Button
          size="sm"
          variant="accent"
          disabled={busy || paused || (needsAttestation && !attested)}
          onClick={() => void decide(true)}
        >
          {request.request_kind === "remove_active" ? "Approve removal" : "Approve & apply"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy || paused} onClick={() => void decide(false)}>
          Decline
        </Button>
      </div>
    </div>
  );
}

export function MemoryChangeInboxCard({
  request,
  paused,
  onDecided,
}: {
  request: MemoryChangeRequest;
  paused: boolean;
  onDecided: () => void;
}) {
  const needsAttestation = request.request_kind !== "remove_active";
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);
  const decide = async (allow: boolean) => {
    if (busy || paused) return;
    if (allow && needsAttestation && !attested) {
      toast.error("Please confirm you reviewed the exact frozen memory text first.");
      return;
    }
    setBusy(true);
    try {
      await memoriesApi.decideChangeRequest(request.request_id, {
        allow,
        reason: note.trim(),
        reviewed_sha256: allow ? request.snapshot_sha256 : undefined,
      });
      toast.success(allow ? "Memory request approved and applied" : "Memory request declined");
      onDecided();
    } catch (err) {
      toast.error((err as Error).message || "Could not decide memory request");
    } finally {
      setBusy(false);
    }
  };
  const kindTitle: Record<MemoryChangeRequest["request_kind"], string> = {
    remove_active: "Agent memory removal",
    upgrade_room_directive: "Room directive confirmation",
    publish_space: "Publish memory to room",
    publish_division: "Publish memory to division",
  };
  const derivedTitle = Boolean(
    request.snapshot_body && isTitleDerivedFromBody(request.snapshot_title, request.snapshot_body),
  );
  return (
    <MemoryChangeCard
      request={request}
      paused={paused}
      needsAttestation={needsAttestation}
      busy={busy}
      note={note}
      setNote={setNote}
      attested={attested}
      setAttested={setAttested}
      decide={decide}
      kindTitle={kindTitle}
      derivedTitle={derivedTitle}
    />
  );
}
