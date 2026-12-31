import { Check } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  api,
  type UserPreferences,
  type ModelsCatalog,
  type Person,
  type ThemePreference,
  type UserConnectorConnection,
  type UserPreferencesPatch,
} from "@/lib/api";
import { useFeature } from "@/lib/account/feature-flags";
import { useShowAgentSteps, useShowCitations, useUserPreferences } from "@/lib/account/preferences";
import { useTheme } from "@/lib/interface/theme";
import { Button } from "../ui/Button";
import { Page } from "../ui/Page";
import { AppearanceSection } from "./AppearanceSection";
import { ChatSection } from "./ChatSection";
import { ConnectedAccountsSection } from "./ConnectedAccountsSection";

type PreferencesViewProps = {
  me: Person;
  modelsCatalog?: ModelsCatalog;
  onOpenNotifications: () => void;
};

type UsePreferenceSavingOptions = {
  me: Person;
  modelsCatalog: ModelsCatalog | undefined;
  setThemePref: (next: ThemePreference) => void;
  preferences: UserPreferences;
  updatePreferences: (patch: UserPreferencesPatch) => Promise<UserPreferences | null>;
  canCustomConnectors: boolean;
  setConnections: Dispatch<SetStateAction<UserConnectorConnection[]>>;
};

function usePreferenceSaving({
  me,
  modelsCatalog,
  setThemePref,
  preferences,
  updatePreferences,
  canCustomConnectors,
  setConnections,
}: UsePreferenceSavingOptions) {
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
  return {
    tokenInputs,
    setTokenInputs,
    connBusy,
    handleSaveToken,
    handleDisconnect,
    modelChoices,
    savingKey,
    savedFlag,
    persist,
    handleThemePick,
  };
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
  const {
    tokenInputs,
    setTokenInputs,
    connBusy,
    handleSaveToken,
    handleDisconnect,
    modelChoices,
    savingKey,
    savedFlag,
    persist,
    handleThemePick,
  } = usePreferenceSaving({
    me,
    modelsCatalog,
    setThemePref,
    preferences,
    updatePreferences,
    canCustomConnectors,
    setConnections,
  });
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
