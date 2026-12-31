import type { Approval } from "@/lib/api";
import type { FeatureChangeRequest } from "@/lib/account/feature-flags";
import type { MemoryChangeRequest, MemoryShare, MemoryGraduationReady } from "@/lib/memories/memory-types";
import type { PageShare } from "@/lib/pages/pages-api";
import type { CalculatorPromotion } from "@/lib/calculators/library-types";
import type { WidgetShare } from "@/lib/widgets/widget-types";
import { ExternalLink } from "lucide-react";
import { WidgetShareInboxCard } from "../board/widgets/WidgetShareInboxCard";
import { PageShareInboxCard } from "../pages/sharing/PageShareInboxCard";
import { ApprovalCard } from "../space/feed/ApprovalCard";
import { Button } from "../ui/Button";
import { MemoryGraduationInboxCard } from "./MemoryGraduationInboxCard";
import { MemoryShareInboxCard } from "./MemoryShareInboxCard";
import { MemoryChangeInboxCard } from "./MemoryChangeInboxCard";
import { CalculatorPromotionInboxCard } from "./CalculatorPromotionInboxCard";
import { FeatureApprovalInboxCard } from "./FeatureApprovalInboxCard";
import { useInboxData } from "./useInboxData";

type ApprovalsSectionProps = {
  onOpenSpace: (spaceId: string) => void;
  onApprovalsChanged: (() => void) | undefined;
  inboxData: ReturnType<typeof useInboxData>;
  approvals: Approval[];
  featureRequests: FeatureChangeRequest[];
  calculatorPromotions: CalculatorPromotion[];
  pageShares: PageShare[];
  widgetShares: WidgetShare[];
  memoryChangeRequests: MemoryChangeRequest[];
  memorySharesPending: MemoryShare[];
  memoryGraduationReady: MemoryGraduationReady[];
  filter: "all" | "approvals";
};
type ApprovalInboxListProps = {
  onOpenSpace: (spaceId: string) => void;
  onApprovalsChanged: (() => void) | undefined;
  approvals: Approval[];
  featureRequests: FeatureChangeRequest[];
  calculatorPromotions: CalculatorPromotion[];
  pageShares: PageShare[];
  widgetShares: WidgetShare[];
  memoryChangeRequests: MemoryChangeRequest[];
  memorySharesPending: MemoryShare[];
  memoryGraduationReady: MemoryGraduationReady[];
  settling: boolean;
  load: () => Promise<void>;
};

type InboxApprovalProps = {
  onOpenSpace: (spaceId: string) => void;
  onApprovalsChanged: (() => void) | undefined;
  settling: boolean;
  load: () => Promise<void>;
  a: Approval;
};

function InboxApproval({ onOpenSpace, onApprovalsChanged, settling, load, a }: InboxApprovalProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <ApprovalCard
        approval={a}
        paused={settling}
        onDecided={() => {
          void load();
          onApprovalsChanged?.();
        }}
      />
      {a.space_id && a.space_name && (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" className="link-btn is-icon-link" onClick={() => onOpenSpace(a.space_id!)}>
            Open {a.space_name} <ExternalLink size={11} />
          </button>
        </div>
      )}
    </div>
  );
}

function ApprovalInboxList({
  onOpenSpace,
  onApprovalsChanged,
  approvals,
  featureRequests,
  calculatorPromotions,
  pageShares,
  widgetShares,
  memoryChangeRequests,
  memorySharesPending,
  memoryGraduationReady,
  settling,
  load,
}: ApprovalInboxListProps) {
  return (
    <div className="inbox-stack">
      {featureRequests.map((fr) => (
        <FeatureApprovalInboxCard
          key={fr.request_id}
          request={fr}
          paused={settling}
          onDecided={() => {
            void load();
            onApprovalsChanged?.();
          }}
        />
      ))}
      {pageShares.map((share) => (
        <PageShareInboxCard key={share.share_id} share={share} />
      ))}
      {widgetShares.map((share) => (
        <WidgetShareInboxCard
          key={share.share_id}
          share={share}
          onDecided={() => {
            void load();
            onApprovalsChanged?.();
          }}
        />
      ))}
      {calculatorPromotions.map((cp) => (
        <CalculatorPromotionInboxCard
          key={cp.request_id}
          promotion={cp}
          paused={settling}
          onDecided={() => {
            void load();
            onApprovalsChanged?.();
          }}
        />
      ))}
      {memoryChangeRequests.map((mr) => (
        <MemoryChangeInboxCard
          key={mr.request_id}
          request={mr}
          paused={settling}
          onDecided={() => {
            void load();
            onApprovalsChanged?.();
          }}
        />
      ))}
      {memorySharesPending.map((sh) => (
        <MemoryShareInboxCard
          key={sh.share_id}
          share={sh}
          paused={settling}
          onDecided={() => {
            void load();
            onApprovalsChanged?.();
          }}
        />
      ))}
      {memoryGraduationReady.map((cand) => (
        <MemoryGraduationInboxCard
          key={cand.memory_id}
          candidate={cand}
          paused={settling}
          onDecided={() => {
            void load();
            onApprovalsChanged?.();
          }}
        />
      ))}
      {approvals.map((a) => (
        <InboxApproval
          key={a.approval_id}
          onOpenSpace={onOpenSpace}
          onApprovalsChanged={onApprovalsChanged}
          settling={settling}
          load={load}
          a={a}
        />
      ))}
    </div>
  );
}

export function ApprovalsSection({
  onOpenSpace,
  onApprovalsChanged,
  inboxData,
  approvals,
  featureRequests,
  calculatorPromotions,
  pageShares,
  widgetShares,
  memoryChangeRequests,
  memorySharesPending,
  memoryGraduationReady,
  filter,
}: ApprovalsSectionProps) {
  const { newCount, setNewCount, settling, load } = inboxData;

  return (
    <section className="inbox-section">
      {filter === "all" && <h2 className="page-sec-title">To approve</h2>}
      {newCount > 0 && (
        <div
          className="safe-note"
          role="status"
          style={{
            marginBottom: 10,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <span>
            {newCount === 1 ? "1 new request" : `${newCount} new requests`}, added at the end of the list.
          </span>
          <Button size="sm" variant="ghost" onClick={() => setNewCount(0)}>
            Dismiss
          </Button>
        </div>
      )}
      <ApprovalInboxList
        onOpenSpace={onOpenSpace}
        onApprovalsChanged={onApprovalsChanged}
        approvals={approvals}
        featureRequests={featureRequests}
        calculatorPromotions={calculatorPromotions}
        pageShares={pageShares}
        widgetShares={widgetShares}
        memoryChangeRequests={memoryChangeRequests}
        memorySharesPending={memorySharesPending}
        memoryGraduationReady={memoryGraduationReady}
        settling={settling}
        load={load}
      />
    </section>
  );
}
