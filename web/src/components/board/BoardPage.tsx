import { useCallback, useEffect, useState, type ComponentProps } from "react";

import type { AppRoute } from "@/lib/navigation/route-types";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type BoardTab } from "@/lib/widgets/widget-types";
import { Tabs } from "../ui/Page";
import { BoardView } from "./home/BoardView";
import { TeamBoardView } from "./team/TeamBoardView";

export function BoardPage({
  boardId,
  ...home
}: Omit<ComponentProps<typeof BoardView>, "tabs" | "onBoardsChanged"> & { boardId?: string }) {
  const { navigate, me } = home;
  const [boards, setBoards] = useState<BoardTab[]>([]);
  const load = useCallback(() => {
    widgetsApi
      .boards()
      .then(setBoards)
      .catch(() => {});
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
    <TeamBoardView
      key={boardId}
      boardId={boardId}
      me={me}
      navigate={navigate}
      tabs={tabs}
      onBoardsChanged={load}
    />
  ) : (
    <BoardView {...home} tabs={tabs} onBoardsChanged={load} />
  );
}
