import { useMemo, useState } from "react";

import { type ConnectorConfig, type Division, type Space } from "@/lib/api";
import { useFeature } from "@/lib/account/feature-flags";
import { FileSourcesSection } from "../file-sources/FileSourcesSection";
import { EMPTY_CONN, KNOWN_SERVERS } from "./connectors-constants";
import type { ConnectorForm } from "./connectors-types";
import { EditConnectorModal } from "./EditConnectorModal";
import { useConnectorActions } from "./useConnectorActions";
import { ConnectorListSection } from "./ConnectorListSection";

type AdminConnectorsTabProps = {
  connectors: ConnectorConfig[];
  divisions: Division[];
  spaces: Space[];
  mayEdit: boolean;
  onChanged: () => void;
};

const origin = (url: string) => {
  try {
    return new URL(url.trim()).origin;
  } catch {
    return url.trim();
  }
};

export function AdminConnectorsTab({
  connectors,
  divisions,
  spaces,
  mayEdit,
  onChanged,
}: AdminConnectorsTabProps) {
  const canCustomConnectors = useFeature("custom_connectors");
  const canExternalFileSources = useFeature("external_file_sources");
  const visibleConnectors = useMemo(
    () =>
      canCustomConnectors
        ? connectors
        : connectors.filter((c) => KNOWN_SERVERS.includes(c.server_id) || c.enabled),
    [connectors, canCustomConnectors],
  );
  const [connSearch, setConnSearch] = useState("");
  const filteredConnectors = useMemo(() => {
    const q = connSearch.trim().toLowerCase();
    return q
      ? visibleConnectors.filter((c) =>
          [c.server_id, c.display_name, c.url].some((s) => s.toLowerCase().includes(q)),
        )
      : visibleConnectors;
  }, [visibleConnectors, connSearch]);
  const [connForm, setConnForm] = useState<ConnectorForm>(EMPTY_CONN);
  const [connModal, setConnModal] = useState<{ editing?: ConnectorConfig } | null>(null);
  const [connSecretInput, setConnSecretInput] = useState("");
  const connectorActions = useConnectorActions({
    onChanged,
    setConnModal,
    connSecretInput,
    setConnSecretInput,
    connForm,
    setConnForm,
  });

  const set = (patch: Partial<ConnectorForm>) => setConnForm((f) => ({ ...f, ...patch }));
  const editing = connModal?.editing;
  const losesKey =
    Boolean(editing?.has_secret) &&
    (connForm.auth_type !== "bearer_secret" || origin(connForm.url) !== origin(editing!.url));
  const itsTools = [
    ...(editing?.catalog_tools ?? []).map((t) => ({
      id: `${editing!.server_id}.${t.name}`,
      label: t.name,
      about: t.description,
    })),
    ...connForm.replay_safe_tools
      .filter((t) => !(editing?.catalog_tools ?? []).some((x) => `${editing!.server_id}.${x.name}` === t))
      .map((t) => ({ id: t, label: t, about: "Not in its list of tools now" })),
  ];
  return (
    <div data-testid="conclave-admin-connectors-tab" className="flex flex-col gap-4">
      {mayEdit && canExternalFileSources && <FileSourcesSection />}

      <ConnectorListSection
        divisions={divisions}
        mayEdit={mayEdit}
        canCustomConnectors={canCustomConnectors}
        visibleConnectors={visibleConnectors}
        connSearch={connSearch}
        setConnSearch={setConnSearch}
        filteredConnectors={filteredConnectors}
        connectorActions={connectorActions}
      />

      <EditConnectorModal
        divisions={divisions}
        spaces={spaces}
        connForm={connForm}
        connModal={connModal}
        setConnModal={setConnModal}
        connSecretInput={connSecretInput}
        setConnSecretInput={setConnSecretInput}
        connectorActions={connectorActions}
        set={set}
        editing={editing}
        losesKey={losesKey}
        itsTools={itsTools}
      />
    </div>
  );
}
