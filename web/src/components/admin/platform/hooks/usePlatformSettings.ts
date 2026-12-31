import { type CatalogServer, blockedLists, choiceInWords } from "@/lib/agents/tool-choice";
import type { ConnectorConfig, PlatformConfig, ProviderSecretStatus } from "@/lib/api";
import {
  readExportPattern,
  tryExportPattern,
  writeExportPattern,
  EXPORT_CHECKS,
} from "@/lib/files/export-check";
import { type Dispatch, type SetStateAction, useMemo, useState, useRef } from "react";
import { KNOWN_SERVERS } from "../../connectors/connectors-constants";
import { useToolCatalog } from "../../pickers/useToolCatalog";
import { FIELD_NAMES, PROMPT_ROLES } from "../platform-constants";
import { platformForm, promptKey } from "../platform-helpers";
import type { PlatformForm, Open } from "../platform-types";
import { useModelPickers } from "./useModelPickers";
import { usePlatformActions } from "./usePlatformActions";
import { usePlatformForm } from "./usePlatformForm";

export const EMPTY_PLATFORM = platformForm({});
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
type UsePlatformSettingsOptions = {
  platform: PlatformConfig | undefined;
  connectors: ConnectorConfig[];
  secrets: Record<string, ProviderSecretStatus> | undefined;
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  onChanged: () => void;
};
export function usePlatformSettings({
  platform,
  connectors,
  secrets,
  may,
  onChanged,
}: UsePlatformSettingsOptions) {
  const [form, setForm] = useState<PlatformForm>(EMPTY_PLATFORM);
  const formRef = useRef(form);
  formRef.current = form;
  const set = <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) =>
    setForm((f) => ({ ...f, [field]: value }));
  const [builtInModes, setBuiltInModes] = useState<Record<string, string>>({});
  const platformFormState = usePlatformForm({ platform, form, setForm, formRef, setBuiltInModes });
  const { baseRef, setOthersChanged, poolTab, changed } = platformFormState;
  const changedNames = [...new Set(changed.map((f) => FIELD_NAMES[f] ?? f))];
  const toolCatalog = useToolCatalog(connectors);
  const { servers } = toolCatalog;
  const availableTools = useAvailableTools(connectors, form, setForm, servers);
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
  const platformActions = usePlatformActions({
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
  return {
    form,
    set,
    platformFormState,
    changedNames,
    toolCatalog,
    availableTools,
    exportCheck,
    sample,
    setSample,
    exportTrial,
    setExport,
    exportWords,
    reason,
    setReason,
    discard,
    savingConfig,
    platformActions,
    orSecret,
    open,
    setOpen,
    prompt,
    promptText,
    builtIn,
    mayEdit,
    modelPickers,
  };
}
