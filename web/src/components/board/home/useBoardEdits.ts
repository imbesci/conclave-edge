import { confirmDialog } from "@/lib/interface/confirm";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type Board, type Widget, type WidgetDraft, type WidgetShare } from "@/lib/widgets/widget-types";
import { useState, useEffect } from "react";

export function useBoardEdits(
  widgetId: string | undefined,
  apply: (
    change: ((b: Board) => Board) | null,
    save: () => Promise<unknown>,
    done?: string,
  ) => Promise<boolean>,
  widgets: Widget[],
) {
  const reorder = (id: string, to: number) => {
    const from = widgets.findIndex((w) => w.widget_id === id);
    if (from < 0 || to < 0 || to >= widgets.length || from === to) return;
    const next = [...widgets];
    next.splice(to, 0, next.splice(from, 1)[0]!);
    void apply(
      (b) => ({ ...b, widgets: next }),
      () => widgetsApi.order(next.map((w) => w.widget_id)),
    );
  };
  const [dialog, setDialog] = useState<{ open: boolean; widget: Widget | null }>({
    open: false,
    widget: null,
  });
  const save = (draft: WidgetDraft, share?: WidgetShare) => {
    const { spec, ...rest } = draft;
    const patchFor = (was: WidgetDraft) => (JSON.stringify(spec) === JSON.stringify(was.spec) ? rest : draft);
    const was = dialog.widget;
    if (was) return apply(null, () => widgetsApi.change(was.widget_id, patchFor(was)));
    const theirs = share?.kind === "connected" ? share.content : undefined;
    if (!share || !theirs) return apply(null, () => widgetsApi.add(draft), "Widget added");
    return apply(
      null,
      async () => {
        const { widget_id } = await widgetsApi.addShared(share.share_id);
        const same = (Object.keys(draft) as (keyof WidgetDraft)[]).every(
          (k) => JSON.stringify(draft[k]) === JSON.stringify(theirs[k]),
        );
        if (!same)
          await widgetsApi.change(widget_id, patchFor(theirs)).catch(async (err) => {
            await widgetsApi.remove(widget_id).catch(() => {});
            throw err;
          });
      },
      "Widget added",
    );
  };
  const remove = async (w: Widget) => {
    if (
      !(await confirmDialog({
        title: `Remove “${w.title}”?`,
        body: "Only the widget goes. The data behind it stays as it is.",
        confirm: "Remove",
        danger: true,
      }))
    )
      return;
    await apply(
      (b) => ({ ...b, widgets: b.widgets.filter((x) => x.widget_id !== w.widget_id) }),
      () => widgetsApi.remove(w.widget_id),
    );
  };
  const found = widgets.some((w) => w.widget_id === widgetId);
  useEffect(() => {
    if (found) document.getElementById(widgetId!)?.scrollIntoView?.({ block: "center" });
  }, [found, widgetId]);
  return { reorder, dialog, setDialog, save, remove };
}
