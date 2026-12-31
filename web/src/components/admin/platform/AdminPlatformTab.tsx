import { type ReactElement } from "react";

import { type ConnectorConfig, type PlatformConfig, type ProviderSecretStatus } from "@/lib/api";
import { PROMPT_ROLES } from "./platform-constants";
import type { PlatformForm, Open } from "./platform-types";
import { promptKey } from "./platform-helpers";
import { SafetySection } from "./SafetySection";
import { Section, Row } from "./SettingsSection";
import { ModelsSection } from "./ModelsSection";
import { LimitsSection } from "./LimitsSection";
import { PlatformHistory } from "./PlatformHistory";
import { SaveBar } from "./SaveBar";
import { usePlatformSettings } from "./hooks/usePlatformSettings";
import { PlatformModals } from "./PlatformModals";

type AdminPlatformTabProps = {
  platform?: PlatformConfig;
  platformHistory: PlatformConfig[];
  connectors: ConnectorConfig[];
  secrets?: Record<string, ProviderSecretStatus>;
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  onChanged: () => void;
};

type InstructionsSectionProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  change: (what: Open, of: string, editable: boolean) => ReactElement;
};

function InstructionsSection({ may, form, change }: InstructionsSectionProps) {
  return (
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
  );
}

export function AdminPlatformTab({
  platform,
  platformHistory,
  connectors,
  secrets,
  may,
  onChanged,
}: AdminPlatformTabProps) {
  const platformSettings = usePlatformSettings({ platform, connectors, secrets, may, onChanged });
  const {
    form,
    set,
    platformFormState,
    changedNames,
    availableTools,
    exportWords,
    reason,
    setReason,
    discard,
    savingConfig,
    platformActions,
    orSecret,
    mayEdit,
    modelPickers,
  } = platformSettings;
  const { othersChanged, chooseProvider, unsaved } = platformFormState;
  const { tools, toolsOff } = availableTools;
  const { savePlatformConfig } = platformActions;
  const { number, change } = modelPickers;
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

      <InstructionsSection may={may} form={form} change={change} />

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

      <PlatformModals may={may} platformSettings={platformSettings} tools={tools} />
    </div>
  );
}
