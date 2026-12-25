import {
  ArrowRight,
  Bell,
  Check,
  KeyRound,
  Keyboard,
  Link2,
  Monitor,
  Moon,
  Palette,
  SlidersHorizontal,
  Sun,
  Unlink,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  api,
  THINKING_LABELS,
  type DensityPreference,
  type ModelsCatalog,
  type Person,
  type ThemePreference,
  type ThinkingLevel,
  type UserConnectorConnection,
  type UserPreferencesPatch,
} from "@/lib/api";
import { useUserPreferences } from "@/lib/preferences";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

type PreferencesViewProps = {
  me: Person;
  modelsCatalog?: ModelsCatalog;
  onOpenNotifications: () => void;
};

const THEME_OPTIONS: {
  id: ThemePreference;
  label: string;
  hint: string;
  icon: typeof Sun;
}[] = [
  { id: "light", label: "Light", hint: "Crisp daylight palette", icon: Sun },
  { id: "dark", label: "Dark", hint: "Low-glare deep zinc", icon: Moon },
  { id: "system", label: "System", hint: "Follow OS appearance", icon: Monitor },
];

const DENSITY_OPTIONS: { id: DensityPreference; label: string; hint: string }[] = [
  { id: "comfortable", label: "Comfortable", hint: "Balanced spacing for reading" },
  { id: "compact", label: "Compact", hint: "Tighter sidebar & message spacing" },
];

const THINKING_CHOICES: { id: ThinkingLevel | ""; label: string }[] = [
  { id: "", label: "Model default" },
  ...(Object.keys(THINKING_LABELS) as ThinkingLevel[]).map((k) => ({
    id: k,
    label: THINKING_LABELS[k],
  })),
];

