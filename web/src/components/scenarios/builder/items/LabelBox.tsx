import { Input } from "@/components/ui/Input";
import { useBuilder } from "../context";
import { isUnnamed } from "../model/item-names";
import type { ItemRef } from "../model/model-types";
import { patchItem } from "../model/patch-item";

export function LabelBox({ item, label }: { item: ItemRef; label: string }) {
  const b = useBuilder();
  const fresh = isUnnamed(label);
  return (
    <Input
      value={label}
      maxLength={80}
      autoFocus={fresh}
      onFocus={(e) => fresh && e.currentTarget.select()}
      onChange={(e) => b.change((d) => patchItem(d, item, { label: e.target.value }))}
      onBlur={() => b.settleName(item)}
      onKeyDown={(e) => e.key === "Enter" && b.settleName(item)}
    />
  );
}
