import { ArrowUpRight, LayoutGrid, Plus, RefreshCw, Users } from "lucide-react";
import { type Dispatch, type SetStateAction, useState, type FormEvent, type ReactNode } from "react";

import type { Person, Space } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { cn } from "@/lib/utils";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type Board, type Widget } from "@/lib/widgets/widget-types";
import { Page } from "../../ui/Page";
import { Button } from "@/components/ui/Button";
import { InboxWidget, RecentWidget } from "./BoardLists";
import { TeamBoardDialog } from "../team/TeamBoardDialog";
import { useWidgets } from "../widgets/useWidgets";
import { WidgetDialog } from "../widget-dialog/WidgetDialog";
import { WidgetBlock } from "../widgets/WidgetBlock";
import { WidgetShareDialog } from "../widgets/WidgetShareDialog";
import { useBoardEdits } from "./useBoardEdits";
import { WidgetCardHeader } from "./WidgetCardHeader";
import { Source } from "./Source";

function greeting(name: string, hour = new Date().getHours()): string {
  const part =
    hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return `${part}, ${name.trim().split(/\s+/)[0]}`;
}

type BoardHeaderActionsProps = {
  board: Board | null;
  reading: Set<string>;
  refresh: (ids: string[], force?: boolean) => Promise<void>;
  widgets: Widget[];
  setDialog: Dispatch<SetStateAction<{ open: boolean; widget: Widget | null }>>;
  live: string[];
  setMaking: Dispatch<SetStateAction<boolean>>;
};

function BoardHeaderActions({
  board,
  reading,
  refresh,
  widgets,
  setDialog,
  live,
  setMaking,
}: BoardHeaderActionsProps) {
  return (
    <>
      {live.length > 0 && (
        <Button variant="ghost" disabled={reading.size > 0} onClick={() => void refresh(live, true)}>
          <RefreshCw size={14} className={cn(reading.size > 0 && "animate-spin")} /> Refresh
        </Button>
      )}
      {live.length > 0 && (
        <Button variant="ghost" onClick={() => setMaking(true)}>
          <Users size={14} /> Share as a board
        </Button>
      )}
      <Button
        disabled={!board || widgets.length >= board.max_widgets}
        onClick={() => setDialog({ open: true, widget: null })}
      >
        <Plus size={14} /> Add widget
      </Button>
    </>
  );
}

type BoardViewProps = {
  me: Person;
  spaces: Space[];
  navigate: (route: AppRoute, replace?: boolean) => void;
  onAsk: (text: string) => Promise<boolean>;
  liveVersion?: number;
  onNotificationsRead?: () => void;
  widgetId?: string;
  shareId?: string;
  tabs?: ReactNode;
  onBoardsChanged?: () => void;
};

type BoardGridProps = {
  props: BoardViewProps;
  widgetsState: ReturnType<typeof useWidgets<Board>>;
  widgets: Widget[];
  boardEdits: ReturnType<typeof useBoardEdits>;
  setSharing: Dispatch<SetStateAction<Widget | null>>;
  dragged: string | null;
  setDragged: Dispatch<SetStateAction<string | null>>;
  over: string | null;
  setOver: Dispatch<SetStateAction<string | null>>;
};

function BoardGrid({
  props,
  widgetsState,
  widgets,
  boardEdits,
  setSharing,
  dragged,
  setDragged,
  over,
  setOver,
}: BoardGridProps) {
  const { spaces, navigate, liveVersion, onNotificationsRead, widgetId } = props;
  const { stale, reading, refresh, apply } = widgetsState;
  const { reorder } = boardEdits;
  return (
    <div className="board-grid">
      {widgets.map((w, i) => (
        <section
          key={w.widget_id}
          id={w.widget_id}
          className={cn(
            "widget",
            `is-${w.size}`,
            w.widget_id === widgetId && "is-linked",
            dragged === w.widget_id && "is-dragged",
            over === w.widget_id && dragged !== w.widget_id && "is-over",
          )}
          aria-label={w.title}
          data-testid="widget"
          onDragOver={(e) => {
            if (!dragged) return;
            e.preventDefault();
            setOver(w.widget_id);
          }}
          onDrop={(e) => {
            if (!dragged) return;
            e.preventDefault();
            reorder(dragged, i);
            setDragged(null);
            setOver(null);
          }}
        >
          <WidgetCardHeader
            refresh={refresh}
            apply={apply}
            widgets={widgets}
            boardEdits={boardEdits}
            setSharing={setSharing}
            setDragged={setDragged}
            setOver={setOver}
            w={w}
            i={i}
          />
          <div className="widget-body">
            {w.spec.type === "inbox" ? (
              <InboxWidget navigate={navigate} liveVersion={liveVersion} onRead={onNotificationsRead} />
            ) : w.spec.type === "recent" ? (
              <RecentWidget spaces={spaces} navigate={navigate} />
            ) : w.rows ? (
              <WidgetBlock spec={w.spec} rows={w.rows} />
            ) : (
              <p className="widget-note">
                {reading.has(w.widget_id) ? "Loading…" : w.error || stale || "Not loaded yet."}
              </p>
            )}
          </div>
          {w.spec.type === "data" && (
            <Source widget={w} reading={reading.has(w.widget_id)} problem={w.due ? stale : ""} />
          )}
        </section>
      ))}
    </div>
  );
}

