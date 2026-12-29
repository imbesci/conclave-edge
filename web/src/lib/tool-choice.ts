/** Choosing tools from the catalogue: which are on, and how a choice is written down (`docs.*` or `docs.search`). */
export type CatalogTool = { name: string; label: string };
export type CatalogServer = { server_id: string; label: string; about: string; built_in: boolean; tools: CatalogTool[];
  /** Only the firm can turn it off: a division's list doesn't count for it. */
  firm_only?: boolean;
};

/** One server's choice. `whole` also covers tools it gets later. */
export type ServerChoice = { whole: boolean; on: string[] };
/** What a list of tool names is worth, whichever way round it is written. */
export type ToolChoices = {
  read: (server: CatalogServer) => ServerChoice;
  write: (server: CatalogServer, next: ServerChoice) => void;
  /** Every server on, or every server off. */
  setAll: (on: boolean) => void;
  /** Entries that name nothing in the catalogue. They still count until somebody removes them. */
  unknown: string[];
  forget: (entry: string) => void;
};

const every = (id: string) => `${id}.*`;
const belongs = (id: string, entry: string) => entry.startsWith(`${id}.`);

function strangers(servers: CatalogServer[], entries: string[]): string[] {
  const known = new Set(servers.flatMap((s) => [every(s.server_id), ...s.tools.map((t) => t.name)]));
  return entries.filter((e) => !known.has(e));
}

/** A list of the tools that are allowed. */
export function allowedList(servers: CatalogServer[], list: string[], onChange: (list: string[]) => void): ToolChoices {
  const unknown = strangers(servers, list);
  return {
    read: (s) => {
      const whole = list.includes(every(s.server_id));
      return { whole, on: s.tools.map((t) => t.name).filter((t) => whole || list.includes(t)) };
    },
    write: (s, next) => {
      const others = list.filter((e) => unknown.includes(e) || !belongs(s.server_id, e));
      onChange([...others, ...(next.whole ? [every(s.server_id)] : next.on)]);
    },
    setAll: (on) => onChange([...unknown, ...(on ? servers.map((s) => every(s.server_id)) : [])]),
    unknown,
    forget: (entry) => onChange(list.filter((e) => e !== entry)),
  };
}

export type Blocked = { servers: string[]; tools: string[] };

/** Everything is allowed but what is blocked: whole servers in one list, single tools in another. */
export function blockedLists(
  servers: CatalogServer[],
  blocked: Blocked,
  /** Servers that can be shut off as such. The rest is part of Conclave itself and is blocked by its tools. */
  canShut: (id: string) => boolean,
  onChange: (next: Blocked) => void,
): ToolChoices {
  const unknown = strangers(servers, blocked.tools);
  const listed = new Set(servers.map((s) => s.server_id));
  return {
    read: (s) => {
      if (blocked.servers.includes(s.server_id) || blocked.tools.includes(every(s.server_id))) return { whole: false, on: [] };
      const on = s.tools.map((t) => t.name).filter((t) => !blocked.tools.includes(t));
      return { whole: on.length === s.tools.length, on };
    },
    write: (s, next) => {
      const id = s.server_id;
      const rest = {
        servers: blocked.servers.filter((x) => x !== id),
        tools: blocked.tools.filter((e) => unknown.includes(e) || !belongs(id, e)),
      };
      if (next.whole || (s.tools.length > 0 && next.on.length === s.tools.length)) return onChange(rest);
      if (next.on.length > 0) return onChange({ ...rest, tools: [...rest.tools, ...s.tools.map((t) => t.name).filter((t) => !next.on.includes(t))] });
      onChange(canShut(id) ? { ...rest, servers: [...rest.servers, id] } : { ...rest, tools: [...rest.tools, every(id)] });
    },
    setAll: (on) => {
      const strange = { servers: blocked.servers.filter((s) => !listed.has(s)), tools: unknown };
      if (on) return onChange(strange);
      const ids = servers.map((s) => s.server_id);
      onChange({ servers: [...strange.servers, ...ids.filter(canShut)], tools: [...strange.tools, ...ids.filter((id) => !canShut(id)).map(every)] });
    },
    unknown: [...blocked.servers.filter((s) => !listed.has(s)), ...unknown],
    forget: (entry) => onChange({ servers: blocked.servers.filter((e) => e !== entry), tools: blocked.tools.filter((e) => e !== entry) }),
  };
}

/** Whether a list of allowed tools has this one. An empty list allows everything. */
export const allows = (list: string[], tool: string): boolean =>
  list.length === 0 || list.includes(tool) || list.includes(every(tool.split(".")[0]!));

/** "Research library, Client notes (1 of 2)" */
export function choiceInWords(servers: CatalogServer[], choices: ToolChoices, which: "on" | "off"): string {
  const parts = servers.flatMap((s) => {
    const { whole, on } = choices.read(s);
    const all = whole || (s.tools.length > 0 && on.length === s.tools.length);
    if (which === "on") return all ? [s.label] : on.length ? [`${s.label} (${on.length} of ${s.tools.length})`] : [];
    return all ? [] : on.length ? [`${s.label} (${s.tools.length - on.length} of ${s.tools.length})`] : [s.label];
  });
  return [...parts, ...choices.unknown].join(", ");
}

/** What one name means, for a sentence or a badge. */
export function toolInWords(servers: CatalogServer[], pattern: string): string | null {
  const server = servers.find((s) => belongs(s.server_id, pattern));
  if (!server) return null;
  if (pattern === every(server.server_id)) return `${server.label}: every tool`;
  const tool = server.tools.find((t) => t.name === pattern);
  return tool ? `${server.label}: ${tool.label}` : null;
}
