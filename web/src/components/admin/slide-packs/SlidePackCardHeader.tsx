import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { type SlidePack, slidePacksApi } from "@/lib/files/slide-packs";
import { ChevronDown, ChevronRight, Download, Sparkles, Star } from "lucide-react";
import { ConfirmDeleteAction } from "../shared/ConfirmDeleteAction";
import { useSlidePackActions } from "./useSlidePackActions";

export function formatBytes(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)} MB`;
  if (n >= 1000) return `${Math.round(n / 1000)} KB`;
  return `${n} B`;
}
type SlidePackCardHeaderProps = {
  slidePackActions: ReturnType<typeof useSlidePackActions>;
  pack: SlidePack;
  expanded: boolean;
  swatches: [string, string][];
};
type SlidePackIdentityProps = {
  pack: SlidePack;
  expanded: boolean;
  swatches: [string, string][];
  toggleExpand: (packId: string) => Promise<void>;
};

function SlidePackIdentity({ pack, expanded, swatches, toggleExpand }: SlidePackIdentityProps) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-left text-[14px] font-semibold text-[var(--text)] hover:underline"
          onClick={() => void toggleExpand(pack.pack_id)}
        >
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>{pack.name}</span>
        </button>
        <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--muted-text)]">
          {pack.slug}
        </code>
        <Badge variant="secondary">{pack.scope_label}</Badge>
        {pack.is_default && pack.enabled && !pack.epoch_restricted && (
          <Badge variant="accent">
            <Star size={11} className="mr-1 inline" />
            Default
          </Badge>
        )}
        {pack.epoch_restricted && (
          <Badge
            variant="warning"
            title="A new member joined after this room pack was uploaded; re-upload or re-confirm Default to restore it for room tasks"
          >
            Epoch-restricted
          </Badge>
        )}
        {!pack.enabled && <Badge variant="warning">Disabled</Badge>}
      </div>

      {(pack.when_to_use || pack.description) && (
        <p className="mt-1 mb-0 text-[13px] text-[var(--muted-text)]">
          {pack.when_to_use || pack.description}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-[var(--muted-text)]">
        <span>
          {pack.template_filename} ({formatBytes(pack.template_size_bytes)})
        </span>
        <span>· {pack.layout_count} layouts</span>
        <span>· {pack.sample_slide_count} sample slides</span>
        <span className="inline-flex items-center gap-1 text-[var(--text)]">
          <Sparkles size={12} />
          {pack.icon_count} corporate icons
        </span>
        {pack.theme_summary?.heading_font && (
          <span>
            · {pack.theme_summary.heading_font}
            {pack.theme_summary.body_font && pack.theme_summary.body_font !== pack.theme_summary.heading_font
              ? ` / ${pack.theme_summary.body_font}`
              : ""}
          </span>
        )}
        {swatches.length > 0 && (
          <span className="inline-flex items-center gap-1" title="Extracted corporate theme palette">
            {swatches.map(([slot, hex]) => (
              <span
                key={slot}
                title={`${slot}: #${hex}`}
                className="inline-block h-3.5 w-3.5 rounded-full border border-[var(--line-strong)]"
                style={{ backgroundColor: `#${hex}` }}
              />
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

export function SlidePackCardHeader({
  slidePackActions,
  pack,
  expanded,
  swatches,
}: SlidePackCardHeaderProps) {
  const { toggleExpand, busyId, handleSetDefault, handleToggleEnabled, handleArchive } = slidePackActions;

  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <SlidePackIdentity pack={pack} expanded={expanded} swatches={swatches} toggleExpand={toggleExpand} />

      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {pack.can_edit && (
          <Button
            size="sm"
            variant={pack.is_default ? "outline" : "ghost"}
            disabled={busyId === pack.pack_id}
            onClick={() => void handleSetDefault(pack, !pack.is_default)}
          >
            <Star size={13} />
            {pack.is_default ? "Default" : "Set default"}
          </Button>
        )}
        {pack.can_edit && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busyId === pack.pack_id}
            onClick={() => void handleToggleEnabled(pack)}
          >
            {pack.enabled ? "Disable" : "Enable"}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          title="Download original template"
          onClick={() => void slidePacksApi.download(pack.pack_id, pack.template_filename)}
        >
          <Download size={13} />
        </Button>
        {pack.can_edit && (
          <ConfirmDeleteAction
            busy={busyId === pack.pack_id}
            ariaLabel={`Archive ${pack.name}`}
            confirmLabel="Archive"
            onConfirm={() => handleArchive(pack)}
          />
        )}
      </div>
    </div>
  );
}
