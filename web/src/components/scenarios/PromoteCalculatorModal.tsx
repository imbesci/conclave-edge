import { Bot, CheckCircle2, Send, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import type { Space } from "@/lib/api";
import {
  calculatorLibraryApi,
  type LibraryCalculatorSummary,
  type PromotionScope,
} from "@/lib/scenarios";
import { Badge, Button, Input } from "../ui/primitives";

import "./scenarios.css";

export function PromoteCalculatorModal({
  calculator,
  requestKind = "publish",
  spaces,
  divisions,
  groups,
  agentsEnabled,
  onClose,
  onSubmitted,
}: {
  calculator: LibraryCalculatorSummary;
  requestKind?: "publish" | "update" | "enable_discovery";
  spaces: Space[];
  divisions: { division_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
  agentsEnabled: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const sharedSpaces = spaces.filter((s) => s.member && !s.archived_at && s.kind !== "personal");
  const isEnableDiscovery = requestKind === "enable_discovery";
  const initialScope: PromotionScope = isEnableDiscovery
    ? ((calculator.scope === "personal" ? "division" : calculator.scope) as PromotionScope)
    : divisions.length > 0
      ? "division"
      : groups.length > 0
        ? "group"
        : sharedSpaces.length > 0
          ? "space"
          : "global";

  const [targetScope, setTargetScope] = useState<PromotionScope>(initialScope);
  const [targetDivisionId, setTargetDivisionId] = useState(
    calculator.division_id || divisions[0]?.division_id || "",
  );
  const [targetGroupId, setTargetGroupId] = useState(
    calculator.group_id || groups[0]?.group_id || "",
  );
  const [targetSpaceId, setTargetSpaceId] = useState(
    calculator.space_id || sharedSpaces[0]?.space_id || "",
  );
  const [targetSlug, setTargetSlug] = useState(calculator.slug);
  const [whenToUse, setWhenToUse] = useState(calculator.when_to_use || "");
  const [desiredDiscoverable, setDesiredDiscoverable] = useState(
    isEnableDiscovery ? true : calculator.agent_discoverable,
  );
  const [rationale, setRationale] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const canSubmit =
    !submitting &&
    Boolean(targetSlug.trim()) &&
    (targetScope === "global" ||
      (targetScope === "division" && Boolean(targetDivisionId)) ||
      (targetScope === "group" && Boolean(targetGroupId)) ||
      (targetScope === "space" && Boolean(targetSpaceId)));

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const res = await calculatorLibraryApi.promote(calculator.calc_id, {
        request_kind: requestKind,
        target_scope: targetScope,
        ...(targetScope === "division" ? { target_division_id: targetDivisionId } : {}),
        ...(targetScope === "group" ? { target_group_id: targetGroupId } : {}),
        ...(targetScope === "space" ? { target_space_id: targetSpaceId } : {}),
        target_slug: targetSlug.trim().toLowerCase(),
        desired_agent_discoverable: desiredDiscoverable,
        when_to_use: whenToUse.trim(),
        rationale: rationale.trim(),
      });
      if (res.applied) {
        toast.success(`Published "${calculator.title}" to ${res.request.target_scope_label}`);
      } else {
        toast.success(
          `Submitted "${calculator.title}" for approval (${res.request.target_scope_label})`,
        );
      }
      onSubmitted();
      onClose();
    } catch (err) {
      toast.error((err as Error).message || "Could not submit promotion request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Share calculator for approval"
      data-testid="promote-calculator-modal"
      onClick={onClose}
    >
      <div
        className="dialog"
        style={{ width: "min(540px, calc(100vw - 24px))", maxHeight: "90vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <ShieldCheck size={16} style={{ color: "var(--brand-accent)" }} />
            <strong style={{ fontSize: 15 }}>
              {isEnableDiscovery
                ? "Request agent discovery approval"
                : "Share calculator to broader audience"}
            </strong>
          </div>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </Button>
        </div>

        <p className="lbl" style={{ marginTop: 6, lineHeight: 1.45 }}>
          {isEnableDiscovery
            ? `Enabling agent discovery on "${calculator.title}" (${calculator.scope_label}) goes through the approval workflow so reviewers confirm when agents should invoke it.`
            : `Submits a frozen snapshot of "${calculator.title}" (v${calculator.active_version}) into the Temporal approval flow. Reviewers inspect the exact formulas and test cases; your personal draft stays private.`}
        </p>

        <div className="sc-modal-fields">
          {!isEnableDiscovery && (
            <>
              <div className="sc-field">
                <label htmlFor="promo-scope">Target audience</label>
                <select
                  id="promo-scope"
                  className="sc-select"
                  value={targetScope}
                  onChange={(e) => setTargetScope(e.target.value as PromotionScope)}
                >
                  {divisions.length > 0 && <option value="division">Division</option>}
                  {groups.length > 0 && <option value="group">Group (ACG)</option>}
                  {sharedSpaces.length > 0 && <option value="space">Single shared space</option>}
                  <option value="global">Firm-wide (Global)</option>
                </select>
              </div>

              {targetScope === "division" && (
                <div className="sc-field">
                  <label htmlFor="promo-division">Division</label>
                  <select
                    id="promo-division"
                    className="sc-select"
                    value={targetDivisionId}
                    onChange={(e) => setTargetDivisionId(e.target.value)}
                  >
                    {divisions.map((d) => (
                      <option key={d.division_id} value={d.division_id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {targetScope === "group" && (
                <div className="sc-field">
                  <label htmlFor="promo-group">Group</label>
                  <select
                    id="promo-group"
                    className="sc-select"
                    value={targetGroupId}
                    onChange={(e) => setTargetGroupId(e.target.value)}
                  >
                    {groups.map((g) => (
                      <option key={g.group_id} value={g.group_id}>
                        {g.display_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {targetScope === "space" && (
                <div className="sc-field">
                  <label htmlFor="promo-space">Shared space</label>
                  <select
                    id="promo-space"
                    className="sc-select"
                    value={targetSpaceId}
                    onChange={(e) => setTargetSpaceId(e.target.value)}
                  >
                    {sharedSpaces.map((sp) => (
                      <option key={sp.space_id} value={sp.space_id}>
                        {sp.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="sc-field">
                <label htmlFor="promo-slug">Published slug (how agents &amp; users reference it)</label>
                <Input
                  id="promo-slug"
                  value={targetSlug}
                  onChange={(e) => setTargetSlug(e.target.value)}
                  placeholder="e.g. fund-iv-carry-waterfall"
                  maxLength={48}
                />
                <span className="lbl" style={{ fontSize: 11.5 }}>
                  If this slug already exists at the target scope, approval publishes a new version.
                </span>
              </div>
            </>
          )}

          <div
            style={{
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "10px 12px",
              display: "flex",
              flexDirection: "column",
              gap: 8,
              background: "var(--bg-elevated, var(--card))",
            }}
          >
            <label
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                cursor: isEnableDiscovery ? "default" : "pointer",
                fontSize: 13,
                fontWeight: 550,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Bot size={14} style={{ color: "var(--brand-accent)" }} />
                Discoverable by agents once approved
              </span>
              <input
                type="checkbox"
                checked={desiredDiscoverable}
                disabled={isEnableDiscovery}
                onChange={(e) => setDesiredDiscoverable(e.target.checked)}
              />
            </label>
            {!agentsEnabled && desiredDiscoverable && (
              <span className="lbl" style={{ fontSize: 11.5 }}>
                Note: &ldquo;Agent calculator use &amp; discovery&rdquo; is currently disabled by your admin; once enabled, agents will discover this calculator automatically.
              </span>
            )}
            <div className="sc-field">
              <label htmlFor="promo-when">When should agents use this calculator?</label>
              <Input
                id="promo-when"
                value={whenToUse}
                onChange={(e) => setWhenToUse(e.target.value)}
                placeholder="e.g. Use whenever calculating adjusted EBITDA or covenant headroom for Credit funds"
                maxLength={400}
              />
            </div>
          </div>

          <div className="sc-field">
            <label htmlFor="promo-rationale">Rationale for reviewers</label>
            <textarea
              id="promo-rationale"
              rows={3}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder="Explain what this methodology computes, how it differs from generic formulas, and how you verified it…"
              maxLength={1000}
              style={{
                borderRadius: 6,
                border: "1px solid var(--input)",
                background: "var(--card)",
                color: "var(--text)",
                padding: "8px 10px",
                fontSize: 12.5,
                fontFamily: "inherit",
              }}
            />
          </div>

          {calculator.test_cases_count > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <CheckCircle2 size={14} style={{ color: "var(--ok-ink)" }} />
              <span className="lbl">
                {calculator.test_cases_count} golden test {calculator.test_cases_count === 1 ? "case" : "cases"} will be verified on submission.
              </span>
            </div>
          )}

          {targetScope === "global" && (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <Badge variant="outline">Governed firm-wide review</Badge>
              <span className="lbl" style={{ fontSize: 11.5 }}>
                Routed through your organization&apos;s configured firm-wide approval policy (default: Platform admin → Compliance).
              </span>
            </div>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="accent" disabled={!canSubmit} onClick={() => void handleSubmit()}>
            <Send size={13} />
            {submitting ? "Submitting…" : "Submit for approval"}
          </Button>
        </div>
      </div>
    </div>
  );
}
