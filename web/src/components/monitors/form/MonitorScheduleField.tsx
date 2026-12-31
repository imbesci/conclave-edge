import { Input } from "@/components/ui/Input";
import { formatChecksEstimate } from "@/lib/monitors/monitor-words";
import { type ChangeSource, type ScheduleEvery } from "@/lib/monitors/monitor-types";
import type { FormState } from "./monitor-form-types";
import { CheckItem } from "../shared/CheckItem";
import { FieldRow } from "../shared/SectionCard";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const CHANGE_SOURCES: [ChangeSource, string, boolean][] = [
  ["files", "Uploaded files & room outputs", false],
  ["documents", "Research documents", false],
  ["data", "Warehouse & client records", true],
];
type MonitorScheduleFieldProps = {
  form: FormState;
  tzChoices: string[];
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  docOnly: boolean;
  estimatedMonthly: number;
  toggleList: <T>(key: "onChanges" | "tellPeople", item: T) => void;
};
type ScheduleControlsProps = {
  form: FormState;
  tzChoices: string[];
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
};

function ScheduleControls({ form, tzChoices, touch }: ScheduleControlsProps) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <select
        aria-label="Schedule frequency"
        className="mon-select"
        value={form.every}
        onChange={(e) => {
          const next = e.target.value as ScheduleEvery;
          const day = (next === "week" && form.day > 6) || (next === "month" && form.day < 1) ? 1 : form.day;
          touch({ every: next, day });
        }}
      >
        <option value="none">No timer</option>
        <option value="hour">Every hour (weekdays 8:00–18:00)</option>
        <option value="day">Every day</option>
        <option value="weekday">Every weekday</option>
        <option value="week">Every week</option>
        <option value="month">Every month</option>
      </select>

      {form.every === "week" && (
        <select
          aria-label="Day of week"
          className="mon-select"
          value={Math.min(6, Math.max(0, form.day))}
          onChange={(e) => touch({ day: Number(e.target.value) })}
        >
          {WEEKDAYS.map((d, i) => (
            <option key={d} value={i}>
              {d}
            </option>
          ))}
        </select>
      )}

      {form.every === "month" && (
        <select
          aria-label="Day of month"
          className="mon-select"
          value={Math.max(1, Math.min(28, form.day))}
          onChange={(e) => touch({ day: Number(e.target.value) })}
        >
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>
              Day {d}
            </option>
          ))}
        </select>
      )}

      {form.every !== "none" && form.every !== "hour" && (
        <Input
          aria-label="Check time"
          type="time"
          value={form.time}
          className="w-[132px]"
          onChange={(e) => touch({ time: e.target.value || "08:00" })}
        />
      )}

      {form.every !== "none" && (
        <select
          aria-label="Timezone"
          className="mon-select"
          value={form.timezone}
          onChange={(e) => touch({ timezone: e.target.value })}
        >
          {tzChoices.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export function MonitorScheduleField({
  form,
  tzChoices,
  touch,
  docOnly,
  estimatedMonthly,
  toggleList,
}: MonitorScheduleFieldProps) {
  return (
    <FieldRow label="When to check">
      {!docOnly && <ScheduleControls form={form} tzChoices={tzChoices} touch={touch} />}

      <div className="mt-1.5 flex gap-3 flex-wrap">
        {CHANGE_SOURCES.filter(([, , hideOnDocOnly]) => !docOnly || !hideOnDocOnly).map(([src, label]) => (
          <CheckItem
            key={src}
            checked={form.onChanges.includes(src)}
            onChange={() => toggleList("onChanges", src)}
            label={label}
          />
        ))}
      </div>

      <div className="mt-1 flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs text-[var(--muted-text)]">
          {formatChecksEstimate(estimatedMonthly, form.onChanges)}
        </span>
        <label className="flex items-center gap-2 text-xs text-[var(--muted-text)]">
          <span>Max checks/day</span>
          <Input
            type="number"
            min={1}
            max={48}
            value={form.dailyLimit}
            onChange={(e) => touch({ dailyLimit: Number(e.target.value) })}
            className="w-[70px] h-[30px]"
          />
        </label>
      </div>
    </FieldRow>
  );
}
