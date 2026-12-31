import type { GridQuestion, GridDetail, GridColumn } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { ArrowLeft, ArrowRight, Pencil, RefreshCw, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type ColumnMenuProps = {
  setEditCol: Dispatch<SetStateAction<{ columnId: string; draft: GridQuestion } | null>>;
  grid: GridDetail;
  colMenu: { col: GridColumn; x: number; y: number };
  setColMenu: Dispatch<SetStateAction<{ col: GridColumn; x: number; y: number } | null>>;
  columns: GridColumn[];
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  handleMoveCol: (colId: string, delta: -1 | 1) => Promise<void>;
  handleRemoveCol: (col: GridColumn) => Promise<void>;
};
export function ColumnMenu({
  setEditCol,
  grid,
  colMenu,
  setColMenu,
  columns,
  handleAskAgain,
  handleMoveCol,
  handleRemoveCol,
}: ColumnMenuProps) {
  return (
    <div
      className="fixed z-[90] min-w-[185px] p-1 rounded-lg border border-[var(--line)] bg-[var(--popover)] shadow-[var(--shadow-float)] flex flex-col gap-0.5"
      style={{ left: colMenu.x, top: colMenu.y }}
      onClick={(e) => e.stopPropagation()}
    >
      {[
        {
          icon: <Pencil size={13} />,
          label: "Edit question / flag rule",
          show: true,
          disabled: false,
          danger: false,
          run: () => {
            const { column_id, ...q } = colMenu.col;
            setEditCol({ columnId: column_id, draft: q });
          },
        },
        {
          icon: <RefreshCw size={13} />,
          label: "Ask this column again",
          show: grid.can_ask,
          disabled: false,
          danger: false,
          run: () => void handleAskAgain({ column_ids: [colMenu.col.column_id] }),
        },
        {
          icon: <ArrowLeft size={13} />,
          label: "Move left",
          show: true,
          disabled: columns[0]?.column_id === colMenu.col.column_id,
          danger: false,
          run: () => void handleMoveCol(colMenu.col.column_id, -1),
        },
        {
          icon: <ArrowRight size={13} />,
          label: "Move right",
          show: true,
          disabled: columns[columns.length - 1]?.column_id === colMenu.col.column_id,
          danger: false,
          run: () => void handleMoveCol(colMenu.col.column_id, 1),
        },
        {
          icon: <Trash2 size={13} />,
          label: "Remove column",
          show: true,
          disabled: false,
          danger: true,
          run: () => void handleRemoveCol(colMenu.col),
        },
      ]
        .filter((item) => item.show)
        .map((item) => (
          <button
            key={item.label}
            type="button"
            disabled={item.disabled}
            className={cn(
              "flex items-center gap-2 w-full px-2.5 py-[7px] border-0 rounded-md bg-transparent text-[12.5px] text-left cursor-pointer hover:enabled:bg-[var(--hover)] disabled:opacity-45 disabled:cursor-not-allowed",
              item.danger ? "text-[var(--alert-ink)]" : "text-[var(--text)]",
            )}
            onClick={() => {
              setColMenu(null);
              item.run();
            }}
          >
            {item.icon} {item.label}
          </button>
        ))}
    </div>
  );
}
