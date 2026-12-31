import { Badge } from "@/components/ui/Badge";
import type { CellProofTone } from "@/lib/grids/grid-review";
import { AlertTriangle, CheckCircle2, Edit3, Flag, ShieldCheck } from "lucide-react";

export function ProofBadge({
  tone,
  label,
  answerKind,
}: {
  tone: CellProofTone;
  label: string;
  answerKind?: string;
}) {
  if (!label) return null;
  const variant =
    tone === "signed"
      ? answerKind === "correction"
        ? "accent"
        : "success"
      : tone === "alert"
        ? "destructive"
        : tone === "warn"
          ? "warning"
          : tone === "verified"
            ? "success"
            : "secondary";
  return (
    <Badge variant={variant}>
      {answerKind === "correction" ? (
        <Edit3 size={11} />
      ) : answerKind === "confirmation" ? (
        <ShieldCheck size={11} />
      ) : tone === "verified" ? (
        <CheckCircle2 size={11} />
      ) : tone === "alert" ? (
        <AlertTriangle size={11} />
      ) : tone === "warn" ? (
        <Flag size={11} />
      ) : null}
      {label}
    </Badge>
  );
}
