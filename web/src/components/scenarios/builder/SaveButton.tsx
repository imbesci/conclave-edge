import * as Popover from "@radix-ui/react-popover";
import { Save } from "lucide-react";
import { useState } from "react";

import { Spinner } from "@/components/affectui/spinner";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export function SaveButton({
  label,
  askNote,
  disabled,
  saving,
  testId,
  onSave,
}: {
  label: string;
  askNote: boolean;
  disabled: boolean;
  saving: boolean;
  testId: string;
  onSave: (note: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const button = (
    <Button
      size="default"
      variant="accent"
      disabled={disabled || saving}
      data-testid={testId}
      onClick={askNote ? undefined : () => onSave("")}
    >
      {saving ? <Spinner size={13} /> : <Save size={13} />} {saving ? "Saving…" : label}
    </Button>
  );
  if (!askNote) return button;
  const save = () => {
    setOpen(false);
    onSave(note);
    setNote("");
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{button}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={10}
          className="z-50 flex w-[320px] flex-col gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--popover)] p-3.5 shadow-[var(--shadow-float)]"
        >
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            What changed?
            <Input
              autoFocus
              value={note}
              maxLength={500}
              placeholder="Optional"
              data-testid="builder-save-note"
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="accent" data-testid="builder-save-confirm" onClick={save}>
              {label}
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
