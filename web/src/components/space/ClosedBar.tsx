import { Lock } from "lucide-react";

import type { SpaceDetail } from "@/lib/api";
import { Button } from "../ui/primitives";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/** Stands where the message box was once a room is closed. */
export function ClosedBar({ space, busy, onReopen }: { space: SpaceDetail; busy: boolean; onReopen: () => void }) {
  const what = [
    `Closed ${day(space.closed_at!)} by ${space.closed_by}.`,
    space.held ? "It is on legal hold." : space.keep_until && `Kept until ${day(space.keep_until)}.`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="closed-bar" role="status" data-testid="conclave-closed-bar">
      <Lock size={14} />
      <p>
        <strong>This room can be read, not changed.</strong> {what}
      </p>
      {space.can_close && !space.held && (
        <Button size="sm" variant="outline" disabled={busy} onClick={onReopen}>
          Reopen
        </Button>
      )}
    </div>
  );
}
