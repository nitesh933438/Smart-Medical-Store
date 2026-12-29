import { installDomEnv, FakeElement } from "./helpers/nodeDomHarness";
import React, { act, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import "fake-indexeddb/auto";

import { localDb } from "../src/database/local/db";
import {
  clearServiceAccess,
  getServiceAccess,
  setServiceAccess,
} from "../src/database/local/serviceAccess";
import {
  clearAllVolatileRestrictedRecoveries,
  recoveryDb,
  savePendingRestrictedRecovery,
} from "../src/database/local/restrictedRecoveryStore";
import { setActiveSessionBinding } from "../src/app/storeAccessContext";
import {
  persistSessionLockState,
  readPersistedSessionLockState,
  reconcileSessionLockFromStorage,
  SESSION_LOCK_STATE_STORAGE_KEY,
} from "../src/utils/sessionLock";
import type { PreparedSaleBundle, StableSaleIds } from "../src/database/local/salesService";
import type { StoreRole } from "../src/types/domain";

// Track Firebase auth listeners and calls across mounted AuthGate tests
const authMockState = vi.hoisted(() => ({
  currentUser: null as User | null,
  listeners: new Set<(u: User | null) => void>(),
  signOutMock: vi.fn(async () => {
    authMockState.currentUser = null;
    for (const cb of authMockState.listeners) cb(null);
  }),
  reauthCredMock: vi.fn(async () => ({ user: authMockState.currentUser })),
  accessMockConfig: {
    tenantId: "tenant-lock-test",
    role: "pharmacist" as StoreRole,
    resolveBinding: true,
    mountedCount: 0,
    unmountedCount: 0,
  },
}));

vi.mock("firebase/auth", () => ({
  EmailAuthProvider: {
    credential: vi.fn((email: string, password: string) => ({
      providerId: "password",
      email,
      password,
    })),
  },
  GoogleAuthProvider: vi.fn(function MockGoogleProvider() {
    return { setCustomParameters: vi.fn() };
  }),
  createUserWithEmailAndPassword: vi.fn(),
  onAuthStateChanged: vi.fn(
    (_auth: unknown, next: (u: User | null) => void) => {
      authMockState.listeners.add(next);
      queueMicrotask(() => next(authMockState.currentUser));
      return () => {
        authMockState.listeners.delete(next);
      };
    },
  ),
  reauthenticateWithCredential: authMockState.reauthCredMock,
  reauthenticateWithPopup: vi.fn(),
  sendEmailVerification: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: authMockState.signOutMock,
  updateProfile: vi.fn(),
}));

vi.mock("../src/database/cloud/firebase", () => ({
  firebaseConfigured: true,
  firestore: {},
  auth: {
    get currentUser() {
      return authMockState.currentUser;
    },
  },
}));

vi.mock("../src/database/cloud/syncScheduler", () => ({
  stopTenantSyncScheduler: vi.fn(),
  startTenantSyncScheduler: vi.fn(),
}));

vi.mock("../src/app/AccessGate", () => ({
  default: function MockAccessGate({
    user,
    children,
  }: {
    user: User;
    children: ReactNode;
  }) {
    useEffect(() => {
      authMockState.accessMockConfig.mountedCount += 1;
      if (authMockState.accessMockConfig.resolveBinding) {
        const cfg = authMockState.accessMockConfig;
        setServiceAccess({
          userId: user.uid,
          tenantId: cfg.tenantId,
          role: cfg.role,
        });
        setActiveSessionBinding({
          userId: user.uid,
          tenantId: cfg.tenantId,
          role: cfg.role,
        });
      }
      return () => {
        authMockState.accessMockConfig.unmountedCount += 1;
        clearServiceAccess();
        setActiveSessionBinding(null);
      };
    }, [user.uid]);

    return <div data-testid="access-gate-active">{children}</div>;
  },
}));

import AuthGate from "../src/app/AuthGate";

// DOM harness imported from ./helpers/nodeDomHarness above react-dom/client

function makeFakeUser(uid: string, email: string): User {
  return {
    uid,
    displayName: uid,
    email,
    providerData: [{ providerId: "password" }],
  } as unknown as User;
}

function makeRecoveryBundle(tenantId: string, invoiceNumber: string, userId: string): {
  bundle: PreparedSaleBundle;
  stableIds: StableSaleIds;
} {
  const saleId = `sale-${invoiceNumber}`;
  return {
    bundle: {
      sale: {
        id: saleId,
        tenantId,
        invoiceNumber,
        customerName: "Walk-in",
        saleDate: Date.now(),
        items: [],
        subtotalPaise: 500,
        discountPaise: 0,
        taxPaise: 0,
        totalPaise: 500,
        paidPaise: 500,
        duePaise: 0,
        paymentMethod: "cash",
        status: "completed",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        createdBy: userId,
      },
    } as unknown as PreparedSaleBundle,
    stableIds: { saleId } as unknown as StableSaleIds,
  };
}

function dispatchStorageEvent(fakeWindow: { dispatchEvent: (e: Event) => boolean }, key: string | null) {
  const evt = new Event("storage") as Event & { key: string | null };
  Object.defineProperty(evt, "key", { configurable: true, value: key });
  fakeWindow.dispatchEvent(evt);
}

async function flushAsyncRender(rounds = 6) {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  }
}

