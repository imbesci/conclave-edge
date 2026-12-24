import type { Message } from "@/lib/api";
import { MessageMonitorAction } from "../monitors/MessageMonitorAction";
import { MessageVerification } from "../verification/MessageVerification";

/**
 * Where features attach to an agent's answer, so the feed itself doesn't grow with each one.
 * Use `useSpace()` for the room. A slot renders nothing when it has nothing to say.
 */
export function MessageStatusSlots({ message }: { message: Message }) {
  return <MessageVerification message={message} />;
}

/** Extra buttons in an answer's action bar. Use the `ai-act-btn` class. */
export function MessageActionSlots({ message }: { message: Message }) {
  return <MessageMonitorAction message={message} />;
}
