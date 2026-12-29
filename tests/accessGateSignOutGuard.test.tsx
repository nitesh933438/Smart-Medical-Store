import { installDomEnv, FakeElement } from "./helpers/nodeDomHarness";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import "fake-indexeddb/auto";

import { localDb } from "../src/database/local/db";
import { clearServiceAccess } from "../src/database/local/serviceAccess";
import {
  clearAllVolatileRestrictedRecoveries,
  recoveryDb,
  savePendingRestrictedRecovery,
} from "../src/database/local/restrictedRecoveryStore";
import { setActiveSessionBinding } from "../src/app/storeAccessContext";
import { clearPersistedSessionLockState } from "../src/utils/sessionLock";
import type { PreparedSaleBundle, StableSaleIds } from "../src/database/local/salesService";

const harnessState = vi.hoisted(() => ({
  currentUser: null as User | null,
  authListeners: new Set<(u: User | null) => void>(),
  signOutMock: vi.fn(async () => {
    harnessState.currentUser = null;
    for (const cb of harnessState.authListeners) cb(null);
  }),
  profileDocData: {
    status: "suspended",
    tenantId: "tenant-gate-1",
  } as Record<string, unknown> | null,
  firestoreErrorMode: false,
  profileUnsubscribeSpy: vi.fn(),
}));

vi.mock("firebase/auth", () => ({
  EmailAuthProvider: { credential: vi.fn() },
  GoogleAuthProvider: vi.fn(function MockGoogleProvider() {
    return { setCustomParameters: vi.fn() };
  }),
  createUserWithEmailAndPassword: vi.fn(),
  onAuthStateChanged: vi.fn((_auth: unknown, next: (u: User | null) => void) => {
    harnessState.authListeners.add(next);
    queueMicrotask(() => next(harnessState.currentUser));
    return () => {
      harnessState.authListeners.delete(next);
    };
  }),
  reauthenticateWithCredential: vi.fn(),
  reauthenticateWithPopup: vi.fn(),
  sendEmailVerification: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: harnessState.signOutMock,
  updateProfile: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
  })),
  getDoc: vi.fn(async (ref: { path: string }) => {
    if (harnessState.firestoreErrorMode) {
      throw new Error("Firestore unavailable");
    }
    if (ref.path.startsWith("platformAdmins/")) {
      return { exists: () => false, data: () => ({}) };
    }
    return { exists: () => false, data: () => ({}) };
  }),
  onSnapshot: vi.fn(
    (
      ref: { path: string },
      onNext: (snap: { exists: () => boolean; data: () => Record<string, unknown> }) => void,
      onError?: (err: unknown) => void,
    ) => {
      queueMicrotask(() => {
        if (harnessState.firestoreErrorMode) {
          onError?.(new Error("Snapshot permission error"));
          return;
        }
        if (ref.path.startsWith("users/")) {
          if (harnessState.profileDocData === null) {
            onNext({ exists: () => false, data: () => ({}) });
          } else {
            onNext({ exists: () => true, data: () => harnessState.profileDocData! });
          }
          return;
        }
        onNext({ exists: () => false, data: () => ({}) });
      });
      return harnessState.profileUnsubscribeSpy;
    },
  ),
}));

vi.mock("../src/database/cloud/firebase", () => ({
  firebaseConfigured: true,
  firestore: {},
  auth: {
    get currentUser() {
      return harnessState.currentUser;
    },
  },
}));

vi.mock("../src/database/cloud/syncScheduler", () => ({
  stopTenantSyncScheduler: vi.fn(),
  startTenantSyncScheduler: vi.fn(),
}));

import AuthGate from "../src/app/AuthGate";
import AccessGate from "../src/app/AccessGate";

