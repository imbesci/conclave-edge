import { Button } from "@/components/ui/Button";
import { ArrowLeft } from "lucide-react";
import type { ScenarioBreadcrumbProps } from "./scenario-types";

export function ScenarioBreadcrumb({ navigate, roomScenarios, detail }: ScenarioBreadcrumbProps) {
  return (
    <div className="flex items-center justify-between gap-2.5 flex-wrap">
      <div className="flex items-center gap-2 flex-wrap min-w-0 max-w-full">
        <Button
          size="sm"
          variant="ghost"
          className="max-w-full min-w-0"
          title={detail.space_name}
          onClick={() => navigate({ view: "space", spaceId: detail.space_id })}
        >
          <ArrowLeft size={13} className="shrink-0" />
          <span className="truncate">{detail.space_name}</span>
        </Button>
        {roomScenarios.length > 1 && (
          <select
            aria-label="Switch calculator in this room"
            className="sc-select !w-auto !max-w-[min(240px,100%)] !h-[30px] !text-[12.5px]"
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
        )}
      </div>
    </div>
  );
}
