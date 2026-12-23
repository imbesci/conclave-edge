import { computed, Injectable, signal } from "@angular/core";

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "conclave-theme";

function readInitialTheme(): ThemeMode {
  try {
    return localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

@Injectable({ providedIn: "root" })
export class ThemeService {
  readonly mode = signal<ThemeMode>(readInitialTheme());
  readonly isDark = computed(() => this.mode() === "dark");

  constructor() {
    this.apply(this.mode());
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        if (e.key === STORAGE_KEY) {
          const next: ThemeMode = e.newValue === "dark" ? "dark" : "light";
          this.mode.set(next);
          this.apply(next);
        }
      });
    }
  }

  setMode(next: ThemeMode): void {
    this.mode.set(next);
    this.apply(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore storage errors in restricted contexts */
    }
  }

  toggle(): void {
    this.setMode(this.isDark() ? "light" : "dark");
  }

  private apply(next: ThemeMode): void {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("dark", next === "dark");
    document.documentElement.style.colorScheme = next;
  }
}
