import type { Person } from "@/lib/api";
import { memoriesApi } from "@/lib/memories/memories-api";
import { type MemoryChangeRequest } from "@/lib/memories/memory-types";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/Button";

type PublishRequestActionsProps = {
  me: Person;
  loadAll: () => Promise<void>;
  attestedReqs: Record<string, boolean>;
  handleDecideRequest: (req: MemoryChangeRequest, allow: boolean) => Promise<void>;
  req: MemoryChangeRequest;
};

export function PublishRequestActions({
  me,
  loadAll,
  attestedReqs,
  handleDecideRequest,
  req,
}: PublishRequestActionsProps) {
  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        justifyContent: "flex-end",
        paddingTop: 8,
        borderTop: "1px solid var(--line)",
      }}
    >
      {req.can_decide && (
        <>
          <Button
            size="sm"
            variant="accent"
            disabled={req.request_kind !== "remove_active" && !attestedReqs[req.request_id]}
            onClick={() => void handleDecideRequest(req, true)}
          >
            <Check size={13} /> Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleDecideRequest(req, false)}>
            Decline
          </Button>
        </>
      )}
      {req.requested_by === me.principal_id && (
        <Button
          size="sm"
          variant="ghost"
          onClick={async () => {
            try {
              await memoriesApi.cancelChangeRequest(req.request_id);
              toast.success("Request cancelled");
              await loadAll();
            } catch (err) {
              toast.error((err as Error).message || "Could not cancel request");
            }
          }}
        >
          Cancel
        </Button>
      )}
    </div>
  );
}
