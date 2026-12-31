import type { Artifact } from "@/lib/api";

export function effectiveRenderMode(artifact?: Artifact): string {
  if (!artifact) return "file";
  const explicit = (artifact.render_mode || "").toLowerCase();
  if (explicit && explicit !== "file") return explicit;
  const name = (artifact.name || "").toLowerCase();
  const kind = (artifact.kind || "").toLowerCase();
  if (kind === "chart" || name.endsWith(".chart.json")) return "chart";
  if (kind === "diagram") return "diagram";
  if (kind === "mermaid" || name.endsWith(".mmd") || name.endsWith(".mermaid")) return "mermaid";
  if (kind === "html" || name.endsWith(".html") || name.endsWith(".htm")) return "html";
  if (kind === "svg" || name.endsWith(".svg")) return "svg";
  if (kind === "markdown" || name.endsWith(".md") || name.endsWith(".markdown")) return "markdown";
  if (kind === "docx" || name.endsWith(".docx")) return "docx";
  if (kind === "xlsx" || name.endsWith(".xlsx")) return "xlsx";
  if (kind === "pptx" || name.endsWith(".pptx") || name.endsWith(".potx")) return "pptx";
  if (kind === "pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    kind === "image" ||
    /\.(png|jpe?g|gif|webp|bmp)$/i.test(name) ||
    (artifact.mime_type || "").startsWith("image/")
  ) {
    return "image";
  }
  if (kind === "csv" || name.endsWith(".csv")) return "csv";
  if (kind === "json" || name.endsWith(".json")) return "json";
  if (kind === "text" || /\.(txt|log|py|ts|js|sql|yaml|yml)$/i.test(name)) return "text";
  return "file";
}
