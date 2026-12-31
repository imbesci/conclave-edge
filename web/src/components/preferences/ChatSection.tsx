import {
  type ThinkingLevel,
  THINKING_LABELS,
  type ModelsCatalog,
  type UserPreferences,
  type ModelOption,
  type UserPreferencesPatch,
  formatModelShortName,
} from "@/lib/api";
import { startsOnBoard } from "@/lib/account/preferences";
import { Switch } from "@/components/ui/Switch";

const THINKING_CHOICES: { id: ThinkingLevel | ""; label: string }[] = [
  { id: "", label: "Model default" },
  ...(Object.keys(THINKING_LABELS) as ThinkingLevel[]).map((k) => ({
    id: k,
    label: THINKING_LABELS[k],
  })),
];
type ChatSectionProps = {
  modelsCatalog: ModelsCatalog | undefined;
  preferences: UserPreferences;
  loaded: boolean;
  canModelPicker: boolean;
  showAgentSteps: boolean;
  showCitations: boolean;
  hasBoard: boolean;
  modelChoices: { list: ModelOption[]; cur: string; hasCur: boolean };
  savingKey: string | null;
  persist: (key: string, patch: UserPreferencesPatch) => Promise<void>;
};
export function ChatSection({
  modelsCatalog,
  preferences,
  loaded,
  canModelPicker,
  showAgentSteps,
  showCitations,
  hasBoard,
  modelChoices,
  savingKey,
  persist,
}: ChatSectionProps) {
  return (
    <section className="page-sec">
      <h2 className="page-sec-title">Chat</h2>
      <div className="set-list">
        <div className="set-row">
          <label htmlFor="pref-enter-to-send" className="set-text cursor-pointer">
            <strong>Press Enter to send</strong>
          </label>
          <Switch
            id="pref-enter-to-send"
            disabled={!loaded || savingKey === "enter_to_send"}
            checked={preferences.enter_to_send}
            onCheckedChange={(checked) => void persist("enter_to_send", { enter_to_send: checked })}
          />
        </div>
        {hasBoard && (
          <div className="set-row">
            <div className="set-text">
              <strong>Start page</strong>
            </div>
            <select
              aria-label="Start page"
              disabled={!loaded || savingKey === "start_page"}
              value={startsOnBoard(preferences) ? "board" : "chat"}
              onChange={(e) =>
                void persist("start_page", {
                  extras: { start_page: e.target.value === "chat" ? "chat" : null },
                })
              }
            >
              <option value="board">Home, with your widgets</option>
              <option value="chat">Your chats</option>
            </select>
          </div>
        )}
        <div className="set-row">
          <label htmlFor="pref-show-citations" className="set-text cursor-pointer">
            <strong>Show sources in answers</strong>
          </label>
          <Switch
            id="pref-show-citations"
            disabled={!loaded || savingKey === "show_citations"}
            checked={showCitations}
            onCheckedChange={(checked) =>
              void persist("show_citations", { extras: { show_citations: checked } })
            }
          />
        </div>
        <div className="set-row">
          <label htmlFor="pref-show-agent-steps" className="set-text cursor-pointer">
            <strong>Show the agent&apos;s steps</strong>
            <span>
              {showAgentSteps
                ? "Chats show the agent's tools, code, and thinking"
                : "Chats show only that the agent is working, then its answer"}
            </span>
          </label>
          <Switch
            id="pref-show-agent-steps"
            disabled={!loaded || savingKey === "show_agent_steps"}
            checked={showAgentSteps}
            onCheckedChange={(checked) =>
              void persist("show_agent_steps", { extras: { show_agent_steps: checked } })
            }
          />
        </div>
        {canModelPicker && (
          <>
            <div className="set-row">
              <div className="set-text">
                <strong>Default model</strong>
              </div>
              <select
                aria-label="Default model"
                disabled={!loaded || savingKey === "default_model"}
                value={preferences.default_model}
                onChange={(e) => {
                  const nextModel = e.target.value;
                  void persist("default_model", {
                    default_model: nextModel,
                    extras: {
                      default_model_provider: nextModel ? (modelsCatalog?.provider ?? null) : null,
                    },
                  });
                }}
              >
                <option value="">
                  Workspace default
                  {modelsCatalog?.default_model
                    ? ` (${formatModelShortName(modelsCatalog.default_model, modelsCatalog)})`
                    : ""}
                </option>
                {modelChoices.cur && !modelChoices.hasCur && (
                  <option value={modelChoices.cur}>
                    {formatModelShortName(modelChoices.cur)} (not available now)
                  </option>
                )}
                {modelChoices.list.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.group})
                  </option>
                ))}
              </select>
            </div>
            <div className="set-row">
              <div className="set-text">
                <strong>Thinking effort</strong>
              </div>
              <select
                aria-label="Default thinking effort"
                disabled={!loaded || savingKey === "default_thinking"}
                value={preferences.default_thinking}
                onChange={(e) =>
                  void persist("default_thinking", {
                    default_thinking: e.target.value as ThinkingLevel | "",
                  })
                }
              >
                {THINKING_CHOICES.map((c) => (
                  <option key={c.id || "default"} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
