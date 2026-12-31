import { Sliders } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { type Division, type Space } from "@/lib/api";
import {
  featureFlagsApi,
  type FeatureCatalogResponse,
  type FeatureChangeRequest,
  type FeatureFlagItem,
  type PrivateRoomPolicy,
} from "@/lib/account/feature-flags";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { AdminFilterBar } from "../shared/AdminPrimitives";
import { AdminDetailsBox } from "../shared/AdminFields";
import { AdminCard } from "../shared/AdminCard";
import { summarizeRequest } from "./features-helpers";
import { useFeatureFilters } from "./useFeatureFilters";
import { useKillSwitches } from "./useKillSwitches";
import { PendingFeatureApprovals } from "./PendingFeatureApprovals";
import { FeatureList } from "./FeatureList";
import { KillSwitchModal } from "./KillSwitchModal";
import { RuleRequestModal } from "./RuleRequestModal";
import { GovernanceModal } from "./GovernanceModal";

type AdminFeaturesTabProps = {
  divisions: Division[];
  spaces: Space[];
  onChanged?: () => void;
  onApprovalsChanged?: () => void;
};

const CATEGORY_LABELS: Record<string, string> = {
  all: "All",
  workspaces: "Workspaces",
  room_tools: "Documents & sandbox",
  automations: "Automations & briefings",
  ai_controls: "AI & quality",
  integrations: "Sign-off & integrations",
};

type PrivateRoomPolicyCardProps = {
  catalog: FeatureCatalogResponse;
  busyKey: string | null;
  setFirmPrivateRoomPolicy: (policy: PrivateRoomPolicy) => void;
};

