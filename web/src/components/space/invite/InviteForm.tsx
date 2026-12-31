import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import type { SpaceDetail, Person } from "@/lib/api";
import { X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { WallCrossingForm } from "./WallCrossingForm";

export type InviteFormProps = {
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
type PeoplePickProps = {
  results: Person[];
  searching: boolean;
  checkingId: string | null;
  attemptInvite: (person: Person) => Promise<void>;
};

function PeoplePick({ results, searching, checkingId, attemptInvite }: PeoplePickProps) {
  return (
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
  );
}

export function InviteForm({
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

        <PeoplePick
          results={results}
          searching={searching}
          checkingId={checkingId}
          attemptInvite={attemptInvite}
        />
      </div>
    </div>
  );
}
