export function stripMarkdownPreview(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*_]{3,}\s*$/gm, " ")
    .replace(/^\s{0,3}(?:>+\s*|[-*+]\s+|\d+\.\s+)/gm, "")
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(^|[\s([{"'])\*(?=\S)([^*]+?)(?<=\S)\*(?=$|[\s.,;:!?)\]}"'])/g, "$1$2")
    .replace(/(^|[\s([{"'])_(?=\S)([^_]+?)(?<=\S)_(?=$|[\s.,;:!?)\]}"'])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}
