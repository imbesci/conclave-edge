import { Button } from "@/components/ui/Button";
import { Play } from "lucide-react";
import { Banner } from "../shared/Banner";
import type { StoppedMonitorBannerProps } from "./monitors-types";

export function StoppedMonitorBanner({
  detail,
  busyAction,
  runAction,
  isCreator,
}: StoppedMonitorBannerProps) {
  return (
    <Banner
      tone="info"
      role="status"
      action={
        isCreator && (
          <Button
            size="sm"
            variant="accent"
            disabled={busyAction !== null}
            onClick={() => void runAction("confirm", "Monitor started")}
          >
            <Play size={13} /> Start monitor
          </Button>
        )
      }
    >
      This monitor was drafted during a conversation and hasn&apos;t started checking yet.
      {isCreator
        ? " Review its rules below and press Start monitor when you're ready."
        : ` Only ${detail.created_by_name} can start it.`}
    </Banner>
  );
}
