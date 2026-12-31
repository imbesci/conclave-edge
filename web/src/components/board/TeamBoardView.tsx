import { EllipsisVertical, House, Link2, Pencil, RefreshCw } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { toast } from "sonner";

import type { Person } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import type { AppRoute } from "@/lib/router";
import { cn } from "@/lib/utils";
import { boardLink, widgetsApi } from "@/lib/widgets";
import { Menu, MenuItem } from "../ui/Menu";
import { Page } from "../ui/Page";
import { Button } from "../ui/primitives";
import { Source } from "./BoardView";
import { TeamBoardDialog } from "./TeamBoardDialog";
import { useWidgets } from "./useWidgets";
import { WidgetBlock } from "./WidgetBlock";

export function TeamBoardView({
  boardId,
  me,
  navigate,
  tabs,
  onBoardsChanged,
}: {
  boardId: string;
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  tabs: ReactNode;
  onBoardsChanged: () => void;
}) {
  const get = useCallback(() => widgetsApi.teamBoard(boardId), [boardId]);
  const read = useCallback(
    (what: { widget_ids: string[]; force: boolean }) => widgetsApi.refreshTeamBoard(boardId, what),
    [boardId],
  );
  const { board, problem, stale, reading, refresh, load, apply } = useWidgets(get, read);
  const [changing, setChanging] = useState(false);

  const end = async (shareId: string, live: boolean) => {
    const yes = await confirmDialog({
      title: live ? `Stop sharing “${board?.title}”?` : "Withdraw this request?",
      body: live
        ? "The board closes for everyone. Widgets people added to their own Home stay there."
        : undefined,
      confirm: live ? "Stop sharing" : "Withdraw",
      danger: live,
    });
    if (!yes) return;
    try {
      await widgetsApi.endShare(shareId);
    } catch (err) {
      return void toast.error((err as Error).message || "That didn't work. Try again.");
    }
    toast.success(live ? "No longer shared" : "Request withdrawn");
    onBoardsChanged();
    if (live || !board?.live) navigate({ view: "board" }, true);
    else void load();
  };
  const copy = () =>
    navigator.clipboard.writeText(boardLink(boardId)).then(
      () => toast.success("Link copied"),
      () => toast.error("Could not copy the link."),
    );

  const widgets = board?.widgets ?? [];
  const names = board?.targets.map((t) => t.name).join(", ");
  return (
    <Page
      title={board?.title ?? "Board"}
      testId="team-board"
      busy={(!board && !problem) || reading.size > 0}
      tabs={tabs}
      meta={
        board &&
        (board.is_owner ? `${board.live ? "Shared with" : "For"} ${names}` : `Shared by ${board.owner_name}`)
      }
      actions={
        board && (
          <>
            {widgets.length > 0 && (
              <Button
                variant="ghost"
                disabled={reading.size > 0}
                onClick={() =>
                  void refresh(
                    widgets.map((w) => w.widget_id),
                    true,
                  )
                }
              >
                <RefreshCw size={14} className={cn(reading.size > 0 && "animate-spin")} /> Refresh
              </Button>
            )}
            {board.live && (
              <Button variant="ghost" onClick={() => void copy()}>
                <Link2 size={14} /> Copy link
              </Button>
            )}
            {board.share_id && (
              <Button variant="ghost" onClick={() => void end(board.share_id!, true)}>
                Stop sharing
              </Button>
            )}
            {board.is_owner && board.live && !board.waiting && (
              <Button onClick={() => setChanging(true)}>
                <Pencil size={14} /> Change
              </Button>
            )}
          </>
        )
      }
    >
      {problem && (
        <div className="alert-box flex items-center justify-between gap-3" role="alert">
          {problem}
          <Button size="sm" onClick={() => (board ? void load() : navigate({ view: "board" }))}>
            {board ? "Retry" : "Go to my Home"}
          </Button>
        </div>
      )}
      {!board && !problem && <div className="lbl">Loading the board…</div>}
      {board?.waiting && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3 text-[13px]"
          data-testid="board-waiting"
        >
          <span>
            {board.live
              ? "Your change is waiting for approval. Until then people see the board below."
              : "This board is waiting for approval. Nobody else can open it yet."}
          </span>
          <Button size="sm" onClick={() => void end(board.waiting!.share_id, false)}>
            Withdraw
          </Button>
        </div>
      )}
      {widgets.length > 0 && (
        <div className="board-grid">
          {widgets.map((w) => (
            <section
              key={w.widget_id}
              className={cn("widget", `is-${w.size}`)}
              aria-label={w.title}
              data-testid="widget"
            >
              <header className="!cursor-default">
                <h2>{w.title}</h2>
                <Menu
                  label={`Options for ${w.title}`}
                  align="end"
                  trigger={<EllipsisVertical size={15} />}
                  triggerClassName="icon-tiny"
                >
                  <MenuItem icon={<RefreshCw size={14} />} onClick={() => void refresh([w.widget_id], true)}>
                    Refresh now
                  </MenuItem>
                  <MenuItem
                    icon={<House size={14} />}
                    onClick={() =>
                      void apply(
                        null,
                        () => widgetsApi.keepFromBoard(boardId, w.widget_id),
                        "Added to your Home",
                      )
                    }
                  >
                    Add to my Home
                  </MenuItem>
                </Menu>
              </header>
              <div className="widget-body">
                {w.rows ? (
                  <WidgetBlock spec={w.spec} rows={w.rows} />
                ) : (
                  <p className="widget-note">
                    {reading.has(w.widget_id) ? "Loading…" : w.error || stale || "Not loaded yet."}
                  </p>
                )}
              </div>
              <Source widget={w} reading={reading.has(w.widget_id)} problem={w.due ? stale : ""} />
            </section>
          ))}
        </div>
      )}
      {board?.live && (
        <p className="lbl mt-3">
          The figures are the ones you are allowed to see, so others may see different ones.
          {board.left_out > 0 &&
            ` ${board.left_out === 1 ? "One widget is" : `${board.left_out} widgets are`} left out because you can't read what ${board.left_out === 1 ? "it was" : "they were"} made from.`}
        </p>
      )}
      {changing && board && (
        <TeamBoardDialog
          me={me.principal_id}
          board={board}
          onClose={() => setChanging(false)}
          onAsked={() => {
            setChanging(false);
            void load();
          }}
        />
      )}
    </Page>
  );
}
