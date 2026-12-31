import { Button } from "@/components/ui/Button";
import type { Person } from "@/lib/api";
import { cn } from "@/lib/utils";
import { MentionTextarea } from "./MentionTextarea";

export function InlineEditForm({
  value,
  onChange,
  people,
  placeholder,
  ariaLabel,
  saving,
  className,
  onCancel,
  onSave,
}: {
  value: string;
  onChange: (v: string) => void;
  people: Person[];
  placeholder: string;
  ariaLabel: string;
  saving: boolean;
  className?: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <MentionTextarea
        value={value}
        onChange={onChange}
        people={people}
        placeholder={placeholder}
        ariaLabel={ariaLabel}
        autoFocus
        onSubmitShortcut={onSave}
      />
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="accent" disabled={!value.trim() || saving} onClick={onSave}>
          Save
        </Button>
      </div>
    </div>
  );
}
