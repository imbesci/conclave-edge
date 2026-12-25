import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { ThemePreference } from "./api";

export type ThemeMode = "light" | "dark";
export type { ThemePreference };

const STORAGE_KEY = "conclave-theme";

function normalizePreference(raw: string | null | undefined): ThemePreference {
  if (raw === "dark" || raw === "system" || raw === "light") return raw;
  return "light";
}

function systemPrefersDark(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    );
  } catch {
    return false;
  }
}

function resolveMode(pref: ThemePreference): ThemeMode {
  if (pref === "system") return systemPrefersDark() ? "dark" : "light";
  return pref;
}

function readInitialPreference(): ThemePreference {
  try {
    return normalizePreference(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "light";
  }
}

function applyThemeDom(next: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", next === "dark");
  document.documentElement.style.colorScheme = next;
}

function writeLocalTheme(next: ThemePreference): void {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
}

type ThemeContextValue = {
  /** Resolved active visual mode (`light` or `dark`). */
  mode: ThemeMode;
  /** User's chosen preference (`light`, `dark`, or `system`). */
  preference: ThemePreference;
  isDark: boolean;
  setMode: (next: ThemeMode) => void;
  setPreference: (next: ThemePreference) => void;
  toggle: () => void;
  /** Hydrate from server-backed preferences without triggering a save round-trip. */
  applyFromServer: (next: ThemePreference) => void;
  /** Register/clear the server persistence hook (called by App when signed in). */
  setPersistHandler: (fn: ((next: ThemePreference) => void) | null) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  mode: "light",
  preference: "light",
  isDark: false,
  setMode: () => undefined,
  setPreference: () => undefined,
  toggle: () => undefined,
  applyFromServer: () => undefined,
  setPersistHandler: () => undefined,
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(readInitialPreference);
  const [mode, setModeState] = useState<ThemeMode>(() => resolveMode(readInitialPreference()));
  const persistRef = useRef<((next: ThemePreference) => void) | null>(null);

  const setPersistHandler = useCallback((fn: ((next: ThemePreference) => void) | null) => {
    persistRef.current = fn;
  }, []);

  const applyLocal = useCallback((next: ThemePreference) => {
    const resolved = resolveMode(next);
    setPreferenceState(next);
    setModeState(resolved);
    applyThemeDom(resolved);
    writeLocalTheme(next);
  }, []);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      applyLocal(next);
      persistRef.current?.(next);
    },
    [applyLocal],
  );

  const setMode = useCallback(
    (next: ThemeMode) => {
      setPreference(next);
    },
    [setPreference],
  );

  const toggle = useCallback(() => {
    const next: ThemeMode = mode === "dark" ? "light" : "dark";
    setPreference(next);
  }, [mode, setPreference]);

  const applyFromServer = useCallback(
    (next: ThemePreference) => {
      applyLocal(normalizePreference(next));
    },
    [applyLocal],
  );

  useEffect(() => {
    const resolved = resolveMode(preference);
    setModeState(resolved);
    applyThemeDom(resolved);

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        const incoming = normalizePreference(e.newValue);
        const r = resolveMode(incoming);
        setPreferenceState(incoming);
        setModeState(r);
        applyThemeDom(r);
      }
    };
    window.addEventListener("storage", onStorage);

    let mq: MediaQueryList | undefined;
    const onSystemChange = () => {
      if (preference !== "system") return;
      const r = resolveMode("system");
      setModeState(r);
      applyThemeDom(r);
    };
    if (
      preference === "system" &&
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function"
    ) {
      mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener?.("change", onSystemChange);
    }

    return () => {
      window.removeEventListener("storage", onStorage);
      mq?.removeEventListener?.("change", onSystemChange);
    };
  }, [preference]);

  return (
    <ThemeContext.Provider
      value={{
        mode,
        preference,
        isDark: mode === "dark",
        setMode,
        setPreference,
        toggle,
        applyFromServer,
        setPersistHandler,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