export function BoardView(props: BoardViewProps) {
  const { me, navigate, onAsk, widgetId, shareId, tabs, onBoardsChanged } = props;
  const widgetsState = useWidgets(widgetsApi.board, widgetsApi.refresh);
  const { board, problem, reading, refresh, load, apply } = widgetsState;
  const widgets = board?.widgets ?? [];
  const boardEdits = useBoardEdits(widgetId, apply, widgets);
  const { dialog, setDialog, save } = boardEdits;
  const live = widgets.filter((w) => w.spec.type === "data").map((w) => w.widget_id);
  const [making, setMaking] = useState(false);
  const [sharing, setSharing] = useState<Widget | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  return (
    <Page
      title={greeting(me.display_name)}
      testId="board"
      tabs={tabs}
      busy={(!board && !problem) || reading.size > 0}
      actions={
        <BoardHeaderActions
          board={board}
          reading={reading}
          refresh={refresh}
          widgets={widgets}
          setDialog={setDialog}
          live={live}
          setMaking={setMaking}
        />
      }
    >
      <AskBox onAsk={onAsk} />
      {problem && (
        <div className="alert-box flex items-center justify-between gap-3" role="alert">
          {problem}
          <Button size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}
      {!board && !problem && <div className="lbl">Loading your widgets…</div>}
      {board && widgets.length === 0 && (
        <div className="page-empty">
          <LayoutGrid size={22} />
          <h2>No widgets here</h2>
          <p>Add one to keep an eye on your exposures, positions or inbox.</p>
          <Button onClick={() => setDialog({ open: true, widget: null })}>Add widget</Button>
        </div>
      )}
      {widgets.length > 0 && (
        <BoardGrid
          props={props}
          widgetsState={widgetsState}
          widgets={widgets}
          boardEdits={boardEdits}
          setSharing={setSharing}
          dragged={dragged}
          setDragged={setDragged}
          over={over}
          setOver={setOver}
        />
      )}
      <WidgetDialog
        open={dialog.open || Boolean(shareId)}
        widget={shareId ? null : dialog.widget}
        shareId={shareId}
        onOpenChange={(open) => {
          setDialog((d) => ({ ...d, open }));
          if (!open && shareId) navigate({ view: "board" }, true);
        }}
        onSave={save}
      />
      {making && (
        <TeamBoardDialog
          me={me.principal_id}
          onClose={() => setMaking(false)}
          onAsked={(id) => {
            setMaking(false);
            onBoardsChanged?.();
            navigate({ view: "board", boardId: id });
          }}
        />
      )}
      {sharing && (
        <WidgetShareDialog widget={sharing} me={me.principal_id} onClose={() => setSharing(null)} />
      )}
    </Page>
  );
}

function AskBox({ onAsk }: { onAsk: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    if (!(await onAsk(text.trim()))) setBusy(false);
  };
  return (
    <form className="board-ask" onSubmit={(e) => void ask(e)}>
      <textarea
        rows={1}
        value={text}
        placeholder="Ask anything to start a new chat"
        aria-label="Ask anything to start a new chat"
        maxLength={8000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          void ask();
        }}
      />
      <Button type="submit" variant="default" size="icon" aria-label="Ask" disabled={!text.trim() || busy}>
        <ArrowUpRight size={16} />
      </Button>
    </form>
  );
}
