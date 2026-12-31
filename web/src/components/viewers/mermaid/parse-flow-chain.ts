function matchFlowLink(rest: string) {
  const mPipe = /^(-+\.+-+>|-+>|==+>|---+|<--+>|<==+>)[ \t]?\|([^|\n]{0,120})\|/.exec(rest);
  const mPlain = /^(-+\.+-+>|-+>|==+>|---+|<--+>|<==+>)/.exec(rest);
  const mInline = /^--[ \t]([^-\n]{1,120}?)[ \t]-->/.exec(rest);
  const mDashInline = /^-\.[ \t]?([^.\n]{1,120}?)[ \t]?\.->/.exec(rest);

  let matchedLen = 0;
  let label = "";
  let dashed = false;
  let undirected = false;
  if (mPipe) {
    matchedLen = mPipe[0].length;
    label = mPipe[2]!.trim().replace(/^["']|["']$/g, "");
    dashed = mPipe[1]!.includes(".");
    undirected = !mPipe[1]!.includes(">");
  } else if (mDashInline) {
    matchedLen = mDashInline[0].length;
    label = mDashInline[1]!.trim();
    dashed = true;
  } else if (mInline) {
    matchedLen = mInline[0].length;
    label = mInline[1]!.trim();
    dashed = false;
  } else if (mPlain) {
    matchedLen = mPlain[0].length;
    dashed = mPlain[1]!.includes(".");
    undirected = !mPlain[1]!.includes(">");
  }
  return { matchedLen, label, dashed, undirected };
}

export function parseFlowChain(
  line: string,
): { nodes: string[]; edges: { label: string; dashed: boolean; undirected: boolean }[] } | null {
  const cleanLine = line
    .trim()
    .replace(/[ \t]{2,}/g, " ")
    .replace(/;+$/, "");
  const n = cleanLine.length;
  const nodes: string[] = [];
  const edges: { label: string; dashed: boolean; undirected: boolean }[] = [];
  let segStart = 0;
  let i = 0;
  let depthSquare = 0;
  let depthParen = 0;
  let depthCurly = 0;
  let inQuote = false;

  const isBalanced = () => depthSquare === 0 && depthParen === 0 && depthCurly === 0 && !inQuote;

  while (i < n) {
    const ch = cleanLine[i]!;
    if (inQuote) {
      if (ch === '"' && cleanLine[i - 1] !== "\\") inQuote = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      i++;
      continue;
    }
    if (ch === "[") {
      depthSquare++;
      i++;
      continue;
    }
    if (ch === "]") {
      depthSquare = Math.max(0, depthSquare - 1);
      i++;
      continue;
    }
    if (ch === "(") {
      depthParen++;
      i++;
      continue;
    }
    if (ch === ")") {
      depthParen = Math.max(0, depthParen - 1);
      i++;
      continue;
    }
    if (ch === "{") {
      depthCurly++;
      i++;
      continue;
    }
    if (ch === "}") {
      depthCurly = Math.max(0, depthCurly - 1);
      i++;
      continue;
    }

    if (isBalanced()) {
      const rest = cleanLine.slice(i);
      const { matchedLen, label, dashed, undirected } = matchFlowLink(rest);

      if (matchedLen > 0) {
        const left = cleanLine.slice(segStart, i).trim();
        if (!left) return null;
        nodes.push(left);
        edges.push({ label, dashed, undirected });
        i += matchedLen;
        segStart = i;
        continue;
      }
    }
    i++;
  }

  if (edges.length === 0) return null;
  const tail = cleanLine.slice(segStart).trim();
  if (!tail) return null;
  nodes.push(tail);
  return { nodes, edges };
}
