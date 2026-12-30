import { Check, Link2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type Person } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import { audienceWords, pageLink, pagesApi, type PageInfo, type PageShare, type ShareTarget } from "@/lib/pages";
import { dateTime } from "@/lib/utils";
import { Modal } from "../ui/Modal";
import { Badge, Button, Input } from "../ui/primitives";

const STATUS: Record<PageShare["status"], { label: string; variant: "success" | "warning" | "outline" }> = {
  pending: { label: "Waiting for approval", variant: "warning" },
  approved: { label: "Shared", variant: "success" },
  declined: { label: "Declined", variant: "outline" },
  cancelled: { label: "Withdrawn", variant: "outline" },
  expired: { label: "Nobody decided in time", variant: "outline" },
  revoked: { label: "Taken back", variant: "outline" },
};
const KIND: Record<ShareTarget["kind"], string> = { firm: "Firm", user: "Person", group: "Team", division: "Division" };

/** The owner's side of a page: who can open it, and asking for others to be let in. */
export function PageShareDialog({
  open,
  onOpenChange,
  page,
  version,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  page: PageInfo;
  version: number;
  onChanged: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [teams, setTeams] = useState<ShareTarget[]>([]);
  const [picked, setPicked] = useState<ShareTarget[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    pagesApi.teams().then((r) => setTeams(r.targets)).catch(() => setTeams([]));
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (!open || !q) return setPeople([]);
    let alive = true;
    const timer = window.setTimeout(() => {
      api.people(q).then((r) => alive && setPeople(r)).catch(() => alive && setPeople([]));
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const has = new Set(picked.map((t) => t.target));
    const found: ShareTarget[] = [
      ...people
        .filter((p) => p.principal_id !== page.owner_id)
        .map((p): ShareTarget => ({ target: `user:${p.principal_id}`, kind: "user", name: p.display_name })),
      ...teams.filter((t) => !q || t.name.toLowerCase().includes(q)),
    ];
    return found.filter((t) => !has.has(t.target)).slice(0, 8);
  }, [people, teams, query, picked, page.owner_id]);

  const run = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await what();
      toast.success(done);
      await onChanged();
      return true;
    } catch (err) {
      toast.error((err as Error).message || "That didn't work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const ask = async () => {
    const targets = picked.map((t) => t.target);
    if (await run(() => pagesApi.share(page.page_id, { version, targets, reason: reason.trim() }), "Sent for approval")) {
      setPicked([]);
      setReason("");
      setQuery("");
    }
  };

  const end = async (share: PageShare) => {
    const names = share.targets.map((t) => t.name).join(", ");
    const live = share.status === "approved";
    const yes = await confirmDialog({
      title: live ? `Stop sharing with ${names}?` : "Withdraw this request?",
      body: live ? "They can no longer open the page. Sharing it again needs a new approval." : undefined,
      confirm: live ? "Stop sharing" : "Withdraw",
      danger: live,
    });
    if (yes) await run(() => pagesApi.endShare(share.share_id), live ? "No longer shared" : "Request withdrawn");
  };

  const takeDown = async () => {
    const yes = await confirmDialog({
      title: `Take down “${page.title}”?`,
      body: "Its link stops working for everyone but you, and all sharing ends. You can put it back later.",
      confirm: "Take down",
      danger: true,
    });
    if (yes) await run(() => pagesApi.change(page.page_id, { archived: true }), "Page taken down");
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pageLink(page.page_id));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy the link.");
    }
  };

  const shares = page.shares ?? [];
  const waiting = shares.some((s) => s.status === "pending");
  const current = shares.filter((s) => s.status === "pending" || s.status === "approved");
  const past = shares.filter((s) => s.status === "declined" || s.status === "expired").slice(0, 3);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Share page"
      size="md"
      bodyClassName="!gap-5"
      footerClassName="!justify-between"
      footer={
        <>
          {page.archived ? (
            <Button disabled={busy} onClick={() => void run(() => pagesApi.change(page.page_id, { archived: false }), "Page is back")}>
              Put back
            </Button>
          ) : (
            <Button variant="ghost" disabled={busy} onClick={() => void takeDown()}>
              Take down
            </Button>
          )}
          <Button onClick={() => void copy()}>
            {copied ? <Check size={13} /> : <Link2 size={13} />}
            {copied ? "Copied" : "Copy link"}
          </Button>
        </>
      }
    >
      <section className="flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold">Who can open it</h3>
        {page.space_kind === "personal" ? (
          <p className="text-[13px] text-[var(--soft)]">{audienceWords(page)}</p>
        ) : (
          <select
            aria-label="Who can open it"
            className="version-select !h-9 w-full !text-[13px]"
            value={page.audience}
            disabled={busy || page.archived}
            onChange={(e) =>
              void run(() => pagesApi.change(page.page_id, { audience: e.target.value as PageInfo["audience"] }), "Changed who can open it")
            }
          >
            <option value="session">People in {page.space_name}</option>
            <option value="owner">Only you</option>
          </select>
        )}
        {current.map((s) => (
          <ShareRow key={s.share_id} share={s} latest={page.version}>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void end(s)}>
              {s.status === "approved" ? "Stop sharing" : "Withdraw"}
            </Button>
          </ShareRow>
        ))}
        {past.map((s) => (
          <ShareRow key={s.share_id} share={s} latest={page.version} />
        ))}
      </section>

      {!page.archived && !waiting && (
        <section className="flex flex-col gap-2.5">
          <h3 className="text-[13px] font-semibold">Share with others</h3>
          {picked.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {picked.map((t) => (
                <Badge key={t.target} variant="secondary" className="!py-1 !text-[12.5px]">
                  {t.name}
                  <button
                    type="button"
                    className="cursor-pointer"
                    aria-label={`Remove ${t.name}`}
                    onClick={() => setPicked((p) => p.filter((x) => x.target !== t.target))}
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
          {options.length > 0 && picked.length < 20 && (
            <ul className="flex flex-col rounded-[10px] border border-[var(--line)] p-1" aria-label="People and teams">
              {options.map((t) => (
                <li key={t.target}>
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-[var(--hover)]"
                    onClick={() => {
                      setPicked((p) => [...p, t]);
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
          {picked.length > 0 && (
            <>
              <Input
                className="!h-9"
                aria-label="Why they need it"
                placeholder="Why do they need it? (optional)"
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button variant="accent" className="self-start" disabled={busy} onClick={() => void ask()}>
                Ask for approval
              </Button>
            </>
          )}
          <p className="lbl leading-[1.5]">
            {page.never_widens
              ? "This page uses data that is never released, so only people who can already read that data will be able to open it."
              : `Someone else checks version ${version} first. Then they can open it, even without access to the data behind it. Newer versions need a new approval.`}
          </p>
        </section>
      )}

      {(page.opened_by?.length ?? 0) > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-[13px] font-semibold">Opened by</h3>
          <ul className="flex max-h-[150px] flex-col gap-1 overflow-y-auto text-[13px]">
            {page.opened_by!.map((v) => (
              <li key={v.principal_id} className="flex justify-between gap-3">
                <span className="truncate">{v.display_name}</span>
                <span className="lbl shrink-0">{dateTime(v.last_seen_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Modal>
  );
}

function ShareRow({ share, latest, children }: { share: PageShare; latest: number; children?: React.ReactNode }) {
  const status = STATUS[share.status];
  const by = share.decided_by_name && (share.status === "approved" ? `Approved by ${share.decided_by_name}` : share.decided_by_name);
  return (
    <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] px-3 py-2.5" data-testid="page-share">
      <div className="min-w-0 text-[13px] leading-[1.5]">
        <div className="[overflow-wrap:anywhere]">{share.targets.map((t) => t.name).join(", ")}</div>
        <div className="lbl mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant={status.variant}>{status.label}</Badge>
          {share.version !== latest && <span>Version {share.version}</span>}
          {by && <span>{by}</span>}
          {share.status === "declined" && share.decision_reason && <span>“{share.decision_reason}”</span>}
        </div>
      </div>
      {children}
    </div>
  );
}
