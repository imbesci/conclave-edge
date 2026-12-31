import type { Space } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Archive, ArchiveRestore } from "lucide-react";
import { type Dispatch, type SetStateAction, useState, type JSX } from "react";
import type { SidebarProps } from "./sidebar-types";
import { Section } from "./Section";

export const CHATS_SHOWN = 5;
export const SPACES_SHOWN = 8;
type UseSidebarListsOptions = {
  p: SidebarProps;
  activeSpaceId: string | null;
  chats: Space[];
  closed: Space[];
  open: { archived: boolean; closed: boolean };
  reveal: (next: Partial<{ archived: boolean; closed: boolean }>) => void;
  archived: Space[];
  shared: Space[];
  isUnread: (s: Space) => boolean;
  row: (s: Space) => JSX.Element;
};
type ChatListSectionProps = {
  p: SidebarProps;
  activeSpaceId: string | null;
  chats: Space[];
  open: { archived: boolean; closed: boolean };
  reveal: (next: Partial<{ archived: boolean; closed: boolean }>) => void;
  archived: Space[];
  row: (s: Space) => JSX.Element;
  mustShow: (s: Space) => boolean;
  expandedAll: { chats: boolean; spaces: boolean };
  setExpandedAll: Dispatch<SetStateAction<{ chats: boolean; spaces: boolean }>>;
};

function ChatListSection({
  p,
  activeSpaceId,
  chats,
  open,
  reveal,
  archived,
  row,
  mustShow,
  expandedAll,
  setExpandedAll,
}: ChatListSectionProps) {
  return (
    <Section
      id="chats"
      title="Chats"
      spaces={chats}
      shown={CHATS_SHOWN}
      mustShow={mustShow}
      row={row}
      forceOpen={open.archived}
      all={expandedAll.chats}
      onToggleAll={() => setExpandedAll((prev) => ({ ...prev, chats: !prev.chats }))}
      add={{ label: "New personal session", onClick: p.onNewChat }}
      empty="No chats yet"
      footer={
        <>
          {open.archived &&
            archived.map((s) => (
              <div key={s.space_id} className="session-item is-archived">
                <button
                  type="button"
                  className={cn("ri", s.space_id === activeSpaceId && "on")}
                  aria-current={s.space_id === activeSpaceId ? "page" : undefined}
                  onClick={() => p.onNavigate({ view: "space", spaceId: s.space_id })}
                >
                  <span className="ri-slot">
                    <Archive size={13} />
                  </span>
                  <span className="ri-lbl">{s.name}</span>
                </button>
                <div className="session-hover-acts">
                  <button
                    type="button"
                    className="icon-tiny"
                    title="Restore session"
                    aria-label={`Restore ${s.name}`}
                    onClick={() => p.onArchive(s, false)}
                  >
                    <ArchiveRestore size={13} />
                  </button>
                </div>
              </div>
            ))}
          {p.mobileOpen && (
            <button
              type="button"
              className="nav-more"
              aria-expanded={open.archived}
              onClick={() => reveal({ archived: !open.archived })}
            >
              {open.archived ? (archived.length ? "Hide archived" : "Nothing archived. Hide") : "Archived"}
            </button>
          )}
        </>
      }
    />
  );
}

export function useSidebarLists({
  p,
  activeSpaceId,
  chats,
  closed,
  open,
  reveal,
  archived,
  shared,
  isUnread,
  row,
}: UseSidebarListsOptions) {
  const mustShow = (s: Space) =>
    s.space_id === activeSpaceId ||
    isUnread(s) ||
    s.activity_state === "working" ||
    s.activity_state === "needs_input";
  const [expandedAll, setExpandedAll] = useState({ chats: false, spaces: false });
  const chatAndSpaceLists = (
    <div className="nav-lists">
      <ChatListSection
        p={p}
        activeSpaceId={activeSpaceId}
        chats={chats}
        open={open}
        reveal={reveal}
        archived={archived}
        row={row}
        mustShow={mustShow}
        expandedAll={expandedAll}
        setExpandedAll={setExpandedAll}
      />
      <Section
        id="spaces"
        title="Spaces"
        spaces={shared}
        shown={SPACES_SHOWN}
        mustShow={mustShow}
        row={row}
        forceOpen={open.closed}
        all={expandedAll.spaces}
        onToggleAll={() => setExpandedAll((prev) => ({ ...prev, spaces: !prev.spaces }))}
        add={{ label: "Start a shared space", onClick: () => p.onNavigate({ view: "new-room" }) }}
        empty="No shared spaces yet"
        footer={
          <>
            {open.closed && closed.map(row)}
            <button
              type="button"
              className="nav-more"
              aria-expanded={open.closed}
              onClick={() => reveal({ closed: !open.closed })}
            >
              {open.closed ? (closed.length ? "Hide closed" : "Nothing closed. Hide") : "Closed"}
            </button>
          </>
        }
      />
    </div>
  );
  return chatAndSpaceLists;
}
