import { ChevronUp, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useAnswerChecks } from "@/lib/account/feature-flags";
import { cn } from "@/lib/utils";
import { useRoomVerificationSetting } from "@/lib/verification/use-room-verification-setting";
import { MODE_LABELS } from "@/lib/verification/verification-labels";
import { type VerificationMode } from "@/lib/verification/verification-types";
import { AsideSection } from "../../space/aside/AsideSection";

const OPTIONS: { value: VerificationMode; short: string; compact: string; hint: string }[] = [
  { value: "off", short: "Off", compact: "Off", hint: "Check only when requested" },
  { value: "on", short: "Every answer", compact: "Auto", hint: "Check every agent answer automatically" },
  {
    value: "required",
    short: "Before send",
    compact: "Required",
    hint: "Check every answer and require a pass before anything leaves",
  },
];

const RANK: Record<VerificationMode, number> = { off: 0, on: 1, required: 2 };

const SHORT_MODE_LABELS: Record<VerificationMode, string> = {
  off: "Off",
  on: "Every answer",
  required: "Required",
};

function useVerificationChoice(spaceId: string, variant: "footer" | "section") {
  const { setting, loading, error, reload, saveMode } = useRoomVerificationSetting(spaceId);
  const checks = useAnswerChecks();
  const [saving, setSaving] = useState(false);
  const onSelect = async (mode: VerificationMode) => {
    if (!setting || !setting.can_change || saving || setting.mode === mode) return;
    setSaving(true);
    try {
      const next = await saveMode(mode);
      toast.success(`Answer checking set to "${MODE_LABELS[next.effective]}"`);
    } catch (err) {
      toast.error((err as Error).message || "Could not update answer checking setting");
    } finally {
      setSaving(false);
    }
  };
  const body =
    loading && !setting ? (
      <div className="lbl">Loading setting…</div>
    ) : error && !setting ? (
      <div className="lbl">
        {error}{" "}
        <button type="button" className="link-btn" onClick={() => void reload()}>
          Retry
        </button>
      </div>
    ) : setting ? (
      <div className="aside-card">
        <div className="lbl">
          {setting.effective === "required"
            ? "Every answer is checked, and outgoing emails or releases must pass before approval."
            : setting.effective === "on"
              ? "Every agent answer is checked against its sources automatically."
              : "Answers are checked only when requested on a run or message."}
        </div>

        {RANK[setting.floor] > RANK[setting.mode] && (
          <div className="lbl" style={{ marginTop: 6, color: "var(--accent-ink)" }}>
            Firm-wide minimum sets this room to “{MODE_LABELS[setting.floor]}”.
          </div>
        )}

        {setting.can_change && (
          <div
            className="seg mt-2 !grid !w-full grid-cols-3 [&>button]:min-w-0 [&>button]:truncate [&>button]:px-1"
            role="radiogroup"
            aria-label="Room answer checking mode"
          >
            {OPTIONS.map((opt) => {
              const active = setting.mode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={opt.hint}
                  disabled={saving}
                  className={cn(active && "on")}
                  onClick={() => void onSelect(opt.value)}
                >
                  {variant === "footer" ? opt.compact : opt.short}
                </button>
              );
            })}
          </div>
        )}
      </div>
    ) : null;
  return { setting, error, reload, checks, saving, onSelect, body };
}

export function RoomVerificationSetting({
  spaceId,
  variant = "section",
}: {
  spaceId: string;
  variant?: "section" | "footer";
}) {
  const { setting, error, reload, checks, saving, onSelect, body } = useVerificationChoice(spaceId, variant);
  const [expanded, setExpanded] = useState(false);
  if (!checks && setting?.effective !== "required") return null;
  if (variant === "footer") {
    const isOn = Boolean(setting && setting.effective !== "off");
    const isRequired = setting?.effective === "required";
    const floorLocked = Boolean(setting && RANK[setting.floor] > RANK["off"]);
    const quickToggleable = Boolean(setting?.can_change && !isRequired && !floorLocked);
    const hasError = Boolean(error && !setting);

    return (
      <div className="aside-verif-foot" data-testid="conclave-room-verification-setting">
        {expanded && <div className="aside-verif-drawer">{body}</div>}
        <div className="aside-verif-bar">
          <button
            type="button"
            className="aside-verif-trigger"
            aria-expanded={expanded}
            onClick={() => setExpanded((e) => !e)}
          >
            <ShieldCheck size={14} className={cn("shrink-0", isOn && "text-blue-500")} />
            <span>Answer checking</span>
            <ChevronUp size={12} className={cn("aside-verif-chev", expanded && "is-open")} />
          </button>
          {hasError ? (
            <button
              type="button"
              className="aside-verif-pill is-muted"
              title={error ?? "Could not load answer checking setting"}
              onClick={() => void reload()}
            >
              Retry
            </button>
          ) : setting && !quickToggleable ? (
            <button
              type="button"
              className={cn("aside-verif-pill", !isOn && "is-muted")}
              aria-expanded={expanded}
              title={
                floorLocked
                  ? `Firm-wide minimum sets this room to "${MODE_LABELS[setting.floor]}"`
                  : isRequired
                    ? "Required before anything leaves — click to view options"
                    : `${MODE_LABELS[setting.effective]} (read-only)`
              }
              onClick={() => setExpanded((e) => !e)}
            >
              {SHORT_MODE_LABELS[setting.effective]}
            </button>
          ) : (
            <button
              type="button"
              role="switch"
              aria-checked={isOn}
              aria-label={isOn ? "Turn off automatic answer checking" : "Turn on automatic answer checking"}
              title={
                setting
                  ? `${MODE_LABELS[setting.effective]} — click to toggle`
                  : "Loading answer checking setting…"
              }
              disabled={saving || !setting}
              className={cn("aside-verif-sw", isOn && "is-on")}
              onClick={() => {
                if (setting) void onSelect(setting.mode === "off" ? "on" : "off");
              }}
            />
          )}
        </div>
      </div>
    );
  }
  return (
    <AsideSection
      id="checking"
      title="Answer checking"
      note={setting ? SHORT_MODE_LABELS[setting.effective] : undefined}
      defaultClosed
      testId="conclave-room-verification-setting"
    >
      {body}
    </AsideSection>
  );
}
