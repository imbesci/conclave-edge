import type { InboxMention } from "@/lib/api/types/inbox";
import type { InboxAlert, InboxData } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";

export type InboxFilter = "all" | "approvals" | "questions" | "alerts" | "mentions";
export type InboxFiltersProps = {
  alerts: InboxAlert[];
  mentions: InboxMention[];
  approvalTotal: number;
  openQuestions: number;
  totalCount: number;
  filter: InboxFilter;
  setFilter: Dispatch<SetStateAction<InboxFilter>>;
};
export type InboxLoadProblemProps = { data: InboxData | undefined; load: () => Promise<void> };
