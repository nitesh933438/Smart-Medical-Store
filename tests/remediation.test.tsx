import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { User } from "firebase/auth";
import "fake-indexeddb/auto";

import { buildStoreSettingsWriteData, type SaveStoreSettingsInput } from "../src/database/cloud/storeSettings";
import { localDb } from "../src/database/local/db";
import { addMedicine } from "../src/database/local/medicineService";
import { addBatch } from "../src/database/local/inventoryService";
import { createSale } from "../src/database/local/salesService";
import { clearServiceAccess, setServiceAccess } from "../src/database/local/serviceAccess";
import {
  clearAllVolatileRestrictedRecoveries,
  hasBlockingPendingRecoveryForSignOut,
  recoveryDb,
  registerVolatileRestrictedRecovery,
  savePendingRestrictedRecovery,
} from "../src/database/local/restrictedRecoveryStore";
import { SessionLockScreen } from "../src/app/SessionLockScreen";
import { formatSignOutRecoveryMessage } from "../src/app/signOutRecovery";
import type { PreparedSaleBundle, StableSaleIds } from "../src/database/local/salesService";

const TENANT_ID = "tenant-remediation-test";
const OWNER_ID = "owner-remediation-test";
const PHARM_ID = "pharm-remediation-test";

function makeFakeUser(overrides: Partial<User> = {}): User {
  return {
    uid: OWNER_ID,
    displayName: null,
    email: null,
    providerData: [{ providerId: "password" }],
    ...overrides,
  } as unknown as User;
}

function makeFakeBundle(invoiceNumber: string, userId: string): {
  bundle: PreparedSaleBundle;
  stableIds: StableSaleIds;
} {
  const saleId = `sale-${invoiceNumber}`;
  const bundle = {
    sale: {
      id: saleId,
      tenantId: TENANT_ID,
      invoiceNumber,
      customerName: "Test Customer",
      saleDate: Date.now(),
      items: [],
      subtotalPaise: 1000,
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: 1000,
      paidPaise: 1000,
      duePaise: 0,
      paymentMethod: "cash",
      status: "completed",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      createdBy: userId,
    },
  } as unknown as PreparedSaleBundle;

  const stableIds = { saleId } as unknown as StableSaleIds;
  return { bundle, stableIds };
}

