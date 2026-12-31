import { type CitationIndex, idReader } from "@/lib/citations/citation-index";

export function withSourceList(text: string, index: CitationIndex, showSources: boolean): string {
  const read = idReader(
    (id) => index.resolve(id) !== null,
    (id) => index.resolve(id)?.exact === true,
  );
  const numbers = (written: string[]): string | null => {
    const all: number[] = [];
    for (const w of written) {
      const ids = read(w);
      if (!ids) return null;
      for (const id of ids) all.push(index.resolve(id)!.n);
    }
    return showSources ? [...new Set(all)].map((n) => `[${n}]`).join("") : "";
  };
  const swap = (whole: string, written: string[]) => {
    const n = numbers(written);
    return n === null ? whole : n && ` ${n}`;
  };
  const body = text
    .split(/(^(?:`{3,}|~{3,})[\s\S]*?^(?:`{3,}|~{3,})[^\n]*$)/m)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(
            /[ \t]*\(((?:`[^`\n]+`(?:\s*[,;]\s*|\s+and\s+)?)+)\)|[ \t]*`([^`\n]+)`/g,
            (whole, run: string | undefined, one) =>
              swap(whole, run ? [...run.matchAll(/`([^`]+)`/g)].map((m) => m[1]!) : [one]),
          ),
    )
    .join("");
  if (!showSources || !index.cited.length) return body;
  return `${body.trimEnd()}\n\nSources\n${index.cited.map((g, i) => `[${i + 1}] ${g.label}`).join("\n")}`;
}
