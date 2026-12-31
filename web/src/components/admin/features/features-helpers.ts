import type { FeatureTarget, FeatureChangeRequest } from "@/lib/account/feature-flags";

export const targetLabel = (t: FeatureTarget) =>
  t.label || (t.kind === "owner" ? "Feature owner" : `${t.kind}:${t.id ?? ""}`);
export function summarizeRequest(req: FeatureChangeRequest): string {
  const ds = req.desired_state || {};
  if (req.action === "lift_kill") return "Lift emergency kill switch";
  if (req.action === "enable") return "Enable globally";
  if (req.action === "disable") return "Disable globally";
  if (req.action === "set_rule")
    return `${ds.effect === "deny" ? "Deny" : "Allow"} ${ds.scope_kind}:${ds.scope_id}`;
  if (req.action === "remove_rule") return `Remove ${ds.scope_kind}:${ds.scope_id} rule`;
  return req.action;
}