describe("Release defect remediation regression suite (DEF-01, DEF-02, DEF-04, DEF-05)", () => {
  beforeEach(async () => {
    await localDb.open();
    await recoveryDb.open();
    await Promise.all([
      localDb.medicines.clear(),
      localDb.batches.clear(),
      localDb.sales.clear(),
      localDb.saleItems.clear(),
      localDb.stockMovements.clear(),
      localDb.syncQueue.clear(),
      recoveryDb.pendingRestrictedRecoveries.clear(),
    ]);
    clearAllVolatileRestrictedRecoveries();
    clearServiceAccess();
  });

  afterEach(() => {
    clearAllVolatileRestrictedRecoveries();
    clearServiceAccess();
  });

  it("DEF-01: buildStoreSettingsWriteData clears empty GSTIN without storing '' and preserves valid GSTIN", () => {
    const base: SaveStoreSettingsInput = {
      storeName: "Alpha Medical",
      ownerName: "Owner A",
      phone: "9876543210",
      email: "owner@example.com",
      gstin: "   ",
      address: "Main Road",
      city: "Patna",
      state: "Bihar",
      postalCode: "800001",
      theme: "light",
    };

    const tsSentinel = { __type: "ts" } as unknown as ReturnType<
      typeof import("firebase/firestore").serverTimestamp
    >;
    const delSentinel = { __type: "deleteField" } as unknown as ReturnType<
      typeof import("firebase/firestore").deleteField
    >;

    const emptyPayload = buildStoreSettingsWriteData(
      base,
      OWNER_ID,
      tsSentinel,
      delSentinel,
    );
    expect(emptyPayload.gstin).toBe(delSentinel);
    expect(emptyPayload.gstin).not.toBe("");

    const validPayload = buildStoreSettingsWriteData(
      { ...base, gstin: "27abcde1234f1z5" },
      OWNER_ID,
      tsSentinel,
      delSentinel,
    );
    expect(validPayload.gstin).toBe("27ABCDE1234F1Z5");
  });

  it("DEF-02 & DEF-05: SessionLockScreen renders localized sign-out recovery prompts inside dialog and localized Account fallback", async () => {
    // 1. Account fallback localized in both EN and HI when displayName & email are missing
    const anonUser = makeFakeUser({ displayName: null, email: null });
    const enLockedHtml = renderToStaticMarkup(
      <SessionLockScreen
        user={anonUser}
        lang="en"
        onUnlock={() => {}}
        onSignOut={() => {}}
      />,
    );
    const hiLockedHtml = renderToStaticMarkup(
      <SessionLockScreen
        user={anonUser}
        lang="hi"
        onUnlock={() => {}}
        onSignOut={() => {}}
      />,
    );
    expect(enLockedHtml).toContain("Account");
    expect(hiLockedHtml).toContain("खाता");
    expect(hiLockedHtml).not.toContain(">Account<");

    // 2. Durable pending recovery returns structured reasonCode and renders inside locked dialog (blocked -> no Sign Out Anyway)
    const { bundle, stableIds } = makeFakeBundle("INV-LOCK-1", PHARM_ID);
    await savePendingRestrictedRecovery({
      tenantId: TENANT_ID,
      userId: PHARM_ID,
      bundle,
      stableIds,
    });

    const localBlockedCheck = await hasBlockingPendingRecoveryForSignOut({
      tenantId: TENANT_ID,
      userId: PHARM_ID,
      role: "pharmacist",
    });
    expect(localBlockedCheck.blocked).toBe(true);
    expect(localBlockedCheck.reasonCode).toBe("RECOVERY_LOCAL_PENDING");
    expect(localBlockedCheck.reasonParams).toEqual({ invoice: "INV-LOCK-1" });

    const blockedMsgEn = formatSignOutRecoveryMessage(localBlockedCheck, "en");
    const blockedMsgHi = formatSignOutRecoveryMessage(localBlockedCheck, "hi");
    expect(blockedMsgEn).toContain("INV-LOCK-1");
    expect(blockedMsgHi).toContain("INV-LOCK-1");
    expect(blockedMsgHi).toContain("साइन आउट");

    const lockedWithBlockedHtml = renderToStaticMarkup(
      <SessionLockScreen
        user={makeFakeUser({ email: "pharm@example.com" })}
        lang="hi"
        onUnlock={() => {}}
        onSignOut={() => {}}
        signOutPrompt={{
          blocked: true,
          title: "साइन आउट रोका गया",
          message: blockedMsgHi,
          stayLabel: "साइन इन बने रहें",
          signOutAnywayLabel: "फिर भी साइन आउट करें",
          onStaySignedIn: () => {},
          onConfirmSignOut: () => {},
        }}
      />,
    );
    expect(lockedWithBlockedHtml).toContain('role="alert"');
    expect(lockedWithBlockedHtml).toContain("INV-LOCK-1");
    expect(lockedWithBlockedHtml).toContain("साइन इन बने रहें");
    expect(lockedWithBlockedHtml).not.toContain("फिर भी साइन आउट करें");

    // 3. Another user / missing context returns warningOnly with structured reasonCode and renders BOTH Stay Signed In & Sign Out Anyway
    const otherCheck = await hasBlockingPendingRecoveryForSignOut(undefined);
    expect(otherCheck.warningOnly).toBe(true);
    expect(otherCheck.reasonCode).toBe("RECOVERY_CONTEXT_MISSING_PENDING");
    const warningMsgEn = formatSignOutRecoveryMessage(otherCheck, "en");
    const lockedWithWarningHtml = renderToStaticMarkup(
      <SessionLockScreen
        user={makeFakeUser({ email: "other@example.com" })}
        lang="en"
        onUnlock={() => {}}
        onSignOut={() => {}}
        signOutPrompt={{
          blocked: false,
          title: "Shared terminal recovery notice",
          message: warningMsgEn,
          stayLabel: "Stay Signed In",
          signOutAnywayLabel: "Sign Out Anyway",
          onStaySignedIn: () => {},
          onConfirmSignOut: () => {},
        }}
      />,
    );
    expect(lockedWithWarningHtml).toContain("Stay Signed In");
    expect(lockedWithWarningHtml).toContain("Sign Out Anyway");
    expect(lockedWithWarningHtml).toContain("1 pending cloud-committed");

    // 4. Volatile recovery overrides and blocks with RECOVERY_VOLATILE_BLOCKED
    const vol = makeFakeBundle("INV-VOL-99", PHARM_ID);
    registerVolatileRestrictedRecovery({
      tenantId: TENANT_ID,
      userId: PHARM_ID,
      bundle: vol.bundle,
      stableIds: vol.stableIds,
      recoveryError: "IDB quota exceeded",
    });
    const volCheck = await hasBlockingPendingRecoveryForSignOut({
      tenantId: TENANT_ID,
      userId: PHARM_ID,
      role: "pharmacist",
    });
    expect(volCheck.blocked).toBe(true);
    expect(volCheck.reasonCode).toBe("RECOVERY_VOLATILE_BLOCKED");
    expect(formatSignOutRecoveryMessage(volCheck, "en")).toContain("INV-VOL-99");
    expect(formatSignOutRecoveryMessage(volCheck, "hi")).toContain("INV-VOL-99");

    // 5. Unknown/missing reasonCode & signOutFailed fall back cleanly in both EN and HI
    expect(formatSignOutRecoveryMessage({}, "en")).toContain("Pending local recovery");
    expect(formatSignOutRecoveryMessage({}, "hi")).toContain("लंबित स्थानीय रिकवरी");
    expect(formatSignOutRecoveryMessage({ errorKey: "signOutFailed" }, "en")).toContain(
      "Unable to sign out",
    );
    expect(formatSignOutRecoveryMessage({ errorKey: "signOutFailed" }, "hi")).toContain(
      "साइन आउट नहीं हो सका",
    );
    expect(
      formatSignOutRecoveryMessage({ reasonCode: "RECOVERY_STORE_UNAVAILABLE" }, "hi"),
    ).toContain("सत्यापित नहीं हो सकी");
  });

  it("DEF-04: allows exact and CGST Sec. 170 rounded-up cash settlement, rejects excessive cash and non-cash overpayment", async () => {
    setServiceAccess({ userId: OWNER_ID, tenantId: TENANT_ID, role: "owner" });

    const med = await addMedicine({
      tenantId: TENANT_ID,
      name: "Zero GST Test Tablet",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 0,
      gstInclusive: false,
    });
    await addBatch(
      {
        tenantId: TENANT_ID,
        medicineId: med.id,
        batchNumber: "RND-B1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 1050,
        purchasePaise: 500,
        quantity: 20,
      },
      OWNER_ID,
    );

    // Exact cash total succeeds
    const exactCash = await createSale({
      tenantId: TENANT_ID,
      invoiceNumber: "INV-RND-EXACT",
      saleDate: Date.parse("2026-12-20"),
      items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1050, gstRateBps: 0 }],
      paymentMethod: "cash",
      paidPaise: 1050,
      createdBy: OWNER_ID,
    });
    expect(exactCash.paidPaise).toBe(1050);
    expect(exactCash.duePaise).toBe(0);
    expect(exactCash.roundOffPaise).toBe(50);

    // Rounded-up cash settlement (1100 on 1050) succeeds
    const roundedCash = await createSale({
      tenantId: TENANT_ID,
      invoiceNumber: "INV-RND-UP",
      saleDate: Date.parse("2026-12-20"),
      items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1050, gstRateBps: 0 }],
      paymentMethod: "cash",
      paidPaise: 1100,
      createdBy: OWNER_ID,
    });
    expect(roundedCash.paidPaise).toBe(1100);
    expect(roundedCash.duePaise).toBe(0);
    expect(roundedCash.roundOffPaise).toBe(50);

    // Excessive cash overpayment (1101 > 1100) rejected
    await expect(
      createSale({
        tenantId: TENANT_ID,
        invoiceNumber: "INV-RND-EXCESS",
        saleDate: Date.parse("2026-12-20"),
        items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1050, gstRateBps: 0 }],
        paymentMethod: "cash",
        paidPaise: 1101,
        createdBy: OWNER_ID,
      }),
    ).rejects.toThrow(/exceed/i);

    // Non-cash (UPI) rounded-up overpayment (1100 > 1050) rejected
    await expect(
      createSale({
        tenantId: TENANT_ID,
        invoiceNumber: "INV-UPI-OVER",
        saleDate: Date.parse("2026-12-20"),
        items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1050, gstRateBps: 0 }],
        paymentMethod: "upi",
        paidPaise: 1100,
        createdBy: OWNER_ID,
      }),
    ).rejects.toThrow(/exceed/i);

    // Ordinary non-cash exact payment succeeds
    const exactUpi = await createSale({
      tenantId: TENANT_ID,
      invoiceNumber: "INV-UPI-EXACT",
      saleDate: Date.parse("2026-12-20"),
      items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1050, gstRateBps: 0 }],
      paymentMethod: "upi",
      paidPaise: 1050,
      createdBy: OWNER_ID,
    });
    expect(exactUpi.paidPaise).toBe(1050);
    expect(exactUpi.duePaise).toBe(0);
  });
});
