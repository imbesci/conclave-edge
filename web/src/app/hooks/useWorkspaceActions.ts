import { useUnread } from "@/components/notifications/unread/useUnread";
import type { SpaceViewHandle } from "@/components/space/room/room-types";
import { type Space, type Skill, api } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import type { AppRoute } from "@/lib/navigation/route-types";
import { confirmDiscardUnsaved } from "@/lib/interface/unsaved-guard";
import { type RefObject, type Dispatch, type SetStateAction, useCallback } from "react";
import { toast } from "sonner";

type UseWorkspaceActionsOptions = {
  spaceViewRef: RefObject<SpaceViewHandle | null>;
  lastSpaceIdRef: RefObject<string | null>;
  route: AppRoute;
  spaces: Space[];
  setSearchDraft: Dispatch<SetStateAction<{ q: string; opened: number }>>;
  setPendingPrompt: Dispatch<
    SetStateAction<{ id: number; text: string; skill?: Skill; send?: boolean } | null>
  >;
  showArchived: boolean;
  activeSpaceId: string | null;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  unread: ReturnType<typeof useUnread>;
};

type UseChatStartingOptions = {
  spaceViewRef: RefObject<SpaceViewHandle | null>;
  lastSpaceIdRef: RefObject<string | null>;
  route: AppRoute;
  spaces: Space[];
  setPendingPrompt: Dispatch<
    SetStateAction<{ id: number; text: string; skill?: Skill; send?: boolean } | null>
  >;
  showArchived: boolean;
  activeSpaceId: string | null;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
};

function useChatStarting({
  spaceViewRef,
  lastSpaceIdRef,
  route,
  spaces,
  setPendingPrompt,
  showArchived,
  activeSpaceId,
  navigate,
  refreshSpaces,
}: UseChatStartingOptions) {
  const handleAskAgent = useCallback(
    (prompt: string) => {
      const clean = prompt.trim();
      if (!clean) return;
      if (route.view === "space" && spaceViewRef.current) {
        spaceViewRef.current.prefillPrompt(clean);
        return;
      }
      const fallbackId =
        lastSpaceIdRef.current ??
        spaces.find((s) => s.member && s.kind === "personal" && !s.archived_at)?.space_id ??
        spaces.find((s) => s.member && !s.archived_at)?.space_id;
      if (fallbackId) {
        setPendingPrompt({ id: Date.now(), text: clean });
        navigate({ view: "space", spaceId: fallbackId });
      }
    },
    [route.view, spaces, navigate],
  );
  const handleAskInNewChat = async (text: string): Promise<boolean> => {
    try {
      const created = await api.newPersonalSession("New session");
      await refreshSpaces(showArchived);
      setPendingPrompt({ id: Date.now(), text, send: true });
      navigate({ view: "space", spaceId: created.space_id });
      return true;
    } catch (err) {
      toast.error((err as Error).message || "Could not start a new chat");
      return false;
    }
  };
  const handleNewPersonalSession = async () => {
    if (!(await confirmDiscardUnsaved())) return;
    try {
      const created = await api.newPersonalSession("New session");
      await refreshSpaces(showArchived);
      navigate({ view: "space", spaceId: created.space_id }, false, { confirmed: true });
    } catch (err) {
      toast.error((err as Error).message || "Could not start new session");
    }
  };

  const handleRenameSession = async (sp: Space, name: string) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === sp.name) return;
    try {
      await api.updateSpace(sp.space_id, { name: trimmed });
      await refreshSpaces(showArchived);
    } catch (err) {
      toast.error((err as Error).message || "Could not rename session");
    }
  };

  const handleArchiveSession = async (sp: Space, archived: boolean) => {
    if (
      archived &&
      !(await confirmDialog({
        title: `Archive “${sp.name}”?`,
        body: "You can restore it later from Archived sessions.",
        confirm: "Archive",
      }))
    ) {
      return;
    }
    try {
      await api.updateSpace(sp.space_id, { archived });
      const list = await refreshSpaces(showArchived);
      toast.success(archived ? "Session archived" : "Session restored");
      if (archived && activeSpaceId === sp.space_id && list) {
        const next = list.find((s) => s.member && !s.archived_at && s.space_id !== sp.space_id);
        if (next) navigate({ view: "space", spaceId: next.space_id });
        else navigate({ view: "inbox" });
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not update session");
    }
  };
  return {
    handleAskAgent,
    handleAskInNewChat,
    handleNewPersonalSession,
    handleRenameSession,
    handleArchiveSession,
  };
}

export function useWorkspaceActions({
  spaceViewRef,
  lastSpaceIdRef,
  route,
  spaces,
  setSearchDraft,
  setPendingPrompt,
  showArchived,
  activeSpaceId,
  navigate,
  refreshSpaces,
  unread,
}: UseWorkspaceActionsOptions) {
  const handleInboxApprovalsChanged = useCallback(() => {
    void refreshSpaces(showArchived);
    void unread.refreshUnread();
  }, [refreshSpaces, showArchived, unread.refreshUnread]);

  const handleOpenSearchPage = useCallback(
    ({ q, spaceId }: { q: string; spaceId?: string | null }) => {
      setSearchDraft((prev) => ({ q, opened: prev.opened + 1 }));
      navigate({ view: "search", initialSpaceId: spaceId ?? undefined });
    },
    [navigate],
  );

  const {
    handleAskAgent,
    handleAskInNewChat,
    handleNewPersonalSession,
    handleRenameSession,
    handleArchiveSession,
  } = useChatStarting({
    spaceViewRef,
    lastSpaceIdRef,
    route,
    spaces,
    setPendingPrompt,
    showArchived,
    activeSpaceId,
    navigate,
    refreshSpaces,
  });
  return {
    handleInboxApprovalsChanged,
    handleOpenSearchPage,
    handleAskAgent,
    handleAskInNewChat,
    handleNewPersonalSession,
    handleRenameSession,
    handleArchiveSession,
  };
}
