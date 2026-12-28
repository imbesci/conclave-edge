import { cleanup } from "@testing-library/react";
import { afterAll, afterEach } from "vitest";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const memLocal = new MemoryStorage();
const memSession = new MemoryStorage();

if (typeof window !== "undefined") {
  Object.defineProperty(window, "localStorage", { value: memLocal, configurable: true, writable: true });
  Object.defineProperty(window, "sessionStorage", { value: memSession, configurable: true, writable: true });
  Object.defineProperty(globalThis, "localStorage", { value: memLocal, configurable: true, writable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: memSession, configurable: true, writable: true });

  if (!window.matchMedia) {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver;
}

if (typeof HTMLElement !== "undefined" && !HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => {};
}

afterEach(() => {
  cleanup();
  memLocal.clear();
  memSession.clear();
});

// The app's own dialogs draw in a React root that no test unmounts. What React still has queued there when a file ends
// would run after `window` is gone, and fail the whole run. Taken here, before a test can put fake timers in their place.
const { setTimeout: later, setImmediate: next } = globalThis;
afterAll(async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise<void>((done) => void later(done, 0));
    await new Promise<void>((done) => void next(done));
  }
});
