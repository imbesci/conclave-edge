import { useCallback, useEffect, useState, type ComponentProps } from "react";

import type { AppRoute } from "@/lib/router";
import { widgetsApi, type BoardTab } from "@/lib/widgets";
import { Tabs } from "../ui/Page";
import { BoardView } from "./BoardView";
import { TeamBoardView } from "./TeamBoardView";

/** A person's own Home, and a tab for each board that is shared with them. */
export function BoardPage({ boardId, ...home }: Omit<ComponentProps<typeof BoardView>, "tabs" | "onBoardsChanged"> & { boardId?: string }) {
  const { navigate, me } = home;
  const [boards, setBoards] = useState<BoardTab[]>([]);
  const load = useCallback(() => {
    // Home works without them, so a failure here only leaves the tabs out.
    widgetsApi.boards().then(setBoards).catch(() => {});
  }, []);
  useEffect(load, [load, boardId]);

  const tabs = boards.length > 0 && (
    <Tabs
      label="Boards"
      items={[{ id: "", label: "My Home" }, ...boards.map((b) => ({ id: b.board_id, label: b.title }))]}
      value={boardId ?? ""}
      onChange={(id) => navigate({ view: "board", ...(id ? { boardId: id } : {}) } satisfies AppRoute)}
    />
  );
  return boardId ? (
    <TeamBoardView key={boardId} boardId={boardId} me={me} navigate={navigate} tabs={tabs} onBoardsChanged={load} />
  ) : (
    <BoardView {...home} tabs={tabs} onBoardsChanged={load} />
  );
}
