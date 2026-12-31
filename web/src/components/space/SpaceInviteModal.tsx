import { ShieldAlert, X } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { toast } from "sonner";

import { api, type Person, type SpaceDetail } from "@/lib/api";
import { Avatar, Button } from "../ui/primitives";

type SpaceInviteModalProps = {
  space: SpaceDetail;
  onClose: () => void;
  onInvited: () => void;
};

type InviteFormProps = {
  space: SpaceDetail;
  onClose: () => void;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  results: Person[];
  searching: boolean;
  checkingId: string | null;
  blocked: { person: Person; reason: string } | null;
  error: string | undefined;
  wcSubmitting: boolean;
  attemptInvite: (person: Person) => Promise<void>;
  wcPurpose: string;
  setWcPurpose: Dispatch<SetStateAction<string>>;
  wcHours: number;
  setWcHours: Dispatch<SetStateAction<number>>;
  submitWallCrossing: (e: React.FormEvent) => Promise<void>;
};

type WallCrossingFormProps = {
  blocked: { person: Person; reason: string };
  wcSubmitting: boolean;
  wcPurpose: string;
  setWcPurpose: Dispatch<SetStateAction<string>>;
  wcHours: number;
  setWcHours: Dispatch<SetStateAction<number>>;
  submitWallCrossing: (e: React.FormEvent) => Promise<void>;
};

function WallCrossingForm({
  blocked,
  wcSubmitting,
  wcPurpose,
  setWcPurpose,
  wcHours,
  setWcHours,
  submitWallCrossing,
}: WallCrossingFormProps) {
  return (
    <div
      className="alert-box"
      style={{
        marginBottom: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
        <ShieldAlert size={14} />
        Cannot add {blocked.person.display_name} directly
      </div>
      <div style={{ fontSize: 12.5 }}>{blocked.reason}</div>
      <form
        onSubmit={(e) => void submitWallCrossing(e)}
        style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}
      >
        <label className="lbl">Request a time-boxed Compliance wall-crossing</label>
        <textarea
          rows={2}
          required
          value={wcPurpose}
          onChange={(e) => setWcPurpose(e.target.value)}
          placeholder="Business purpose for temporary wall-crossing…"
          style={{
            borderRadius: 6,
            border: "1px solid var(--input)",
            background: "var(--card)",
            color: "var(--text)",
            padding: "6px 8px",
            fontSize: 12.5,
            fontFamily: "inherit",
          }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <label className="lbl">Duration (hours):</label>
          <input
            type="number"
            min={1}
            max={720}
            value={wcHours}
            onChange={(e) => setWcHours(Number(e.target.value) || 72)}
            style={{
              width: 80,
              height: 30,
              borderRadius: 6,
              border: "1px solid var(--input)",
              background: "var(--card)",
              color: "var(--text)",
              padding: "0 8px",
              fontSize: 12.5,
            }}
          />
          <Button type="submit" size="sm" variant="accent" disabled={!wcPurpose.trim() || wcSubmitting}>
            {wcSubmitting ? "Requesting…" : "Request wall-crossing"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function InviteForm({
  space,
  onClose,
  query,
  setQuery,
  results,
  searching,
  checkingId,
  blocked,
  error,
  wcSubmitting,
  attemptInvite,
  wcPurpose,
  setWcPurpose,
  wcHours,
  setWcHours,
  submitWallCrossing,
}: InviteFormProps) {
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Invite teammate" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Invite to {space.name}</h2>
          </div>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </Button>
        </div>

        <p className="lbl" style={{ marginTop: 0, marginBottom: 12 }}>
          People you invite see what is written from now on, not what came before.
        </p>

        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name"
          style={{
            width: "100%",
            height: 32,
            borderRadius: 8,
            border: "1px solid var(--input)",
            background: "var(--card)",
            color: "var(--text)",
            padding: "0 10px",
            fontSize: 13,
            marginBottom: 10,
          }}
        />

        {error && (
          <div className="alert-box" style={{ marginBottom: 10 }}>
            {error}
          </div>
        )}

        {blocked && (
          <WallCrossingForm
            blocked={blocked}
            wcSubmitting={wcSubmitting}
            wcPurpose={wcPurpose}
            setWcPurpose={setWcPurpose}
            wcHours={wcHours}
            setWcHours={setWcHours}
            submitWallCrossing={submitWallCrossing}
          />
        )}

        <div className="row-list people-pick">
          {searching && results.length === 0 && (
            <div className="lbl" style={{ padding: 8 }}>
              Searching…
            </div>
          )}
          {!searching && results.length === 0 && (
            <div className="lbl" style={{ padding: 8 }}>
              No matching colleagues available to invite.
            </div>
          )}
          {results.map((p) => (
            <div key={p.principal_id} className="people-pick-row">
              <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                <Avatar pid={p.principal_id} name={p.display_name} />
                <span className="truncate" style={{ fontSize: 13.5 }}>
                  {p.display_name}
                </span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={checkingId !== null}
                onClick={() => void attemptInvite(p)}
              >
                {checkingId === p.principal_id ? "Checking…" : "Invite"}
              </Button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SpaceInviteModal({ space, onClose, onInvited }: SpaceInviteModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void api
        .people(query.trim())
        .then((list) => {
          if (!active) return;
          setResults(list.filter((p) => !space.members.includes(p.principal_id)));
        })
        .catch(() => {
          if (active) setResults([]);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 140);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, space.members]);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{
    person: Person;
    reason: string;
  } | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);
  const [wcSubmitting, setWcSubmitting] = useState(false);
  const attemptInvite = async (person: Person) => {
    setError(undefined);
    setBlocked(null);
    setCheckingId(person.principal_id);
    try {
      const check = await api.checkInvite(person.principal_id, space.members, space.space_id);
      if (!check.allowed) {
        setBlocked({
          person,
          reason: check.reason || "This person cannot join due to an information barrier.",
        });
        return;
      }
      await api.invite(space.space_id, person.principal_id);
      toast.success(`Invited ${person.display_name}`);
      onInvited();
      onClose();
    } catch (err) {
      setError((err as Error).message || "Could not invite this person.");
    } finally {
      setCheckingId(null);
    }
  };
  const [wcPurpose, setWcPurpose] = useState("");
  const [wcHours, setWcHours] = useState(72);
  const submitWallCrossing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blocked || !wcPurpose.trim() || wcSubmitting) return;
    setWcSubmitting(true);
    setError(undefined);
    try {
      await api.requestWallCrossing(blocked.person.principal_id, space.space_id, wcPurpose.trim(), wcHours);
      toast.success(`Wall-crossing requested for ${blocked.person.display_name} — sent to Compliance`);
      onClose();
    } catch (err) {
      setError((err as Error).message || "Could not submit wall-crossing request.");
    } finally {
      setWcSubmitting(false);
    }
  };
  return (
    <InviteForm
      space={space}
      onClose={onClose}
      query={query}
      setQuery={setQuery}
      results={results}
      searching={searching}
      checkingId={checkingId}
      blocked={blocked}
      error={error}
      wcSubmitting={wcSubmitting}
      attemptInvite={attemptInvite}
      wcPurpose={wcPurpose}
      setWcPurpose={setWcPurpose}
      wcHours={wcHours}
      setWcHours={setWcHours}
      submitWallCrossing={submitWallCrossing}
    />
  );
}