function PrivateRoomPolicyCard({ catalog, busyKey, setFirmPrivateRoomPolicy }: PrivateRoomPolicyCardProps) {
  return (
    <AdminCard as="div">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-[1_1_240px]">
          <strong className="flex items-center gap-1.5 text-[13.5px]">
            <Sliders size={14} /> Private rooms with mixed entitlements
          </strong>
          <p className="lbl mt-[3px] mb-0">
            Choose how in-room features behave when room members have different flags. Can also be overridden
            per feature.
          </p>
        </div>
        <div className="seg max-w-full" role="group" aria-label="Private room mixed-entitlement policy">
          {(["acting_user", "intersection"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={cn(catalog.settings.private_room_policy === mode && "on")}
              disabled={!catalog.can_govern || busyKey === "__settings__"}
              onClick={() => setFirmPrivateRoomPolicy(mode)}
            >
              {mode === "acting_user" ? (
                "Acting user's flags"
              ) : (
                <span>
                  Room intersection<span className="max-sm:hidden"> (all members)</span>
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </AdminCard>
  );
}

type FeatureFilterBarProps = {
  featureFilters: ReturnType<typeof useFeatureFilters>;
};

function FeatureFilterBar({ featureFilters }: FeatureFilterBarProps) {
  const { search, setSearch, category, setCategory } = featureFilters;

  return (
    <AdminFilterBar
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Filter features…"
      searchAriaLabel="Filter features"
      filters={
        <div className="seg" role="group" aria-label="Feature category">
          {Object.entries(CATEGORY_LABELS).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={cn(category === id && "on")}
              onClick={() => setCategory(id)}
            >
              {label}
            </button>
          ))}
        </div>
      }
    />
  );
}

type FeatureSettingsProps = {
  props: AdminFeaturesTabProps;
  catalog: FeatureCatalogResponse;
  reloadAll: () => Promise<void>;
  featureFilters: ReturnType<typeof useFeatureFilters>;
  killSwitches: ReturnType<typeof useKillSwitches>;
  decideRequest: (req: FeatureChangeRequest, allow: boolean) => Promise<void>;
  ruleModal: FeatureFlagItem | null;
  setRuleModal: Dispatch<SetStateAction<FeatureFlagItem | null>>;
  govModal: FeatureFlagItem | null;
  setGovModal: Dispatch<SetStateAction<FeatureFlagItem | null>>;
};

type FeatureChangeHistoryProps = { recentRequests: FeatureChangeRequest[] };

function FeatureChangeHistory({ recentRequests }: FeatureChangeHistoryProps) {
  return (
    <AdminDetailsBox summary={`Recent feature change history (${recentRequests.length})`}>
      <div className="mt-2 flex flex-col gap-1.5">
        {recentRequests.map((r) => (
          <div key={r.request_id} className="flex flex-wrap justify-between gap-2">
            <span>
              <strong>{r.feature_name || r.feature_key}</strong> — {summarizeRequest(r)}
              {r.reverted_at ? " (reverted)" : ""}
            </span>
            <span className="lbl">
              {r.status} · {r.requested_by} · {dateTime(r.created_at)}
            </span>
          </div>
        ))}
      </div>
    </AdminDetailsBox>
  );
}

function FeatureSettings({
  props,
  catalog,
  reloadAll,
  featureFilters,
  killSwitches,
  decideRequest,
  ruleModal,
  setRuleModal,
  govModal,
  setGovModal,
}: FeatureSettingsProps) {
  const { divisions, spaces, onApprovalsChanged } = props;
  const { busyKey, filteredFeatures, pendingRequests, recentRequests, setFirmPrivateRoomPolicy } =
    featureFilters;
  const { executeKillSwitch, killModal, setKillModal, refreshStaleApproval } = killSwitches;
  return (
    <div className="flex flex-col gap-4" data-testid="admin-features-tab">
      <PrivateRoomPolicyCard
        catalog={catalog}
        busyKey={busyKey}
        setFirmPrivateRoomPolicy={setFirmPrivateRoomPolicy}
      />

      {pendingRequests.length > 0 && (
        <PendingFeatureApprovals
          onApprovalsChanged={onApprovalsChanged}
          reloadAll={reloadAll}
          featureFilters={featureFilters}
          refreshStaleApproval={refreshStaleApproval}
          decideRequest={decideRequest}
        />
      )}

      <FeatureFilterBar featureFilters={featureFilters} />

      <FeatureList
        catalog={catalog}
        busyKey={busyKey}
        filteredFeatures={filteredFeatures}
        killSwitches={killSwitches}
        setRuleModal={setRuleModal}
        setGovModal={setGovModal}
      />

      {recentRequests.length > 0 && <FeatureChangeHistory recentRequests={recentRequests} />}

      {ruleModal && (
        <RuleRequestModal
          feature={ruleModal}
          divisions={divisions}
          spaces={spaces}
          groups={catalog.groups}
          onClose={() => setRuleModal(null)}
          onDone={() => {
            setRuleModal(null);
            void reloadAll();
          }}
        />
      )}
      {govModal && (
        <GovernanceModal
          feature={govModal}
          roles={catalog.roles}
          groups={catalog.groups}
          onClose={() => setGovModal(null)}
          onDone={() => {
            setGovModal(null);
            void reloadAll();
          }}
        />
      )}
      {killModal && (
        <KillSwitchModal
          feature={killModal}
          onClose={() => setKillModal(null)}
          onConfirm={(reason) => {
            const target = killModal;
            setKillModal(null);
            void executeKillSwitch(target, true, reason);
          }}
        />
      )}
    </div>
  );
}

export function AdminFeaturesTab(props: AdminFeaturesTabProps) {
  const { onChanged, onApprovalsChanged } = props;
  const [catalog, setCatalog] = useState<FeatureCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      setCatalog(await featureFlagsApi.catalog());
    } catch (err) {
      toast.error((err as Error).message || "Could not load feature flags");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);
  const reloadAll = useCallback(async () => {
    await load();
    onChanged?.();
  }, [load, onChanged]);
  const featureFilters = useFeatureFilters(catalog, reloadAll);
  const { runBusy } = featureFilters;
  const killSwitches = useKillSwitches(onApprovalsChanged, reloadAll, runBusy);
  const { refreshStaleApproval } = killSwitches;
  const decideRequest = (req: FeatureChangeRequest, allow: boolean) =>
    runBusy(
      req.request_id,
      async () => {
        const res = await featureFlagsApi.decideRequest(req.request_id, allow);
        if (!allow) toast.success("Request declined");
        else if (res.applied) toast.success(`Approved & applied to ${req.feature_name || req.feature_key}`);
        else toast.success("Stage approved — advanced to next approver");
        await reloadAll();
        onApprovalsChanged?.();
      },
      "Could not record decision",
      refreshStaleApproval,
    );
  const [ruleModal, setRuleModal] = useState<FeatureFlagItem | null>(null);
  const [govModal, setGovModal] = useState<FeatureFlagItem | null>(null);
  if (loading && !catalog) return <div className="lbl">Loading feature flags…</div>;
  if (!catalog) return <div className="alert-box">Could not load feature flag catalog.</div>;
  return (
    <FeatureSettings
      props={props}
      catalog={catalog}
      reloadAll={reloadAll}
      featureFilters={featureFilters}
      killSwitches={killSwitches}
      decideRequest={decideRequest}
      ruleModal={ruleModal}
      setRuleModal={setRuleModal}
      govModal={govModal}
      setGovModal={setGovModal}
    />
  );
}
