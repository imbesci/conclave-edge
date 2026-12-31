import { Check, Link2 } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/interface/confirm";
import {
  audienceWords,
  pageLink,
  pagesApi,
  type PageInfo,
  type PageShare,
  type ShareTarget,
} from "@/lib/pages/pages-api";
import { dateTime } from "@/lib/format/times";
import { AudiencePicker, ShareRow } from "../../share/AudiencePicker";
import { Modal } from "../../ui/Modal";
import { Input } from "../../ui/Input";
import { Button } from "../../ui/Button";

const loadTeams = () => pagesApi.teams();

function usePageShareActions(
  page: PageInfo,
  version: number,
  onChanged: () => Promise<void>,
  setBusy: Dispatch<SetStateAction<boolean>>,
) {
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
  const [picked, setPicked] = useState<ShareTarget[]>([]);
  const [reason, setReason] = useState("");
  const ask = async () => {
    const targets = picked.map((t) => t.target);
    if (
      await run(
        () => pagesApi.share(page.page_id, { version, targets, reason: reason.trim() }),
        "Sent for approval",
      )
    ) {
      setPicked([]);
      setReason("");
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
    if (yes)
      await run(() => pagesApi.endShare(share.share_id), live ? "No longer shared" : "Request withdrawn");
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
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pageLink(page.page_id));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy the link.");
    }
  };
  return { run, picked, setPicked, reason, setReason, ask, end, takeDown, copied, copy };
}

type PageAccessSectionProps = {
  page: PageInfo;
  busy: boolean;
  run: (what: () => Promise<unknown>, done: string) => Promise<boolean>;
  end: (share: PageShare) => Promise<void>;
  versionNote: (s: PageShare) => string;
  current: PageShare[];
  past: PageShare[];
};

function PageAccessSection({ page, busy, run, end, versionNote, current, past }: PageAccessSectionProps) {
  return (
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
            void run(
              () => pagesApi.change(page.page_id, { audience: e.target.value as PageInfo["audience"] }),
              "Changed who can open it",
            )
          }
        >
          <option value="session">People in {page.space_name}</option>
          <option value="owner">Only you</option>
        </select>
      )}
      {current.map((s) => (
        <ShareRow key={s.share_id} share={s} note={versionNote(s)}>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void end(s)}>
            {s.status === "approved" ? "Stop sharing" : "Withdraw"}
          </Button>
        </ShareRow>
      ))}
      {past.map((s) => (
        <ShareRow key={s.share_id} share={s} note={versionNote(s)} />
      ))}
    </section>
  );
}

type PageSharingFormProps = {
  page: PageInfo;
  version: number;
  busy: boolean;
  picked: ShareTarget[];
  setPicked: Dispatch<SetStateAction<ShareTarget[]>>;
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  ask: () => Promise<void>;
};

function PageSharingForm({
  page,
  version,
  busy,
  picked,
  setPicked,
  reason,
  setReason,
  ask,
}: PageSharingFormProps) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="text-[13px] font-semibold">Share with others</h3>
      <AudiencePicker load={loadTeams} picked={picked} onPick={setPicked} except={page.owner_id} />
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
  );
}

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
  const [busy, setBusy] = useState(false);
  const { run, picked, setPicked, reason, setReason, ask, end, takeDown, copied, copy } = usePageShareActions(
    page,
    version,
    onChanged,
    setBusy,
  );
  const shares = page.shares ?? [];
  const versionNote = (s: PageShare) => (s.version === page.version ? "" : `Version ${s.version}`);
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
            <Button
              disabled={busy}
              onClick={() =>
                void run(() => pagesApi.change(page.page_id, { archived: false }), "Page is back")
              }
            >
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
      <PageAccessSection
        page={page}
        busy={busy}
        run={run}
        end={end}
        versionNote={versionNote}
        current={current}
        past={past}
      />

      {!page.archived && !waiting && (
        <PageSharingForm
          page={page}
          version={version}
          busy={busy}
          picked={picked}
          setPicked={setPicked}
          reason={reason}
          setReason={setReason}
          ask={ask}
        />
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
