import type { Person, Space } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { GridsView, GridView, InboxView, MemoriesView, SearchView, SkillsView } from "./lazy-screens";
import { SpaceContext } from "@/lib/rooms/space-context";
import type { AppScreensProps } from "./app-screen-props";

type AppSearchViewProps = {
  me: Person;
  route: { view: "search"; initialQuery?: string; initialPersonId?: string; initialSpaceId?: string };
  spaces: Space[];
  searchDraft: { q: string; opened: number };
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  handleAuthExpired: () => void;
  handleAskAgent: (prompt: string) => void;
};
export function AppSearchView({
  me,
  route,
  spaces,
  searchDraft,
  navigate,
  handleAuthExpired,
  handleAskAgent,
}: AppSearchViewProps) {
  return (
    <SearchView
      me={me}
      spaces={spaces}
      openedCount={searchDraft.opened}
      initialQuery={route.initialQuery ?? searchDraft.q}
      initialPersonId={route.initialPersonId}
      initialSpaceId={route.initialSpaceId}
      navigate={navigate}
      onAskAgent={handleAskAgent}
      onAuthExpired={handleAuthExpired}
    />
  );
}
export function WorkScreens({
  route,
  spaces,
  me,
  spaceContext,
  navigate,
  handleAuthExpired,
  handleSelectSpace,
  handleOpenTask,
  shellState,
  signInCount,
  handleNotificationsChanged,
  workspaceActions,
}: AppScreensProps) {
  const { searchDraft, setPendingPrompt } = shellState;
  const { handleInboxApprovalsChanged, handleAskAgent } = workspaceActions;
  return (
    <>
      {route.view === "inbox" && (
        <SpaceContext value={spaceContext}>
          <InboxView
            focusApprovalId={route.approvalId}
            onOpenSpace={handleSelectSpace}
            onOpenTask={handleOpenTask}
            onApprovalsChanged={handleInboxApprovalsChanged}
            onNotificationsChanged={handleNotificationsChanged}
          />
        </SpaceContext>
      )}
      {route.view === "search" && (
        <AppSearchView
          key={JSON.stringify([
            me.principal_id,
            searchDraft.opened,
            route.initialQuery,
            route.initialPersonId,
            route.initialSpaceId,
          ])}
          me={me}
          route={route}
          spaces={spaces}
          searchDraft={searchDraft}
          navigate={navigate}
          handleAuthExpired={handleAuthExpired}
          handleAskAgent={handleAskAgent}
        />
      )}
      {route.view === "memories" && (
        <MemoriesView
          me={me}
          spaces={spaces}
          initialTab={route.tab}
          focusMemoryId={route.memoryId}
          navigate={navigate}
        />
      )}
      {route.view === "skills" && (
        <SkillsView
          me={me}
          spaces={spaces}
          focusSkillId={route.skillId}
          onUseSkill={(skill, sid) => {
            setPendingPrompt({ id: Date.now(), text: "", skill });
            navigate({ view: "space", spaceId: sid });
          }}
        />
      )}
      {route.view === "grids" && <GridsView me={me} spaces={spaces} navigate={navigate} />}
      {route.view === "grid" && (
        <GridView
          key={route.gridId}
          gridId={route.gridId}
          reviewing={Boolean(route.review)}
          me={me}
          spaces={spaces}
          navigate={navigate}
          signInCount={signInCount}
          onAuthExpired={handleAuthExpired}
        />
      )}
    </>
  );
}
