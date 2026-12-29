/** The words and numbers that stop an export. Kept on the server as one pattern; shown here as things to tick, plus the firm's own. */
export type ExportCheck = { id: string; label: string; about: string; pattern: string };

export const EXPORT_CHECKS: ExportCheck[] = [
  { id: "ssn", label: "US Social Security numbers", about: "123-45-6789", pattern: String.raw`\b\d{3}-\d{2}-\d{4}\b` },
  { id: "card", label: "Payment card numbers", about: "4111 1111 1111 1111", pattern: String.raw`\b(?:\d{4}[ -]?){3}\d{4}\b` },
  { id: "iban", label: "Bank account numbers (IBAN)", about: "GB29 NWBK 6016 1331 9268 19", pattern: String.raw`\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b` },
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
  return [...EXPORT_CHECKS.filter((c) => ticked.includes(c.id)).map((c) => c.pattern), ...(own ? [own] : [])].join("|");
}

/** Whether the pattern is right, and whether it finds something in `sample`. Capital letters don't matter, as on the server. */
export function tryExportPattern(pattern: string, sample: string): { problem: string } | { stops: boolean } {
  try {
    return { stops: Boolean(sample) && new RegExp(pattern, "is").test(sample) };
  } catch (err) {
    return { problem: (err as Error).message };
  }
}
