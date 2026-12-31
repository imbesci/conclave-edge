import { cn } from "@/lib/utils";
import * as Popover from "@radix-ui/react-popover";
import { MoreHorizontal } from "lucide-react";
import type { ReactNode, Dispatch, SetStateAction } from "react";
import { useLaneHover } from "./hooks/useLaneHover";
import type { SwimlaneMenuItem, SwimlaneLabels } from "./swimlane-types";

type HeaderActionsMenuProps = {
  menuItems: SwimlaneMenuItem[] | undefined;
  onMenuClick: (() => void) | undefined;
  headerActions: ReactNode;
  theme: "auto" | "light" | "dark";
  labels: SwimlaneLabels;
  laneHover: ReturnType<typeof useLaneHover>;
  menuOpen: boolean;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
};

export function HeaderActionsMenu({
  menuItems,
  onMenuClick,
  headerActions,
  theme,
  labels,
  laneHover,
  menuOpen,
  setMenuOpen,
}: HeaderActionsMenuProps) {
  const { shouldShowMenu, menuContentRef, focusMenuItemAt, handleMenuKeyDown } = laneHover;

  return (
    <div className="relative flex shrink-0 items-center gap-1 select-none">
      {headerActions}
      {shouldShowMenu &&
        (menuItems && menuItems.length > 0 ? (
          <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label={labels.optionsButton}
                aria-haspopup="menu"
                data-testid="swimlane-menu-button"
                onClick={(e) => e.stopPropagation()}
                className="ui-asc-focus inline-flex h-[28px] w-[28px] items-center justify-center rounded-[8px] border-0 bg-transparent text-[var(--asc-muted)] transition-colors duration-150 cursor-pointer hover:bg-[var(--asc-hover-tile)] hover:text-[var(--asc-ink)]"
              >
                <MoreHorizontal size={17} strokeWidth={2} />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                ref={menuContentRef}
                role="menu"
                align="end"
                sideOffset={6}
                data-theme={theme === "auto" ? undefined : theme}
                onOpenAutoFocus={(e) => {
                  e.preventDefault();
                  focusMenuItemAt(0);
                }}
                onEscapeKeyDown={(e) => {
                  e.stopPropagation();
                }}
                onKeyDown={handleMenuKeyDown}
                className="ui-asc-menu-portal z-[120] min-w-[176px] rounded-[12px] p-1 outline-none"
                style={{
                  backgroundColor: "var(--asc-menu-bg)",
                  border: "1px solid var(--asc-menu-border)",
                  boxShadow: "var(--asc-menu-shadow)",
                }}
              >
                {menuItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      item.onSelect();
                    }}
                    className={cn(
                      "ui-asc-focus flex w-full items-center gap-2 rounded-[8px] border-0 bg-transparent px-2.5 py-1.5 text-left text-[13px] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
                      item.danger
                        ? "text-red-500 hover:bg-red-500/10 focus-visible:bg-red-500/10"
                        : "text-[var(--asc-menu-ink)] hover:bg-[var(--asc-menu-hover)] focus-visible:bg-[var(--asc-menu-hover)]",
                    )}
                  >
                    {item.icon && (
                      <span className="inline-flex shrink-0 items-center text-[var(--asc-menu-muted)]">
                        {item.icon}
                      </span>
                    )}
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        ) : (
          <button
            type="button"
            aria-label={labels.optionsButton}
            data-testid="swimlane-menu-button"
            disabled={!onMenuClick}
            onClick={(e) => {
              e.stopPropagation();
              onMenuClick?.();
            }}
            className="ui-asc-focus inline-flex h-[28px] w-[28px] items-center justify-center rounded-[8px] border-0 bg-transparent text-[var(--asc-muted)] transition-colors duration-150 cursor-pointer hover:bg-[var(--asc-hover-tile)] hover:text-[var(--asc-ink)] disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
          >
            <MoreHorizontal size={17} strokeWidth={2} />
          </button>
        ))}
    </div>
  );
}
