export const READ_VERB_RE =
  /^(?:search|read|get|fetch|query|list|lookup|find|aggregate|browse|retrieve|quote|view|describe|pull|sync|check)(?:_|$)/i;
export const WRITE_VERB_RE =
  /(?:^|_)(?:send|post|create|write|update|delete|remove|mutate|revise|edit|export|approve|put|patch|insert|drop|publish|reply|comment|schedule|book|submit|release|reset)(?:_|$)/i;
const ARG_KEYS = [
  "url",
  "href",
  "link",
  "path",
  "out",
  "output_path",
  "artifact",
  "artifact_id",
  "doc",
  "doc_id",
  "record",
  "record_id",
  "grid",
  "grid_id",
  "diagram",
  "diagram_id",
  "sheet",
  "title",
  "slug",
  "subject",
  "query",
  "q",
  "search",
  "channel",
  "table",
  "ticker",
  "symbol",
  "id",
  "object_ref",
  "ref",
  "file",
  "filename",
  "name",
] as const;
export const ARG_REGEXES = new Map<string, RegExp>(
  ARG_KEYS.map((key) => [key, new RegExp(`(?:^| · )${key}=(.+?)(?= · |$)`)]),
);
export const FILENAME_RE = /\b[\w.-]+\.(?:pdf|xlsx|xls|xlsm|docx|doc|pptx|ppt|csv|tsv|py|sql)\b/i;
export function parseArgValue(args: string | undefined, keys: readonly string[]): string | undefined {
  if (!args) return undefined;
  for (const key of keys) {
    const re = ARG_REGEXES.get(key);
    if (!re) continue;
    const match = re.exec(args);
    const val = match?.[1]?.trim();
    if (val) return val.replace(/^["']|["']$/g, "");
  }
  return undefined;
}
export function extractFilenameFromText(text?: string): string | undefined {
  if (!text) return undefined;
  return FILENAME_RE.exec(text)?.[0];
}
