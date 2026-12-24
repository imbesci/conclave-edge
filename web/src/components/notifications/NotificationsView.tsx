import type { FeatureViewProps } from "@/lib/features";

export function NotificationsView(_props: FeatureViewProps & { settings?: boolean }) {
  return (
    <div className="page-view">
      <div className="page-inner">
        <header className="page-head head">
          <h1>Notifications</h1>
        </header>
      </div>
    </div>
  );
}
