import { ArrowDown, ArrowUp, ArrowUpRight, EllipsisVertical, GripVertical, LayoutGrid, Pencil, Plus, RefreshCw, Share2, Trash2, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import type { Person, Space } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import type { AppRoute } from "@/lib/router";
import { cn, dateTime } from "@/lib/utils";
import { useVisibleInterval } from "@/lib/visibility-poll";
import { ago, widgetsApi, type Board, type Widget, type WidgetDraft, type WidgetShare } from "@/lib/widgets";
import { Menu, MenuItem } from "../ui/Menu";
import { Page } from "../ui/Page";
import { Button } from "../ui/primitives";
import { InboxWidget, RecentWidget } from "./BoardLists";
import { SIZES, WidgetDialog } from "./WidgetDialog";
import { WidgetBlock } from "./WidgetBlock";
import { WidgetShareDialog } from "./WidgetShareDialog";

const LOOK_AGAIN_MS = 60_000;

function greeting(name: string, hour = new Date().getHours()): string {
  const part = hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return `${part}, ${name.trim().split(/\s+/)[0]}`;
}

/** The page people start on: ask something, and their widgets. */
export function BoardView({
  me,
  spaces,
  navigate,
  onAsk,
  liveVersion,
  onNotificationsRead,
  widgetId,
  shareId,
}: {
  me: Person;
  spaces: Space[];
  navigate: (route: AppRoute, replace?: boolean) => void;
  onAsk: (text: string) => Promise<boolean>;
  /** Changes when something new has arrived for this person. */
  liveVersion?: number;
  onNotificationsRead?: () => void;
  /** The one a link points at. */
  widgetId?: string;
  /** One somebody shared, to add. */
  shareId?: string;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  const [problem, setProblem] = useState("");
  const [stale, setStale] = useState("");
  const [reading, setReading] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{ open: boolean; widget: Widget | null }>({ open: false, widget: null });
  const [sharing, setSharing] = useState<Widget | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  /** Counts what this person changed, so an answer asked for before a change doesn't undo it on screen. */
  const changes = useRef(0);

  const show = useCallback((next: Board, asOf: number) => {
    if (changes.current === asOf) setBoard(next);
  }, []);

  const refresh = useCallback(async (ids: string[], force = false) => {
    if (!ids.length) return;
    const asOf = changes.current;
    setReading((was) => new Set([...was, ...ids]));
    try {
      show(await widgetsApi.refresh({ widget_ids: ids, force }), asOf);
      setStale("");
    } catch (err) {
      setStale((err as Error).message || "Couldn't refresh.");
      if (force) toast.error((err as Error).message || "Couldn't refresh.");
    } finally {
      setReading((was) => new Set([...was].filter((id) => !ids.includes(id))));
    }
  }, [show]);

  const load = useCallback(async () => {
    const asOf = changes.current;
    try {
      const next = await widgetsApi.board();
      show(next, asOf);
      setProblem("");
      await refresh(next.widgets.filter((w) => w.due).map((w) => w.widget_id));
    } catch (err) {
      setProblem((err as Error).message || "Couldn't load your widgets.");
    }
  }, [refresh, show]);
  useEffect(() => void load(), [load]);
  useVisibleInterval(load, LOOK_AGAIN_MS);

  /** Show a change at once, save it, and load the board as the server has it. */
  const apply = async (change: ((b: Board) => Board) | null, save: () => Promise<unknown>, done?: string): Promise<boolean> => {
    changes.current += 1;
    if (change) setBoard((b) => b && change(b));
    try {
      await save();
      if (done) toast.success(done);
      return true;
    } catch (err) {
      toast.error((err as Error).message || "That didn't work. Try again.");
      return false;
    } finally {
      changes.current += 1;
      void load();
    }
  };

  const widgets = board?.widgets ?? [];
  const reorder = (id: string, to: number) => {
    const from = widgets.findIndex((w) => w.widget_id === id);
    if (from < 0 || to < 0 || to >= widgets.length || from === to) return;
    const next = [...widgets];
    next.splice(to, 0, next.splice(from, 1)[0]!);
    void apply((b) => ({ ...b, widgets: next }), () => widgetsApi.order(next.map((w) => w.widget_id)));
  };
  const save = (draft: WidgetDraft, share?: WidgetShare) => {
    const { spec, ...rest } = draft;
    // The old answer goes when the question changes, so an unchanged one isn't sent.
    const patchFor = (was: WidgetDraft) => (JSON.stringify(spec) === JSON.stringify(was.spec) ? rest : draft);
    const was = dialog.widget;
    if (was) return apply(null, () => widgetsApi.change(was.widget_id, patchFor(was)));
    const theirs = share?.kind === "connected" ? share.content : undefined;
    if (!share || !theirs) return apply(null, () => widgetsApi.add(draft), "Widget added");
    // Added from the share itself, so that what it was made from still counts. Then with what this person changed.
    return apply(null, async () => {
      const { widget_id } = await widgetsApi.addShared(share.share_id);
      const same = (Object.keys(draft) as (keyof WidgetDraft)[]).every((k) => JSON.stringify(draft[k]) === JSON.stringify(theirs[k]));
      if (!same) await widgetsApi.change(widget_id, patchFor(theirs));
    }, "Widget added");
  };
  const remove = async (w: Widget) => {
    if (!(await confirmDialog({ title: `Remove “${w.title}”?`, body: "Only the widget goes. The data behind it stays as it is.", confirm: "Remove", danger: true }))) return;
    await apply((b) => ({ ...b, widgets: b.widgets.filter((x) => x.widget_id !== w.widget_id) }), () => widgetsApi.remove(w.widget_id));
  };

  const found = widgets.some((w) => w.widget_id === widgetId);
  useEffect(() => {
    if (found) document.getElementById(widgetId!)?.scrollIntoView?.({ block: "center" });
  }, [found, widgetId]);

  const live = widgets.filter((w) => w.spec.type === "data").map((w) => w.widget_id);
  return (
    <Page
      title={greeting(me.display_name)}
      testId="board"
      busy={(!board && !problem) || reading.size > 0}
      actions={
        <>
          {live.length > 0 && (
            <Button variant="ghost" disabled={reading.size > 0} onClick={() => void refresh(live, true)}>
              <RefreshCw size={14} className={cn(reading.size > 0 && "animate-spin")} /> Refresh
            </Button>
          )}
          <Button disabled={!board || widgets.length >= board.max_widgets} onClick={() => setDialog({ open: true, widget: null })}>
            <Plus size={14} /> Add widget
          </Button>
        </>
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
        <div className="board-grid">
          {widgets.map((w, i) => (
            <section
              key={w.widget_id}
              id={w.widget_id}
              className={cn("widget", `is-${w.size}`, w.widget_id === widgetId && "is-linked", dragged === w.widget_id && "is-dragged", over === w.widget_id && dragged !== w.widget_id && "is-over")}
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
              <header
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", w.title);
                  setDragged(w.widget_id);
                }}
                onDragEnd={() => {
                  setDragged(null);
                  setOver(null);
                }}
              >
                <h2>{w.title}</h2>
                <GripVertical size={14} className="widget-grip" aria-hidden="true" />
                <Menu label={`Options for ${w.title}`} align="end" trigger={<EllipsisVertical size={15} />} triggerClassName="icon-tiny">
                  {w.spec.type === "data" && (
                    <MenuItem icon={<RefreshCw size={14} />} onClick={() => void refresh([w.widget_id], true)}>
                      Refresh now
                    </MenuItem>
                  )}
                  <MenuItem icon={<Pencil size={14} />} onClick={() => setDialog({ open: true, widget: w })}>
                    Edit
                  </MenuItem>
                  {w.spec.type === "data" && (
                    <MenuItem icon={<Share2 size={14} />} onClick={() => setSharing(w)}>
                      Share
                    </MenuItem>
                  )}
                  {SIZES.filter((s) => s.value !== w.size).map((s) => (
                    <MenuItem
                      key={s.value}
                      icon={<LayoutGrid size={14} />}
                      onClick={() =>
                        void apply(
                          (b) => ({ ...b, widgets: b.widgets.map((x) => (x.widget_id === w.widget_id ? { ...x, size: s.value } : x)) }),
                          () => widgetsApi.change(w.widget_id, { size: s.value }),
                        )
                      }
                    >
                      Make {s.label.toLowerCase()}
                    </MenuItem>
                  ))}
                  <MenuItem icon={<ArrowUp size={14} />} disabled={i === 0} onClick={() => reorder(w.widget_id, i - 1)}>
                    Move earlier
                  </MenuItem>
                  <MenuItem icon={<ArrowDown size={14} />} disabled={i === widgets.length - 1} onClick={() => reorder(w.widget_id, i + 1)}>
                    Move later
                  </MenuItem>
                  <MenuItem icon={<Trash2 size={14} />} onClick={() => void remove(w)}>
                    Remove
                  </MenuItem>
                </Menu>
              </header>
              <div className="widget-body">
                {w.spec.type === "inbox" ? <InboxWidget navigate={navigate} liveVersion={liveVersion} onRead={onNotificationsRead} />
                  : w.spec.type === "recent" ? <RecentWidget spaces={spaces} navigate={navigate} />
                  : w.rows ? <WidgetBlock spec={w.spec} rows={w.rows} />
                  : <p className="widget-note">{reading.has(w.widget_id) ? "Loading…" : w.error || stale || "Not loaded yet."}</p>}
              </div>
              {w.spec.type === "data" && <Source widget={w} reading={reading.has(w.widget_id)} problem={w.due ? stale : ""} />}
            </section>
          ))}
        </div>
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
      {sharing && <WidgetShareDialog widget={sharing} me={me.principal_id} onClose={() => setSharing(null)} />}
    </Page>
  );
}

/** Where the figures come from and how old they are. Old ones say so. */
function Source({ widget: w, reading, problem }: { widget: Widget; reading: boolean; problem: string }) {
  const failed = w.error || problem;
  return (
    <footer className={cn(failed && w.rows && "is-old")} title={w.fetched_at ? `Read ${dateTime(w.fetched_at)}` : undefined}>
      {failed && w.rows && <TriangleAlert size={12} />}
      <span>
        Warehouse
        {w.fetched_at && ` · ${failed ? `Last updated ${ago(w.fetched_at)}. ${failed}` : `Updated ${ago(w.fetched_at)}`}`}
      </span>
      {reading && <RefreshCw size={11} className="animate-spin" aria-label="Refreshing" />}
    </footer>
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
