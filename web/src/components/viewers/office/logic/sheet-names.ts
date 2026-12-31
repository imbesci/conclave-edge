export function normalizeSheetName(sheet?: string): string | undefined {
  const name = (sheet ?? "").trim();
  if (!name) return undefined;
  const isQuoted = name.startsWith("'") && name.endsWith("'") && name.length >= 2;
  return isQuoted ? name.slice(1, -1).replace(/''/g, "'") : name;
}

export function sheetQualifiedRef(sheet: string | undefined, range: string): string {
  const name = normalizeSheetName(sheet);
  return name ? `'${name.replace(/'/g, "''")}'!${range}` : range;
}
