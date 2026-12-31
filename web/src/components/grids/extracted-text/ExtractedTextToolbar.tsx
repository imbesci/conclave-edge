import { Button } from "@/components/ui/Button";
import type { FileTextWindow } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

export const MINI_INPUT =
  "h-[30px] rounded-md border border-[var(--input)] bg-[var(--card)] text-[var(--text)] px-2 text-[12.5px]";
type ExtractedTextToolbarProps = {
  win: FileTextWindow | null;
  loading: boolean;
  pageInput: string;
  setPageInput: Dispatch<SetStateAction<string>>;
  findInput: string;
  setFindInput: Dispatch<SetStateAction<string>>;
  handleJumpPage: (e: React.FormEvent) => void;
  handleFind: (e: React.FormEvent) => void;
  maxPage: number | undefined;
};
export function ExtractedTextToolbar({
  win,
  loading,
  pageInput,
  setPageInput,
  findInput,
  setFindInput,
  handleJumpPage,
  handleFind,
  maxPage,
}: ExtractedTextToolbarProps) {
  return (
    <div className="flex flex-wrap gap-2 items-center p-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)]">
      <form onSubmit={handleJumpPage} className="inline-flex items-center gap-1.5">
        <label className="lbl whitespace-nowrap" htmlFor="extracted-page-input">
          Page
        </label>
        <input
          id="extracted-page-input"
          type="number"
          min={1}
          max={maxPage}
          value={pageInput}
          onChange={(e) => setPageInput(e.target.value)}
          placeholder={maxPage ? `1–${maxPage}` : "e.g. 12"}
          className={cn(MINI_INPUT, "w-[86px]")}
        />
        <Button type="submit" size="sm" variant="outline" disabled={!pageInput.trim() || loading}>
          Go
        </Button>
      </form>

      <form onSubmit={handleFind} className="inline-flex items-center gap-1.5 flex-[1_1_180px] min-w-0">
        <div className="relative flex-1 min-w-[120px]">
          <Search
            size={12}
            className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--muted-text)] pointer-events-none"
          />
          <input
            value={findInput}
            onChange={(e) => setFindInput(e.target.value)}
            placeholder="Find text in this file…"
            aria-label="Find text in this file"
            className={cn(MINI_INPUT, "w-full pl-[26px]")}
          />
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={loading}>
          Find
        </Button>
      </form>

      {win && win.sections > 0 && (
        <span className="lbl whitespace-nowrap">
          {win.sections.toLocaleString()} sections{maxPage ? ` · ${maxPage.toLocaleString()} pages` : ""}
        </span>
      )}
    </div>
  );
}
