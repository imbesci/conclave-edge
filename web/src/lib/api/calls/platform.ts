import { req } from "@/lib/http/request";
import { invalidateModelsCache } from "../cache/models";
import type { PlatformConfig, ProviderSecretStatus } from "../types/platform";

export const platformCalls = {
  platformConfig: () => req<PlatformConfig>("GET", "/api/config/platform"),
  platformConfigHistory: () => req<PlatformConfig[]>("GET", "/api/config/platform/history"),
  updatePlatformConfig: async (body: Record<string, any>) => {
    const res = await req<PlatformConfig>("POST", "/api/config/platform", body);
    invalidateModelsCache();
    return res;
  },
  providerSecrets: () => req<Record<string, ProviderSecretStatus>>("GET", "/api/admin/provider-secrets"),
  setProviderSecret: (provider: "openrouter", api_key: string, reason = "Updated OpenRouter API key") =>
    req<ProviderSecretStatus>("PUT", `/api/admin/provider-secrets/${provider}`, { api_key, reason }),
  deleteProviderSecret: (provider: "openrouter") =>
    req<ProviderSecretStatus>("DELETE", `/api/admin/provider-secrets/${provider}`),
};
