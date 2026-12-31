import { type CatalogServer, toolInWords } from "@/lib/agents/tool-choice";

export function ToolSelect({
  servers,
  value,
  onChange,
  wholeServers = true,
  ...select
}: {
  servers: CatalogServer[];
  value: string;
  onChange: (tool: string) => void;
  wholeServers?: boolean;
} & Omit<React.ComponentProps<"select">, "value" | "onChange">) {
  const known = toolInWords(servers, value) !== null;
  return (
    <select {...select} value={value} onChange={(e) => onChange(e.target.value)}>
      {!value && (
        <option value="" disabled>
          Choose a tool
        </option>
      )}
      {value && !known && <option value={value}>{value}</option>}
      {servers
        .filter((s) => wholeServers || s.tools.length > 0)
        .map((s) => (
          <optgroup key={s.server_id} label={s.label}>
            {wholeServers && <option value={`${s.server_id}.*`}>{`${s.label}: every tool`}</option>}
            {s.tools.map((t) => (
              <option key={t.name} value={t.name}>
                {t.label}
              </option>
            ))}
          </optgroup>
        ))}
    </select>
  );
}
