import { Button } from "@/components/ui/Button";
import { Minus, MoveHorizontal, Plus } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type PdfPageControlsProps = {
  current: number;
  count: number;
  zoom: number | null;
  setZoom: Dispatch<SetStateAction<number | null>>;
  scale: number;
  goToPage: (p: number) => void;
  zoomBy: (dir: 1 | -1) => void;
  pageInput: string | null;
  setPageInput: Dispatch<SetStateAction<string | null>>;
};
export function PdfPageControls({
  current,
  count,
  zoom,
  setZoom,
  scale,
  goToPage,
  zoomBy,
  pageInput,
  setPageInput,
}: PdfPageControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 max-sm:gap-1.5">
      <label className="lbl pdf-doc-page inline-flex items-center gap-1.5 whitespace-nowrap max-sm:gap-1">
        <span className="hide-sm">Page</span>
        <input
          className="h-7 w-[46px] max-sm:w-[38px] rounded-md border border-[var(--input)] bg-[var(--card)] px-1.5 text-center font-[inherit] text-[12.5px] text-[var(--text)] box-border"
          inputMode="numeric"
          aria-label="Page"
          value={pageInput ?? String(current)}
          disabled={!count}
          onChange={(e) => {
            setPageInput(e.target.value);
            const n = Number(e.target.value);
            if (Number.isInteger(n) && n >= 1 && n <= count) goToPage(n);
          }}
          onFocus={(e) => e.target.select()}
          onBlur={() => setPageInput(null)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        {count > 0 && (
          <span>
            <span className="max-sm:hidden">of </span>
            <span className="hidden max-sm:inline">/</span>
            {count}
          </span>
        )}
      </label>
      <span className="inline-flex items-center gap-0.5">
        <Button
          size="icon"
          variant="ghost"
          className="max-sm:h-7 max-sm:w-7"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => zoomBy(-1)}
        >
          <Minus size={14} />
        </Button>
        <span className="lbl min-w-[40px] max-sm:min-w-[34px] text-center tabular-nums" aria-label="Zoom">
          {scale ? `${Math.round(scale * 100)}%` : ""}
        </span>
        <Button
          size="icon"
          variant="ghost"
          className="max-sm:h-7 max-sm:w-7"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => zoomBy(1)}
        >
          <Plus size={14} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="max-sm:hidden"
          aria-label="Fit width"
          title="Fit width"
          aria-pressed={zoom === null}
          onClick={() => setZoom(null)}
        >
          <MoveHorizontal size={14} />
        </Button>
      </span>
    </div>
  );
}
