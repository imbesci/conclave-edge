import type { ThemePreference, DensityPreference, UserPreferences, UserPreferencesPatch } from "@/lib/api";
import { cn } from "@/lib/utils";

export const THEME_OPTIONS: {
  id: ThemePreference;
  label: string;
}[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];
export const DENSITY_OPTIONS: { id: DensityPreference; label: string }[] = [
  { id: "comfortable", label: "Comfortable" },
  { id: "compact", label: "Compact" },
];
type AppearanceSectionProps = {
  themePref: ThemePreference;
  preferences: UserPreferences;
  loaded: boolean;
  savingKey: string | null;
  persist: (key: string, patch: UserPreferencesPatch) => Promise<void>;
  handleThemePick: (next: ThemePreference) => void;
};
export function AppearanceSection({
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
