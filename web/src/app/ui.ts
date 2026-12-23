import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import type { Person, SourceCitation } from "./api";

const PALETTE = [
  ["#E8E2F8", "#4B3A8F"],
  ["#DDF1EC", "#1C5F52"],
  ["#FBE6DC", "#8A3B17"],
  ["#E3EEF9", "#1D4F86"],
  ["#F6E1E8", "#8A2C4E"],
];

const SERVER_LABELS: Record<string, string> = {
  store1: "Store 1",
  docs: "Docs",
  room_files: "Room file",
  crm: "Store 3",
  sandbox: "Sandbox",
  actions: "Actions",
};

export function formatBytes(n?: number | null): string {
  if (n === undefined || n === null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export const nameOf = (people: Person[], id: string) => people.find((p) => p.principal_id === id)?.display_name ?? id;

export function sourceLabel(src: SourceCitation): string {
  const srv = SERVER_LABELS[src.server] ?? src.server;
  return `${src.object_ref} · ${srv}`;
}

export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function dateTime(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  try {
    return d.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return d.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    });
  }
}

@Component({
  selector: "conclave-avatar",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "av", "aria-hidden": "true", "[style.background]": "colors()[0]", "[style.color]": "colors()[1]" },
  template: `{{ letters() }}`,
})
export class AvatarComponent {
  readonly pid = input.required<string>();
  readonly name = input<string>();
  protected readonly letters = computed(() => initials(this.name() ?? this.pid()));
  protected readonly colors = computed(() => {
    const n = [...this.pid()].reduce((a, c, i) => (a * 31 + c.charCodeAt(0) * (i + 1)) % 9973, 7) % PALETTE.length;
    return PALETTE[n]!;
  });
}

export type IconName =
  | "lock"
  | "user"
  | "shield"
  | "spark"
  | "mail"
  | "check"
  | "term"
  | "inbox"
  | "spin"
  | "circle"
  | "paperclip"
  | "file"
  | "upload";

@Component({
  selector: "conclave-icon",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: "display: inline-flex; flex: none" },
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 24 24" fill="none" [attr.stroke]="color()"
      [attr.stroke-width]="name() === 'check' || name() === 'spin' ? 2.5 : 2" aria-hidden="true">
      @switch (name()) {
        @case ("lock") { <svg:rect x="5" y="11" width="14" height="10" rx="2" /><svg:path d="M8 11V7a4 4 0 0 1 8 0v4" /> }
        @case ("user") { <svg:circle cx="12" cy="8" r="4" /><svg:path d="M4 21c1-4 4-6 8-6s7 2 8 6" /> }
        @case ("shield") { <svg:path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /> }
        @case ("spark") { <svg:path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" /> }
        @case ("mail") { <svg:rect x="3" y="5" width="18" height="14" rx="2" /><svg:path d="M3 7l9 6 9-6" /> }
        @case ("check") { <svg:path d="M5 12l5 5L20 7" /> }
        @case ("term") { <svg:path d="M4 17l6-5-6-5M12 19h8" /> }
        @case ("inbox") { <svg:polyline points="22 12 16 12 14 15 10 15 8 12 2 12" /><svg:path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /> }
        @case ("spin") { <svg:circle cx="12" cy="12" r="8" stroke-dasharray="30 20" /> }
        @case ("circle") { <svg:circle cx="12" cy="12" r="8" /> }
        @case ("paperclip") { <svg:path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /> }
        @case ("file") { <svg:path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><svg:polyline points="14 2 14 8 20 8" /> }
        @case ("upload") { <svg:path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><svg:polyline points="17 8 12 3 7 8" /><svg:line x1="12" y1="3" x2="12" y2="15" /> }
      }
    </svg>
  `,
})
export class IconComponent {
  readonly name = input.required<IconName>();
  readonly color = input("currentColor");
  readonly size = input(16);
}
