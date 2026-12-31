import { type JSX, type Dispatch, type SetStateAction, useMemo, useRef, useState } from "react";

import {
  type ConnectorConfig,
  type ModelPoolProvider,
  type PlatformConfig,
  type ProviderSecretStatus,
} from "@/lib/api";
import {
  EXPORT_CHECKS,
  readExportPattern,
  tryExportPattern,
  writeExportPattern,
} from "@/lib/files/export-check";
import { blockedLists, type CatalogServer, choiceInWords, type ToolChoices } from "@/lib/agents/tool-choice";
import { Modal } from "../../ui/Modal";
import { KNOWN_SERVERS } from "../connectors/connectors-constants";
import { ToolPicker } from "../pickers/ToolPicker";
import { useToolCatalog } from "../pickers/useToolCatalog";
import { ModelPoolEditor } from "./model-pool/ModelPoolEditor";
import { PROMPT_ROLES, FIELD_NAMES } from "./platform-constants";
import type { PlatformForm, Open } from "./platform-types";
import { platformForm, readPool, poolKey, promptKey } from "./platform-helpers";
import { usePlatformActions } from "./hooks/usePlatformActions";
import { SafetySection } from "./SafetySection";
import { Section, Row } from "./SettingsSection";
import { usePlatformForm } from "./hooks/usePlatformForm";
import { useModelPickers } from "./hooks/useModelPickers";
import { ModelsSection } from "./ModelsSection";
import { LimitsSection } from "./LimitsSection";
import { PlatformHistory } from "./PlatformHistory";
import { SaveBar } from "./SaveBar";
import { ExportStopWordsModal } from "./ExportStopWordsModal";
import { ModeInstructionsModal } from "./ModeInstructionsModal";
import { OpenrouterKeyModal } from "./OpenrouterKeyModal";

const EMPTY_PLATFORM = platformForm({});

type AdminPlatformTabProps = {
  platform?: PlatformConfig;
  platformHistory: PlatformConfig[];
  connectors: ConnectorConfig[];
  secrets?: Record<string, ProviderSecretStatus>;
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  onChanged: () => void;
};

type AgentToolsModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  servers: CatalogServer[] | null;
  noCatalog: boolean;
  tools: ToolChoices | null;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  done: JSX.Element;
};

function AgentToolsModal({ may, servers, noCatalog, tools, open, setOpen, done }: AgentToolsModalProps) {
  return (
    <Modal
      open={open === "tools"}
      onOpenChange={(v) => !v && setOpen(null)}
      title="Tools agents can use"
      footer={done}
    >
      <span className="lbl">
        What you turn off here is off in every room, for everybody. A division can turn off more for itself.
      </span>
      {servers && tools ? (
        <ToolPicker servers={servers} choices={tools} disabled={!may.safety} />
      ) : (
        <span className="lbl">
          {noCatalog ? "The list of tools didn’t load. Refresh the page and try again." : "Loading…"}
        </span>
      )}
    </Modal>
  );
}

type ModelPoolModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  flagged: { unavailable: string[]; unpriced: string[] };
  setPoolTab: Dispatch<SetStateAction<ModelPoolProvider | null>>;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  modelPickers: ReturnType<typeof useModelPickers>;
};

function ModelPoolModal({
  may,
  form,
  set,
  flagged,
  setPoolTab,
  open,
  setOpen,
  modelPickers,
}: ModelPoolModalProps) {
  const { shownPool, inUse, done } = modelPickers;

  return (
    <Modal
      open={open === "models"}
      onOpenChange={(v) => !v && setOpen(null)}
      title="Models people can pick"
      footer={done}
    >
      <ModelPoolEditor
        provider={shownPool}
        onProvider={inUse ? undefined : setPoolTab}
        pool={readPool(form, shownPool)}
        onChange={(pool) => set(poolKey(shownPool), JSON.stringify(pool))}
        lead={form.lead_model}
        specialist={form.specialist_model}
        unavailable={flagged.unavailable}
        unpriced={flagged.unpriced}
        disabled={!may.models}
      />
    </Modal>
  );
}

function useAvailableTools(
  connectors: ConnectorConfig[],
  form: PlatformForm,
  setForm: Dispatch<SetStateAction<PlatformForm>>,
  servers: CatalogServer[] | null,
) {
  const tools = useMemo(
    () =>
      servers &&
      blockedLists(
        servers,
        { servers: form.disabled_servers, tools: form.disabled_tools },
        (id) => KNOWN_SERVERS.includes(id) || connectors.some((c) => c.server_id === id),
        (next) => setForm((f) => ({ ...f, disabled_servers: next.servers, disabled_tools: next.tools })),
      ),
    [servers, connectors, form.disabled_servers, form.disabled_tools],
  );
  const blockedCount = form.disabled_servers.length + form.disabled_tools.length;
  const toolsOff =
    blockedCount === 0
      ? ""
      : servers && tools
        ? choiceInWords(servers, tools, "off")
        : [...form.disabled_servers, ...form.disabled_tools].join(", ");
  return { tools, toolsOff };
}

