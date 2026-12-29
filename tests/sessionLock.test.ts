import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearPersistedSessionLockState,
  DEFAULT_SESSION_LOCK_MINUTES,
  evaluatePersistedSessionLock,
  formatSessionLockOption,
  isSessionLockedForUser,
  normalizeSessionLockMinutes,
  persistSessionLockState,
  readPersistedSessionLockState,
  readSessionLockMinutes,
  saveSessionLockMinutes,
  SESSION_LOCK_STATE_STORAGE_KEY,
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
    localStorage.removeItem(SESSION_LOCK_STATE_STORAGE_KEY);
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

describe("OBS-01: Persisted session lock state & identity isolation", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it("persists non-secret lock state across simulated reload and clears on unlock/signout", () => {
    const record = persistSessionLockState({
      userId: "user-123",
      tenantId: "tenant-abc",
      role: "pharmacist",
      lockedAt: 1735340000000,
    });
    expect(record).toEqual({
      locked: true,
      userId: "user-123",
      tenantId: "tenant-abc",
      role: "pharmacist",
      lockedAt: 1735340000000,
    });

    const raw = localStorage.getItem(SESSION_LOCK_STATE_STORAGE_KEY);
    expect(raw).toBeTruthy();
    const serialized = raw!;
    expect(serialized).not.toMatch(/password|token|secret|pin|email|credential/i);

    // Reload: before AccessGate finishes resolving tenant/role
    const restored = readPersistedSessionLockState();
    expect(isSessionLockedForUser("user-123")).toBe(true);
    expect(
      evaluatePersistedSessionLock(restored, {
        userId: "user-123",
        tenantResolved: false,
      }),
    ).toEqual({ locked: true, reason: "pending_binding_matched" });

    // Reload: after AccessGate confirms same user, tenant, and role
    expect(
      evaluatePersistedSessionLock(restored, {
        userId: "user-123",
        tenantId: "tenant-abc",
        role: "pharmacist",
        tenantResolved: true,
      }),
    ).toEqual({ locked: true, reason: "matched" });

    // Unlock / explicit sign-out clears persisted lock
    clearPersistedSessionLockState();
    expect(readPersistedSessionLockState()).toBeNull();
    expect(isSessionLockedForUser("user-123")).toBe(false);
  });

  it("isolates persisted locks on account switch, tenant switch, role change, or malformed data", () => {
    persistSessionLockState({
      userId: "user-A",
      tenantId: "tenant-1",
      role: "cashier",
      lockedAt: 1735340000000,
    });
    const restored = readPersistedSessionLockState();

    // Account switch (user B must not inherit user A's lock)
    expect(
      evaluatePersistedSessionLock(restored, {
        userId: "user-B",
        tenantId: "tenant-1",
        role: "cashier",
        tenantResolved: true,
      }),
    ).toEqual({ locked: false, reason: "user_mismatch" });
    expect(isSessionLockedForUser("user-B")).toBe(false);

    // Tenant switch
    expect(
      evaluatePersistedSessionLock(restored, {
        userId: "user-A",
        tenantId: "tenant-2",
        role: "cashier",
        tenantResolved: true,
      }),
    ).toEqual({ locked: false, reason: "tenant_mismatch" });

    // Role change
    expect(
      evaluatePersistedSessionLock(restored, {
        userId: "user-A",
        tenantId: "tenant-1",
        role: "manager",
        tenantResolved: true,
      }),
    ).toEqual({ locked: false, reason: "role_mismatch" });

    // Malformed payloads ignored safely
    localStorage.setItem(SESSION_LOCK_STATE_STORAGE_KEY, "{broken-json");
    expect(readPersistedSessionLockState()).toBeNull();
    localStorage.setItem(
      SESSION_LOCK_STATE_STORAGE_KEY,
      JSON.stringify({ locked: false, userId: "user-A", lockedAt: 1 }),
    );
    expect(readPersistedSessionLockState()).toBeNull();
  });
});
