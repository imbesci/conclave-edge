import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { toast } from "sonner";

import { api, type Person, type SpaceDetail } from "@/lib/api";
import { InviteForm } from "./InviteForm";

type SpaceInviteModalProps = {
  space: SpaceDetail;
  onClose: () => void;
  onInvited: () => void;
};

type UseInviteAttemptOptions = {
  space: SpaceDetail;
  onClose: () => void;
  onInvited: () => void;
  query: string;
  setResults: Dispatch<SetStateAction<Person[]>>;
  setSearching: Dispatch<SetStateAction<boolean>>;
};

function useInviteAttempt({
  space,
  onClose,
  onInvited,
  query,
  setResults,
  setSearching,
}: UseInviteAttemptOptions) {
  useEffect(() => {
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void api
        .people(query.trim())
        .then((list) => {
          if (!active) return;
          setResults(list.filter((p) => !space.members.includes(p.principal_id)));
        })
        .catch(() => {
          if (active) setResults([]);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 140);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, space.members]);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{
    person: Person;
    reason: string;
  } | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);
  const [wcSubmitting, setWcSubmitting] = useState(false);
  const attemptInvite = async (person: Person) => {
    setError(undefined);
    setBlocked(null);
    setCheckingId(person.principal_id);
    try {
      const check = await api.checkInvite(person.principal_id, space.members, space.space_id);
      if (!check.allowed) {
        setBlocked({
          person,
          reason: check.reason || "This person cannot join due to an information barrier.",
        });
        return;
      }
      await api.invite(space.space_id, person.principal_id);
      toast.success(`Invited ${person.display_name}`);
      onInvited();
      onClose();
    } catch (err) {
      setError((err as Error).message || "Could not invite this person.");
    } finally {
      setCheckingId(null);
    }
  };
  const [wcPurpose, setWcPurpose] = useState("");
  const [wcHours, setWcHours] = useState(72);
  const submitWallCrossing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blocked || !wcPurpose.trim() || wcSubmitting) return;
    setWcSubmitting(true);
    setError(undefined);
    try {
      await api.requestWallCrossing(blocked.person.principal_id, space.space_id, wcPurpose.trim(), wcHours);
      toast.success(`Wall-crossing requested for ${blocked.person.display_name} — sent to Compliance`);
      onClose();
    } catch (err) {
      setError((err as Error).message || "Could not submit wall-crossing request.");
    } finally {
      setWcSubmitting(false);
    }
  };
  return {
    checkingId,
    blocked,
    error,
    wcSubmitting,
    attemptInvite,
    wcPurpose,
    setWcPurpose,
    wcHours,
    setWcHours,
    submitWallCrossing,
  };
}

export function SpaceInviteModal({ space, onClose, onInvited }: SpaceInviteModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  const {
    checkingId,
    blocked,
    error,
    wcSubmitting,
    attemptInvite,
    wcPurpose,
    setWcPurpose,
    wcHours,
    setWcHours,
    submitWallCrossing,
  } = useInviteAttempt({ space, onClose, onInvited, query, setResults, setSearching });
  return (
    <InviteForm
      space={space}
      onClose={onClose}
      query={query}
      setQuery={setQuery}
      results={results}
      searching={searching}
      checkingId={checkingId}
      blocked={blocked}
      error={error}
      wcSubmitting={wcSubmitting}
      attemptInvite={attemptInvite}
      wcPurpose={wcPurpose}
      setWcPurpose={setWcPurpose}
      wcHours={wcHours}
      setWcHours={setWcHours}
      submitWallCrossing={submitWallCrossing}
    />
  );
}
