import { MAX_PASSAGE_SCAN_CHARS } from "@/lib/citations/passage/scan-limit";
import { PASSAGE_ABBREVS } from "@/lib/citations/passage/word-lists";

export function isPassageAbbrev(text: string, dotIdx: number): boolean {
  let start = dotIdx;
  while (start > 0 && /[A-Za-z0-9.]/.test(text[start - 1]!)) start--;
  const token = text.slice(start, dotIdx).toLowerCase();
  if (!token) return false;
  if (PASSAGE_ABBREVS.has(token)) return true;
  if (/^[a-z]$/.test(token)) return true;
  if (/^[a-z](?:\.[a-z])+$/.test(token)) return true;
  return false;
}
export function isBlockStarterLine(trimmed: string): boolean {
  if (/^(?:[-*•◦▪‣–—]|\d+[.)]|\([a-z0-9]+\))\s+/i.test(trimmed)) return true;
  if (/^(?:"[^"]+"\s*:|[{}[\]])/.test(trimmed)) return true;
  if (/^[A-Z][A-Za-z0-9\s.,'&()-]{1,42}:\s/.test(trimmed)) return true;
  if (!/[a-z]/.test(trimmed) && /[A-Z]{3,}/.test(trimmed)) return true;
  return false;
}
export function isShortHeadingOrLabel(trimmed: string): boolean {
  if (trimmed.length >= 64) return false;
  if (!/[a-z]/.test(trimmed) && /[A-Z]{3,}/.test(trimmed)) return true;
  if (/^(?:date|time|participants|subject|from|to|re|title|section)\s*:/i.test(trimmed)) return true;
  if (/^[A-Z][A-Za-z0-9\s.,'&()-]{1,36}:\s/.test(trimmed) && !/[.!?]$/.test(trimmed)) return true;
  return false;
}
export const JSON_FIELD = /^"[^"]+"\s*:\s*"?([^",{}[\]]+)"?,?$/;

export function collectLogicalBlocks(raw: string, rows: Map<number, string[]>): Array<[number, number]> {
  const blocks: Array<[number, number]> = [];
  const limit = Math.min(raw.length, MAX_PASSAGE_SCAN_CHARS);
  let curStart = -1;
  let curEnd = -1;
  let prevTrimmed = "";
  let prevIsRow = false;
  let lineStart = 0;

  while (lineStart <= limit) {
    let nl = raw.indexOf("\n", lineStart);
    if (nl === -1 || nl > limit) nl = limit;
    const line = raw.slice(lineStart, nl);
    const trimmed = line.trim();
    const isDivider = !trimmed || /^[=\-_─═*]{4,}$/.test(trimmed);

    if (isDivider) {
      if (curStart >= 0) {
        blocks.push([curStart, curEnd]);
        curStart = -1;
        curEnd = -1;
      }
      prevTrimmed = "";
      prevIsRow = false;
    } else {
      const leadWs = line.length - line.trimStart().length;
      const absStart = lineStart + leadWs;
      const absEnd = absStart + trimmed.length;
      const prevEndsSentence =
        /[.!?:"')\]]$/.test(prevTrimmed) &&
        !(prevTrimmed.endsWith(".") && isPassageAbbrev(prevTrimmed, prevTrimmed.length - 1));
      const continuesWrapped = /^[a-z]/.test(trimmed);
      const startsNew =
        curStart < 0 ||
        rows.has(lineStart) ||
        prevIsRow ||
        (prevEndsSentence && rows.has(nl + 1)) ||
        isBlockStarterLine(trimmed) ||
        isShortHeadingOrLabel(prevTrimmed) ||
        (!continuesWrapped && prevTrimmed.length < 52 && prevEndsSentence);

      if (startsNew) {
        if (curStart >= 0) blocks.push([curStart, curEnd]);
        curStart = absStart;
        curEnd = absEnd;
      } else {
        curEnd = absEnd;
      }
      prevTrimmed = trimmed;
      prevIsRow = rows.has(lineStart);
    }

    if (nl >= limit) break;
    lineStart = nl + 1;
  }

  if (curStart >= 0) blocks.push([curStart, curEnd]);
  return blocks;
}
export function splitBlockSentences(
  raw: string,
  blockStart: number,
  blockEnd: number,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let segStart = blockStart;
  let i = blockStart;

  while (i < blockEnd) {
    const ch = raw[i]!;
    if (ch === "." || ch === "!" || ch === "?") {
      const punctStart = i;
      while (i < blockEnd && (raw[i] === "." || raw[i] === "!" || raw[i] === "?")) i++;
      const punctLen = i - punctStart;
      while (
        i < blockEnd &&
        (raw[i] === '"' ||
          raw[i] === "'" ||
          raw[i] === ")" ||
          raw[i] === "]" ||
          raw[i] === "”" ||
          raw[i] === "’")
      ) {
        i++;
      }
      if (i < blockEnd && !/\s/.test(raw[i]!)) continue;
      let nextIdx = i;
      while (nextIdx < blockEnd && /\s/.test(raw[nextIdx]!)) nextIdx++;
      if (ch === "." && punctLen === 1) {
        if (isPassageAbbrev(raw, punctStart)) continue;
        if (nextIdx < blockEnd && /[a-z]/.test(raw[nextIdx]!)) continue;
      }
      out.push([segStart, i]);
      segStart = nextIdx;
      i = nextIdx;
      continue;
    }
    i++;
  }

  if (segStart < blockEnd) out.push([segStart, blockEnd]);
  return out;
}
