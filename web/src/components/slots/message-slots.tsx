import type { Message } from "@/lib/api";
import { FeatureGate, useFeature } from "@/lib/account/feature-flags";
import { MessageWidgetAction } from "../board/widgets/AddToHome";
import { MessageMonitorAction } from "../monitors/MessageMonitorAction";
import { MessageVerification } from "../verification/message/MessageVerification";

export function MessageStatusSlots({ message }: { message: Message }) {
  const canVerification = useFeature("verification");
  const canDeskSignoff = useFeature("desk_signoff");
  if (!canVerification && !canDeskSignoff) return null;
  return <MessageVerification message={message} />;
}

export function MessageActionSlots({ message }: { message: Message }) {
  return (
    <>
      <FeatureGate flag="board">
        <MessageWidgetAction message={message} />
      </FeatureGate>
      <FeatureGate flag="monitors">
        <MessageMonitorAction message={message} />
      </FeatureGate>
    </>
  );
}
