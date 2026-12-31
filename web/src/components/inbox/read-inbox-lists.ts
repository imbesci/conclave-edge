import type { FeatureChangeRequest } from "@/lib/account/feature-flags";
import type { InboxData, InboxAlert } from "@/lib/api";
import type { CalculatorPromotion } from "@/lib/calculators/library-types";
import type { MemoryChangeRequest, MemoryShare, MemoryGraduationReady } from "@/lib/memories/memory-types";
import type { PageShare } from "@/lib/pages/pages-api";

export function readInboxLists(data: InboxData | undefined) {
  const approvals = data?.approvals ?? [];
  const featureRequests: FeatureChangeRequest[] = data?.feature_requests ?? [];
  const calculatorPromotions: CalculatorPromotion[] = data?.calculator_promotions ?? [];
  const pageShares: PageShare[] = data?.page_shares ?? [];
  const widgetShares = data?.widget_shares ?? [];
  const memoryChangeRequests: MemoryChangeRequest[] = data?.memory_change_requests ?? [];
  const memorySharesPending: MemoryShare[] = data?.memory_shares_pending ?? [];
  const memoryGraduationReady: MemoryGraduationReady[] = data?.memory_graduation_ready ?? [];
  const alerts: InboxAlert[] = data?.alerts ?? [];
  const mentions = data?.mentions ?? [];
  const approvalTotal =
    approvals.length +
    featureRequests.length +
    calculatorPromotions.length +
    pageShares.length +
    widgetShares.length +
    memoryChangeRequests.length +
    memorySharesPending.length +
    memoryGraduationReady.length;
  const questions = data?.questions ?? [];
  const openQuestions = questions.filter((q) => q.status === "pending").length;
  const totalCount = approvalTotal + questions.length + alerts.length + mentions.length;
  return {
    approvals,
    featureRequests,
    calculatorPromotions,
    pageShares,
    widgetShares,
    memoryChangeRequests,
    memorySharesPending,
    memoryGraduationReady,
    alerts,
    mentions,
    approvalTotal,
    questions,
    openQuestions,
    totalCount,
  };
}
