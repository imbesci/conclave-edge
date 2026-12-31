import type { ScenarioDetail, ScenarioSummary } from "@/lib/calculators/scenario-types";
import { plainAuthor } from "@/lib/format/preview";
import { dateTime } from "@/lib/format/times";
import type { AppRoute } from "@/lib/navigation/route-types";

type ScenarioIntroProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  roomScenarios: ScenarioSummary[];
  detail: ScenarioDetail;
};
export function ScenarioIntro({ navigate, roomScenarios, detail }: ScenarioIntroProps) {
  if (!detail.description && !detail.saved_by_name && !detail.save_note && roomScenarios.length <= 1) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-[min(280px,100%)] flex-1 flex-col gap-1">
        {detail.description && (
          <p className="m-0 max-w-[78ch] text-[13.5px] leading-relaxed text-muted-foreground">
            {detail.description}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12px] text-muted-foreground [overflow-wrap:anywhere]">
          <span>
            Version {detail.version}
            {detail.saved_by_name && `, saved by ${plainAuthor(detail.saved_by_name)}`}
          </span>
          <span>{dateTime(detail.created_at)}</span>
          {detail.save_note && <span>{detail.save_note}</span>}
        </div>
      </div>
      {roomScenarios.length > 1 && (
        <div className="flex shrink-0 items-center gap-2">
          <span className="lbl">In space</span>
          <select
            aria-label="Switch calculator in this space"
            className="version-select !h-8 !max-w-[230px] !text-[12.5px]"
            value={detail.series_id}
            onChange={(e) => {
              const picked = roomScenarios.find((s) => s.series_id === e.target.value);
              if (picked) navigate({ view: "scenario", scenarioId: picked.scenario_id });
            }}
          >
            {roomScenarios.map((s) => (
              <option key={s.series_id} value={s.series_id}>
                {s.title} (v{s.version})
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
