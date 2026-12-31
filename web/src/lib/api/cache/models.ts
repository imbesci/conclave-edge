import { req } from "@/lib/http/request";
import { getCacheEpoch, onClearClientCaches } from "@/lib/http/cache-epoch";
import type { ModelsCatalog } from "../types/models";

const MODELS_FRESH_MS = 30_000;

let modelsCache: { data: ModelsCatalog; fetchedAt: number } | undefined;

onClearClientCaches(() => {
  modelsCache = undefined;
});

export const getCachedModels = (): ModelsCatalog | undefined => modelsCache?.data;

export const invalidateModelsCache = (): void => {
  modelsCache = undefined;
};

export async function models(force = false): Promise<ModelsCatalog> {
  if (!force && modelsCache && Date.now() - modelsCache.fetchedAt < MODELS_FRESH_MS) return modelsCache.data;
  const ep = getCacheEpoch();
  const data = await req<ModelsCatalog>("GET", "/api/models");
  if (ep === getCacheEpoch()) modelsCache = { data, fetchedAt: Date.now() };
  return data;
}
