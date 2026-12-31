import type { SpaceDetail, Approval } from "@/lib/api";

export const ASIDE_WIDTH_KEY = "conclave.asideWidth";

export type AsideTab = "overview" | "files" | "runs";
export type PendingApprovalsSectionProps = {
  space: SpaceDetail;
  onApprovalsChanged: () => void;
  pendingApprovals: Approval[];
};
