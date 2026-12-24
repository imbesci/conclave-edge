import type { FeatureViewProps } from "@/lib/features";

export function GridView(_props: FeatureViewProps & { gridId: string }) {
  return (
    <div className="page-view">
      <div className="page-inner">
        <header className="page-head head">
          <h1>Review grid</h1>
        </header>
      </div>
    </div>
  );
}
