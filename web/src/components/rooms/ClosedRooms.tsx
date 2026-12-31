import { Search } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { closingApi, type ClosedRoom } from "@/lib/account/access";
import { confirmDialog } from "@/lib/interface/confirm";
import { Button } from "../ui/Button";

const YEARS = [1, 3, 5, 7, 10];
const DAYS_IN_YEAR = 365;
const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const years = (days: number) =>
  days % DAYS_IN_YEAR ? `${days} days` : days === DAYS_IN_YEAR ? "1 year" : `${days / DAYS_IN_YEAR} years`;

type ClosedRoomListProps = {
  data: { keep_days: number | null; rooms: ClosedRoom[] };
  busy: boolean;
  act: (what: () => Promise<unknown>) => Promise<boolean>;
  release: (r: ClosedRoom) => Promise<void>;
  q: string;
  setQ: Dispatch<SetStateAction<string>>;
  holding: string;
  setHolding: Dispatch<SetStateAction<string>>;
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  wanted: string;
  rooms: ClosedRoom[];
};

type ClosedRoomRowsProps = {
  busy: boolean;
  act: (what: () => Promise<unknown>) => Promise<boolean>;
  release: (r: ClosedRoom) => Promise<void>;
  holding: string;
  setHolding: Dispatch<SetStateAction<string>>;
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  rooms: ClosedRoom[];
};

function ClosedRoomRows({
  busy,
  act,
  release,
  holding,
  setHolding,
  reason,
  setReason,
  rooms,
}: ClosedRoomRowsProps) {
  return (
    <div className="row-list">
      {rooms.map((r) => (
        <div key={r.space_id} className="list-row closed-room">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3">
              <strong className="list-row-title">{r.name}</strong>
              {r.held_at ? (
                <span className="state is-warn lbl">Legal hold</span>
              ) : (
                r.past_keeping && <span className="state lbl">Past its keeping period</span>
              )}
            </div>
            <div className="list-row-meta">
              Closed {day(r.closed_at)} by {r.closed_by}
              {r.held_at
                ? ` · Held ${day(r.held_at)} by ${r.held_by}`
                : r.keep_until && ` · Keep until ${day(r.keep_until)}`}
            </div>
            {r.held_at && r.hold_reason && <p className="list-row-note">{r.hold_reason}</p>}
          </div>
          {r.held_at ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void release(r)}>
              Release hold
            </Button>
          ) : (
            holding !== r.space_id && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setReason("");
                  setHolding(r.space_id);
                }}
              >
                Put on hold
              </Button>
            )
          )}
          {holding === r.space_id && !r.held_at && (
            <form
              className="closed-hold"
              onSubmit={(e) => {
                e.preventDefault();
                void act(() => closingApi.hold(r.space_id, true, reason.trim())).then(
                  (ok) => ok && setHolding(""),
                );
              }}
            >
              <input
                autoFocus
                required
                maxLength={300}
                aria-label={`Why ${r.name} is on hold`}
                placeholder="Why, e.g. Smith v. Harbor, notice of 3 March"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setHolding("")}
              />
              <Button size="sm" type="submit" variant="accent" disabled={busy || !reason.trim()}>
                Put on hold
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setHolding("")}>
                Cancel
              </Button>
            </form>
          )}
        </div>
      ))}
    </div>
  );
}

