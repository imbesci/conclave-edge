export const MAKE = new Set([
  "sandbox.office_create",
  "sandbox.office_mutate",
  "sandbox.render_deliverable",
  "sandbox.export",
  "artifacts.create",
  "artifacts.revise",
]);
export const EDITS = new Set(["sandbox.office_mutate", "artifacts.revise"]);

export const PLACES: Record<string, string> = {
  store1: "the warehouse",
  crm: "client notes",
  docs: "research",
  room_files: "uploaded files",
  memory: "pinned context",
};

export function phaseWords(
  d:
    | { phase?: string; writing?: { tool: string; lines: number; chars?: number; preview?: string } | null }
    | undefined,
  quietSec = 0,
): string {
  if (d?.phase === "writing" && d.writing) {
    const { tool, lines, chars } = d.writing;
    const what =
      tool === "sandbox.python" || tool === "sandbox.exec"
        ? "Writing code"
        : MAKE.has(tool) || tool === "sandbox.write_file"
          ? "Writing the file"
          : tool.startsWith("diagrams.")
            ? "Drawing the diagram"
            : "Preparing the next step";
    const sizeLabel =
      typeof chars === "number" && chars >= 1024
        ? `${(chars / 1024).toFixed(1)} KB`
        : typeof chars === "number" && chars >= 120
          ? `${chars} chars`
          : "";
    if (lines > 1) return sizeLabel ? `${what} · ${lines} lines · ${sizeLabel}` : `${what} · ${lines} lines`;
    if (sizeLabel) return `${what} · ${sizeLabel}`;
    return what;
  }
  if (d?.phase !== "token" && d?.phase !== "thinking") return "Working";
  if (quietSec >= 5) return "Preparing the next step";
  return d.phase === "token" ? "Writing" : "Reasoning";
}

export function elapsedWords(sec: number): string {
  const two = (n: number) => String(n).padStart(2, "0");
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${two(sec % 60)}s`;
  return `${Math.floor(sec / 3600)}h ${two(Math.floor((sec % 3600) / 60))}m`;
}
