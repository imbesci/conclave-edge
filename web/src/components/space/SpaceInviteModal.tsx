import { ShieldAlert, UserPlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { api, type Person, type SpaceDetail } from "@/lib/api";
import { Avatar, Button } from "../ui/primitives";

type SpaceInviteModalProps = {
  space: SpaceDetail;
  onClose: () => void;
  onInvited: () => void;
};

/** Zero-probing invite modal: search NEVER calls checkInvite automatically.
 *  Barrier / information-wall eligibility is checked ONLY when the user explicitly clicks a candidate. */
export function SpaceInviteModal({
  space,
  onClose,
  onInvited,
}: SpaceInviteModalProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);

  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{
    person: Person;
    reason: string;
  } | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);

  // Wall-crossing request form when blocked by an ethical barrier
  const [wcPurpose, setWcPurpose] = useState("");
  const [wcHours, setWcHours] = useState(72);
  const [wcSubmitting, setWcSubmitting] = useState(false);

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

  const attemptInvite = async (person: Person) => {
    setError(undefined);
    setBlocked(null);
    setCheckingId(person.principal_id);
    try {
      const check = await api.checkInvite(
        person.principal_id,
        space.members,
        space.space_id,
      );
      if (!check.allowed) {
        setBlocked({
          person,
          reason:
            check.reason ||
            "This person cannot join due to an information barrier.",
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

  const submitWallCrossing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blocked || !wcPurpose.trim() || wcSubmitting) return;
    setWcSubmitting(true);
    setError(undefined);
    try {
      await api.requestWallCrossing(
        blocked.person.principal_id,
        space.space_id,
        wcPurpose.trim(),
        wcHours,
      );
      toast.success(
        `Wall-crossing requested for ${blocked.person.display_name} — sent to Compliance`,
      );
      onClose();
    } catch (err) {
      setError((err as Error).message || "Could not submit wall-crossing request.");
    } finally {
      setWcSubmitting(false);
    }
  };

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Invite teammate"
      onClick={onClose}
    >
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
            <UserPlus size={16} />
            <h2 style={{ margin: 0, fontSize: 16 }}>
              Invite to {space.name}
            </h2>
          </div>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </Button>
        </div>

        <p className="lbl" style={{ marginTop: 0, marginBottom: 12 }}>
          Adding a new member advances the space to epoch e{space.current_epoch + 1}. They will
          only see messages and files from the new epoch onward.
        </p>

        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search colleagues by name or ID…"
          style={{
            width: "100%",
            height: 36,
            borderRadius: 8,
            border: "1px solid var(--input)",
            background: "var(--card)",
            color: "var(--text)",
            padding: "0 12px",
            fontSize: 13.5,
            marginBottom: 10,
          }}
        />

        {error && (
          <div className="alert-box" style={{ marginBottom: 10 }}>
            {error}
          </div>
        )}

        {blocked && (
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
              <label className="lbl">
                Request a time-boxed Compliance wall-crossing
              </label>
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
                <Button
                  type="submit"
                  size="sm"
                  variant="accent"
                  disabled={!wcPurpose.trim() || wcSubmitting}
                >
                  {wcSubmitting ? "Requesting…" : "Request wall-crossing"}
                </Button>
              </div>
            </form>
          </div>
        )}

        <div
          style={{
            maxHeight: 260,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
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
            <div
              key={p.principal_id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "7px 10px",
                borderRadius: 8,
                border: "1px solid var(--line)",
                background: "var(--card)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                <Avatar pid={p.principal_id} name={p.display_name} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 500 }}>{p.display_name}</div>
                  <div className="lbl">{p.principal_id}</div>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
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
