import { X } from "lucide-react";

type RoomFocusNoticeProps = { notice: string; onDismiss: () => void };

export function RoomFocusNotice({ notice, onDismiss }: RoomFocusNoticeProps) {
  return (
    <div className="feed-notice-bar" role="status" data-testid="conclave-focus-notice">
      <span>{notice}</span>
      <button type="button" className="icon-tiny" aria-label="Dismiss notice" onClick={onDismiss}>
        <X size={13} />
      </button>
    </div>
  );
}
