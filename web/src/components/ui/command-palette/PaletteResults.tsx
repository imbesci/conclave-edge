import { Command } from "cmdk";
import type { RefObject } from "react";
import { usePaletteController } from "./usePaletteController";
import { Tag } from "./CommandTag";

type PaletteResultsProps = {
  openInNewTabRef: RefObject<boolean>;
  paletteController: ReturnType<typeof usePaletteController>;
};
export function PaletteResults({ openInNewTabRef, paletteController }: PaletteResultsProps) {
  const { grouped, openHrefInNewTab, noResults } = paletteController;

  return (
    <Command.List className="min-h-0 flex-1 overflow-y-auto px-2 pb-2.5 pt-1.5">
      <Command.Empty className="cmdk-empty px-3 pb-2.5 pt-4">
        No matching content in your accessible spaces.
      </Command.Empty>
      {noResults && (
        <div className="cmdk-empty px-3 pb-2.5 pt-4">No matching content in your accessible spaces.</div>
      )}
      {grouped.map((group) => (
        <Command.Group
          key={group.name}
          heading={group.name}
          className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-[var(--muted-text)]"
        >
          {group.items.map((item) => {
            const content = (
              <>
                <span className="cmdk-ico mt-0.5 shrink-0 text-[var(--muted-text)]">{item.icon}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="cmdk-title min-w-0 flex-[0_1_auto] truncate font-medium">
                      {item.title}
                    </span>
                    {item.tags?.map((t, i) => (
                      <Tag key={i} label={t.label} tone={t.tone} />
                    ))}
                    {item.right && (
                      <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-[var(--muted-text)]">
                        {item.right}
                      </span>
                    )}
                  </span>
                  {item.snippet && (
                    <span className="line-clamp-2 text-[12.5px] leading-[1.45] text-[var(--soft)] [overflow-wrap:anywhere]">
                      {item.snippet}
                    </span>
                  )}
                  {item.meta && (
                    <span className="mt-px flex flex-wrap items-center gap-x-3.5 text-[11.5px] text-[var(--muted-text)]">
                      {item.meta}
                    </span>
                  )}
                </span>
              </>
            );
            return (
              <Command.Item
                key={item.key}
                value={item.key}
                data-entry-key={item.key}
                onMouseDown={(e) => {
                  openInNewTabRef.current = Boolean(item.href && (e.metaKey || e.ctrlKey || e.shiftKey));
                }}
                onAuxClick={(e) => {
                  if (e.button === 1 && item.href) {
                    e.preventDefault();
                    openHrefInNewTab(item.href);
                  }
                }}
                onSelect={() => {
                  const newTab = openInNewTabRef.current;
                  openInNewTabRef.current = false;
                  if (newTab && item.href) openHrefInNewTab(item.href);
                  else item.run();
                }}
                className="flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 max-[640px]:min-h-[40px] max-[640px]:items-center text-left text-[13px] text-[var(--text)] hover:bg-[var(--hover)] data-[selected=true]:bg-[var(--accent-bg)] data-[selected=true]:[&_.cmdk-ico]:text-[var(--brand-accent)] data-[selected=true]:[&_.cmdk-title]:text-[var(--accent-ink)]"
              >
                {item.href ? (
                  <a
                    href={item.href}
                    tabIndex={-1}
                    onClick={(e) => e.preventDefault()}
                    className="cmdk-row flex w-full items-start max-[640px]:items-center max-[640px]:min-h-[28px] gap-2.5 !p-0 text-inherit no-underline"
                  >
                    {content}
                  </a>
                ) : (
                  content
                )}
              </Command.Item>
            );
          })}
        </Command.Group>
      ))}
    </Command.List>
  );
}
