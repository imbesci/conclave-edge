import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CHANNEL_LABELS } from "@/lib/notifications/notifications-api";
import { type NotificationChannelOffer } from "@/lib/notifications/notification-types";
import { MessageSquare, Unlink } from "lucide-react";
import { CARD_CLS, CARD_HEAD_CLS } from "./notification-settings-types";

type ChatAccountsCardProps = {
  chatOffers: (NotificationChannelOffer & { id: "teams" })[];
  unlinking: string | null;
  handleUnlinkChat: (provider: "teams") => Promise<void>;
};
export function ChatAccountsCard({ chatOffers, unlinking, handleUnlinkChat }: ChatAccountsCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div>
          <h2>Connected chat accounts</h2>
          <p className="lbl mt-[3px] mb-0">
            Direct messages, questions, and approvals in Microsoft Teams use your linked account.
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {chatOffers.map((ch) => (
          <div
            key={ch.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <MessageSquare size={15} className="text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold">{CHANNEL_LABELS[ch.id]}</div>
                <div className="lbl">
                  {ch.reachable
                    ? `Connected as ${ch.account || "your account"}`
                    : `Not connected — send a direct message to ${ch.bot_name || "Conclave"} in ${CHANNEL_LABELS[ch.id]} to link your account.`}
                </div>
              </div>
            </div>
            {ch.reachable ? (
              <Button
                size="sm"
                variant="outline"
                disabled={unlinking === ch.id}
                onClick={() => void handleUnlinkChat(ch.id)}
              >
                <Unlink size={12} />
                Disconnect
              </Button>
            ) : (
              <Badge variant="secondary">Not connected</Badge>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
