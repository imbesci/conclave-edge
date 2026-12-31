import { cn } from "@/lib/utils";
import type { VerifiedClaim } from "@/lib/verification/verification-types";
import { cleanClaimText } from "../shared/verification-shared-helpers";

export function ClaimListRow({
  claim,
  selected,
  meta,
  tone,
  onSelect,
}: {
  claim: VerifiedClaim;
  selected: boolean;
  meta: string;
  tone: "unsupported" | "flagged" | "unchecked" | "waiting" | "pass";
  onSelect: () => void;
}) {
  const rowTone =
    tone === "unsupported"
      ? "border-[color-mix(in_srgb,var(--alert-line)_75%,var(--line))] bg-[color-mix(in_srgb,var(--alert-bg)_42%,var(--card))]"
      : tone === "flagged"
        ? "border-[color-mix(in_srgb,var(--warn-line)_75%,var(--line))] bg-[color-mix(in_srgb,var(--warn-bg)_42%,var(--card))]"
        : tone === "unchecked"
          ? "border-dashed border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)]"
          : "border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_45%,transparent)]";
  const dotTone =
    tone === "unsupported"
      ? "bg-[var(--destructive)]"
      : tone === "flagged"
        ? "bg-[var(--warn-line)]"
        : tone === "pass"
          ? "bg-[var(--ok)]"
          : "bg-[var(--muted-text)]";
  return (
    <button
      type="button"
      className={cn(
        "proof-claim-item verif-claim-row flex w-full cursor-pointer items-start gap-2 rounded-[10px] border px-2.5 py-2 text-left font-[inherit] text-[var(--text)] transition-colors duration-150 hover:border-[var(--line-strong)] hover:bg-[var(--surface-subtle)]",
        tone === "pass" && "is-pass",
        rowTone,
        selected && "is-focused !border-[var(--brand-accent)] shadow-[0_0_0_1px_var(--brand-accent)]",
      )}
      onClick={onSelect}
    >
      <span className={cn("mt-[5px] size-[7px] flex-none rounded-full", dotTone)} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-[12.5px] leading-[1.4] text-[var(--text)]">
          {cleanClaimText(claim.text)}
        </span>
        <span className="text-[11px] text-[var(--muted-text)]">{meta}</span>
      </span>
    </button>
  );
}
