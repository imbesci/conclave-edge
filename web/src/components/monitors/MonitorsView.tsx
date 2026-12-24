import type { FeatureViewProps } from "@/lib/features";

export function MonitorsView(_props: FeatureViewProps & { monitorId?: string }) {
  return (
    <div className="page-view">
      <div className="page-inner">
        <header className="page-head head">
          <h1>Monitors</h1>
        </header>
      </div>
    </div>
  );
}
