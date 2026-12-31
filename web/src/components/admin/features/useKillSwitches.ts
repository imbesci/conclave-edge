import { confirmDialog } from "@/lib/interface/confirm";
import { type FeatureFlagItem, featureFlagsApi } from "@/lib/account/feature-flags";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

type UseFeatureSwitchesOptions = {
  onApprovalsChanged: (() => void) | undefined;
  reloadAll: () => Promise<void>;
  runBusy: (
    key: string,
    fn: () => Promise<void>,
    errMsg: string,
    onStale?: () => Promise<void> | void,
  ) => Promise<void>;
  executeKillSwitch: (f: FeatureFlagItem, nextKilled: boolean, reason: string) => Promise<void>;
  setKillModal: Dispatch<SetStateAction<FeatureFlagItem | null>>;
};

function useFeatureSwitches({
  onApprovalsChanged,
  reloadAll,
  runBusy,
  executeKillSwitch,
  setKillModal,
}: UseFeatureSwitchesOptions) {
  const toggleKillSwitch = async (f: FeatureFlagItem) => {
    if (!f.kill_switched) return setKillModal(f);
    const ok = await confirmDialog({
      title: `Lift kill switch for "${f.display_name}"?`,
      body: "If this feature requires approval stages, a Temporal approval request will be started.",
      confirm: "Lift kill switch",
    });
    if (ok) await executeKillSwitch(f, false, "Lift emergency kill switch");
  };
  const quickToggleGlobal = async (f: FeatureFlagItem) => {
    const action = f.default_enabled ? "disable" : "enable";
    if (
      action === "disable" &&
      !(await confirmDialog({
        title: `Disable "${f.display_name}" globally?`,
        body: "This immediately hides the feature across the firm (unless overridden by a narrower Allow rule).",
        confirm: "Disable globally",
        danger: true,
      }))
    )
      return;
    await runBusy(
      f.feature_key,
      async () => {
        const res = await featureFlagsApi.createRequest({
          feature_key: f.feature_key,
          action,
          reason: `${action === "enable" ? "Enable" : "Disable"} ${f.display_name} globally`,
        });
        toast.success(
          res.applied
            ? `${f.display_name} ${action === "enable" ? "enabled" : "disabled"} immediately`
            : `Approval workflow started to ${action} ${f.display_name}`,
        );
        await reloadAll();
      },
      "Could not submit feature change",
    );
  };
  const removeRule = (
    f: FeatureFlagItem,
    scopeKind: FeatureFlagItem["rules"][number]["scope_kind"],
    scopeId: string,
  ) =>
    runBusy(
      `${f.feature_key}:${scopeKind}:${scopeId}`,
      async () => {
        const res = await featureFlagsApi.createRequest({
          feature_key: f.feature_key,
          action: "remove_rule",
          scope_kind: scopeKind,
          scope_id: scopeId,
          reason: `Remove ${scopeKind}:${scopeId} override`,
        });
        toast.success(
          res.applied ? "Override removed immediately" : "Approval workflow started to remove override",
        );
        await reloadAll();
      },
      "Could not remove rule",
    );
  const refreshStaleApproval = async () => {
    await reloadAll();
    onApprovalsChanged?.();
  };
  return { toggleKillSwitch, quickToggleGlobal, removeRule, refreshStaleApproval };
}

export function useKillSwitches(
  onApprovalsChanged: (() => void) | undefined,
  reloadAll: () => Promise<void>,
  runBusy: (
    key: string,
    fn: () => Promise<void>,
    errMsg: string,
    onStale?: () => Promise<void> | void,
  ) => Promise<void>,
) {
  const executeKillSwitch = (f: FeatureFlagItem, nextKilled: boolean, reason: string) =>
    runBusy(
      f.feature_key,
      async () => {
        const res = await featureFlagsApi.kill(f.feature_key, nextKilled, reason);
        toast.success(
          res.applied
            ? nextKilled
              ? `Kill switch activated for ${f.display_name}`
              : `Kill switch lifted for ${f.display_name}`
            : `Submitted approval request to lift kill switch for ${f.display_name}`,
        );
        await reloadAll();
      },
      "Could not toggle kill switch",
    );
  const [killModal, setKillModal] = useState<FeatureFlagItem | null>(null);
  const { toggleKillSwitch, quickToggleGlobal, removeRule, refreshStaleApproval } = useFeatureSwitches({
    onApprovalsChanged,
    reloadAll,
    runBusy,
    executeKillSwitch,
    setKillModal,
  });
  return {
    executeKillSwitch,
    killModal,
    setKillModal,
    toggleKillSwitch,
    quickToggleGlobal,
    removeRule,
    refreshStaleApproval,
  };
}