export function PreferencesView({
  me,
  modelsCatalog,
  onOpenNotifications,
}: PreferencesViewProps) {
  const { preference: themePref, setPreference: setThemePref } = useTheme();
  const { preferences, loaded, updatePreferences } = useUserPreferences();
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);
  const [connections, setConnections] = useState<UserConnectorConnection[]>([]);
  const [tokenInputs, setTokenInputs] = useState<Record<string, string>>({});
  const [connBusy, setConnBusy] = useState<string | null>(null);

  const loadConnections = useCallback(() => {
    void api
      .myConnectorConnections()
      .then(setConnections)
      .catch(() => setConnections([]));
  }, []);

  useEffect(() => {
    loadConnections();
  }, [loadConnections, me.principal_id]);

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
    <div className="page-view" data-testid="preferences-view">
      <div className="page-inner" style={{ maxWidth: 760, display: "flex", flexDirection: "column", gap: 18 }}>
        <header style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 650, letterSpacing: "-0.02em", margin: 0 }}>
              Preferences
            </h1>
            <p className="lbl" style={{ margin: "4px 0 0" }}>
              Personal settings for <strong>{me.display_name}</strong> — saved on the server and synced across sessions.
            </p>
          </div>
          {savedFlag && (
            <Badge variant="success" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Check size={11} /> Saved
            </Badge>
          )}
        </header>

        {/* Appearance */}
        <section className="policy-card">
          <div className="admin-section-head">
            <h2 className="admin-section-title">
              <Palette size={15} /> Appearance
            </h2>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="lbl" style={{ fontWeight: 600 }}>
              Theme
            </span>
            <div
              role="radiogroup"
              aria-label="Theme"
              style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}
            >
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = themePref === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={cn("toggle-chip", active && "is-selected")}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 3,
                      padding: "10px 12px",
                      height: "auto",
                      textAlign: "left",
                      borderRadius: 10,
                      borderColor: active ? "var(--brand-accent)" : undefined,
                      background: active ? "var(--accent-bg)" : undefined,
                    }}
                    onClick={() => handleThemePick(opt.id)}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 13 }}>
                      <Icon size={14} /> {opt.label}
                    </span>
                    <span className="lbl">{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="lbl" style={{ fontWeight: 600 }}>
              Interface density
            </span>
            <div
              role="radiogroup"
              aria-label="Interface density"
              style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}
            >
              {DENSITY_OPTIONS.map((opt) => {
                const active = preferences.density === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={!loaded || savingKey === "density"}
                    className={cn("toggle-chip", active && "is-selected")}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 3,
                      padding: "10px 12px",
                      height: "auto",
                      textAlign: "left",
                      borderRadius: 10,
                      borderColor: active ? "var(--brand-accent)" : undefined,
                      background: active ? "var(--accent-bg)" : undefined,
                    }}
                    onClick={() => void persist("density", { density: opt.id })}
                  >
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{opt.label}</span>
                    <span className="lbl">{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Composer & Model Defaults */}
        <section className="policy-card">
          <div className="admin-section-head">
            <h2 className="admin-section-title">
              <Keyboard size={15} /> Chat &amp; Defaults
            </h2>
          </div>

          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: "10px 12px",
              borderRadius: 8,
              border: "1px solid var(--line)",
              background: "var(--surface-subtle)",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              style={{ marginTop: 3 }}
              disabled={!loaded || savingKey === "enter_to_send"}
              checked={preferences.enter_to_send}
              onChange={(e) => void persist("enter_to_send", { enter_to_send: e.target.checked })}
            />
            <div>
              <strong style={{ fontSize: 13.5 }}>Press Enter to send messages</strong>
              <div className="lbl">
                When enabled, Enter sends and Shift+Enter adds a new line. When off, use ⌘+Enter or Ctrl+Enter to send.
              </div>
            </div>
          </label>

          <div className="form-row-2">
            <label className="form-field">
              <span className="lbl">Default model (used when a room has no override)</span>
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
                  Workspace default{modelsCatalog?.default_model ? ` (${modelsCatalog.default_model})` : ""}
                </option>
                {modelChoices.cur && !modelChoices.hasCur && (
                  <option value={modelChoices.cur}>{modelChoices.cur}</option>
                )}
                {modelChoices.list.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.group})
                  </option>
                ))}
              </select>
            </label>

            <label className="form-field">
              <span className="lbl">Default thinking effort</span>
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
            </label>
          </div>
        </section>

        {/* Connected Personal Accounts (Per-User OAuth MCP Connectors) */}
        <section className="policy-card">
          <div className="admin-section-head">
            <h2 className="admin-section-title">
              <Link2 size={15} /> Connected Accounts
            </h2>
          </div>
          <p className="lbl" style={{ margin: 0 }}>
            Personal OAuth / API tokens for external MCP connectors (e.g. Outlook Calendar, DealCloud). Encrypted
            per user with AES-256-GCM; never shared with other users.
          </p>
          {connections.length === 0 ? (
            <div className="lbl" style={{ padding: "8px 0" }}>
              No per-user OAuth connectors are enabled by your administrator yet.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {connections.map((c) => (
                <div
                  key={c.server_id}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    padding: "10px 12px",
                    background: "var(--surface-subtle)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <div>
                      <strong style={{ fontSize: 13.5 }}>{c.display_name}</strong>{" "}
                      <span className="lbl">({c.server_id})</span>
                      {c.description && <div className="lbl">{c.description}</div>}
                    </div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      {!c.allow_shared_room_reads && (
                        <Badge variant="default">Personal space only</Badge>
                      )}
                      {c.connected && !c.expired ? (
                        <Badge variant="success">Connected · {c.key_hint || "stored"}</Badge>
                      ) : c.expired ? (
                        <Badge variant="warning">Token expired</Badge>
                      ) : (
                        <Badge variant="default">Not connected</Badge>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input
                      type="password"
                      autoComplete="new-password"
                      aria-label={`Personal token for ${c.display_name}`}
                      value={tokenInputs[c.server_id] ?? ""}
                      onChange={(e) =>
                        setTokenInputs((prev) => ({ ...prev, [c.server_id]: e.target.value }))
                      }
                      placeholder={
                        c.connected
                          ? "Paste a new personal token to rotate…"
                          : "Paste personal OAuth / API access token…"
                      }
                      style={{ flex: 1 }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="accent"
                      disabled={connBusy === c.server_id || !(tokenInputs[c.server_id] ?? "").trim()}
                      onClick={() => void handleSaveToken(c.server_id)}
                    >
                      <KeyRound size={12} /> {c.connected ? "Update" : "Connect"}
                    </Button>
                    {c.connected && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={connBusy === c.server_id}
                        onClick={() => void handleDisconnect(c.server_id)}
                      >
                        <Unlink size={12} /> Disconnect
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Notifications link */}
        <section className="policy-card">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Bell size={16} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>Notifications &amp; Morning Brief</div>
                <div className="lbl">
                  Configure alert channels, quiet hours, time zone, and daily brief schedule.
                </div>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={onOpenNotifications}>
              <SlidersHorizontal size={12} /> Notification settings <ArrowRight size={12} />
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
