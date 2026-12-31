import type { ThemePreference, DensityPreference, UserPreferences, UserPreferencesPatch } from "@/lib/api";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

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
          <SegmentedControl
            role="radiogroup"
            label="Theme"
            value={themePref}
            onChange={handleThemePick}
            items={THEME_OPTIONS}
          />
        </div>
        <div className="set-row">
          <div className="set-text">
            <strong>Density</strong>
          </div>
          <SegmentedControl
            role="radiogroup"
            label="Interface density"
            value={preferences.density}
            disabled={!loaded || savingKey === "density"}
            onChange={(id) => void persist("density", { density: id })}
            items={DENSITY_OPTIONS}
          />
        </div>
      </div>
    </section>
  );
}
