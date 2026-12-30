import { useContext } from "react";

import { NavigateContext } from "@/lib/navigate-context";
import type { PageShare } from "@/lib/pages";
import { dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

/** A page that waits for this person's check. It is decided on the page itself, with the page in view. */
export function PageShareInboxCard({ share }: { share: PageShare }) {
  const navigate = useContext(NavigateContext);
  return (
    <div
      className="policy-card flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]"
      data-testid={`page-share-card-${share.share_id}`}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">Page</Badge>
          <strong className="text-[13.5px] [overflow-wrap:anywhere]">{share.title}</strong>
        </div>
        <span className="text-[13px] text-[var(--soft)]">
          {share.requested_by_name} wants to share it with {share.targets.map((t) => t.name).join(", ")}
        </span>
        {share.reason && <span className="text-[13px]">“{share.reason}”</span>}
        <span className="lbl">{dateTime(share.created_at)}</span>
      </div>
      <Button variant="accent" onClick={() => navigate({ view: "page", pageId: share.page_id, shareId: share.share_id })}>
        Check page
      </Button>
    </div>
  );
}