export function AdminPlatformTab({
  platform,
  platformHistory,
  connectors,
  secrets,
  may,
  onChanged,
}: AdminPlatformTabProps) {
  const [form, setForm] = useState<PlatformForm>(EMPTY_PLATFORM);
  const formRef = useRef(form);
  formRef.current = form;
  const set = <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) =>
    setForm((f) => ({ ...f, [field]: value }));
  const [builtInModes, setBuiltInModes] = useState<Record<string, string>>({});
  const platformFormState = usePlatformForm({ platform, form, setForm, formRef, setBuiltInModes });
  const {
    flagged,
    baseRef,
    othersChanged,
    setOthersChanged,
    poolTab,
    setPoolTab,
    chooseProvider,
    changed,
    unsaved,
  } = platformFormState;
  const changedNames = [...new Set(changed.map((f) => FIELD_NAMES[f] ?? f))];
  const { servers, failed: noCatalog } = useToolCatalog(connectors);
  const { tools, toolsOff } = useAvailableTools(connectors, form, setForm, servers);
  const exportCheck = readExportPattern(form.export_deny_regex);
  const [sample, setSample] = useState("");
  const exportTrial = tryExportPattern(form.export_deny_regex, sample);
  const setExport = (ticked: string[], own: string) =>
    set("export_deny_regex", writeExportPattern(ticked, own));
  const exportWords = [
    ...EXPORT_CHECKS.filter((c) => exportCheck.ticked.includes(c.id)).map((c) => c.label),
    ...(exportCheck.own.trim() ? ["your own pattern"] : []),
  ].join(", ");
  const [reason, setReason] = useState("");
  const discard = () => {
    if (baseRef.current) setForm(baseRef.current.form);
    setReason("");
    setOthersChanged(false);
  };
  const [savingConfig, setSavingConfig] = useState(false);
  const { savePlatformConfig, savingKey, runKeyOp } = usePlatformActions({
    may,
    onChanged,
    form,
    setForm,
    formRef,
    platformFormState,
    changedNames,
    reason,
    setReason,
    savingConfig,
    setSavingConfig,
  });
  const orSecret = secrets?.openrouter;
  const [open, setOpen] = useState<Open | null>(null);
  const prompt = PROMPT_ROLES.find((p) => p.id === open);
  const promptText = prompt ? form[promptKey(prompt.id)] : "";
  const builtIn = prompt?.group === "mode" ? builtInModes[prompt.id] : undefined;
  const mayEdit = may.models || may.safety;
  const modelPickers = useModelPickers({ may, form, set, poolTab, setOpen });
  const { number, change, done, openrouterKey, setOpenrouterKey } = modelPickers;
  return (
    <div data-testid="conclave-admin-platform-tab" className="flex flex-col">
      {othersChanged && (
        <div className="safe-note !mt-0 mb-4" role="status">
          Someone else changed these settings while you were editing. The page shows the new settings with
          your changes kept. Check them before you save.
        </div>
      )}

      <SafetySection
        may={may}
        form={form}
        set={set}
        toolsOff={toolsOff}
        exportWords={exportWords}
        change={change}
      />

      <ModelsSection
        may={may}
        form={form}
        chooseProvider={chooseProvider}
        orSecret={orSecret}
        modelPickers={modelPickers}
      />

      <LimitsSection number={number} />

      <Section title="Instructions">
        {PROMPT_ROLES.map((r) => {
          const own = form[promptKey(r.id)].trim();
          return (
            <Row key={r.id} title={r.label} about={r.hint}>
              <span className="flex items-center gap-3">
                <span className="lbl">{own ? "Your own" : r.group === "chat" ? "None" : "Built in"}</span>
                {change(r.id, `instructions for ${r.label.toLowerCase()}`, may.models)}
              </span>
            </Row>
          );
        })}
      </Section>

      {platformHistory.length > 0 && <PlatformHistory platformHistory={platformHistory} />}

      {unsaved && mayEdit && (
        <SaveBar
          changedNames={changedNames}
          reason={reason}
          setReason={setReason}
          discard={discard}
          savingConfig={savingConfig}
          savePlatformConfig={savePlatformConfig}
        />
      )}

      <AgentToolsModal
        may={may}
        servers={servers}
        noCatalog={noCatalog}
        tools={tools}
        open={open}
        setOpen={setOpen}
        done={done}
      />

      <ExportStopWordsModal
        may={may}
        exportCheck={exportCheck}
        sample={sample}
        setSample={setSample}
        exportTrial={exportTrial}
        setExport={setExport}
        open={open}
        setOpen={setOpen}
        done={done}
      />

      <ModelPoolModal
        may={may}
        form={form}
        set={set}
        flagged={flagged}
        setPoolTab={setPoolTab}
        open={open}
        setOpen={setOpen}
        modelPickers={modelPickers}
      />

      <ModeInstructionsModal
        may={may}
        set={set}
        setOpen={setOpen}
        prompt={prompt}
        promptText={promptText}
        builtIn={builtIn}
        done={done}
      />

      <OpenrouterKeyModal
        savingKey={savingKey}
        runKeyOp={runKeyOp}
        orSecret={orSecret}
        open={open}
        setOpen={setOpen}
        openrouterKey={openrouterKey}
        setOpenrouterKey={setOpenrouterKey}
      />
    </div>
  );
}
