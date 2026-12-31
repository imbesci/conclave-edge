export function startOf(text: string, length: number): string {
  if (text.length <= length) return text;
  let start = text.slice(0, length);
  if ((start.match(/`/g)?.length ?? 0) % 2) start = start.slice(0, start.lastIndexOf("`"));
  return `${start.replace(/[([][^()[\]\n]*$/, "").trimEnd()}…`;
}
const UNITS = /(?<![A-Za-z])(?:bps?|bn|mm|tn|yr|yoy|qoq|sofr|oas|[mbktx])(?![A-Za-z])/gi;

export function isFigure(raw: string): boolean {
  return /\d/.test(raw) && !/[A-Za-z_#{}[\]]/.test(raw.replace(UNITS, "")) && !/^\d{4}-\d\d/.test(raw);
}
