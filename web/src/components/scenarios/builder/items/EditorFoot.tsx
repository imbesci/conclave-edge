import { Button } from "@/components/ui/Button";
import { confirmDialog } from "@/lib/interface/confirm";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useBuilder } from "../context";
import { CommitBox } from "../controls";
import { usedBy } from "../model/results";
import { lostWith } from "../model/lost-with";
import { cleanName } from "../model/rename-from-label";
import { itemAt } from "../model/item-lookup";
import type { ItemRef } from "../model/model-types";
import { removeItem } from "../model/remove-item";

export function EditorFoot({ item, children }: { item: ItemRef; children?: React.ReactNode }) {
  const b = useBuilder();
  const it = itemAt(b.doc, item);
  if (!it) return null;
  const readers = usedBy(b.doc, it.name);
  const onlyOne =
    item.kind !== "table" && (item.kind === "input" ? b.doc.inputs : b.doc.formulas).length <= 1;

  const remove = async () => {
    const before = { doc: b.doc, tests: b.tests };
    const lost = lostWith(before, item);
    if (readers.length || lost.length) {
      const names = readers.map((r) => `“${r.label}”`).join(", ");
      const ok = await confirmDialog({
        title: `Remove “${it.label}”?`,
        body: [
          readers.length
            ? `${names} ${readers.length === 1 ? "uses" : "use"} it and will show an error until changed.`
            : "",
          lost.length ? `This also removes ${lost.join(", ")}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
        confirm: "Remove",
        danger: true,
      });
      if (!ok) return;
    }
    const after = removeItem(before, item);
    b.select(null);
    b.change((d) => (d.doc === before.doc && d.tests === before.tests ? after : removeItem(d, item)));
    toast(`Removed “${it.label}”`, {
      action: {
        label: "Undo",
        onClick: () => b.change((d) => (d.doc === after.doc && d.tests === after.tests ? before : d)),
      },
    });
  };

  return (
    <div className="cb-foot">
      <label className="inline-flex items-center gap-2">
        <span>Name in formulas</span>
        <CommitBox
          className="cb-name"
          value={it.name}
          spellCheck={false}
          maxLength={40}
          aria-label="Name in formulas"
          onCommit={(text) => {
            const name = cleanName(b.doc, item, text);
            if (name) b.rename(item, name);
          }}
        />
      </label>
      {children}
      <Button
        size="sm"
        variant="ghost"
        className="ml-auto"
        disabled={onlyOne}
        title={onlyOne ? `A calculator needs at least one ${item.kind}` : undefined}
        data-testid="builder-remove-item"
        onClick={() => void remove()}
      >
        <Trash2 size={13} /> Remove
      </Button>
    </div>
  );
}
