import { Menu, MenuItem } from "@/components/ui/Menu";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type Board, type Widget } from "@/lib/widgets/widget-types";
import {
  ArrowDown,
  ArrowUp,
  EllipsisVertical,
  GripVertical,
  LayoutGrid,
  Pencil,
  RefreshCw,
  Share2,
  Trash2,
} from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { SIZES } from "../widget-dialog/WidgetFields";
import { useBoardEdits } from "./useBoardEdits";

type WidgetCardHeaderProps = {
  refresh: (ids: string[], force?: boolean) => Promise<void>;
  apply: (
    change: ((b: Board) => Board) | null,
    save: () => Promise<unknown>,
    done?: string,
  ) => Promise<boolean>;
  widgets: Widget[];
  boardEdits: ReturnType<typeof useBoardEdits>;
  setSharing: Dispatch<SetStateAction<Widget | null>>;
  setDragged: Dispatch<SetStateAction<string | null>>;
  setOver: Dispatch<SetStateAction<string | null>>;
  w: Widget;
  i: number;
};
export function WidgetCardHeader({
  refresh,
  apply,
  widgets,
  boardEdits,
  setSharing,
  setDragged,
  setOver,
  w,
  i,
}: WidgetCardHeaderProps) {
  const { reorder, setDialog, remove } = boardEdits;

  return (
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
      <Menu
        label={`Options for ${w.title}`}
        align="end"
        trigger={<EllipsisVertical size={15} />}
        triggerClassName="icon-tiny"
      >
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
                (b) => ({
                  ...b,
                  widgets: b.widgets.map((x) => (x.widget_id === w.widget_id ? { ...x, size: s.value } : x)),
                }),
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
        <MenuItem
          icon={<ArrowDown size={14} />}
          disabled={i === widgets.length - 1}
          onClick={() => reorder(w.widget_id, i + 1)}
        >
          Move later
        </MenuItem>
        <MenuItem icon={<Trash2 size={14} />} onClick={() => void remove(w)}>
          Remove
        </MenuItem>
      </Menu>
    </header>
  );
}
