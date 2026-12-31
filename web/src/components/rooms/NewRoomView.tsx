import { ShieldAlert, X } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { toast } from "sonner";

import { api, type Person, type Space } from "@/lib/api";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { Page } from "../ui/Page";

type NewRoomViewProps = {
  me: string;
  spaces: Space[];
  onCreated: (spaceId: string) => void;
  onJoined: (spaceId: string) => void;
};

type NewRoomFormProps = {
  joinableDivisions: Space[];
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  results: Person[];
  selected: Person[];
  setSelected: Dispatch<SetStateAction<Person[]>>;
  checkingId: string | null;
  blockedMsg: string | null;
  addMember: (person: Person) => Promise<void>;
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  creating: boolean;
  createRoom: (e: React.FormEvent) => Promise<void>;
  joiningId: string | null;
  joinDivision: (sp: Space) => Promise<void>;
};

type CreateRoomFormProps = {
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  results: Person[];
  selected: Person[];
  setSelected: Dispatch<SetStateAction<Person[]>>;
  checkingId: string | null;
  blockedMsg: string | null;
  addMember: (person: Person) => Promise<void>;
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  creating: boolean;
  createRoom: (e: React.FormEvent) => Promise<void>;
};

function CreateRoomForm({
  query,
  setQuery,
  results,
  selected,
  setSelected,
  checkingId,
  blockedMsg,
  addMember,
  name,
  setName,
  creating,
  createRoom,
}: CreateRoomFormProps) {
  return (
    <form onSubmit={(e) => void createRoom(e)} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <label className="form-field">
        <span className="lbl">Name</span>
        <input
          required
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Project Orion Diligence, Q3 Credit Review"
        />
      </label>

      {selected.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {selected.map((p) => (
            <span key={p.principal_id} className="staged-pill">
              {p.display_name}
              <button
                type="button"
                aria-label={`Remove ${p.display_name}`}
                onClick={() => setSelected((prev) => prev.filter((x) => x.principal_id !== p.principal_id))}
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {blockedMsg && (
        <div className="alert-box">
          <ShieldAlert size={13} style={{ marginRight: 6 }} />
          {blockedMsg}
        </div>
      )}

      <label className="form-field">
        <span className="lbl">People</span>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" />
      </label>

      <div className="row-list people-pick">
        {results.map((p) => (
          <div key={p.principal_id} className="people-pick-row">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Avatar pid={p.principal_id} name={p.display_name} />
              <span style={{ fontSize: 13.5 }}>{p.display_name}</span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={checkingId !== null}
              onClick={() => void addMember(p)}
            >
              {checkingId === p.principal_id ? "Checking…" : "Add"}
            </Button>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Button type="submit" variant="accent" disabled={!name.trim() || creating}>
          {creating ? "Creating…" : "Create space"}
        </Button>
      </div>
    </form>
  );
}

function NewRoomForm({
  joinableDivisions,
  query,
  setQuery,
  results,
  selected,
  setSelected,
  checkingId,
  blockedMsg,
  addMember,
  name,
  setName,
  creating,
  createRoom,
  joiningId,
  joinDivision,
}: NewRoomFormProps) {
  return (
    <Page
      title="New space"
      description="The agent only uses what everyone in the space may see."
      width="text"
    >
      <CreateRoomForm
        query={query}
        setQuery={setQuery}
        results={results}
        selected={selected}
        setSelected={setSelected}
        checkingId={checkingId}
        blockedMsg={blockedMsg}
        addMember={addMember}
        name={name}
        setName={setName}
        creating={creating}
        createRoom={createRoom}
      />

      {joinableDivisions.length > 0 && (
        <section className="page-sec" style={{ marginTop: 20 }}>
          <h2 className="page-sec-title">Division spaces you can join</h2>
          <div className="inbox-stack">
            {joinableDivisions.map((sp) => (
              <div
                key={sp.space_id}
                className="inbox-card"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <div>
                  <strong>{sp.name}</strong>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={joiningId === sp.space_id}
                    onClick={() => void joinDivision(sp)}
                  >
                    {joiningId === sp.space_id ? "Joining…" : "Join"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </Page>
  );
}

export function NewRoomView({ me, spaces, onCreated, onJoined }: NewRoomViewProps) {
  const joinableDivisions = spaces.filter((s) => s.kind === "division" && !s.member);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [selected, setSelected] = useState<Person[]>([]);
  useEffect(() => {
    let alive = true;
    const t = window.setTimeout(() => {
      void api
        .people(query.trim())
        .then((list) => {
          if (!alive) return;
          setResults(
            list.filter(
              (p) => p.principal_id !== me && !selected.some((s) => s.principal_id === p.principal_id),
            ),
          );
        })
        .catch(() => {
          if (alive) setResults([]);
        });
    }, 140);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query, me, selected]);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [blockedMsg, setBlockedMsg] = useState<string | null>(null);
  const addMember = async (person: Person) => {
    setBlockedMsg(null);
    setCheckingId(person.principal_id);
    try {
      const check = await api.checkInvite(person.principal_id, [me, ...selected.map((s) => s.principal_id)]);
      if (!check.allowed) {
        setBlockedMsg(`${person.display_name}: ${check.reason || "Blocked by an information barrier."}`);
        return;
      }
      setSelected((prev) => [...prev, person]);
    } catch (err) {
      setBlockedMsg((err as Error).message || "Could not verify invite.");
    } finally {
      setCheckingId(null);
    }
  };
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const createRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    try {
      const res = await api.newRoom(
        name.trim(),
        selected.map((s) => s.principal_id),
      );
      toast.success(`Created "${name.trim()}"`);
      onCreated(res.space_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not create space");
    } finally {
      setCreating(false);
    }
  };
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const joinDivision = async (sp: Space) => {
    setJoiningId(sp.space_id);
    try {
      await api.join(sp.space_id);
      toast.success(`Joined ${sp.name}`);
      onJoined(sp.space_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not join division space");
    } finally {
      setJoiningId(null);
    }
  };
  return (
    <NewRoomForm
      joinableDivisions={joinableDivisions}
      query={query}
      setQuery={setQuery}
      results={results}
      selected={selected}
      setSelected={setSelected}
      checkingId={checkingId}
      blockedMsg={blockedMsg}
      addMember={addMember}
      name={name}
      setName={setName}
      creating={creating}
      createRoom={createRoom}
      joiningId={joiningId}
      joinDivision={joinDivision}
    />
  );
}
