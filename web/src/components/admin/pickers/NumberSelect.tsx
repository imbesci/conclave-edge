export function NumberSelect({
  presets,
  value,
  onChange,
  words,
  max,
  ...select
}: {
  presets: number[];
  value: string;
  onChange: (value: string) => void;
  words: (n: number) => string;
  max?: number;
} & Omit<React.ComponentProps<"select">, "value" | "onChange">) {
  const now = Number(value);
  const offered = presets.filter((n) => max === undefined || n <= max || n === now);
  const all = [...new Set(value.trim() && Number.isFinite(now) ? [...offered, now] : offered)].sort(
    (a, b) => a - b,
  );
  return (
    <select {...select} value={value} onChange={(e) => onChange(e.target.value)}>
      {all.map((n) => (
        <option key={n} value={String(n)}>
          {words(n)}
        </option>
      ))}
    </select>
  );
}