function ClosedRoomList({
  data,
  busy,
  act,
  release,
  q,
  setQ,
  holding,
  setHolding,
  reason,
  setReason,
  wanted,
  rooms,
}: ClosedRoomListProps) {
  return (
    <section className="page-sec">
      {data.rooms.length > 8 && (
        <div className="page-search">
          <Search size={14} />
          <input
            aria-label="Find a closed room"
            placeholder="Find a room…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      )}
      {rooms.length ? (
        <ClosedRoomRows
          busy={busy}
          act={act}
          release={release}
          holding={holding}
          setHolding={setHolding}
          reason={reason}
          setReason={setReason}
          rooms={rooms}
        />
      ) : (
        <div className="page-empty">
          <h2>{wanted ? "No closed room has that name" : "No closed rooms"}</h2>
          {!wanted && <p>When a team closes its room, it shows up here.</p>}
        </div>
      )}
    </section>
  );
}

type ClosedRoomsListProps = {
  data: { keep_days: number | null; rooms: ClosedRoom[] };
  busy: boolean;
  act: (what: () => Promise<unknown>) => Promise<boolean>;
  keep: (days: number | null) => Promise<void>;
  release: (r: ClosedRoom) => Promise<void>;
  q: string;
  setQ: Dispatch<SetStateAction<string>>;
  holding: string;
  setHolding: Dispatch<SetStateAction<string>>;
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  wanted: string;
  rooms: ClosedRoom[];
  choices: number[];
};

function ClosedRoomsList({
  data,
  busy,
  act,
  keep,
  release,
  q,
  setQ,
  holding,
  setHolding,
  reason,
  setReason,
  wanted,
  rooms,
  choices,
}: ClosedRoomsListProps) {
  return (
    <div className="flex flex-col gap-6" data-testid="conclave-closed-rooms">
      <div className="set-list">
        <label className="set-row">
          <span className="set-text">
            <strong>Keep closed rooms for</strong>
            <span>
              Rooms past this are marked here. Nothing is deleted by itself, and a hold always wins.
            </span>
          </span>
          <select
            value={data.keep_days ?? ""}
            disabled={busy}
            onChange={(e) => {
              void keep(e.target.value ? Number(e.target.value) : null);
            }}
          >
            <option value="">No limit</option>
            {choices.map((d) => (
              <option key={d} value={d}>
                {years(d)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ClosedRoomList
        data={data}
        busy={busy}
        act={act}
        release={release}
        q={q}
        setQ={setQ}
        holding={holding}
        setHolding={setHolding}
        reason={reason}
        setReason={setReason}
        wanted={wanted}
        rooms={rooms}
      />
    </div>
  );
}

export function ClosedRooms() {
  const [data, setData] = useState<{ keep_days: number | null; rooms: ClosedRoom[] } | null>(null);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await closingApi.rooms());
      setProblem("");
    } catch (err) {
      setProblem((err as Error).message);
    }
  }, []);
  useEffect(() => void load(), [load]);
  const [busy, setBusy] = useState(false);
  const act = async (what: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await what();
      await load();
      return true;
    } catch (err) {
      toast.error((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const keep = async (days: number | null) => {
    const yes = await confirmDialog({
      title: days ? `Keep closed rooms for ${years(days)}?` : "Keep closed rooms without a limit?",
      body: "It counts for every closed room, also those closed before today.",
      confirm: "Change",
    });
    if (yes) await act(() => closingApi.keep(days));
  };
  const release = async (r: ClosedRoom) => {
    const yes = await confirmDialog({
      title: `Release the hold on “${r.name}”?`,
      body: "The keeping period counts for it again, and it can be reopened.",
      confirm: "Release",
    });
    if (yes) await act(() => closingApi.hold(r.space_id, false));
  };
  const [q, setQ] = useState("");
  const [holding, setHolding] = useState("");
  const [reason, setReason] = useState("");
  if (problem)
    return (
      <div className="page-empty" role="alert">
        <h2>Closed rooms didn’t load</h2>
        <p>{problem}</p>
        <Button onClick={() => void load()}>Try again</Button>
      </div>
    );
  if (!data) return <div className="lbl">Loading…</div>;
  const wanted = q.trim().toLowerCase();
  const rooms = data.rooms.filter((r) => r.name.toLowerCase().includes(wanted));
  const choices = [
    ...new Set([...YEARS.map((y) => y * DAYS_IN_YEAR), ...(data.keep_days ? [data.keep_days] : [])]),
  ].sort((a, b) => a - b);
  return (
    <ClosedRoomsList
      data={data}
      busy={busy}
      act={act}
      keep={keep}
      release={release}
      q={q}
      setQ={setQ}
      holding={holding}
      setHolding={setHolding}
      reason={reason}
      setReason={setReason}
      wanted={wanted}
      rooms={rooms}
      choices={choices}
    />
  );
}
