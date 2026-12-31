import type { SendCheckView } from "@/lib/verification/verification-types";

export const sendCheckListeners = new Map<string, Set<(next: SendCheckView) => void>>();
