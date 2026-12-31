import type { InboxAlert, InboxData } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";

export type InboxFilter = "all" | "approvals" | "questions" | "alerts" | "mentions";
export type InboxFiltersProps = {
  alerts: InboxAlert[];
  mentions: {
    message_id: string;
    space_id: string;
    space_name: string;
    author: string;
    author_name: string;
    text: string;
    created_at: string;
  }[];
  approvalTotal: number;
  openQuestions: number;
  totalCount: number;
  filter: InboxFilter;
  setFilter: Dispatch<SetStateAction<InboxFilter>>;
};
export type InboxLoadProblemProps = { data: InboxData | undefined; load: () => Promise<void> };
