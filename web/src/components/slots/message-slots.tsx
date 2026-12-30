import type { Message } from "@/lib/api";
import { FeatureGate, useFeature } from "@/lib/feature-flags";
import { MessageWidgetAction } from "../board/AddToHome";
import { MessageMonitorAction } from "../monitors/MessageMonitorAction";
import { MessageVerification } from "../verification/MessageVerification";

/**
 * Where features attach to an agent's answer, so the feed itself doesn't grow with each one.
 * Use `useSpace()` for the room. A slot renders nothing when it has nothing to say.
 */
export function MessageStatusSlots({ message }: { message: Message }) {
  const canVerification = useFeature("verification");
  const canDeskSignoff = useFeature("desk_signoff");
  if (!canVerification && !canDeskSignoff) return null;
  return <MessageVerification message={message} />;
}

/** Extra buttons in an answer's action bar. Use the `ai-act-btn` class. */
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
