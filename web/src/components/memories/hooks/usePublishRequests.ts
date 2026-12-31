import { memoriesApi } from "@/lib/memories/memories-api";
import {
  type MemoryDetail,
  type MemoryAuthority,
  type MemoryShare,
  type MemoryChangeRequest,
} from "@/lib/memories/memory-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

type UsePublishRequestsOptions = {
  loadAll: () => Promise<void>;
  detail: MemoryDetail | null;
  setPublishOpen: Dispatch<SetStateAction<boolean>>;
  loadDetail: (id: string) => Promise<void>;
  publishKind: "publish_division" | "publish_space" | "upgrade_room_directive";
  publishTargetId: string;
  publishAuthority: MemoryAuthority;
};
export function usePublishRequests({
  loadAll,
  detail,
  setPublishOpen,
  loadDetail,
  publishKind,
  publishTargetId,
  publishAuthority,
}: UsePublishRequestsOptions) {
  const [publishRationale, setPublishRationale] = useState("");
  const [publishing, setPublishing] = useState(false);
  const handlePublishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || publishing) return;
    setPublishing(true);
    try {
      const res = await memoriesApi.publish(detail.memory_id, {
        request_kind: publishKind,
        target_division_id: publishKind === "publish_division" ? publishTargetId : undefined,
        target_space_id: publishKind === "publish_space" ? publishTargetId : undefined,
        target_authority: publishAuthority,
        rationale: publishRationale.trim(),
      });
      toast.success(
        res.applied_directly ? "Published directly" : "Publication request submitted for approval in Inbox",
      );
      setPublishOpen(false);
      setPublishRationale("");
      await Promise.all([loadAll(), loadDetail(detail.memory_id)]);
    } catch (err) {
      toast.error((err as Error).message || "Could not publish memory");
    } finally {
      setPublishing(false);
    }
  };
  const handleRespondShare = async (sh: MemoryShare, action: "accept" | "reaccept" | "decline" | "mute") => {
    try {
      await memoriesApi.respondShare(sh.share_id, action);
      toast.success(
        action === "accept" || action === "reaccept"
          ? "Shared memory accepted"
          : action === "mute"
            ? "Shared memory muted"
            : "Share declined",
      );
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not update share");
    }
  };
  const [attestedReqs, setAttestedReqs] = useState<Record<string, boolean>>({});
  const handleDecideRequest = async (req: MemoryChangeRequest, allow: boolean) => {
    const needsAttest = req.request_kind !== "remove_active";
    if (allow && needsAttest && !attestedReqs[req.request_id]) {
      toast.error("Confirm that you reviewed the frozen memory snapshot first.");
      return;
    }
    try {
      await memoriesApi.decideChangeRequest(req.request_id, {
        allow,
        reviewed_sha256: allow ? req.snapshot_sha256 : undefined,
      });
      toast.success(allow ? "Request approved and applied" : "Request declined");
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not decide request");
    }
  };
  return {
    publishRationale,
    setPublishRationale,
    publishing,
    handlePublishSubmit,
    handleRespondShare,
    attestedReqs,
    setAttestedReqs,
    handleDecideRequest,
  };
}
