import { type Message, type Space, api } from "@/lib/api";
import { type RefObject, type Dispatch, type SetStateAction, useState, useEffect } from "react";
import { toast } from "sonner";

type UseShareRequestOptions = {
  message: Message;
  onClose: () => void;
  onShared: (targetSpaceId: string) => void;
  destinations: Space[];
  lastMsgIdRef: RefObject<string | null>;
  targetId: string;
  setTargetId: Dispatch<SetStateAction<string>>;
  setSharedToName: Dispatch<SetStateAction<string | null>>;
  setError: Dispatch<SetStateAction<string | undefined>>;
  setBlockedByLabel: Dispatch<SetStateAction<boolean>>;
  setShowReleaseForm: Dispatch<SetStateAction<boolean>>;
  redactedText: string;
  setRedactedText: Dispatch<SetStateAction<string>>;
};
export function useShareRequest({
  message,
  onClose,
  onShared,
  destinations,
  lastMsgIdRef,
  targetId,
  setTargetId,
  setSharedToName,
  setError,
  setBlockedByLabel,
  setShowReleaseForm,
  redactedText,
  setRedactedText,
}: UseShareRequestOptions) {
  const [justification, setJustification] = useState("");
  useEffect(() => {
    if (lastMsgIdRef.current !== message.message_id) {
      lastMsgIdRef.current = message.message_id;
      setError(undefined);
      setSharedToName(null);
      setBlockedByLabel(false);
      setShowReleaseForm(false);
      setRedactedText(String(message.body?.text ?? ""));
      setJustification("");
      setTargetId((prev) =>
        destinations.some((d) => d.space_id === prev) ? prev : (destinations[0]?.space_id ?? ""),
      );
    }
  }, [message.message_id, message.body, destinations]);
  useEffect(() => {
    if (!targetId && destinations.length > 0) {
      setTargetId(destinations[0]!.space_id);
    }
  }, [targetId, destinations]);
  const targetSpace = destinations.find((d) => d.space_id === targetId);
  const [submitting, setSubmitting] = useState(false);
  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId || submitting) return;
    setSubmitting(true);
    setError(undefined);
    setSharedToName(null);
    setBlockedByLabel(false);
    setShowReleaseForm(false);
    try {
      await api.shareMessage(message.message_id, targetId);
      const destName = targetSpace?.name ?? targetId;
      setSharedToName(destName);
      toast.success(`Shared to ${destName}`);
      onShared(targetId);
    } catch (err: any) {
      const status = err?.status;
      const msg = (err as Error).message || "Could not share this message.";
      setError(msg);
      if (status === 403) {
        setBlockedByLabel(true);
      }
    } finally {
      setSubmitting(false);
    }
  };
  const [requestingRelease, setRequestingRelease] = useState(false);
  const handleRequestRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId || !redactedText.trim() || !justification.trim() || requestingRelease) {
      return;
    }
    setRequestingRelease(true);
    setError(undefined);
    try {
      await api.requestRelease(message.message_id, targetId, redactedText.trim(), justification.trim());
      toast.success("Redacted release request submitted to Compliance");
      onClose();
    } catch (err) {
      setError((err as Error).message || "Could not submit release request.");
    } finally {
      setRequestingRelease(false);
    }
  };
  return {
    justification,
    setJustification,
    submitting,
    handleShare,
    requestingRelease,
    handleRequestRelease,
  };
}
