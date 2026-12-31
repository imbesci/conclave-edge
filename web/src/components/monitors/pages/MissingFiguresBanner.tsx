import { Button } from "@/components/ui/Button";
import { Banner } from "../shared/Banner";
import type { MissingFiguresBannerProps } from "./monitors-types";

export function MissingFiguresBanner({
  detail,
  busyAction,
  runAction,
  canTakeOver,
}: MissingFiguresBannerProps) {
  return (
    <Banner
      tone="warn"
      role="status"
      action={
        (detail.can_edit || canTakeOver) && (
          <Button
            size="sm"
            variant="accent"
            disabled={busyAction !== null}
            onClick={() => void runAction("resume", "Monitor resumed")}
          >
            {canTakeOver ? "Take over & resume" : "Resume"}
          </Button>
        )
      }
    >
      {detail.state_reason}
    </Banner>
  );
}
