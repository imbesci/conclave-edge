import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { type Dispatch, type SetStateAction, Fragment } from "react";
import { ProgressBar } from "../shared/ProgressBar";
import { QUEUE_BOX, QUEUE_ROW } from "../shared/grid-styles";
import type { UploadItem } from "./bulk-uploader-types";

type UploadProgressProps = {
  items: UploadItem[];
  setItems: Dispatch<SetStateAction<UploadItem[]>>;
  busy: boolean;
  runUploadBatch: (batch: UploadItem[]) => Promise<void>;
  doneCount: number;
  errCount: number;
  pct: number;
};
export function UploadProgress({
  items,
  setItems,
  busy,
  runUploadBatch,
  doneCount,
  errCount,
  pct,
}: UploadProgressProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="lbl">
          {doneCount} of {items.length} file{items.length === 1 ? "" : "s"} ready
          {errCount > 0 ? ` · ${errCount} failed` : ""}
        </span>
        <div className="flex gap-1.5">
          {errCount > 0 && !busy && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void runUploadBatch(items.filter((it) => it.status === "error"))}
            >
              <RefreshCw size={12} /> Retry failed ({errCount})
            </Button>
          )}
          {!busy && (
            <Button size="sm" variant="ghost" onClick={() => setItems([])}>
              Clear list
            </Button>
          )}
        </div>
      </div>
      <ProgressBar pct={pct} done={pct === 100 && errCount === 0} />
      <div className={QUEUE_BOX}>
        {items.map((it) => (
          <Fragment key={it.id}>
            <div className={QUEUE_ROW}>
              <span className="min-w-0 flex-1 truncate text-[var(--text)]" title={it.file.name}>
                {it.file.name}
              </span>
              <div className="inline-flex items-center gap-1.5 shrink-0">
                {(it.status === "uploading" || it.status === "checking") && (
                  <Loader2 size={12} className="animate-spin text-[var(--brand-accent)]" />
                )}
                {it.status === "done" && <CheckCircle2 size={12} className="text-[var(--ok)]" />}
                {it.status === "skipped" && <Badge variant="secondary">Skipped</Badge>}
                {it.status === "error" && <AlertTriangle size={12} className="text-[var(--alert-ink)]" />}
                <span
                  className={cn(
                    "lbl max-w-[220px] truncate",
                    it.status === "error" && "!text-[var(--alert-ink)]",
                  )}
                  title={it.detail}
                >
                  {it.detail}
                </span>
              </div>
            </div>
            {it.leftOut && it.leftOut.length > 0 && (
              <details className="px-2.5 pt-1 pb-2 text-xs text-[var(--muted-text)]">
                <summary>
                  {it.leftOut.length} file{it.leftOut.length === 1 ? "" : "s"} in this zip not added
                </summary>
                <ul className="mt-1.5 mb-0 pl-[18px]">
                  {it.leftOut.map((f, i) => (
                    <li key={`${f.name}-${i}`} className="[overflow-wrap:anywhere]">
                      <b>{f.name}</b>: {f.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
