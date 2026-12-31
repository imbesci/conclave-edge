import type { ProviderSecretStatus } from "@/lib/api";
import { useModelPickers } from "./hooks/useModelPickers";
import { Section, Row } from "./SettingsSection";
import type { PlatformForm } from "./platform-types";

type ModelsSectionProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  chooseProvider: (next: string) => void;
  orSecret: ProviderSecretStatus | undefined;
  modelPickers: ReturnType<typeof useModelPickers>;
};
export function ModelsSection({ may, form, chooseProvider, orSecret, modelPickers }: ModelsSectionProps) {
  const { enabledWords, defaultPicker, thinkingPicker, change } = modelPickers;

  return (
    <Section title="Models">
      <Row title="Provider" about="Where the models run.">
        <select
          aria-label="Provider"
          disabled={!may.models}
          value={form.model_provider}
          onChange={(e) => chooseProvider(e.target.value)}
        >
          <option value="">Set on the server</option>
          <option value="openrouter">OpenRouter</option>
          <option value="bedrock">AWS Bedrock</option>
          <option value="scripted">Scripted (for tests)</option>
        </select>
      </Row>
      {may.keys && (
        <Row
          title="OpenRouter key"
          about={
            !orSecret?.configured
              ? "None yet"
              : orSecret.source === "stored"
                ? `Saved, encrypted${orSecret.hint ? ` · ${orSecret.hint}` : ""}`
                : `Set on the server${orSecret.hint ? ` · ${orSecret.hint}` : ""}`
          }
        >
          {change("key", "the OpenRouter key", true)}
        </Row>
      )}
      <Row title="Models people can pick" about={enabledWords || "None yet"}>
        {change("models", "models people can pick", may.models)}
      </Row>
      <Row title="Main model" about="Answers when nobody picks another in the chat.">
        {defaultPicker("lead_model", "Main model", form.model_provider ? null : "Set on the server")}
      </Row>
      <Row
        title="Main model’s thinking"
        about="More thinking is slower and costs more. People can change it in a chat."
      >
        {thinkingPicker("lead_thinking_level", "Main model’s thinking")}
      </Row>
      <Row title="Helper model" about="For the helpers an agent hands work to.">
        {defaultPicker("specialist_model", "Helper model", "Same as the main model")}
      </Row>
      <Row title="Helper model’s thinking">
        {thinkingPicker("subagent_thinking_level", "Helper model’s thinking")}
      </Row>
    </Section>
  );
}
