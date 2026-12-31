import { Check } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  api,
  formatModelShortName,
  type ModelOption,
  THINKING_LABELS,
  type UserPreferences,
  type DensityPreference,
  type ModelsCatalog,
  type Person,
  type ThemePreference,
  type ThinkingLevel,
  type UserConnectorConnection,
  type UserPreferencesPatch,
} from "@/lib/api";
import { useFeature } from "@/lib/feature-flags";
import { startsOnBoard, useShowAgentSteps, useShowCitations, useUserPreferences } from "@/lib/preferences";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Button, Input } from "../ui/primitives";
import { Page } from "../ui/Page";

type PreferencesViewProps = {
  me: Person;
  modelsCatalog?: ModelsCatalog;
  onOpenNotifications: () => void;
};

const THEME_OPTIONS: {
  id: ThemePreference;
  label: string;
}[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

const DENSITY_OPTIONS: { id: DensityPreference; label: string }[] = [
  { id: "comfortable", label: "Comfortable" },
  { id: "compact", label: "Compact" },
];

const THINKING_CHOICES: { id: ThinkingLevel | ""; label: string }[] = [
  { id: "", label: "Model default" },
  ...(Object.keys(THINKING_LABELS) as ThinkingLevel[]).map((k) => ({
    id: k,
    label: THINKING_LABELS[k],
  })),
];

type AppearanceSectionProps = {
  themePref: ThemePreference;
  preferences: UserPreferences;
  loaded: boolean;
  savingKey: string | null;
  persist: (key: string, patch: UserPreferencesPatch) => Promise<void>;
  handleThemePick: (next: ThemePreference) => void;
};

function AppearanceSection({
  themePref,
  preferences,
  loaded,
  savingKey,
  persist,
  handleThemePick,
}: AppearanceSectionProps) {
  return (
    <section className="page-sec">
      <h2 className="page-sec-title">Appearance</h2>
      <div className="set-list">
        <div className="set-row">
          <div className="set-text">
            <strong>Theme</strong>
          </div>
          <div className="seg" role="radiogroup" aria-label="Theme">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={themePref === opt.id}
                className={cn(themePref === opt.id && "on")}
                onClick={() => handleThemePick(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="set-row">
          <div className="set-text">
            <strong>Density</strong>
            <span>Compact fits more in the sidebar and in chats</span>
          </div>
          <div className="seg" role="radiogroup" aria-label="Interface density">
            {DENSITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={preferences.density === opt.id}
                className={cn(preferences.density === opt.id && "on")}
                disabled={!loaded || savingKey === "density"}
                onClick={() => void persist("density", { density: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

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

function ChatSection({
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
        )}
      </div>
    </section>
  );
}

type ConnectedAccountsSectionProps = {
  connections: UserConnectorConnection[];
  tokenInputs: Record<string, string>;
  setTokenInputs: Dispatch<SetStateAction<Record<string, string>>>;
  connBusy: string | null;
  handleSaveToken: (serverId: string) => Promise<void>;
  handleDisconnect: (serverId: string) => Promise<void>;
};

function ConnectedAccountsSection({
  connections,
  tokenInputs,
  setTokenInputs,
  connBusy,
  handleSaveToken,
  handleDisconnect,
}: ConnectedAccountsSectionProps) {
  return (
    <section className="page-sec">
      <h2 className="page-sec-title">Connected accounts</h2>
      <div className="set-list">
        {connections.map((c) => (
          <div key={c.server_id} className="set-row">
            <div className="set-text">
              <strong>{c.display_name}</strong>
              {(c.description || !c.allow_shared_room_reads) && (
                <span>
                  {[c.description, !c.allow_shared_room_reads && "Works in your private chats only"]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </div>
            <span className={cn("state lbl", c.expired ? "is-warn" : c.connected && "is-ok")}>
              {c.expired
                ? "Token expired"
                : c.connected
                  ? `Connected${c.key_hint ? ` (${c.key_hint})` : ""}`
                  : "Not connected"}
            </span>
            <div style={{ display: "flex", gap: 8, flex: "1 1 100%", minWidth: 0 }}>
              <Input
                type="password"
                autoComplete="new-password"
                className="min-w-0 flex-1"
                aria-label={`Personal token for ${c.display_name}`}
                value={tokenInputs[c.server_id] ?? ""}
                onChange={(e) => setTokenInputs((prev) => ({ ...prev, [c.server_id]: e.target.value }))}
                placeholder={c.connected ? "Paste a new token to replace it" : "Paste your access token"}
              />
              <Button
                variant="outline"
                disabled={connBusy === c.server_id || !(tokenInputs[c.server_id] ?? "").trim()}
                onClick={() => void handleSaveToken(c.server_id)}
              >
                {c.connected ? "Update" : "Connect"}
              </Button>
              {c.connected && (
                <Button
                  variant="ghost"
                  disabled={connBusy === c.server_id}
                  onClick={() => void handleDisconnect(c.server_id)}
                >
                  Disconnect
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="lbl" style={{ margin: 0 }}>
        Your tokens are encrypted and only used for you.
      </p>
    </section>
  );
}

export function PreferencesView({ me, modelsCatalog, onOpenNotifications }: PreferencesViewProps) {
  const { preference: themePref, setPreference: setThemePref } = useTheme();
  const { preferences, loaded, updatePreferences } = useUserPreferences();
  const canModelPicker = useFeature("model_picker");
  const canCustomConnectors = useFeature("custom_connectors");
  const showAgentSteps = useShowAgentSteps();
  const showCitations = useShowCitations();
  const hasBoard = useFeature("board");
  const [connections, setConnections] = useState<UserConnectorConnection[]>([]);
  const loadConnections = useCallback(() => {
    if (!canCustomConnectors) {
      setConnections([]);
      return;
    }
    void api
      .myConnectorConnections()
      .then(setConnections)
      .catch(() => setConnections([]));
  }, [canCustomConnectors]);
  useEffect(() => {
    loadConnections();
  }, [loadConnections, me.principal_id]);
  const [tokenInputs, setTokenInputs] = useState<Record<string, string>>({});
  const [connBusy, setConnBusy] = useState<string | null>(null);
  const handleSaveToken = async (serverId: string) => {
    const raw = (tokenInputs[serverId] ?? "").trim();
    if (!raw || connBusy) return;
    setConnBusy(serverId);
    try {
      await api.setMyConnectorToken(serverId, raw);
      setTokenInputs((prev) => ({ ...prev, [serverId]: "" }));
      toast.success(`Connected personal account for ${serverId}`);
      loadConnections();
    } catch (err) {
      toast.error((err as Error).message || "Could not store token");
    } finally {
      setConnBusy(null);
    }
  };
  const handleDisconnect = async (serverId: string) => {
    if (connBusy) return;
    setConnBusy(serverId);
    try {
      await api.clearMyConnectorToken(serverId);
      toast.success(`Disconnected ${serverId}`);
      loadConnections();
    } catch (err) {
      toast.error((err as Error).message || "Could not disconnect");
    } finally {
      setConnBusy(null);
    }
  };
  const modelChoices = useMemo(() => {
    const list = modelsCatalog?.models ?? [];
    const cur = preferences.default_model.trim();
    const hasCur = Boolean(cur && list.some((m) => m.id === cur));
    return { list, cur, hasCur };
  }, [modelsCatalog, preferences.default_model]);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);
  const persist = async (key: string, patch: UserPreferencesPatch) => {
    setSavingKey(key);
    try {
      const updated = await updatePreferences(patch);
      if (updated) {
        setSavedFlag(true);
        window.setTimeout(() => setSavedFlag(false), 1800);
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not save preference");
    } finally {
      setSavingKey(null);
    }
  };
  const handleThemePick = (next: ThemePreference) => {
    setThemePref(next);
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 1800);
  };
  return (
    <Page
      title="Preferences"
      width="text"
      testId="preferences-view"
      actions={
        savedFlag && (
          <span
            className="lbl"
            role="status"
            style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
          >
            <Check size={13} /> Saved
          </span>
        )
      }
    >
      <AppearanceSection
        themePref={themePref}
        preferences={preferences}
        loaded={loaded}
        savingKey={savingKey}
        persist={persist}
        handleThemePick={handleThemePick}
      />

      <ChatSection
        modelsCatalog={modelsCatalog}
        preferences={preferences}
        loaded={loaded}
        canModelPicker={canModelPicker}
        showAgentSteps={showAgentSteps}
        showCitations={showCitations}
        hasBoard={hasBoard}
        modelChoices={modelChoices}
        savingKey={savingKey}
        persist={persist}
      />

      {canCustomConnectors && connections.length > 0 && (
        <ConnectedAccountsSection
          connections={connections}
          tokenInputs={tokenInputs}
          setTokenInputs={setTokenInputs}
          connBusy={connBusy}
          handleSaveToken={handleSaveToken}
          handleDisconnect={handleDisconnect}
        />
      )}

      <section className="page-sec">
        <h2 className="page-sec-title">Notifications</h2>
        <div className="set-list">
          <div className="set-row">
            <div className="set-text">
              <strong>Alerts, quiet hours and the morning brief</strong>
            </div>
            <Button variant="outline" onClick={onOpenNotifications}>
              Notification settings
            </Button>
          </div>
        </div>
      </section>
    </Page>
  );
}
