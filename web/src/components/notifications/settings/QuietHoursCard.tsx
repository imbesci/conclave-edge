import { Clock } from "lucide-react";
import { type Draft, CARD_CLS, CARD_HEAD_CLS, GRID2_CLS, CHECK_ROW_CLS } from "./notification-settings-types";

type QuietHoursCardProps = {
  draft: Draft;
  patch: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  timeZones: string[];
};
export function QuietHoursCard({ draft, patch, timeZones }: QuietHoursCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div className="flex items-center gap-[7px]">
          <Clock size={15} className="text-muted-foreground" />
          <h2>Quiet hours and time zone</h2>
        </div>
      </div>
      <div className={GRID2_CLS}>
        <label className="form-field">
          <span className="lbl">Time zone</span>
          <select
            aria-label="Time zone"
            value={draft.time_zone}
            onChange={(e) => patch("time_zone", e.target.value)}
          >
            {timeZones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end pb-1.5">
          <label className={CHECK_ROW_CLS}>
            <input
              type="checkbox"
              checked={draft.quiet_enabled}
              onChange={(e) => patch("quiet_enabled", e.target.checked)}
            />
            Pause outside notifications during quiet hours
          </label>
        </div>
      </div>

      {draft.quiet_enabled && (
        <>
          <div className={GRID2_CLS}>
            <label className="form-field">
              <span className="lbl">Quiet hours start</span>
              <input
                type="time"
                value={draft.quiet_start}
                onChange={(e) => patch("quiet_start", e.target.value)}
              />
            </label>
            <label className="form-field">
              <span className="lbl">Quiet hours end</span>
              <input
                type="time"
                value={draft.quiet_end}
                onChange={(e) => patch("quiet_end", e.target.value)}
              />
            </label>
          </div>
          <label className={CHECK_ROW_CLS}>
            <input
              type="checkbox"
              checked={draft.urgent_in_quiet}
              onChange={(e) => patch("urgent_in_quiet", e.target.checked)}
            />
            Still deliver urgent alerts during quiet hours
          </label>
        </>
      )}
    </section>
  );
}
