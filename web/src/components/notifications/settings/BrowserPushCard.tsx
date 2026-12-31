import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { pushSupported } from "@/lib/notifications/browser-push";
import { type NotificationChannelOffer } from "@/lib/notifications/notification-types";
import { Bell, BellOff, Loader2 } from "lucide-react";
import { CARD_CLS, CARD_HEAD_CLS } from "./notification-settings-types";

type BrowserPushCardProps = {
  pushEndpoint: string | null;
  pushOffer: NotificationChannelOffer;
  pushBusy: boolean;
  handleTogglePush: () => Promise<void>;
  permDenied: boolean;
};
export function BrowserPushCard({
  pushEndpoint,
  pushOffer,
  pushBusy,
  handleTogglePush,
  permDenied,
}: BrowserPushCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div>
          <h2>Browser push on this device</h2>
          <p className="lbl mt-[3px] mb-0">
            Receive alerts and approval requests even when this tab is closed.
          </p>
        </div>
        <Badge variant={pushEndpoint ? "success" : "secondary"}>
          {pushEndpoint ? "Enabled on this device" : "Off on this device"}
        </Badge>
      </div>
      {!pushSupported() ? (
        <div className="lbl">This browser does not support web push notifications.</div>
      ) : permDenied ? (
        <div className="lbl">
          Notifications are blocked for this site in your browser settings. Allow them there to turn push on.
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant={pushEndpoint ? "outline" : "accent"}
            size="sm"
            disabled={pushBusy}
            onClick={() => void handleTogglePush()}
          >
            {pushBusy ? (
              <Loader2 size={13} className="animate-spin" />
            ) : pushEndpoint ? (
              <BellOff size={13} />
            ) : (
              <Bell size={13} />
            )}
            {pushEndpoint ? "Turn off on this device" : "Enable push on this device"}
          </Button>
          {pushOffer.reachable && !pushEndpoint && (
            <span className="lbl">Push is already enabled on another device of yours.</span>
          )}
        </div>
      )}
    </section>
  );
}
