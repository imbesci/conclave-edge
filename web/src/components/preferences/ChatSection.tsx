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
type StartPageSettingProps = {
  preferences: UserPreferences;
  loaded: boolean;
  savingKey: string | null;
  persist: (key: string, patch: UserPreferencesPatch) => Promise<void>;
};

function StartPageSetting({ preferences, loaded, savingKey, persist }: StartPageSettingProps) {
  return (
    <div className="set-row">
      <div className="set-text">
        <strong>Start page</strong>
        <span>What you see when you open Conclave</span>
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
  );
}

type DefaultModelRowProps = {
  modelsCatalog: ModelsCatalog | undefined;
  preferences: UserPreferences;
  loaded: boolean;
  modelChoices: { list: ModelOption[]; cur: string; hasCur: boolean };
  savingKey: string | null;
  persist: (key: string, patch: UserPreferencesPatch) => Promise<void>;
};

function DefaultModelRow({
  modelsCatalog,
  preferences,
  loaded,
  modelChoices,
  savingKey,
  persist,
}: DefaultModelRowProps) {
  return (
    <>
      <div className="set-row">
        <div className="set-text">
          <strong>Default model</strong>
          <span>Used unless you pick another in a chat</span>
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
          <span>More effort takes longer and costs more</span>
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
  );
}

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
        <label className="set-row">
          <div className="set-text">
            <strong>Press Enter to send</strong>
            <span>
              {preferences.enter_to_send
                ? "Shift+Enter starts a new line"
                : "Enter starts a new line, ⌘+Enter or Ctrl+Enter sends"}
            </span>
          </div>
          <input
            type="checkbox"
            className="switch"
            disabled={!loaded || savingKey === "enter_to_send"}
            checked={preferences.enter_to_send}
            onChange={(e) => void persist("enter_to_send", { enter_to_send: e.target.checked })}
          />
        </label>
        {hasBoard && (
          <StartPageSetting
            preferences={preferences}
            loaded={loaded}
            savingKey={savingKey}
            persist={persist}
          />
        )}
        <label className="set-row">
          <div className="set-text">
            <strong>Show sources in answers</strong>
            <span>
              {showCitations
                ? "Numbers in an answer open the exact place each statement came from"
                : "Answers show without source numbers or a list of sources"}
            </span>
          </div>
          <input
            type="checkbox"
            className="switch"
            disabled={!loaded || savingKey === "show_citations"}
            checked={showCitations}
            onChange={(e) => void persist("show_citations", { extras: { show_citations: e.target.checked } })}
          />
        </label>
        <label className="set-row">
          <div className="set-text">
            <strong>Show the agent's steps</strong>
            <span>
              {showAgentSteps
                ? "Chats show the agent's tools, code and thinking"
                : "Chats show only that the agent is working, then its answer"}
            </span>
          </div>
          <input
            type="checkbox"
            className="switch"
            disabled={!loaded || savingKey === "show_agent_steps"}
            checked={showAgentSteps}
            onChange={(e) =>
              void persist("show_agent_steps", { extras: { show_agent_steps: e.target.checked } })
            }
          />
        </label>
        {canModelPicker && (
          <DefaultModelRow
            modelsCatalog={modelsCatalog}
            preferences={preferences}
            loaded={loaded}
            modelChoices={modelChoices}
            savingKey={savingKey}
            persist={persist}
          />
        )}
      </div>
    </section>
  );
}
