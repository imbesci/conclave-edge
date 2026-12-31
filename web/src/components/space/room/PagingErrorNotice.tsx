import { Button } from "@/components/ui/Button";
import type { PagingErrorNoticeProps } from "./room-types";

export function PagingErrorNotice({
  olderCursorRef,
  newerCursorRef,
  pagingError,
  roomLoading,
}: PagingErrorNoticeProps) {
  const { loadOlder, loadNewer, jumpToLatest } = roomLoading;

  return (
    <div
      className="alert-box"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        padding: "8px 12px",
        fontSize: 12.5,
      }}
    >
      <span>{pagingError}</span>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          if (olderCursorRef.current) void loadOlder();
          else if (newerCursorRef.current) void loadNewer();
          else void jumpToLatest();
        }}
      >
        Retry
      </Button>
    </div>
  );
}
