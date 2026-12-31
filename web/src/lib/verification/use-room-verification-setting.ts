import { getCacheEpoch } from "../http/cache-epoch";
import { ensureEpoch, storeEpoch } from "@/lib/verification/verification-store";
import { subscribeKey } from "./subscriptions";
import { settingStore, inflightSettings, settingListeners } from "@/lib/verification/setting-store";
import { publishRoomVerificationSetting } from "./publish-room-setting";
import { verificationApi } from "@/lib/verification/verification-api";
import type { RoomVerificationSetting, VerificationMode } from "@/lib/verification/verification-types";
import { useState, useCallback, useEffect } from "react";

export function useRoomVerificationSetting(spaceId?: string): {
  setting: RoomVerificationSetting | undefined;
  loading: boolean;
  error: string | undefined;
  reload: () => Promise<void>;
  saveMode: (mode: VerificationMode) => Promise<RoomVerificationSetting>;
} {
  ensureEpoch();
  const [setting, setSetting] = useState<RoomVerificationSetting | undefined>(() =>
    spaceId ? settingStore.get(spaceId) : undefined,
  );
  const [loading, setLoading] = useState(Boolean(spaceId && !settingStore.get(spaceId)));
  const [error, setError] = useState<string | undefined>(undefined);

  const load = useCallback(
    async (force = false) => {
      if (!spaceId) return;
      ensureEpoch();
      const ep = storeEpoch;
      if (!force && settingStore.has(spaceId)) {
        setSetting(settingStore.get(spaceId));
        setLoading(false);
        return;
      }
      setLoading(!settingStore.has(spaceId));
      let job = !force ? inflightSettings.get(spaceId) : undefined;
      if (!job) {
        job = verificationApi
          .getRoomSetting(spaceId)
          .then((res) => {
            if (ep === getCacheEpoch()) publishRoomVerificationSetting(spaceId, res);
            return res;
          })
          .finally(() => {
            if (inflightSettings.get(spaceId) === job) inflightSettings.delete(spaceId);
          });
        inflightSettings.set(spaceId, job);
      }
      try {
        await job;
        if (ep === getCacheEpoch()) setError(undefined);
      } catch (err) {
        if (ep === getCacheEpoch())
          setError((err as Error).message || "Could not load answer checking setting");
      } finally {
        if (ep === getCacheEpoch()) setLoading(false);
      }
    },
    [spaceId],
  );

  useEffect(() => {
    if (!spaceId) {
      setSetting(undefined);
      setLoading(false);
      setError(undefined);
      return;
    }
    ensureEpoch();
    setSetting(settingStore.get(spaceId));
    const unsub = subscribeKey(settingListeners, spaceId, () => setSetting(settingStore.get(spaceId)));
    void load(false);
    return unsub;
  }, [spaceId, load]);

  const saveMode = useCallback(
    async (mode: VerificationMode) => {
      if (!spaceId) throw new Error("No room selected");
      const updated = await verificationApi.setRoomSetting(spaceId, mode);
      publishRoomVerificationSetting(spaceId, updated);
      return updated;
    },
    [spaceId],
  );

  return { setting, loading, error, reload: () => load(true), saveMode };
}
