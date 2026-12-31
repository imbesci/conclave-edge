import { Button } from "@/components/ui/Button";
import type { Division, ConnectorConfig, ConnectorCatalogTool } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { Pencil, Plus, RefreshCw, Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { AdminSubRow } from "../shared/AdminRows";
import { KNOWN_SERVERS, SCOPES, SIGN_INS } from "./connectors-constants";
import { useConnectorActions } from "./useConnectorActions";

type ConnectorListSectionProps = {
  divisions: Division[];
  mayEdit: boolean;
  canCustomConnectors: boolean;
  visibleConnectors: ConnectorConfig[];
  connSearch: string;
  setConnSearch: Dispatch<SetStateAction<string>>;
  filteredConnectors: ConnectorConfig[];
  connectorActions: ReturnType<typeof useConnectorActions>;
};
type ConnectorCardProps = {
  divisions: Division[];
  mayEdit: boolean;
  canCustomConnectors: boolean;
  connSearch: string;
  filteredConnectors: ConnectorConfig[];
  openConnEdit: (c?: ConnectorConfig) => void;
  refreshingId: string | null;
  refreshConnectorTools: (serverId: string) => Promise<void>;
};

type ConnectorDetailsProps = {
  props: ConnectorCardProps;
  c: ConnectorConfig;
  tools: ConnectorCatalogTool[];
  accessMode: "read_only" | "read_write";
  authType: "none" | "broker_jwt" | "bearer_secret" | "user_oauth";
  isRefreshing: boolean;
  isBuiltin: boolean;
};

function ConnectorDetails({
  props,
  c,
  tools,
  accessMode,
  authType,
  isRefreshing,
  isBuiltin,
}: ConnectorDetailsProps) {
  const { divisions, mayEdit, canCustomConnectors, openConnEdit, refreshingId, refreshConnectorTools } =
    props;
  return (
    <AdminSubRow className="flex-col items-stretch gap-1.5">
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0 flex-[1_1_220px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong>{c.display_name}</strong>
            {!c.enabled && <span className="state lbl">Off</span>}
            {c.enabled && c.catalog_error && <span className="state lbl is-bad">Can’t be reached</span>}
            {c.enabled && authType === "bearer_secret" && !c.has_secret && (
              <span className="state lbl is-warn">Needs a key</span>
            )}
          </div>
          <div className="lbl mt-0.5">
            {[
              accessMode === "read_write" ? "Reads and changes" : "Reads only",
              c.rollout_scope === "divisions"
                ? divisions
                    .filter((d) => c.allowed_divisions.includes(d.division_id))
                    .map((d) => d.display_name)
                    .join(", ") || SCOPES.divisions
                : c.rollout_scope === "spaces"
                  ? SCOPES.spaces
                  : SCOPES.global,
              `${SIGN_INS.find((x) => x.id === authType)?.short}${authType === "bearer_secret" && c.has_secret && c.secret_hint ? ` (${c.secret_hint})` : ""}`,
              (c.label_groups ?? []).length > 0
                ? `Groups: ${(c.label_groups ?? []).join(", ")}`
                : c.is_public_data
                  ? "Public data"
                  : "",
              tools.length > 0 && (tools.length === 1 ? "1 tool" : `${tools.length} tools`),
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          {c.description && <div className="lbl mt-[3px] text-[var(--text)]">{c.description}</div>}
          <div className="lbl mt-0.5 [overflow-wrap:anywhere]">
            {c.url}
            {c.catalog_synced_at ? ` · tools read ${dateTime(c.catalog_synced_at)}` : ""}
          </div>
          {c.catalog_error && <div className="lbl mt-[3px] text-[var(--alert-ink)]">{c.catalog_error}</div>}
        </div>
        {mayEdit && (
          <div className="flex max-w-full flex-wrap items-center gap-1">
            {(canCustomConnectors || isBuiltin) && (
              <Button
                size="sm"
                variant="outline"
                disabled={Boolean(refreshingId)}
                onClick={() => void refreshConnectorTools(c.server_id)}
              >
                <RefreshCw size={12} className={isRefreshing ? "animate-spin" : undefined} />
                {isRefreshing ? "Reading…" : "Refresh tools"}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => openConnEdit(c)}>
              <Pencil size={12} /> Edit
            </Button>
          </div>
        )}
      </div>
      {tools.length > 0 && (
        <details className="lbl pl-0.5">
          <summary className="cursor-pointer select-none">See its tools</summary>
          <div className="mt-1.5 flex flex-col gap-[3px] pl-2.5">
            {tools.map((t) => (
              <div key={t.name} className="flex flex-wrap items-baseline gap-2">
                <code>{`${c.server_id}.${t.name}`}</code>
                {t.description && <span>{t.description}</span>}
              </div>
            ))}
          </div>
        </details>
      )}
    </AdminSubRow>
  );
}

function ConnectorCard(props: ConnectorCardProps) {
  const { canCustomConnectors, connSearch, filteredConnectors, refreshingId } = props;
  return (
    <div className="flex flex-col gap-[7px]">
      {filteredConnectors.length === 0 ? (
        <div className="row-list">
          <div className="list-row lbl">
            {connSearch.trim()
              ? "No connector matches."
              : canCustomConnectors
                ? "None yet. Add an MCP server by its address, and agents can use its tools from their next run."
                : "Custom connectors are currently disabled."}
          </div>
        </div>
      ) : (
        filteredConnectors.map((c) => {
          const tools = c.catalog_tools ?? [];
          const accessMode = c.access_mode ?? "read_only";
          const authType = c.auth_type ?? "broker_jwt";
          const isRefreshing = refreshingId === c.server_id;
          const isBuiltin = KNOWN_SERVERS.includes(c.server_id);
          return (
            <ConnectorDetails
              key={c.server_id}
              props={props}
              c={c}
              tools={tools}
              accessMode={accessMode}
              authType={authType}
              isRefreshing={isRefreshing}
              isBuiltin={isBuiltin}
            />
          );
        })
      )}
    </div>
  );
}

export function ConnectorListSection({
  divisions,
  mayEdit,
  canCustomConnectors,
  visibleConnectors,
  connSearch,
  setConnSearch,
  filteredConnectors,
  connectorActions,
}: ConnectorListSectionProps) {
  const { openConnEdit, refreshingId, refreshConnectorTools } = connectorActions;

  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <h2 className="page-sec-title">Tools for agents</h2>
        <div className="flex flex-wrap items-center gap-2">
          {visibleConnectors.length > 8 && (
            <div className="page-search">
              <Search size={14} />
              <input
                aria-label="Find a connector"
                value={connSearch}
                onChange={(e) => setConnSearch(e.target.value)}
                placeholder="Find a connector…"
              />
            </div>
          )}
          {mayEdit && canCustomConnectors && (
            <Button size="sm" variant="outline" onClick={() => openConnEdit()}>
              <Plus size={13} /> Add connector
            </Button>
          )}
        </div>
      </div>

      <ConnectorCard
        divisions={divisions}
        mayEdit={mayEdit}
        canCustomConnectors={canCustomConnectors}
        connSearch={connSearch}
        filteredConnectors={filteredConnectors}
        openConnEdit={openConnEdit}
        refreshingId={refreshingId}
        refreshConnectorTools={refreshConnectorTools}
      />
    </section>
  );
}
