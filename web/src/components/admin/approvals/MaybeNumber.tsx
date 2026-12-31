export function MaybeNumber({
  none,
  presets,
  words,
  value,
  onChange,
}: {
  none: string;
  presets: number[];
  words: (n: number) => string;
  value: unknown;
  onChange: (n: number | undefined) => void;
}) {
  const now = value === undefined ? "" : String(value);
  const all = [...new Set([...presets, ...(now ? [Number(now)] : [])])].sort((a, b) => a - b);
  return (
    <select value={now} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : undefined)}>
      <option value="">{none}</option>
      {all.map((n) => (
        <option key={n} value={n}>
          {words(n)}
        </option>
      ))}
    </select>
  );
}