function makeFakeUser(uid: string, email: string, emailVerified = true): User {
  return {
    uid,
    displayName: uid,
    email,
    emailVerified,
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

async function flushAsyncRender(rounds = 8) {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  }
}

describe("HIGH-02: AccessGate sign-out & account-switch restricted recovery guard", () => {
  let root: Root | null = null;
  let container: FakeElement;

  beforeEach(async () => {
    await localDb.open();
    await recoveryDb.open();
    await recoveryDb.pendingRestrictedRecoveries.clear();
    clearAllVolatileRestrictedRecoveries();
    clearServiceAccess();
    clearPersistedSessionLockState();
    setActiveSessionBinding(null);

    harnessState.currentUser = null;
    harnessState.authListeners.clear();
    harnessState.signOutMock.mockClear();
    harnessState.profileUnsubscribeSpy.mockClear();
    harnessState.profileDocData = {
      status: "suspended",
      tenantId: "tenant-gate-1",
    };
    harnessState.firestoreErrorMode = false;

    const dom = installDomEnv();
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
    clearPersistedSessionLockState();
    setActiveSessionBinding(null);
  });

  function findButtonByText(textSubstring: string): FakeElement | undefined {
    return container
      .querySelectorAll("button")
      .find((b) => b.textContent.includes(textSubstring));
  }

  it("blocks switch-account sign-out on AccessGate suspended screen and keeps listeners intact when pending recovery exists", async () => {
    const user = makeFakeUser("pharm-susp", "pharm@example.com");
    harnessState.currentUser = user;

    const { bundle, stableIds } = makeRecoveryBundle(
      "tenant-gate-1",
      "INV-HIGH02-SUSP",
      "pharm-susp",
    );
    await savePendingRestrictedRecovery({
      tenantId: "tenant-gate-1",
      userId: "pharm-susp",
      bundle,
      stableIds,
    });

    root = createRoot(container as unknown as HTMLElement);
    await act(async () => {
      root!.render(
        <AuthGate>
          <div>Workspace</div>
        </AuthGate>,
      );
      await flushAsyncRender();
    });

    expect(container.textContent).toContain("Account access suspended");
    const switchBtn = findButtonByText("Sign out and switch account");
    expect(switchBtn).toBeDefined();

    harnessState.profileUnsubscribeSpy.mockClear();
    await act(async () => {
      switchBtn!.click();
      await flushAsyncRender();
    });

    expect(harnessState.signOutMock).not.toHaveBeenCalled();
    expect(harnessState.profileUnsubscribeSpy).not.toHaveBeenCalled();

    const alertBox = container.querySelector("[role='alert']");
    expect(alertBox).not.toBeNull();
    expect(alertBox!.getAttribute("class")).toContain("sms-signout-prompt");
    expect(alertBox!.textContent).toContain("INV-HIGH02-SUSP");
    expect(findButtonByText("Stay Signed In")).toBeDefined();
    expect(findButtonByText("Sign Out Anyway")).toBeUndefined();

    // Clicking Stay Signed In closes prompt and keeps listeners active
    await act(async () => {
      findButtonByText("Stay Signed In")!.click();
      await flushAsyncRender();
    });
    expect(container.querySelector("[role='alert']")).toBeNull();
    expect(harnessState.profileUnsubscribeSpy).not.toHaveBeenCalled();
  });

  it("fails closed when AccessGate is in error state (no resolved tenant) and a pending recovery exists", async () => {
    const user = makeFakeUser("user-err-gate", "err@example.com");
    harnessState.currentUser = user;
    harnessState.firestoreErrorMode = true;

    const { bundle, stableIds } = makeRecoveryBundle(
      "tenant-other",
      "INV-HIGH02-ERR",
      "other-user",
    );
    await savePendingRestrictedRecovery({
      tenantId: "tenant-other",
      userId: "other-user",
      bundle,
      stableIds,
    });

    root = createRoot(container as unknown as HTMLElement);
    await act(async () => {
      root!.render(
        <AuthGate>
          <div>Workspace</div>
        </AuthGate>,
      );
      await flushAsyncRender();
    });

    const backBtn = findButtonByText("Back to sign in");
    expect(backBtn).toBeDefined();

    await act(async () => {
      backBtn!.click();
      await flushAsyncRender();
    });

    expect(harnessState.signOutMock).not.toHaveBeenCalled();
    const alertBox = container.querySelector("[role='alert']");
    expect(alertBox).not.toBeNull();
    expect(alertBox!.getAttribute("class")).toContain("sms-signout-prompt");
    expect(findButtonByText("Sign Out Anyway")).toBeUndefined();
  });

  it("enforces sign-out recovery guard even when AccessGate is mounted standalone in verify_email state", async () => {
    const user = makeFakeUser("user-verify", "verify@example.com", false);
    harnessState.currentUser = user;
    harnessState.profileDocData = null;

    const { bundle, stableIds } = makeRecoveryBundle(
      "tenant-gate-standalone",
      "INV-HIGH02-VERIFY",
      "user-verify",
    );
    await savePendingRestrictedRecovery({
      tenantId: "tenant-gate-standalone",
      userId: "user-verify",
      bundle,
      stableIds,
    });

    root = createRoot(container as unknown as HTMLElement);
    await act(async () => {
      root!.render(
        <AccessGate user={user}>
          <div>Workspace</div>
        </AccessGate>,
      );
      await flushAsyncRender();
    });

    expect(container.textContent).toContain("Verify your email");
    const switchBtn = findButtonByText("Back to sign in");
    expect(switchBtn).toBeDefined();

    await act(async () => {
      switchBtn!.click();
      await flushAsyncRender();
    });

    expect(harnessState.signOutMock).not.toHaveBeenCalled();
    const alertBox = container.querySelector("[role='alert']");
    expect(alertBox).not.toBeNull();
    expect(alertBox!.getAttribute("class")).toContain("sms-signout-prompt");
    expect(alertBox!.textContent).toContain("INV-HIGH02-VERIFY");
  });
});
