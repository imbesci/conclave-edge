import { getCacheEpoch, onClearClientCaches } from "@/lib/http/cache-epoch";
import type { ApprovalPolicy, ReleaseRequest, WallCrossing } from "../types/approvals";
import type { ChannelBinding, ConnectorConfig } from "../types/connectors";
import type { InboxData } from "../types/inbox";
import type { Division } from "../types/people";
import type { PlatformConfig, ProviderSecretStatus } from "../types/platform";
import type { Playbook, ScheduleStatus } from "../types/playbooks";
import type { Skill } from "../types/skills";
import type { Space } from "../types/spaces";

export type AdminCacheEntry = {
  policies: ApprovalPolicy[];
  playbooks: Playbook[];
  schedules: ScheduleStatus[];
  divisions: Division[];
  platform?: PlatformConfig;
  platformHistory?: PlatformConfig[];
  connectors: ConnectorConfig[];
  bindings: ChannelBinding[];
  adminDivSpaces: Space[];
  secrets?: Record<string, ProviderSecretStatus>;
  fetchedAt: number;
};

export const PREFETCH_FRESH_MS = 12_000;
let inboxCache: { data: InboxData; fetchedAt: number } | undefined;

let skillsCache: { data: Skill[]; fetchedAt: number } | undefined;

let complianceCache: { crossings: WallCrossing[]; releases: ReleaseRequest[]; fetchedAt: number } | undefined;

let adminCache: AdminCacheEntry | undefined;

onClearClientCaches(() => {
  inboxCache = skillsCache = complianceCache = adminCache = undefined;
});

export const epochMatches = (ep?: number) => ep === undefined || ep === getCacheEpoch();
const isFresh = (entry: { fetchedAt: number } | undefined) =>
  Boolean(entry && Date.now() - entry.fetchedAt < PREFETCH_FRESH_MS);
export const isInboxFresh = () => isFresh(inboxCache);
export const isSkillsFresh = () => isFresh(skillsCache);
export const isComplianceFresh = () => isFresh(complianceCache);
export const isAdminFresh = () => isFresh(adminCache);

export const getCachedInbox = (): InboxData | undefined => inboxCache?.data;

export function setCachedInbox(data: InboxData, expectedEpoch?: number): void {
  if (epochMatches(expectedEpoch)) inboxCache = { data, fetchedAt: Date.now() };
}

export const getCachedSkills = (): Skill[] | undefined => skillsCache?.data;

export function setCachedSkills(data: Skill[], expectedEpoch?: number): void {
  if (epochMatches(expectedEpoch)) skillsCache = { data, fetchedAt: Date.now() };
}

export const getCachedCompliance = ():
  { crossings: WallCrossing[]; releases: ReleaseRequest[] } | undefined =>
  complianceCache ? { crossings: complianceCache.crossings, releases: complianceCache.releases } : undefined;

export function setCachedCompliance(
  crossings: WallCrossing[],
  releases: ReleaseRequest[],
  expectedEpoch?: number,
): void {
  if (epochMatches(expectedEpoch)) complianceCache = { crossings, releases, fetchedAt: Date.now() };
}

export const getCachedAdmin = (): AdminCacheEntry | undefined => adminCache;

export function setCachedAdmin(entry: Omit<AdminCacheEntry, "fetchedAt">, expectedEpoch?: number): void {
  if (epochMatches(expectedEpoch)) adminCache = { ...entry, fetchedAt: Date.now() };
}
