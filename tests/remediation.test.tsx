import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { User } from "firebase/auth";
import "fake-indexeddb/auto";

import { buildStoreSettingsWriteData, type SaveStoreSettingsInput } from "../src/database/cloud/storeSettings";
import { localDb } from "../src/database/local/db";
import { addMedicine } from "../src/database/local/medicineService";
import { addBatch } from "../src/database/local/inventoryService";
import { createSale } from "../src/database/local/salesService";
import { addSupplier } from "../src/database/local/supplierService";
import { createPurchase } from "../src/database/local/purchaseService";
import { createSalesReturn } from "../src/database/local/salesReturnService";
import { createPurchaseReturn } from "../src/database/local/purchaseReturnService";
import {
  derivePurchaseBalance,
  deriveSaleBalance,
} from "../src/database/local/accountingService";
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
import {
  hasExplicitSavedThemePreference,
  readSavedThemePreference,
  setGlobalThemePreference,
  THEME_STORAGE_KEY,
} from "../src/utils/theme";
import {
  applyPwaUpdate,
  dismissPwaUpdate,
  getPwaUpdateState,
  notifyPwaNeedRefresh,
  registerPwaUpdateHandler,
  resetPwaUpdateStateForTests,
} from "../src/utils/pwaUpdate";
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

    // 3a. Missing tenant/user context fails closed to prevent accidental loss of pending cloud-committed recoveries
    const missingContextCheck = await hasBlockingPendingRecoveryForSignOut(undefined);
    expect(missingContextCheck.blocked).toBe(true);
    expect(missingContextCheck.warningOnly).toBe(false);
    expect(missingContextCheck.reasonCode).toBe("RECOVERY_CONTEXT_MISSING_PENDING");
    const missingContextMsgEn = formatSignOutRecoveryMessage(missingContextCheck, "en");
    const lockedWithMissingContextHtml = renderToStaticMarkup(
      <SessionLockScreen
        user={makeFakeUser({ email: "other@example.com" })}
        lang="en"
        onUnlock={() => {}}
        onSignOut={() => {}}
        signOutPrompt={{
          blocked: true,
          title: "Sign-out blocked",
          message: missingContextMsgEn,
          stayLabel: "Stay Signed In",
          signOutAnywayLabel: "Sign Out Anyway",
          onStaySignedIn: () => {},
          onConfirmSignOut: () => {},
        }}
      />,
    );
    expect(lockedWithMissingContextHtml).toContain("Stay Signed In");
    expect(lockedWithMissingContextHtml).not.toContain("Sign Out Anyway");
    expect(lockedWithMissingContextHtml).toContain("1 pending cloud-committed");

    // 3b. Another verified non-supervisor user sees warningOnly with RECOVERY_OTHER_USER_PENDING and renders BOTH buttons
    const otherCheck = await hasBlockingPendingRecoveryForSignOut({
      tenantId: TENANT_ID,
      userId: "cashier-other",
      role: "cashier",
    });
    expect(otherCheck.blocked).toBe(false);
    expect(otherCheck.warningOnly).toBe(true);
    expect(otherCheck.reasonCode).toBe("RECOVERY_OTHER_USER_PENDING");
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
    expect(lockedWithWarningHtml).toContain("1 unresolved cloud-committed");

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

  it("HIGH-04 & MED-01: settles negative/positive CGST Sec. 170 cash round-off cleanly across sales, purchases, derived balances, and returns", async () => {
    setServiceAccess({ tenantId: TENANT_ID, userId: OWNER_ID, role: "owner" });

    const med = await addMedicine({
      tenantId: TENANT_ID,
      name: "RoundOff Down Tablet",
      createdBy: OWNER_ID,
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 0,
      gstInclusive: false,
    });
    const supplier = await addSupplier({
      tenantId: TENANT_ID,
      name: "RoundOff Distributor",
      phone: "9999900077",
      createdBy: OWNER_ID,
    });
    await addBatch(
      {
        tenantId: TENANT_ID,
        medicineId: med.id,
        batchNumber: "RND-DOWN-B1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 1200,
        purchasePaise: 500,
        quantity: 20,
      },
      OWNER_ID,
    );

    // 1) Negative cash round-off sale: ₹10.40 settled with ₹10.00 cash -> duePaise MUST be 0
    const negCashSale = await createSale({
      tenantId: TENANT_ID,
      invoiceNumber: "INV-RND-DN-CSH",
      saleDate: Date.parse("2026-12-20"),
      items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1040, gstRateBps: 0 }],
      paymentMethod: "cash",
      paidPaise: 1000,
      createdBy: OWNER_ID,
    });
    expect(negCashSale.totalPaise).toBe(1040);
    expect(negCashSale.roundOffPaise).toBe(-40);
    expect(negCashSale.paidPaise).toBe(1000);
    expect(negCashSale.duePaise).toBe(0);
    expect(deriveSaleBalance(negCashSale, [], []).duePaise).toBe(0);

    // Partial cash (500 on 1040) must remain partial due (540)
    const partialCashSale = await createSale({
      tenantId: TENANT_ID,
      invoiceNumber: "INV-RND-PT-CSH",
      saleDate: Date.parse("2026-12-20"),
      items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1040, gstRateBps: 0 }],
      paymentMethod: "cash",
      paidPaise: 500,
      createdBy: OWNER_ID,
    });
    expect(partialCashSale.duePaise).toBe(540);
    expect(deriveSaleBalance(partialCashSale, [], []).duePaise).toBe(540);

    // Non-cash UPI paying 1000 on 1040 leaves 40 due
    const upiSale = await createSale({
      tenantId: TENANT_ID,
      invoiceNumber: "INV-RND-DN-UPI",
      saleDate: Date.parse("2026-12-20"),
      items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1040, gstRateBps: 0 }],
      paymentMethod: "upi",
      paidPaise: 1000,
      createdBy: OWNER_ID,
    });
    expect(upiSale.duePaise).toBe(40);

    // ₹0.40 (40 paise) paid 0 must keep 40 due (no free goods)
    const subRupeeSale = await createSale({
      tenantId: TENANT_ID,
      invoiceNumber: "INV-RND-SUBRP",
      saleDate: Date.parse("2026-12-20"),
      items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 40, gstRateBps: 0 }],
      paymentMethod: "cash",
      paidPaise: 0,
      createdBy: OWNER_ID,
    });
    expect(subRupeeSale.duePaise).toBe(40);

    // Sales return against negative-rounded cash sale succeeds
    const negCashReturn = await createSalesReturn({
      tenantId: TENANT_ID,
      saleId: negCashSale.id,
      returnDate: "2026-12-21",
      items: [{ saleItemId: negCashSale.items[0].id, quantity: 1, restockable: true }],
      refundMethod: "cash",
      reason: "Customer returned",
      createdBy: OWNER_ID,
    });
    expect(negCashReturn.totalReturnPaise).toBe(1040);

    // 2) Purchase positive Sec. 170 cash round-off (₹10.50 -> ₹11.00 paid cash -> due 0)
    const posCashPurchase = await createPurchase({
      tenantId: TENANT_ID,
      invoiceNumber: "PUR-RND-UP",
      supplierId: supplier.id,
      purchaseDate: Date.parse("2026-12-20"),
      items: [
        {
          medicineId: med.id,
          batchNumber: "PUR-RND-B1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 1,
          purchasePricePaise: 1050,
          mrpPaise: 1500,
          gstRateBps: 0,
          gstInclusive: false,
        },
      ],
      paidPaise: 1100,
      paymentMethod: "cash",
      createdBy: OWNER_ID,
    });
    expect(posCashPurchase.totalPaise).toBe(1050);
    expect(posCashPurchase.roundOffPaise).toBe(50);
    expect(posCashPurchase.paidPaise).toBe(1100);
    expect(posCashPurchase.duePaise).toBe(0);
    expect(derivePurchaseBalance(posCashPurchase, [], []).duePaise).toBe(0);

    // Purchase negative Sec. 170 cash round-off (₹10.40 -> ₹10.00 paid cash -> due 0)
    const negCashPurchase = await createPurchase({
      tenantId: TENANT_ID,
      invoiceNumber: "PUR-RND-DOWN",
      supplierId: supplier.id,
      purchaseDate: Date.parse("2026-12-20"),
      items: [
        {
          medicineId: med.id,
          batchNumber: "PUR-RND-B2",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 1,
          purchasePricePaise: 1040,
          mrpPaise: 1500,
          gstRateBps: 0,
          gstInclusive: false,
        },
      ],
      paidPaise: 1000,
      paymentMethod: "cash",
      createdBy: OWNER_ID,
    });
    expect(negCashPurchase.totalPaise).toBe(1040);
    expect(negCashPurchase.roundOffPaise).toBe(-40);
    expect(negCashPurchase.paidPaise).toBe(1000);
    expect(negCashPurchase.duePaise).toBe(0);
    expect(derivePurchaseBalance(negCashPurchase, [], []).duePaise).toBe(0);

    // Non-cash (UPI) rounded-up purchase overpayment rejected
    await expect(
      createPurchase({
        tenantId: TENANT_ID,
        invoiceNumber: "PUR-RND-UPI-BAD",
        supplierId: supplier.id,
        purchaseDate: Date.parse("2026-12-20"),
        items: [
          {
            medicineId: med.id,
            batchNumber: "PUR-RND-B3",
            expiryMonth: 12,
            expiryYear: 2029,
            quantity: 1,
            purchasePricePaise: 1050,
            mrpPaise: 1500,
            gstRateBps: 0,
            gstInclusive: false,
          },
        ],
        paidPaise: 1100,
        paymentMethod: "upi",
        createdBy: OWNER_ID,
      }),
    ).rejects.toThrow(/invalid purchase total/i);

    // Purchase return against rounded cash purchase succeeds
    const negCashPurReturn = await createPurchaseReturn({
      tenantId: TENANT_ID,
      purchaseId: negCashPurchase.id,
      returnDate: "2026-12-21",
      items: [{ purchaseItemId: negCashPurchase.items[0].id, quantity: 1 }],
      reason: "Damaged pack",
      createdBy: OWNER_ID,
    });
    expect(negCashPurReturn.totalReturnPaise).toBe(1040);
  });

  it("OBS-02: SessionLockScreen renders localized offline notice in EN and HI without bypassing Firebase re-auth", () => {
    const navigatorDescriptor = Object.getOwnPropertyDescriptor(
      globalThis.navigator,
      "onLine",
    );
    try {
      Object.defineProperty(globalThis.navigator, "onLine", {
        configurable: true,
        get: () => false,
      });

      const user = makeFakeUser({ email: "cashier@example.com" });
      const enOfflineHtml = renderToStaticMarkup(
        <SessionLockScreen
          user={user}
          lang="en"
          onUnlock={() => {}}
          onSignOut={() => {}}
        />,
      );
      const hiOfflineHtml = renderToStaticMarkup(
        <SessionLockScreen
          user={user}
          lang="hi"
          onUnlock={() => {}}
          onSignOut={() => {}}
        />,
      );

      expect(enOfflineHtml).toContain("Offline");
      expect(enOfflineHtml).toContain("Internet access is required");
      expect(enOfflineHtml).toContain("Sign out and switch account");
      expect(hiOfflineHtml).toContain("ऑफ़लाइन");
      expect(hiOfflineHtml).toContain("इंटरनेट");
      expect(hiOfflineHtml).toContain("खाता बदलें");
    } finally {
      if (navigatorDescriptor) {
        Object.defineProperty(globalThis.navigator, "onLine", navigatorDescriptor);
      }
    }
  });

  it("MED-02: respects explicit saved local theme preference over cloud/store defaults", () => {
    const store = new Map<string, string>();
    const originalStorageDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "localStorage",
    );
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, String(value));
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });

    try {
      expect(hasExplicitSavedThemePreference()).toBe(false);
      expect(readSavedThemePreference()).toBe("system");

      setGlobalThemePreference("dark");
      expect(hasExplicitSavedThemePreference()).toBe(true);
      expect(readSavedThemePreference()).toBe("dark");
      expect(store.get(THEME_STORAGE_KEY)).toBe("dark");

      setGlobalThemePreference("light");
      expect(hasExplicitSavedThemePreference()).toBe(true);
      expect(readSavedThemePreference()).toBe("light");

      // Corrupt or invalid localStorage values do not count as an explicit preference
      store.set(THEME_STORAGE_KEY, "neon");
      expect(hasExplicitSavedThemePreference()).toBe(false);
      expect(readSavedThemePreference()).toBe("system");
    } finally {
      if (originalStorageDescriptor) {
        Object.defineProperty(globalThis, "localStorage", originalStorageDescriptor);
      } else {
        delete (globalThis as Record<string, unknown>).localStorage;
      }
    }
  });

  it("LOW-02: pwaUpdate coordinator prompts before applying update and recovers on failure", async () => {
    resetPwaUpdateStateForTests();
    expect(getPwaUpdateState()).toEqual({
      updateAvailable: false,
      refreshing: false,
    });

    let invokedReloadFlag: boolean | undefined;
    registerPwaUpdateHandler(async (reloadPage) => {
      invokedReloadFlag = reloadPage;
    });

    notifyPwaNeedRefresh();
    expect(getPwaUpdateState()).toEqual({
      updateAvailable: true,
      refreshing: false,
    });

    dismissPwaUpdate();
    expect(getPwaUpdateState()).toEqual({
      updateAvailable: false,
      refreshing: false,
    });
    expect(invokedReloadFlag).toBeUndefined();

    notifyPwaNeedRefresh();
    await applyPwaUpdate();
    expect(invokedReloadFlag).toBe(true);
    expect(getPwaUpdateState()).toEqual({
      updateAvailable: true,
      refreshing: true,
    });

    resetPwaUpdateStateForTests();
    registerPwaUpdateHandler(async () => {
      throw new Error("Activation aborted");
    });
    notifyPwaNeedRefresh();
    await expect(applyPwaUpdate()).rejects.toThrow("Activation aborted");
    expect(getPwaUpdateState()).toEqual({
      updateAvailable: true,
      refreshing: false,
    });
    resetPwaUpdateStateForTests();
  });
});
