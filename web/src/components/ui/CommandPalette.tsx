import { Command } from "cmdk";
import {
  Hash,
  Inbox,
  Lock,
  Moon,
  Plus,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  Wand2,
} from "lucide-react";
import { useEffect } from "react";

import type { Space } from "@/lib/api";
import { useTheme } from "@/lib/theme";

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaces: Space[];
  hasAdminRole: boolean;
  pendingApprovals: number;
  onSelectSpace: (spaceId: string) => void;
  onNewPersonal: () => void;
  onNewRoom: () => void;
  onOpenInbox: () => void;
  onOpenSkills: () => void;
  onOpenCompliance: () => void;
  onOpenAdmin: () => void;
};

export function CommandPalette({
  open,
  onOpenChange,
  spaces,
  hasAdminRole,
  pendingApprovals,
  onSelectSpace,
  onNewPersonal,
  onNewRoom,
  onOpenInbox,
  onOpenSkills,
  onOpenCompliance,
  onOpenAdmin,
}: CommandPaletteProps) {
  const { isDark, toggle } = useTheme();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const personal = spaces.filter((s) => s.member && s.kind === "personal");
  const rooms = spaces.filter((s) => s.member && s.kind === "private");
  const divisions = spaces.filter((s) => s.member && s.kind === "division");

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={() => onOpenChange(false)}
    >
      <div className="cmdk-shell" onClick={(e) => e.stopPropagation()}>
        <Command label="Conclave Command Palette">
          <div className="cmdk-input-wrap">
            <Search size={15} className="text-muted-foreground shrink-0" />
            <Command.Input
              autoFocus
              placeholder="Jump to a space, launch a session, or run an action…"
              className="cmdk-input"
            />
            <kbd className="cmdk-kbd">Esc</kbd>
          </div>
          <Command.List className="cmdk-list">
            <Command.Empty className="cmdk-empty">
              No matching spaces or commands.
            </Command.Empty>

            <Command.Group heading="Quick actions" className="cmdk-group">
              <Command.Item className="cmdk-item" onSelect={() => run(onNewPersonal)}>
                <Sparkles size={14} className="text-blue-500" />
                <span>New personal agent session</span>
                <span className="cmdk-meta">Private workspace</span>
              </Command.Item>
              <Command.Item className="cmdk-item" onSelect={() => run(onNewRoom)}>
                <Plus size={14} />
                <span>Start a shared space</span>
                <span className="cmdk-meta">Invite teammates</span>
              </Command.Item>
              <Command.Item className="cmdk-item" onSelect={() => run(onOpenInbox)}>
                <Inbox size={14} />
                <span>Open Inbox &amp; approvals</span>
                {pendingApprovals > 0 && (
                  <span className="cmdk-pill">{pendingApprovals} pending</span>
                )}
              </Command.Item>
              <Command.Item className="cmdk-item" onSelect={() => run(onOpenSkills)}>
                <Wand2 size={14} />
                <span>Skills &amp; prompt library</span>
                <span className="cmdk-meta">Slash commands</span>
              </Command.Item>
              <Command.Item className="cmdk-item" onSelect={() => run(onOpenCompliance)}>
                <Shield size={14} />
                <span>Compliance &amp; governance</span>
                <span className="cmdk-meta">Wall-crossings &amp; WORM</span>
              </Command.Item>
              {hasAdminRole && (
                <Command.Item className="cmdk-item" onSelect={() => run(onOpenAdmin)}>
                  <SlidersHorizontal size={14} />
                  <span>Admin &amp; policy console</span>
                  <span className="cmdk-meta">Rules, playbooks &amp; guardrails</span>
                </Command.Item>
              )}
              <Command.Item className="cmdk-item" onSelect={() => run(toggle)}>
                {isDark ? <Sun size={14} /> : <Moon size={14} />}
                <span>Switch to {isDark ? "light" : "dark"} mode</span>
              </Command.Item>
            </Command.Group>

            {personal.length > 0 && (
              <Command.Group heading="Personal sessions" className="cmdk-group">
                {personal.map((s) => (
                  <Command.Item
                    key={s.space_id}
                    value={`personal ${s.name} ${s.space_id}`}
                    className="cmdk-item"
                    onSelect={() => run(() => onSelectSpace(s.space_id))}
                  >
                    <User size={14} />
                    <span className="truncate flex-1">{s.name}</span>
                    {s.activity_state === "working" && (
                      <span className="cmdk-pill accent">Working</span>
                    )}
                    {s.activity_state === "needs_input" && (
                      <span className="cmdk-pill">Approval</span>
                    )}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {rooms.length > 0 && (
              <Command.Group heading="Private spaces" className="cmdk-group">
                {rooms.map((s) => (
                  <Command.Item
                    key={s.space_id}
                    value={`space room ${s.name} ${s.space_id}`}
                    className="cmdk-item"
                    onSelect={() => run(() => onSelectSpace(s.space_id))}
                  >
                    <Lock size={14} />
                    <span className="truncate flex-1">{s.name}</span>
                    {s.activity_state === "working" && (
                      <span className="cmdk-pill accent">Working</span>
                    )}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {divisions.length > 0 && (
              <Command.Group heading="Division spaces" className="cmdk-group">
                {divisions.map((s) => (
                  <Command.Item
                    key={s.space_id}
                    value={`division ${s.name} ${s.space_id}`}
                    className="cmdk-item"
                    onSelect={() => run(() => onSelectSpace(s.space_id))}
                  >
                    <Hash size={14} />
                    <span className="truncate flex-1">{s.name}</span>
                    <span className="cmdk-meta">e{s.current_epoch}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
