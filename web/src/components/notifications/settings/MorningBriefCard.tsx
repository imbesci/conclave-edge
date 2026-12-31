import { Badge } from "@/components/ui/Badge";
import { CHANNEL_LABELS } from "@/lib/notifications/notifications-api";
import {
  type NotificationSettings,
  type NotificationChannelOffer,
} from "@/lib/notifications/notification-types";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { Sun } from "lucide-react";
import { type Draft, CARD_CLS, CARD_HEAD_CLS, CHECK_ROW_CLS, GRID2_CLS } from "./notification-settings-types";

export const DAYS = [
  { id: 1, short: "Mon", label: "Monday" },
  { id: 2, short: "Tue", label: "Tuesday" },
  { id: 3, short: "Wed", label: "Wednesday" },
  { id: 4, short: "Thu", label: "Thursday" },
  { id: 5, short: "Fri", label: "Friday" },
  { id: 6, short: "Sat", label: "Saturday" },
  { id: 7, short: "Sun", label: "Sunday" },
];
type MorningBriefCardProps = {
  draft: Draft;
  patch: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  settings: NotificationSettings;
  availableChannels: NotificationChannelOffer[];
};
type MorningBriefScheduleProps = {
  draft: Draft;
  patch: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  availableChannels: NotificationChannelOffer[];
};

function MorningBriefSchedule({ draft, patch, availableChannels }: MorningBriefScheduleProps) {
  return (
    <>
      <div className={GRID2_CLS}>
        <label className="form-field">
          <span className="lbl">Local delivery time</span>
          <input type="time" value={draft.brief_time} onChange={(e) => patch("brief_time", e.target.value)} />
        </label>
        <label className="form-field">
          <span className="lbl">When nothing needs attention</span>
          <select
            aria-label="When nothing needs attention"
            value={draft.brief_when_empty}
            onChange={(e) => patch("brief_when_empty", e.target.value as "short" | "none")}
          >
            <option value="short">Send a one-line brief</option>
            <option value="none">Do not send a brief</option>
          </select>
        </label>
      </div>

      <div>
        <div className="lbl mb-1.5">Days of the week</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Morning brief days">
          {DAYS.map((d) => {
            const on = draft.brief_days.includes(d.id);
            return (
              <button
                key={d.id}
                type="button"
                className={cn(
                  "h-[30px] min-w-[40px] cursor-pointer rounded-[7px] border px-2 text-[12px] font-medium",
                  on
                    ? "border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--accent-ink)]"
                    : "border-[var(--line)] bg-[var(--card)] text-[var(--muted-text)]",
                )}
                aria-pressed={on}
                aria-label={d.label}
                onClick={() =>
                  patch(
                    "brief_days",
                    on
                      ? draft.brief_days.filter((x) => x !== d.id)
                      : [...draft.brief_days, d.id].sort((a, b) => a - b),
                  )
                }
              >
                {d.short}
              </button>
            );
          })}
        </div>
      </div>

      {availableChannels.length > 0 && (
        <div>
          <div className="lbl mb-1.5">Also send the morning brief via</div>
          <div className="flex flex-wrap gap-3.5">
            {availableChannels.map((ch) => (
              <label key={ch.id} className={CHECK_ROW_CLS}>
                <input
                  type="checkbox"
                  checked={draft.brief_channels.includes(ch.id)}
                  onChange={() =>
                    patch(
                      "brief_channels",
                      draft.brief_channels.includes(ch.id)
                        ? draft.brief_channels.filter((c) => c !== ch.id)
                        : [...draft.brief_channels, ch.id],
                    )
                  }
                />
                {CHANNEL_LABELS[ch.id]}
                {!ch.reachable && <span className="lbl">(not linked)</span>}
              </label>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function MorningBriefCard({ draft, patch, settings, availableChannels }: MorningBriefCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div className="flex items-start gap-2">
          <Sun size={15} className="mt-0.5 shrink-0 text-muted-foreground" />
          <div>
            <h2>Daily morning brief</h2>
            <p className="lbl mt-0.5 mb-0">
              A summary of approvals waiting for you, alerts, unread mentions, finished work, and what is
              scheduled today.
            </p>
          </div>
        </div>
        {settings.brief_enabled && settings.next_brief_at && (
          <Badge variant="accent">Next: {dateTime(settings.next_brief_at)}</Badge>
        )}
      </div>

      <label className={CHECK_ROW_CLS}>
        <input
          type="checkbox"
          checked={draft.brief_enabled}
          onChange={(e) => patch("brief_enabled", e.target.checked)}
        />
        Send me a scheduled morning brief
      </label>

      {draft.brief_enabled && (
        <MorningBriefSchedule draft={draft} patch={patch} availableChannels={availableChannels} />
      )}
    </section>
  );
}
