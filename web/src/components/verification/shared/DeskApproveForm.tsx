import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { Stamp } from "lucide-react";
import {
  VERIF_INLINE_FORM_CLS,
  VERIF_INLINE_INPUT_CLS,
  VERIF_INLINE_ACTIONS_CLS,
} from "./verification-shared-constants";

export function DeskApproveForm({
  inputId,
  label,
  placeholder,
  note,
  approving,
  className,
  onNoteChange,
  onCancel,
  onSubmit,
}: {
  inputId: string;
  label: string;
  placeholder: string;
  note: string;
  approving: boolean;
  className?: string;
  onNoteChange: (v: string) => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <form className={cn(VERIF_INLINE_FORM_CLS, className)} onSubmit={onSubmit}>
      <label className="lbl" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        className={VERIF_INLINE_INPUT_CLS}
        value={note}
        maxLength={500}
        onChange={(e) => onNoteChange(e.target.value)}
        placeholder={placeholder}
      />
      <div className={VERIF_INLINE_ACTIONS_CLS}>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="accent" disabled={approving}>
          <Stamp size={12} />
          {approving ? "Saving…" : "Desk-approve"}
        </Button>
      </div>
    </form>
  );
}
