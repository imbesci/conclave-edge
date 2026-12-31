import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { FeatureCatalogResponse, FeatureFlagItem } from "@/lib/account/feature-flags";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { Plus, Power, Settings2, ShieldAlert, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { AdminCard } from "../shared/AdminCard";
import { targetLabel } from "./features-helpers";
import { useKillSwitches } from "./useKillSwitches";

type FeatureListProps = {
  catalog: FeatureCatalogResponse;
  busyKey: string | null;
  filteredFeatures: FeatureFlagItem[];
  killSwitches: ReturnType<typeof useKillSwitches>;
  setRuleModal: Dispatch<SetStateAction<FeatureFlagItem | null>>;
  setGovModal: Dispatch<SetStateAction<FeatureFlagItem | null>>;
};
type FeatureRowProps = {
  catalog: FeatureCatalogResponse;
  setRuleModal: Dispatch<SetStateAction<FeatureFlagItem | null>>;
  setGovModal: Dispatch<SetStateAction<FeatureFlagItem | null>>;
  toggleKillSwitch: (f: FeatureFlagItem) => Promise<void>;
  quickToggleGlobal: (f: FeatureFlagItem) => Promise<void>;
  f: FeatureFlagItem;
  isBusy: boolean;
  stageSummary: string;
};

function FeatureRow({
  catalog,
  setRuleModal,
  setGovModal,
  toggleKillSwitch,
  quickToggleGlobal,
  f,
  isBusy,
  stageSummary,
}: FeatureRowProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex flex-[1_1_320px] flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-[13.5px]">{f.display_name}</strong>
          <code className="text-[11px] text-[var(--muted-text)]">{f.feature_key}</code>
          {f.kill_switched ? (
            <Badge variant="destructive">Kill-switched</Badge>
          ) : f.default_enabled ? (
            <Badge variant="success">Default ON</Badge>
          ) : (
            <Badge variant="outline">Default OFF</Badge>
          )}
          {f.private_room_policy && (
            <Badge variant="secondary">
              Rooms: {f.private_room_policy === "intersection" ? "Intersection" : "Acting user"}
            </Badge>
          )}
        </div>
        <p className="lbl m-0">{f.description}</p>
        <div className="lbl mt-0.5 flex flex-wrap gap-2.5">
          <span>Owners: {f.owners.map(targetLabel).join(", ") || "None"}</span>
          <span>· Approval: {stageSummary}</span>
          {f.kill_switched && f.kill_reason && (
            <span className="text-[var(--alert-ink)]">· Killed: {f.kill_reason}</span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="outline" disabled={isBusy} onClick={() => void quickToggleGlobal(f)}>
          <Power size={12} /> {f.default_enabled ? "Disable globally" : "Enable globally"}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setRuleModal(f)}>
          <Plus size={12} /> Scoped rule
        </Button>
        {catalog.can_govern && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setGovModal(f)}
            title="Configure owners & approval workflow"
          >
            <Settings2 size={13} /> Owners &amp; rules
          </Button>
        )}
        {f.can_kill && (
          <Button
            size="sm"
            variant={f.kill_switched ? "accent" : "ghost"}
            disabled={isBusy}
            onClick={() => void toggleKillSwitch(f)}
            title={f.kill_switched ? "Lift emergency kill switch" : "Instant emergency kill switch"}
          >
            <ShieldAlert size={13} /> {f.kill_switched ? "Lift kill" : "Kill"}
          </Button>
        )}
      </div>
    </div>
  );
}

export function FeatureList({
  catalog,
  busyKey,
  filteredFeatures,
  killSwitches,
  setRuleModal,
  setGovModal,
}: FeatureListProps) {
  const { toggleKillSwitch, quickToggleGlobal, removeRule } = killSwitches;

  return (
    <div className="flex flex-col gap-2.5">
      {filteredFeatures.map((f) => {
        const isBusy = busyKey === f.feature_key;
        const stageSummary =
          f.approval_policy.enable_stages.length === 0
            ? "Direct toggle (no approval)"
            : f.approval_policy.enable_stages.map(targetLabel).join(" → ");
        return (
          <AdminCard
            key={f.feature_key}
            as="div"
            data-testid={`feature-row-${f.feature_key}`}
            className={cn(f.kill_switched && "border-[var(--alert-line)]")}
          >
            <FeatureRow
              catalog={catalog}
              setRuleModal={setRuleModal}
              setGovModal={setGovModal}
              toggleKillSwitch={toggleKillSwitch}
              quickToggleGlobal={quickToggleGlobal}
              f={f}
              isBusy={isBusy}
              stageSummary={stageSummary}
            />
            {f.rules.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-t border-[var(--line)] pt-1.5">
                {f.rules.map((r) => (
                  <span
                    key={r.rule_id}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] px-2 py-[3px] text-[12px]",
                      r.effect === "deny" ? "bg-[var(--alert-bg)]" : "bg-[var(--surface-subtle)]",
                    )}
                  >
                    <strong>{r.effect === "deny" ? "Deny" : "Allow"}</strong>
                    <span>
                      {r.scope_kind}:{r.scope_id}
                    </span>
                    {r.expires_at && <span className="lbl">until {dateTime(r.expires_at)}</span>}
                    <button
                      type="button"
                      className="icon-tiny"
                      aria-label={`Remove ${r.scope_kind}:${r.scope_id} rule`}
                      disabled={busyKey === `${f.feature_key}:${r.scope_kind}:${r.scope_id}`}
                      onClick={() => void removeRule(f, r.scope_kind, r.scope_id)}
                    >
                      <Trash2 size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </AdminCard>
        );
      })}
    </div>
  );
}
