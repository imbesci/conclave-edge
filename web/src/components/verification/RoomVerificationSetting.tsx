import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import {
  MODE_LABELS,
  useRoomVerificationSetting,
  type VerificationMode,
} from "@/lib/verification";
import { Badge } from "../ui/primitives";
import "./verification.css";

const OPTIONS: { value: VerificationMode; short: string; hint: string }[] = [
  { value: "off", short: "Off", hint: "Check only when requested" },
  { value: "on", short: "Every answer", hint: "Check every agent answer automatically" },
  {
    value: "required",
    short: "Before send",
    hint: "Check every answer and require a pass before anything leaves",
  },
];

const RANK: Record<VerificationMode, number> = { off: 0, on: 1, required: 2 };

const SHORT_MODE_LABELS: Record<VerificationMode, string> = {
  off: "Off",
  on: "Every answer",
  required: "Required",
};

export function RoomVerificationSetting({ spaceId }: { spaceId: string }) {
  const { setting, loading, error, reload, saveMode } = useRoomVerificationSetting(spaceId);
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

  return (
    <section className="aside-sec" data-testid="conclave-room-verification-setting">
      <div className="aside-sec-head">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap" }}>
          <ShieldCheck size={13} />
          Answer checking
        </span>
        {setting && (
          <Badge
            className="shrink-0"
            variant={
              setting.effective === "required"
                ? "accent"
                : setting.effective === "on"
                  ? "success"
                  : "secondary"
            }
          >
            {SHORT_MODE_LABELS[setting.effective]}
          </Badge>
        )}
      </div>

      {loading && !setting ? (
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
              className="verif-setting-seg"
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
                    className={cn("verif-setting-opt", active && "is-active")}
                    onClick={() => void onSelect(opt.value)}
                  >
                    {opt.short}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
