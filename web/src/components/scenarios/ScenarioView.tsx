import type { FeatureViewProps } from "@/lib/features";

export function ScenarioView(_props: FeatureViewProps & { scenarioId: string }) {
  return (
    <div className="page-view">
      <div className="page-inner">
        <header className="page-head head">
          <h1>Scenario</h1>
        </header>
      </div>
    </div>
  );
}
