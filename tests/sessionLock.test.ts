import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SESSION_LOCK_MINUTES,
  formatSessionLockOption,
  normalizeSessionLockMinutes,
  readSessionLockMinutes,
  saveSessionLockMinutes,
  SESSION_LOCK_STORAGE_KEY,
} from "../src/utils/sessionLock";

const originalLocalStorage = globalThis.localStorage;

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("Shared-device idle auto-lock preferences", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    localStorage.removeItem(SESSION_LOCK_STORAGE_KEY);
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it("normalizes valid options and falls back to the safe default", () => {
    expect(DEFAULT_SESSION_LOCK_MINUTES).toBe(15);
    expect(normalizeSessionLockMinutes(0)).toBe(0);
    expect(normalizeSessionLockMinutes("5")).toBe(5);
    expect(normalizeSessionLockMinutes(30)).toBe(30);
    expect(normalizeSessionLockMinutes(60)).toBe(60);
    expect(normalizeSessionLockMinutes(999)).toBe(DEFAULT_SESSION_LOCK_MINUTES);
    expect(normalizeSessionLockMinutes("invalid")).toBe(DEFAULT_SESSION_LOCK_MINUTES);
  });

  it("persists preference in localStorage safely without secrets", () => {
    saveSessionLockMinutes(30);
    expect(readSessionLockMinutes()).toBe(30);
    saveSessionLockMinutes(0);
    expect(readSessionLockMinutes()).toBe(0);
  });

  it("formats options in both English and Hindi", () => {
    expect(formatSessionLockOption(0, "en")).toContain("Off");
    expect(formatSessionLockOption(0, "hi")).toContain("बंद");
    expect(formatSessionLockOption(15, "en")).toContain("15 minutes");
    expect(formatSessionLockOption(15, "hi")).toContain("15 मिनट");
  });
});
