import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import type { VerifiedClaim } from "@/lib/verification/verification-types";

export const VERIF_CALC_BOX_CLS =
  "flex flex-col gap-1 rounded-md border border-[var(--line)] bg-[var(--card)] px-2 py-1.5 text-[12px]";
export function ClaimCalculations({
  calculations,
  spaceId,
  messageId,
  detailed = false,
}: {
  calculations: VerifiedClaim["calculations"];
  spaceId: string;
  messageId: string;
  detailed?: boolean;
}) {
  if (!calculations?.length) return null;
  return (
    <div className={VERIF_CALC_BOX_CLS}>
      {calculations.map((calc, idx) => (
        <div key={idx} className={detailed ? "flex flex-col gap-1.5" : undefined}>
          <div className="font-mono text-[11.5px] text-[var(--text)]">
            {calc.expression}
            {calc.result !== undefined ? ` = ${calc.result}` : ""}
          </div>
          {detailed && calc.inputs.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              {calc.inputs.map((inp, iIdx) => (
                <div
                  key={iIdx}
                  className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] py-[3px] text-[12px] first:border-t-0 first:pt-0"
                >
                  <span>
                    <span className="lbl">{inp.name}:</span> <strong>{inp.value}</strong>
                  </span>
                  {inp.evidence && <EvidenceLink evidence={inp.evidence} context={{ spaceId, messageId }} />}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
