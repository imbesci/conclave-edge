import { settingStore, settingListeners } from "@/lib/verification/setting-store";
import { notifyKey } from "@/lib/verification/subscriptions";
import { ensureEpoch } from "@/lib/verification/verification-store";
import type { RoomVerificationSetting } from "@/lib/verification/verification-types";

export function publishRoomVerificationSetting(spaceId: string, setting: RoomVerificationSetting): void {
  ensureEpoch();
  settingStore.set(spaceId, setting);
  notifyKey(settingListeners, spaceId);
}
