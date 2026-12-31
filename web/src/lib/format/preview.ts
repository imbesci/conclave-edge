export function preview(text: string, max = 240): string {
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[[a-z]+-[\w:.-]+\]/gi, "")
    .replace(/\s*`(?:[a-z]{1,4}_[0-9a-f]{8,}|[\w:.-]*#\d)[\w#,;:.\s–-]*`/g, "")
    .replace(/\s*[([][\s,;]*[)\]]/g, "")
    .replace(/\n\s*([-*+]|\d+\.)\s+/g, "; ")
    .replace(/^\s*(#{1,6}|[-*+]|>|\d+\.)\s+/gm, "")
    .replace(/([:.!?])\s*;/g, "$1")
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, " ")
    .replace(/[*_`]{1,3}(?=\S)|(?<=\S)[*_`]{1,3}/g, (m) => (m.includes("_") ? m : ""))
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max).trimEnd()}…` : plain;
}

export const plainAuthor = (name: string) => name.replace(/^Agent \(.*\)$/, "Agent");
