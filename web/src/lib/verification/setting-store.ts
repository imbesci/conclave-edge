import type { RoomVerificationSetting } from "@/lib/verification/verification-types";

export const settingStore = new Map<string, RoomVerificationSetting>();
export const settingListeners = new Map<string, Set<() => void>>();
export const inflightSettings = new Map<string, Promise<RoomVerificationSetting | undefined>>();
