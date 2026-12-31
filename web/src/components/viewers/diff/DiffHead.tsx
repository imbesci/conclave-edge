import { Button } from "@/components/ui/Button";
import type { DiffResult } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { GitCompare } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type DiffHeadProps = {
  onClose: () => void;
  diff: DiffResult | undefined;
  layout: "split" | "unified";
  setLayout: Dispatch<SetStateAction<"split" | "unified">>;
};
export function DiffHead({ onClose, diff, layout, setLayout }: DiffHeadProps) {
  return (
    <header className="diff-head">
      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
        <GitCompare size={18} color="var(--brand-accent)" />
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
            {diff
              ? diff.kind === "files"
                ? "Document version comparison"
                : diff.playbook_name || "Playbook run comparison"
              : "Comparison"}
          </h2>
          {diff && (
            <div className="lbl" style={{ marginTop: 2 }}>
              {diff.kind === "files"
                ? `${diff.left["name"]} → ${diff.right["name"]}`
                : `${dateTime(diff.left["completed_at"])} → ${dateTime(diff.right["completed_at"])}`}
            </div>
          )}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
        <Button
          variant={layout === "split" ? "default" : "outline"}
          size="sm"
          onClick={() => setLayout("split")}
        >
          Side-by-side
        </Button>
        <Button
          variant={layout === "unified" ? "default" : "outline"}
          size="sm"
          onClick={() => setLayout("unified")}
        >
          Unified
        </Button>
        <Button variant="ghost" size="sm" aria-label="Close diff" onClick={onClose}>
          ×
        </Button>
      </div>
    </header>
  );
}
