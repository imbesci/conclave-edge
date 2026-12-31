import type { GroupedCitation } from "@/lib/format/grouped-citations";
import type { AnswerVerification } from "@/lib/verification/verification-types";
import type { OutdatedSourceNotice } from "./ProofContext";
import { useVerificationActions } from "../shared/verification-shared";

export type ProofErrorNoticeProps = {
  onOpenArtifact: (
    artifactId: string,
    opts?: { page?: number | null; highlight?: string | null; ord?: number | null },
  ) => void;
  outdatedFiles: OutdatedSourceNotice[];
};
export type VerifyingAnswerProps = {
  state: AnswerVerification;
  citedGroups: GroupedCitation[];
  pendingCount: number;
};
export type CheckStatusBannerProps = {
  state: AnswerVerification;
  actions: ReturnType<typeof useVerificationActions>;
};
