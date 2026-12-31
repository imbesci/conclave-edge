import type { SendCheckView } from "@/lib/verification";

export const sendCheckListeners = new Map<string, Set<(next: SendCheckView) => void>>();
