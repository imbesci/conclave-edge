import type { VerificationMode, ClaimVerdict } from "@/lib/verification/verification-types";

export const MODE_LABELS: Record<VerificationMode, string> = {
  off: "Off",
  on: "Check every answer",
  required: "Required before sending",
};
export const VERDICT_LABELS: Record<ClaimVerdict, string> = {
  supported: "Supported",
  calculated: "Calculated",
  partial: "Partly supported",
  unsupported: "Not supported",
  unchecked: "Couldn't check",
};
