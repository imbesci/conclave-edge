import type { Dispatch, SetStateAction } from "react";
import { Button } from "../ui/Button";
import type { InboxData } from "@/lib/api";
import { Inbox } from "lucide-react";
import { InboxLoadProblem } from "./InboxLoadProblem";

type InboxTruncatedNoteProps = {
  settledNotice: string;
  setSettledNotice: Dispatch<SetStateAction<string | null>>;
};
export function InboxTruncatedNote({ settledNotice, setSettledNotice }: InboxTruncatedNoteProps) {
  return (
    <div
      className="safe-note"
      role="status"
      style={{
        marginBottom: 14,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
      }}
    >
      <span>{settledNotice}</span>
      <Button size="sm" variant="ghost" onClick={() => setSettledNotice(null)}>
        Dismiss
      </Button>
    </div>
  );
}
type InboxNoticesProps = {
  data: InboxData | undefined;
  loading: boolean;
  loadFailed: boolean;
  load: () => Promise<void>;
  settledNotice: string | null;
  setSettledNotice: Dispatch<SetStateAction<string | null>>;
  totalCount: number;
};
export function InboxNotices({
  data,
  loading,
  loadFailed,
  load,
  settledNotice,
  setSettledNotice,
  totalCount,
}: InboxNoticesProps) {
  return (
    <>
      {settledNotice && (
        <InboxTruncatedNote settledNotice={settledNotice} setSettledNotice={setSettledNotice} />
      )}

      {loading && !data && <div className="lbl">Loading inbox…</div>}

      {loadFailed && <InboxLoadProblem data={data} load={load} />}

      {!loading && data && totalCount === 0 && (
        <div className="page-empty">
          <Inbox size={22} />
          <h2>All caught up</h2>
          <p>Approvals, questions, alerts, and mentions show up here.</p>
        </div>
      )}
    </>
  );
}
