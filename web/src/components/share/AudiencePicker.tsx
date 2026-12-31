import { X } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState, type ReactNode } from "react";

import { api, type Person } from "@/lib/api";
import type { ShareStatus, ShareTarget } from "@/lib/pages/pages-api";
import { Input } from "../ui/Input";
import { Badge } from "../ui/Badge";

const STATUS: Record<ShareStatus, { label: string; variant: "success" | "warning" | "outline" }> = {
  pending: { label: "Waiting for approval", variant: "warning" },
  approved: { label: "Shared", variant: "success" },
  declined: { label: "Declined", variant: "outline" },
  cancelled: { label: "Withdrawn", variant: "outline" },
  expired: { label: "Nobody decided in time", variant: "outline" },
  revoked: { label: "Taken back", variant: "outline" },
};
const KIND: Record<ShareTarget["kind"], string> = {
  firm: "Firm",
  user: "Person",
  group: "Team",
  division: "Division",
};
const MOST = 20;

type PickedAudienceProps = {
  picked: ShareTarget[];
  onPick: (next: ShareTarget[]) => void;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  options: ShareTarget[];
};

function PickedAudience({ picked, onPick, query, setQuery, options }: PickedAudienceProps) {
  return (
    <>
      {picked.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {picked.map((t) => (
            <Badge key={t.target} variant="secondary" className="!py-1 !text-[12.5px]">
              {t.name}
              <button
                type="button"
                className="cursor-pointer"
                aria-label={`Remove ${t.name}`}
                onClick={() => onPick(picked.filter((x) => x.target !== t.target))}
              >
                <X size={12} />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <Input
        className="!h-9"
        aria-label="Find people or teams"
        placeholder="Find people or teams"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {options.length > 0 && picked.length < MOST && (query.trim() || !picked.length) && (
        <ul
          className="flex flex-col rounded-[10px] border border-[var(--line)] p-1"
          aria-label="People and teams"
        >
          {options.map((t) => (
            <li key={t.target}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-[var(--hover)]"
                onClick={() => {
                  onPick([...picked, t]);
                  setQuery("");
                }}
              >
                <span className="truncate">{t.name}</span>
                <span className="lbl shrink-0">{KIND[t.kind]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function AudiencePicker({
  load,
  picked,
  onPick,
  except,
}: {
  load: () => Promise<{ targets: ShareTarget[] }>;
  picked: ShareTarget[];
  onPick: (next: ShareTarget[]) => void;
  except: string;
}) {
  const [teams, setTeams] = useState<ShareTarget[]>([]);
  useEffect(() => {
    let alive = true;
    load()
      .then((r) => alive && setTeams(r.targets))
      .catch(() => alive && setTeams([]));
    return () => {
      alive = false;
    };
  }, [load]);
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    const q = query.trim();
    if (!q) return setPeople([]);
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .people(q)
        .then((r) => alive && setPeople(r))
        .catch(() => alive && setPeople([]));
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query]);
  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const has = new Set(picked.map((t) => t.target));
    const found: ShareTarget[] = [
      ...people
        .filter((p) => p.principal_id !== except)
        .map((p): ShareTarget => ({ target: `user:${p.principal_id}`, kind: "user", name: p.display_name })),
      ...teams.filter((t) => !q || t.name.toLowerCase().includes(q)),
    ];
    return found.filter((t) => !has.has(t.target)).slice(0, 8);
  }, [people, teams, query, picked, except]);
  return (
    <PickedAudience picked={picked} onPick={onPick} query={query} setQuery={setQuery} options={options} />
  );
}

type Share = {
  status: ShareStatus;
  targets: ShareTarget[];
  decided_by_name: string;
  decision_reason: string;
};

export function ShareRow({ share, note, children }: { share: Share; note?: string; children?: ReactNode }) {
  const status = STATUS[share.status];
  const by =
    share.decided_by_name &&
    (share.status === "approved" ? `Approved by ${share.decided_by_name}` : share.decided_by_name);
  return (
    <div
      className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] px-3 py-2.5"
      data-testid="share-row"
    >
      <div className="min-w-0 text-[13px] leading-[1.5]">
        <div className="[overflow-wrap:anywhere]">{share.targets.map((t) => t.name).join(", ")}</div>
        <div className="lbl mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant={status.variant}>{status.label}</Badge>
          {note && <span>{note}</span>}
          {by && <span>{by}</span>}
          {share.status === "declined" && share.decision_reason && <span>“{share.decision_reason}”</span>}
        </div>
      </div>
      {children}
    </div>
  );
}
