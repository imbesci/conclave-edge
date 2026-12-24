/** Finds `quote` in `text` ignoring case, spacing and quote or dash style, which differ between a file and a quote of it. */
export function findQuote(text: string, quote?: string | null): [number, number] | null {
  const words = (quote ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length || words.join("").length < 2) return null;
  const pattern = words
    .map((w) =>
      w
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/['‘’]/g, "['‘’]")
        .replace(/["“”]/g, '["“”]')
        .replace(/[-‐–—−]/g, "[-‐–—−]"),
    )
    .join("\\s+");
  const m = new RegExp(pattern, "iu").exec(text);
  return m ? [m.index, m.index + m[0].length] : null;
}

/** `text` with the quoted words marked. */
export function WithQuote({ text, quote }: { text: string; quote?: string | null }) {
  const hit = findQuote(text, quote);
  if (!hit) return <>{text}</>;
  return (
    <>
      {text.slice(0, hit[0])}
      <mark className="quote-hit">{text.slice(hit[0], hit[1])}</mark>
      {text.slice(hit[1])}
    </>
  );
}
