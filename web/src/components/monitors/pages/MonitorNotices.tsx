import { Button } from "@/components/ui/Button";
import { ArrowLeft, Radar, AlertTriangle } from "lucide-react";
import { Banner } from "../shared/Banner";
import type {
  MonitorUnavailableProps,
  MonitorNotFoundProps,
  LastCheckFailedBannerProps,
} from "./monitors-types";

export function MonitorUnavailable({ navigate }: MonitorUnavailableProps) {
  return (
    <div className="page-view">
      <div className="page-inner">
        <div className="page-empty">
          <Radar size={22} />
          <h2>This monitor isn&apos;t available</h2>
          <p>
            It may have been deleted, or you no longer have access to the space or material it was created
            from.
          </p>
          <Button variant="outline" onClick={() => navigate({ view: "monitors" })}>
            <ArrowLeft size={14} /> Back to monitors
          </Button>
        </div>
      </div>
    </div>
  );
}
export function MonitorNotFound({ navigate, error, load }: MonitorNotFoundProps) {
  return (
    <div className="page-view">
      <div className="page-inner">
        <div className="flex items-center gap-2 flex-wrap min-w-0 max-w-full mb-3">
          <Button size="sm" variant="ghost" onClick={() => navigate({ view: "monitors" })}>
            <ArrowLeft size={14} /> Monitors
          </Button>
        </div>
        <div className="alert-box flex items-center justify-between gap-3 flex-wrap" role="alert">
          <span>{error || "Could not load this monitor."}</span>
          <Button size="sm" variant="outline" onClick={() => void load(false)}>
            Retry
          </Button>
        </div>
      </div>
    </div>
  );
}
export function LastCheckFailedBanner({ detail, setEditOpen }: LastCheckFailedBannerProps) {
  return (
    <Banner
      tone="warn"
      role="alert"
      action={
        detail.can_edit && (
          <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
            Adjust monitor
          </Button>
        )
      }
    >
      <AlertTriangle size={15} className="shrink-0" />
      <span>{detail.state_reason}</span>
    </Banner>
  );
}