describe("Mounted AuthGate + SessionLockScreen regression suite (DEFECT 1 & DEFECT 2)", () => {
  let root: Root | null = null;
  let container: FakeElement;
  let fakeWindow: ReturnType<typeof installDomEnv>["fakeWindow"];

  beforeEach(async () => {
    await localDb.open();
    await recoveryDb.open();
    await recoveryDb.pendingRestrictedRecoveries.clear();
    clearAllVolatileRestrictedRecoveries();
    clearServiceAccess();
    setActiveSessionBinding(null);

    authMockState.currentUser = null;
    authMockState.listeners.clear();
    authMockState.signOutMock.mockClear();
    authMockState.reauthCredMock.mockClear();
    authMockState.accessMockConfig = {
      tenantId: "tenant-lock-test",
      role: "pharmacist",
      resolveBinding: true,
      mountedCount: 0,
      unmountedCount: 0,
    };

    const dom = installDomEnv();
    fakeWindow = dom.fakeWindow;
    container = dom.doc.createElement("div");
    dom.doc.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    clearAllVolatileRestrictedRecoveries();
    clearServiceAccess();
    setActiveSessionBinding(null);
  });

  async function mountAuthGate(user: User | null) {
    authMockState.currentUser = user;
    root = createRoot(container as unknown as HTMLElement);
    await act(async () => {
      root!.render(
        <AuthGate>
          <div data-testid="protected-workspace">Protected Workspace</div>
        </AuthGate>,
      );
      await flushAsyncRender();
    });
  }

  function emitAuthChange(user: User | null) {
    authMockState.currentUser = user;
    for (const cb of authMockState.listeners) cb(user);
  }

  function findButtonByText(textSubstring: string): FakeElement | undefined {
    return container
      .querySelectorAll("button")
      .find((b) => b.textContent.includes(textSubstring));
  }

  it("DEFECT 1: locked sign-out preserves trusted tenantId/userId after AccessGate unmounts and hard-blocks pending restricted recovery", async () => {
    const pharmUser = makeFakeUser("pharm-def1", "pharm@example.com");
    await mountAuthGate(pharmUser);

    expect(container.textContent).toContain("Protected Workspace");
    expect(getServiceAccess().tenantId).toBe("tenant-lock-test");

    // Save durable restricted recovery owned by pharm-def1 in tenant-lock-test
    const { bundle, stableIds } = makeRecoveryBundle(
      "tenant-lock-test",
      "INV-DEF1-LOCK",
      "pharm-def1",
    );
    await savePendingRestrictedRecovery({
      tenantId: "tenant-lock-test",
      userId: "pharm-def1",
      bundle,
      stableIds,
    });

    // Lock the session -> AccessGate unmounts and clears getServiceAccess() & active binding
    await act(async () => {
      persistSessionLockState({
        userId: "pharm-def1",
        tenantId: "tenant-lock-test",
        role: "pharmacist",
      });
      dispatchStorageEvent(fakeWindow, SESSION_LOCK_STATE_STORAGE_KEY);
      await flushAsyncRender();
    });

    expect(() => getServiceAccess()).toThrow();
    expect(container.textContent).not.toContain("Protected Workspace");
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    // Click "Sign out and switch account" on SessionLockScreen
    const switchBtn = findButtonByText("Sign out and switch account");
    expect(switchBtn).toBeDefined();

    await act(async () => {
      switchBtn!.click();
      await flushAsyncRender();
    });

    // Must hard-block without Sign Out Anyway and without calling Firebase signOut
    expect(authMockState.signOutMock).not.toHaveBeenCalled();
    const alertBox = container.querySelector('[role="alert"]');
    expect(alertBox).not.toBeNull();
    expect(alertBox!.textContent).toContain("INV-DEF1-LOCK");
    expect(findButtonByText("Stay Signed In")).toBeDefined();
    expect(findButtonByText("Sign Out Anyway")).toBeUndefined();
  });

  it("DEFECT 1 (post-reload fail-closed): locked reload with unresolved AccessGate still hard-blocks sign-out when durable recovery exists", async () => {
    const ownerUser = makeFakeUser("owner-reload", "owner@example.com");
    const { bundle, stableIds } = makeRecoveryBundle(
      "tenant-reload",
      "INV-RELOAD-99",
      "other-pharm",
    );
    await savePendingRestrictedRecovery({
      tenantId: "tenant-reload",
      userId: "other-pharm",
      bundle,
      stableIds,
    });

    // Pre-seed lock state BEFORE AuthGate mounts so AccessGate NEVER mounts
    persistSessionLockState({
      userId: "owner-reload",
      tenantId: "tenant-reload",
      role: "owner",
    });

    await mountAuthGate(ownerUser);
    expect(authMockState.accessMockConfig.mountedCount).toBe(0);
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const switchBtn = findButtonByText("Sign out and switch account");
    await act(async () => {
      switchBtn!.click();
      await flushAsyncRender();
    });

    expect(authMockState.signOutMock).not.toHaveBeenCalled();
    const alertBox = container.querySelector('[role="alert"]');
    expect(alertBox).not.toBeNull();
    expect(findButtonByText("Stay Signed In")).toBeDefined();
    expect(findButtonByText("Sign Out Anyway")).toBeUndefined();
  });

  it("DEFECT 2 (cases 1-6): enforces one-way cross-tab lock, rejects spoofed storage unlock/removal/mismatches, and only unlocks on SessionLockScreen re-auth or sign-out", async () => {
    authMockState.accessMockConfig = {
      tenantId: "tenant-1",
      role: "cashier",
      resolveBinding: true,
      mountedCount: 0,
      unmountedCount: 0,
    };

    const userA = makeFakeUser("user-A", "a@example.com");
    await mountAuthGate(userA);
    expect(container.textContent).toContain("Protected Workspace");

    // Case 2b: Foreign-user lock write while user-A is unlocked must NOT affect user-A
    await act(async () => {
      persistSessionLockState({
        userId: "user-B",
        tenantId: "tenant-1",
        role: "cashier",
      });
      dispatchStorageEvent(fakeWindow, SESSION_LOCK_STATE_STORAGE_KEY);
      await flushAsyncRender();
    });
    expect(container.textContent).toContain("Protected Workspace");
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    // Case 1: Same-user lock propagation via storage event locks unlocked AuthGate
    await act(async () => {
      persistSessionLockState({
        userId: "user-A",
        tenantId: "tenant-1",
        role: "cashier",
      });
      dispatchStorageEvent(fakeWindow, SESSION_LOCK_STATE_STORAGE_KEY);
      await flushAsyncRender();
    });
    expect(container.textContent).not.toContain("Protected Workspace");
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    // Case 2a: Foreign-user lock write while locked must NOT unlock SessionLockScreen
    await act(async () => {
      persistSessionLockState({
        userId: "user-B",
        tenantId: "tenant-1",
        role: "cashier",
      });
      dispatchStorageEvent(fakeWindow, SESSION_LOCK_STATE_STORAGE_KEY);
      await flushAsyncRender();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Protected Workspace");

    // Case 3: Deleting persisted storage lock key + storage event must NOT unlock SessionLockScreen
    await act(async () => {
      localStorage.removeItem(SESSION_LOCK_STATE_STORAGE_KEY);
      dispatchStorageEvent(fakeWindow, SESSION_LOCK_STATE_STORAGE_KEY);
      dispatchStorageEvent(fakeWindow, null);
      await flushAsyncRender();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Protected Workspace");

    // Case 4: tenant_mismatch clears stale persisted key safely WITHOUT unlocking
    expect(
      reconcileSessionLockFromStorage(
        true,
        {
          locked: true,
          userId: "user-A",
          tenantId: "tenant-OTHER",
          role: "cashier",
          lockedAt: Date.now(),
        },
        {
          userId: "user-A",
          tenantId: "tenant-1",
          role: "cashier",
          tenantResolved: true,
        },
      ),
    ).toEqual({
      nextLocked: true,
      shouldStopSync: false,
      shouldClearPersisted: true,
      reason: "tenant_mismatch",
    });
    await act(async () => {
      persistSessionLockState({
        userId: "user-A",
        tenantId: "tenant-OTHER",
        role: "cashier",
      });
      dispatchStorageEvent(fakeWindow, SESSION_LOCK_STATE_STORAGE_KEY);
      await flushAsyncRender();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Protected Workspace");

    // Case 5: role_mismatch clears stale persisted key safely WITHOUT unlocking
    expect(
      reconcileSessionLockFromStorage(
        true,
        {
          locked: true,
          userId: "user-A",
          tenantId: "tenant-1",
          role: "manager",
          lockedAt: Date.now(),
        },
        {
          userId: "user-A",
          tenantId: "tenant-1",
          role: "cashier",
          tenantResolved: true,
        },
      ),
    ).toEqual({
      nextLocked: true,
      shouldStopSync: false,
      shouldClearPersisted: true,
      reason: "role_mismatch",
    });
    await act(async () => {
      persistSessionLockState({
        userId: "user-A",
        tenantId: "tenant-1",
        role: "manager",
      });
      dispatchStorageEvent(fakeWindow, SESSION_LOCK_STATE_STORAGE_KEY);
      await flushAsyncRender();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Protected Workspace");

    // Case 6a: Explicit SessionLockScreen unlock via Firebase password re-auth unlocks cleanly
    const pwdInput = container.querySelector("input[type='password']");
    expect(pwdInput).not.toBeNull();
    const form = container.querySelector("form");
    expect(form).not.toBeNull();

    await act(async () => {
      const valueSetter = Object.getOwnPropertyDescriptor(FakeElement.prototype, "value")?.set;
      if (valueSetter) {
        valueSetter.call(pwdInput, "correct-horse-battery");
      } else {
        pwdInput!.value = "correct-horse-battery";
      }
      pwdInput!.dispatchEvent(new Event("input", { bubbles: true }));
      pwdInput!.dispatchEvent(new Event("change", { bubbles: true }));
      await flushAsyncRender(2);
    });

    const unlockBtn = findButtonByText("Unlock workspace");
    expect(unlockBtn).toBeDefined();
    await act(async () => {
      unlockBtn!.click();
      await flushAsyncRender();
    });

    expect(authMockState.reauthCredMock).toHaveBeenCalledTimes(1);
    expect(readPersistedSessionLockState()).toBeNull();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("Protected Workspace");

    // Case 6b: Explicit sign-out / account switch clears lock cleanly
    await act(async () => {
      persistSessionLockState({
        userId: "user-A",
        tenantId: "tenant-1",
        role: "cashier",
      });
      dispatchStorageEvent(fakeWindow, SESSION_LOCK_STATE_STORAGE_KEY);
      await flushAsyncRender();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const switchBtn = findButtonByText("Sign out and switch account");
    await act(async () => {
      switchBtn!.click();
      await flushAsyncRender();
    });
    expect(authMockState.signOutMock).toHaveBeenCalledTimes(1);
    expect(readPersistedSessionLockState()).toBeNull();

    // Another account signs in -> lands directly unlocked in protected workspace
    const userB = makeFakeUser("user-B", "b@example.com");
    await act(async () => {
      emitAuthChange(userB);
      await flushAsyncRender();
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("Protected Workspace");
  });
});
