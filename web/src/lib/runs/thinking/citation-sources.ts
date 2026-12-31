import type { SourceBadgeProps } from "@/components/affectui/source-badge/source-badge";
import { resolveSourceProvider } from "@/components/affectui/source-badge/source-badge-helpers";
import { sourceProviderLabel } from "@/components/affectui/source-badge/source-provider-label";
import type { ThinkingSource } from "@/components/affectui/thinking-state/thinking-state-types";
import { extractFilenameFromText } from "@/lib/runs/thinking/step-arguments";
import { HTTP_URL_RE } from "@/lib/runs/thinking/step-urls";
import type { GroupedCitation } from "@/lib/format/grouped-citations";

export function groupedCitationToSource(group: GroupedCitation): ThinkingSource {
  const first = group.items[0];
  const candidateUrl = HTTP_URL_RE.test(group.baseRef)
    ? group.baseRef
    : first?.object_ref && HTTP_URL_RE.test(first.object_ref)
      ? first.object_ref
      : undefined;
  const filename = extractFilenameFromText(group.label) ?? extractFilenameFromText(group.baseRef);
  const isFileServer = group.server === "room_files" || group.server === "artifacts";
  const provider = resolveSourceProvider({
    provider: isFileServer ? (filename ? undefined : group.server) : group.server,
    url: candidateUrl,
    filename,
  });
  const providerLabel = sourceProviderLabel(provider);
  const redundant = group.label.toLowerCase().startsWith(providerLabel.toLowerCase()) || Boolean(filename);

  return {
    id: group.key,
    provider,
    providerName: redundant ? undefined : providerLabel,
    title: group.label,
    url: candidateUrl,
    filename,
    meta: group.badge && group.badge !== providerLabel ? group.badge : undefined,
  };
}

export function sourceBadgePropsForCitation(group: GroupedCitation): SourceBadgeProps {
  const src = groupedCitationToSource(group);
  return {
    provider: src.provider,
    url: src.url,
    filename: src.filename,
  };
}
