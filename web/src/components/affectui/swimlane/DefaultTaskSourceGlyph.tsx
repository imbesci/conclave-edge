import {
  BarChart3,
  BookOpen,
  Database,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  Globe,
  Landmark,
  Layers,
  MessageSquare,
  Sparkles,
  Terminal,
} from "lucide-react";
import type { ReactNode } from "react";

function buildTaskGlyph(key: string) {
  const iconProps = { size: 13.5, strokeWidth: 1.9, "aria-hidden": true as const, className: "shrink-0" };
  let node: ReactNode;
  if (
    key === "snowflake" ||
    key === "postgresql" ||
    key === "postgres" ||
    key === "sql" ||
    key === "databricks"
  ) {
    node = <Database {...iconProps} />;
  } else if (key === "excel" || key === "google-sheets" || key === "csv") {
    node = <FileSpreadsheet {...iconProps} />;
  } else if (key === "pdf" || key === "word" || key === "google-docs") {
    node = <FileText {...iconProps} />;
  } else if (key === "python" || key === "code") {
    node = <FileCode2 {...iconProps} />;
  } else if (key === "slack" || key === "teams") {
    node = <MessageSquare {...iconProps} />;
  } else if (key === "sharepoint" || key === "folder" || key === "google-drive") {
    node = <Folder {...iconProps} />;
  } else if (key === "sec") {
    node = <Landmark {...iconProps} />;
  } else if (key === "bloomberg") {
    node = <BarChart3 {...iconProps} />;
  } else if (key === "notion" || key === "confluence" || key === "wikipedia") {
    node = <BookOpen {...iconProps} />;
  } else if (key === "linear" || key === "jira") {
    node = <Layers {...iconProps} />;
  } else if (key === "sandbox" || key === "terminal") {
    node = <Terminal {...iconProps} />;
  } else if (key === "ai" || key === "agent") {
    node = <Sparkles {...iconProps} />;
  } else {
    node = <Globe {...iconProps} />;
  }
  return node;
}

export function DefaultTaskSourceGlyph({ source, muted }: { source: string; muted: boolean }) {
  const key = source.trim().toLowerCase();

  if (key === "github") {
    return (
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className="shrink-0"
        style={{
          color: muted ? "var(--asc-pill-pending-ink)" : "var(--asc-brand-ink)",
          opacity: muted ? 0.65 : 1,
        }}
      >
        <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.69-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
      </svg>
    );
  }

  if (key === "figma") {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 38 57"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
        style={muted ? { filter: "grayscale(1)", opacity: 0.48 } : undefined}
      >
        <path d="M19 28.5A9.5 9.5 0 1 1 28.5 19 9.5 9.5 0 0 1 19 28.5Z" fill="#1ABCFE" />
        <path d="M9.5 47.5A9.5 9.5 0 0 1 19 38v9.5a9.5 9.5 0 0 1-9.5 0Z" fill="#0ACF83" />
        <path d="M19 0v19h9.5a9.5 9.5 0 1 0 0-19H19Z" fill="#FF7262" />
        <path d="M0 9.5A9.5 9.5 0 0 0 9.5 19H19V0H9.5A9.5 9.5 0 0 0 0 9.5Z" fill="#F24E1E" />
        <path d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5Z" fill="#A259FF" />
      </svg>
    );
  }

  if (key === "vercel") {
    return (
      <svg
        width="12"
        height="12"
        viewBox="0 0 16 16"
        fill="currentColor"
        aria-hidden="true"
        className="shrink-0"
        style={{
          color: muted ? "var(--asc-pill-pending-ink)" : "var(--asc-brand-ink)",
          opacity: muted ? 0.7 : 1,
        }}
      >
        <path d="M8 2.1L14.6 13.5H1.4L8 2.1Z" />
      </svg>
    );
  }

  const node = buildTaskGlyph(key);

  return (
    <span className="inline-flex shrink-0 items-center" style={muted ? { opacity: 0.55 } : undefined}>
      {node}
    </span>
  );
}
