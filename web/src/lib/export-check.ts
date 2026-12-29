/** The words and numbers that stop an export. Kept on the server as one pattern; shown here as things to tick, plus the firm's own. */
export type ExportCheck = { id: string; label: string; about: string; pattern: string };

export const EXPORT_CHECKS: ExportCheck[] = [
  { id: "ssn", label: "US Social Security numbers", about: "123-45-6789", pattern: String.raw`\b\d{3}-\d{2}-\d{4}\b` },
  { id: "card", label: "Payment card numbers", about: "4111 1111 1111 1111. A row of four-digit figures can match too", pattern: String.raw`(?<![\d.])(?:(?:[3-6]\d{3}|2[2-7]\d\d)(?:[ -]?\d{4}){3}|3[47]\d\d[ -]?\d{6}[ -]?\d{5})(?!\.?\d)` },
  { id: "iban", label: "Bank account numbers (IBAN)", about: "GB29 NWBK 6016 1331 9268 19", pattern: String.raw`\b(?:A[DELTZ]|B[AEGHR]|C[HRYZ]|D[EKO]|E[ES]|F[IOR]|G[BEIRT]|H[RU]|I[ELST]|JO|K[WZ]|L[BITUV]|M[CDEKRTU]|N[LO]|P[LST]|QA|RO|RS|S[AEIKM]|T[NR]|UA)\d\d ?[A-Z0-9]{4} ?\d{4} ?\d{3}[A-Z0-9]?(?: ?[A-Z0-9]{1,4}){0,5}\b|\bRO\d\d ?[A-Z]{4}(?: ?[A-Z0-9]{4}){4}\b` },
  { id: "strict", label: "Marked “strictly confidential”", about: "The words anywhere in the file", pattern: String.raw`\bstrictly\s+confidential\b` },
  { id: "mnpi", label: "Marked as inside information", about: "“MNPI” or “material non-public”", pattern: String.raw`\b(?:MNPI|material\s+non-?public)\b` },
];

/** Which checks a saved pattern has ticked, and what else is in it. */
export function readExportPattern(pattern: string): { ticked: string[]; own: string } {
  const ticked: string[] = [];
  let rest = pattern;
  for (let more = true; more; ) {
    more = false;
    for (const c of EXPORT_CHECKS) {
      if (rest === c.pattern || rest.startsWith(`${c.pattern}|`)) {
        ticked.push(c.id);
        rest = rest.slice(c.pattern.length + 1);
        more = true;
      }
    }
  }
  return { ticked, own: rest };
}

export function writeExportPattern(ticked: string[], own: string): string {
  const picked = EXPORT_CHECKS.filter((c) => ticked.includes(c.id)).map((c) => c.pattern);
  // Nothing but spaces after a "|" would match every text. And Python takes "(?i)" only at the very start.
  const rest = picked.length ? (own.trim() ? own.replace(/^\s*\(\?i\)/, "") : "") : own;
  return [...picked, ...(rest ? [rest] : [])].join("|");
}

/** Whether the pattern is right, and whether it finds something in `sample`. Capital letters don't matter, as on the server. */
export function tryExportPattern(pattern: string, sample: string): { problem: string } | { stops: boolean } {
  try {
    const found = new RegExp(pattern.replace(/^\(\?i\)/, ""), "i");
    if (pattern && found.test("")) return { problem: "it matches every text, so nothing could be exported" };
    return { stops: Boolean(pattern && sample) && found.test(sample) };
  } catch (err) {
    return { problem: (err as Error).message };
  }
}
