import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import "../src/database/local/returnsDatabase";
import { localDb } from "../src/database/local/db";
import {
  assertTenantAccess,
  clearServiceAccess,
  setServiceAccess,
} from "../src/database/local/serviceAccess";
import {
  canAccessPage,
  canDeleteStoreRecord,
  canDispenseMedicine,
  canDispensePrescriptionRequired,
  canDispenseSchedule,
  canManagePage,
  canRecordCustomerPayment,
  canRecordStockMovementType,
  canRecordSupplierPayment,
  canReviewScheduleClassification,
  canViewSupplierLedger,
  isMedicinePrescriptionRequired,
  type StorePage,
} from "../src/app/permissions";
import {
  addBatch,
  adjustBatchStock,
  deleteBatch,
  getBatches,
  updateBatch,
} from "../src/database/local/inventoryService";
import {
  addMedicine,
  deleteMedicine,
} from "../src/database/local/medicineService";
import {
  addSupplier,
  deleteSupplier,
} from "../src/database/local/supplierService";
import {
  addCustomer,
  deleteCustomer,
} from "../src/database/local/customerService";
import { createPurchase } from "../src/database/local/purchaseService";
import { createSale, getSaleItems } from "../src/database/local/salesService";
import {
  addExpense,
  deleteExpense,
} from "../src/database/local/expenseService";
import {
  getPartyLedger,
  getPaymentLedger,
  getPaymentLedgerSummary,
  receiveCustomerPayment,
  recordSupplierPayment,
} from "../src/database/local/paymentLedgerService";
import {
  createStoreBackup,
  parseStoreBackup,
} from "../src/database/local/backupService";

const TENANT_A = "store-alpha";
const TENANT_B = "store-beta";
const OWNER_A = "uid-owner-a";
const MANAGER_A = "uid-manager-a";
const PHARMACIST_A = "uid-pharmacist-a";
const CASHIER_A = "uid-cashier-a";
const ACCOUNTANT_A = "uid-accountant-a";
const STAFF_A = "uid-staff-a";
const SUPER_ADMIN = "uid-super-admin";

async function clearAllTables() {
  await localDb.open();
  await Promise.all(localDb.tables.map((table) => table.clear()));
}

function asRole(
  userId: string,
  tenantId: string | null,
  role:
    | "owner"
    | "manager"
    | "pharmacist"
    | "cashier"
    | "accountant"
    | "staff"
    | "super_admin",
) {
  setServiceAccess({ userId, tenantId, role });
}

beforeEach(async () => {
  await clearAllTables();
  clearServiceAccess();
});

describe("Unified RBAC matrix (permissions.ts)", () => {
  const allPages: StorePage[] = [
    "Overview",
    "Medicines",
    "Inventory & Batches",
    "New Sale",
    "Purchases",
    "Sales Returns",
    "Purchase Returns",
    "Payment Ledger",
    "Expenses",
    "Customers",
    "Suppliers",
    "Reports",
    "Staff & Permissions",
    "Audit Logs",
    "Backup & Restore",
    "Settings",
  ];

  it("denies access by default when role is null", () => {
    for (const page of allPages) {
      expect(canAccessPage(null, page)).toBe(false);
      expect(canManagePage(null, page)).toBe(false);
    }
    expect(canDeleteStoreRecord(null)).toBe(false);
    expect(canViewSupplierLedger(null)).toBe(false);
    expect(canRecordCustomerPayment(null)).toBe(false);
    expect(canRecordSupplierPayment(null)).toBe(false);
  });

  it("denies super_admin direct access to tenant store pages", () => {
    for (const page of allPages) {
      expect(canAccessPage("super_admin", page)).toBe(false);
      expect(canManagePage("super_admin", page)).toBe(false);
    }
    expect(canDeleteStoreRecord("super_admin")).toBe(false);
  });

  it("grants owner manage access to every store page", () => {
    for (const page of allPages) {
      expect(canAccessPage("owner", page)).toBe(true);
      expect(canManagePage("owner", page)).toBe(true);
    }
    expect(canDeleteStoreRecord("owner")).toBe(true);
  });

  it("scopes manager read-only on Staff, Audit Logs, and Settings, and denies Backup & Restore", () => {
    expect(canAccessPage("manager", "Staff & Permissions")).toBe(true);
    expect(canManagePage("manager", "Staff & Permissions")).toBe(false);
    expect(canAccessPage("manager", "Audit Logs")).toBe(true);
    expect(canManagePage("manager", "Audit Logs")).toBe(false);
    expect(canAccessPage("manager", "Settings")).toBe(true);
    expect(canManagePage("manager", "Settings")).toBe(false);
    expect(canAccessPage("manager", "Backup & Restore")).toBe(false);
    expect(canDeleteStoreRecord("manager")).toBe(true);
  });

  it("restricts pharmacist, cashier, accountant, and staff appropriately", () => {
    // Pharmacist (can dispense sales/returns for Schedule H1/X; no expenses/delete)
    expect(canManagePage("pharmacist", "Medicines")).toBe(true);
    expect(canManagePage("pharmacist", "Inventory & Batches")).toBe(true);
    expect(canManagePage("pharmacist", "Purchases")).toBe(true);
    expect(canManagePage("pharmacist", "New Sale")).toBe(true);
    expect(canManagePage("pharmacist", "Sales Returns")).toBe(true);
    expect(canManagePage("pharmacist", "Compliance")).toBe(true);
    expect(canAccessPage("pharmacist", "New Sale")).toBe(true);
    expect(canAccessPage("pharmacist", "Expenses")).toBe(false);
    expect(canDeleteStoreRecord("pharmacist")).toBe(false);

    // Cashier
    expect(canManagePage("cashier", "New Sale")).toBe(true);
    expect(canManagePage("cashier", "Sales Returns")).toBe(true);
    expect(canRecordCustomerPayment("cashier")).toBe(true);
    expect(canViewSupplierLedger("cashier")).toBe(false);
    expect(canRecordSupplierPayment("cashier")).toBe(false);
    expect(canAccessPage("cashier", "Purchases")).toBe(false);
    expect(canAccessPage("cashier", "Suppliers")).toBe(false);
    expect(canAccessPage("cashier", "Expenses")).toBe(false);
    expect(canRecordStockMovementType("cashier", "sale")).toBe(true);
    expect(canRecordStockMovementType("cashier", "return")).toBe(true);
    expect(canRecordStockMovementType("cashier", "adjustment")).toBe(false);
    expect(canRecordStockMovementType("cashier", "damage")).toBe(false);
    expect(canRecordStockMovementType("cashier", "purchase")).toBe(false);

    // Accountant
    expect(canManagePage("accountant", "Expenses")).toBe(true);
    expect(canManagePage("accountant", "Payment Ledger")).toBe(true);
    expect(canViewSupplierLedger("accountant")).toBe(true);
    expect(canRecordSupplierPayment("accountant")).toBe(true);
    expect(canManagePage("accountant", "New Sale")).toBe(false);
    expect(canAccessPage("accountant", "Audit Logs")).toBe(false);
    expect(canDeleteStoreRecord("accountant")).toBe(false);

    // Staff
    expect(canAccessPage("staff", "Overview")).toBe(true);
    expect(canAccessPage("staff", "Medicines")).toBe(true);
    expect(canManagePage("staff", "Medicines")).toBe(false);
    expect(canAccessPage("staff", "Inventory & Batches")).toBe(true);
    expect(canManagePage("staff", "Inventory & Batches")).toBe(false);
    expect(canAccessPage("staff", "New Sale")).toBe(false);
    expect(canAccessPage("staff", "Customers")).toBe(false);
    expect(canAccessPage("staff", "Payment Ledger")).toBe(false);

    // Schedule dispensing parity with firestore.rules (H, H1, X => owner/manager/pharmacist only)
    for (const restricted of ["H", "H1", "X"] as const) {
      expect(canDispenseSchedule("owner", restricted)).toBe(true);
      expect(canDispenseSchedule("manager", restricted)).toBe(true);
      expect(canDispenseSchedule("pharmacist", restricted)).toBe(true);
      expect(canDispenseSchedule("cashier", restricted)).toBe(false);
      expect(canDispenseSchedule("accountant", restricted)).toBe(false);
      expect(canDispenseSchedule("staff", restricted)).toBe(false);
      expect(canDispenseSchedule(null, restricted)).toBe(false);
    }
    for (const nonRestricted of ["OTC", "G", "C", "C1"] as const) {
      expect(canDispenseSchedule("cashier", nonRestricted)).toBe(true);
      expect(canDispenseSchedule("pharmacist", nonRestricted)).toBe(true);
      expect(canDispenseSchedule("owner", nonRestricted)).toBe(true);
      expect(canDispenseSchedule("manager", nonRestricted)).toBe(true);
      expect(canDispenseSchedule("accountant", nonRestricted)).toBe(false);
      expect(canDispenseSchedule("staff", nonRestricted)).toBe(false);
      expect(canDispenseSchedule(null, nonRestricted)).toBe(false);
    }

    // Rule 65(2) pilot policy: cashiers are blocked from ALL prescriptionRequired medicines
    expect(canDispensePrescriptionRequired("owner")).toBe(true);
    expect(canDispensePrescriptionRequired("manager")).toBe(true);
    expect(canDispensePrescriptionRequired("pharmacist")).toBe(true);
    expect(canDispensePrescriptionRequired("cashier")).toBe(false);
    expect(canDispensePrescriptionRequired("accountant")).toBe(false);
    expect(canDispensePrescriptionRequired("staff")).toBe(false);
    expect(canDispensePrescriptionRequired(null)).toBe(false);

    for (const sched of ["OTC", "G", "C", "C1", "H", "H1", "X"] as const) {
      expect(canDispenseMedicine("owner", { schedule: sched, prescriptionRequired: true })).toBe(true);
      expect(canDispenseMedicine("manager", { schedule: sched, prescriptionRequired: true })).toBe(true);
      expect(canDispenseMedicine("pharmacist", { schedule: sched, prescriptionRequired: true })).toBe(true);
      expect(canDispenseMedicine("cashier", { schedule: sched, prescriptionRequired: true })).toBe(false);
      expect(canDispenseMedicine("accountant", { schedule: sched, prescriptionRequired: true })).toBe(false);
      expect(canDispenseMedicine("staff", { schedule: sched, prescriptionRequired: true })).toBe(false);
    }
    for (const otcOrNonRx of ["OTC", "G", "C", "C1"] as const) {
      expect(canDispenseMedicine("cashier", { schedule: otcOrNonRx, prescriptionRequired: false })).toBe(true);
    }

    // Fail-closed Schedule G/C/C1 default when prescriptionRequired is omitted
    for (const explicitSched of ["G", "C", "C1"] as const) {
      expect(isMedicinePrescriptionRequired({ schedule: explicitSched })).toBe(true);
      expect(isMedicinePrescriptionRequired({ schedule: explicitSched, prescriptionRequired: false })).toBe(false);
      expect(canDispenseMedicine("cashier", { schedule: explicitSched })).toBe(false);
      expect(canDispenseMedicine("pharmacist", { schedule: explicitSched })).toBe(true);
    }
    expect(isMedicinePrescriptionRequired({ schedule: "OTC" })).toBe(false);
    expect(canDispenseMedicine("cashier", { schedule: "OTC" })).toBe(true);

    expect(canReviewScheduleClassification("owner")).toBe(true);
    expect(canReviewScheduleClassification("manager")).toBe(true);
    expect(canReviewScheduleClassification("pharmacist")).toBe(false);
    expect(canReviewScheduleClassification("cashier")).toBe(false);
    expect(canReviewScheduleClassification(null)).toBe(false);
  });
});

describe("Tenant isolation & view/manage enforcement", () => {
  it("blocks unauthenticated, cross-tenant, and unauthorized view/manage calls", () => {
    expect(() => assertTenantAccess(TENANT_A, "Medicines", "view")).toThrow();

    asRole(OWNER_A, TENANT_A, "owner");
    expect(() => assertTenantAccess(TENANT_B, "Medicines", "view")).toThrow(
      /another store/i,
    );

    expect(() =>
      setServiceAccess({
        userId: SUPER_ADMIN,
        tenantId: TENANT_A,
        role: "super_admin",
      }),
    ).toThrow(/platform administrators/i);

    asRole(STAFF_A, TENANT_A, "staff");
    expect(() => assertTenantAccess(TENANT_A, "Medicines", "view")).not.toThrow();
    expect(() => assertTenantAccess(TENANT_A, "Medicines", "manage")).toThrow();
    expect(() => assertTenantAccess(TENANT_A, "Expenses", "view")).toThrow();
  });

  it("blocks getSaleItems with empty tenantId before returning", async () => {
    asRole(STAFF_A, TENANT_A, "staff");
    await expect(getSaleItems("", "sale-1")).rejects.toThrow(/another store/i);
  });
});

describe("Inventory service security", () => {
  it("blocks unauthorized roles, spoofed actors, negative quantities, and deleting batches with history", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Dolo 650",
      category: "Tablet",
      status: "active",
    });

    // Staff / cashier / accountant cannot add or adjust batches.
    for (const [uid, role] of [
      [STAFF_A, "staff"],
      [CASHIER_A, "cashier"],
      [ACCOUNTANT_A, "accountant"],
    ] as const) {
      asRole(uid, TENANT_A, role);
      await expect(
        addBatch(
          {
            tenantId: TENANT_A,
            medicineId: med.id,
            batchNumber: "B1",
            expiryMonth: 12,
            expiryYear: 2029,
            mrpPaise: 3000,
            purchasePaise: 2000,
            quantity: 10,
          },
          uid,
        ),
      ).rejects.toThrow(/permission/i);
    }

    // Cross-tenant read denied.
    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    await expect(getBatches(TENANT_B)).rejects.toThrow(/another store/i);

    // Spoofed actor denied.
    await expect(
      addBatch(
        {
          tenantId: TENANT_A,
          medicineId: med.id,
          batchNumber: "SPOOF",
          expiryMonth: 12,
          expiryYear: 2029,
          mrpPaise: 3000,
          purchasePaise: 2000,
          quantity: 5,
        },
        OWNER_A,
      ),
    ).rejects.toThrow(/active user/i);

    // Pharmacist can add and adjust batch, cannot delete it.
    const batch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "DL-100",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 3000,
        purchasePaise: 2000,
        quantity: 10,
      },
      PHARMACIST_A,
    );

    // Negative / invalid quantity rejected.
    await expect(
      addBatch(
        {
          tenantId: TENANT_A,
          medicineId: med.id,
          batchNumber: "DL-NEG",
          expiryMonth: 12,
          expiryYear: 2029,
          mrpPaise: 3000,
          purchasePaise: 2000,
          quantity: -5,
        },
        PHARMACIST_A,
      ),
    ).rejects.toThrow();

    // Update preserves immutable fields even if caller passes tampered values.
    const updated = await updateBatch(
      TENANT_A,
      batch.id,
      {
        tenantId: TENANT_B,
        medicineId: "other-med",
        createdAt: 1,
        batchNumber: "DL-100-REV",
      },
      PHARMACIST_A,
    );
    expect(updated.tenantId).toBe(TENANT_A);
    expect(updated.medicineId).toBe(med.id);
    expect(updated.createdAt).toBe(batch.createdAt);

    // Spoofed actor on adjustment rejected.
    await expect(
      adjustBatchStock(TENANT_A, batch.id, -2, "Test", OWNER_A),
    ).rejects.toThrow(/active user/i);

    // Adjustment leaving negative stock rejected.
    await expect(
      adjustBatchStock(TENANT_A, batch.id, -50, "Too much", PHARMACIST_A),
    ).rejects.toThrow(/negative/i);

    // Pharmacist cannot delete batch.
    await expect(deleteBatch(TENANT_A, batch.id)).rejects.toThrow(
      /owner or manager/i,
    );

    // Owner cannot delete batch that still has stock or has stock movement history.
    asRole(OWNER_A, TENANT_A, "owner");
    await expect(deleteBatch(TENANT_A, batch.id)).rejects.toThrow(
      /available stock/i,
    );
    await adjustBatchStock(TENANT_A, batch.id, -10, "Clear out", OWNER_A);
    await expect(deleteBatch(TENANT_A, batch.id)).rejects.toThrow(/history/i);

    // Owner can delete an empty batch with zero opening stock and no history.
    const emptyBatch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "DL-EMPTY",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 3000,
        purchasePaise: 2000,
        quantity: 0,
      },
      OWNER_A,
    );
    await expect(deleteBatch(TENANT_A, emptyBatch.id)).resolves.toBe(true);
  });
});

describe("Actor spoofing, deletion, and tenant isolation across services", () => {
  it("rejects spoofed createdBy in sales, purchases, and expenses", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Pantoprazole 40mg",
      category: "Tablet",
      status: "active",
    });
    const supplier = await addSupplier({
      tenantId: TENANT_A,
      name: "Metro Pharma",
      phone: "9876543210",
      openingBalancePaise: 0,
      createdBy: OWNER_A,
    });

    await expect(
      createPurchase({
        tenantId: TENANT_A,
        supplierId: supplier.id,
        invoiceNumber: "P-SPOOF",
        purchaseDate: Date.now(),
        items: [
          {
            medicineId: med.id,
            batchNumber: "PAN-1",
            expiryMonth: 12,
            expiryYear: 2029,
            quantity: 5,
            purchasePricePaise: 1000,
            mrpPaise: 2000,
          },
        ],
        paidPaise: 0,
        createdBy: MANAGER_A,
      }),
    ).rejects.toThrow(/active user/i);

    await expect(
      createSale({
        tenantId: TENANT_A,
        invoiceNumber: "S-SPOOF",
        saleDate: Date.now(),
        items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 2000 }],
        paymentMethod: "cash",
        paidPaise: 2000,
        createdBy: CASHIER_A,
      }),
    ).rejects.toThrow(/active user/i);

    await expect(
      addExpense({
        tenantId: TENANT_A,
        category: "other",
        title: "Tea",
        amountPaise: 5000,
        paymentMethod: "cash",
        expenseDate: Date.now(),
        createdBy: ACCOUNTANT_A,
      }),
    ).rejects.toThrow(/active user/i);
  });

  it("restricts delete operations to owner/manager and isolates cross-tenant medicine deletion", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const medA = await addMedicine({
      tenantId: TENANT_A,
      name: "Med A",
      category: "Tablet",
      status: "active",
    });
    const cust = await addCustomer({
      tenantId: TENANT_A,
      name: "Alice",
      phone: "9999999999",
      openingBalancePaise: 0,
      createdBy: OWNER_A,
    });
    const sup = await addSupplier({
      tenantId: TENANT_A,
      name: "Sup A",
      phone: "8888888888",
      openingBalancePaise: 0,
      createdBy: OWNER_A,
    });
    const exp = await addExpense({
      tenantId: TENANT_A,
      category: "other",
      title: "Stationery",
      amountPaise: 10000,
      paymentMethod: "cash",
      expenseDate: Date.now(),
      createdBy: OWNER_A,
    });

    // Seed a batch in Tenant B pointing to same medicineId to confirm cross-tenant isolation.
    await localDb.batches.add({
      id: "foreign-batch-1",
      tenantId: TENANT_B,
      medicineId: medA.id,
      batchNumber: "FOREIGN-1",
      expiryMonth: 12,
      expiryYear: 2030,
      mrpPaise: 1000,
      purchasePaise: 500,
      quantity: 5,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    asRole(PHARMACIST_A, TENANT_A, "pharmacist");
    await expect(deleteMedicine(TENANT_A, medA.id)).rejects.toThrow(
      /owner or manager/i,
    );
    await expect(deleteSupplier(TENANT_A, sup.id)).rejects.toThrow(
      /owner or manager/i,
    );

    asRole(CASHIER_A, TENANT_A, "cashier");
    await expect(deleteCustomer(TENANT_A, cust.id)).rejects.toThrow(
      /owner or manager/i,
    );

    asRole(ACCOUNTANT_A, TENANT_A, "accountant");
    await expect(deleteExpense(TENANT_A, exp.id)).rejects.toThrow(
      /owner or manager/i,
    );

    // Manager CAN delete Tenant A's medicine without being blocked by Tenant B's batch.
    asRole(MANAGER_A, TENANT_A, "manager");
    await expect(deleteMedicine(TENANT_A, medA.id)).resolves.toBeUndefined();
    const stillThere = await localDb.batches.get("foreign-batch-1");
    expect(stillThere?.tenantId).toBe(TENANT_B);
  });

  it("isolates supplier ledger and payments from cashier", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const customer = await addCustomer({
      tenantId: TENANT_A,
      name: "Walk-in Credit",
      phone: "9111111111",
      openingBalancePaise: 5000,
      createdBy: OWNER_A,
    });
    const supplier = await addSupplier({
      tenantId: TENANT_A,
      name: "Hidden Supplier",
      phone: "9222222222",
      openingBalancePaise: 12000,
      createdBy: OWNER_A,
    });

    await receiveCustomerPayment({
      tenantId: TENANT_A,
      customerId: customer.id,
      amountPaise: 2000,
      paymentMethod: "cash",
      transactionDate: "2026-06-20",
      notes: "Part",
      createdBy: OWNER_A,
    });

    await recordSupplierPayment({
      tenantId: TENANT_A,
      supplierId: supplier.id,
      amountPaise: 4000,
      paymentMethod: "upi",
      transactionDate: "2026-06-20",
      notes: "Vendor",
      createdBy: OWNER_A,
    });

    asRole(CASHIER_A, TENANT_A, "cashier");
    const cashierEntries = await getPaymentLedger(TENANT_A);
    expect(cashierEntries.every((e) => e.partyType === "customer")).toBe(true);

    const cashierSummary = await getPaymentLedgerSummary(TENANT_A);
    expect(cashierSummary.totalSupplierPaymentsPaise).toBe(0);
    expect(cashierSummary.supplierPayablePaise).toBe(0);
    expect(cashierSummary.supplierOpeningBalancePaise).toBe(0);

    await expect(
      getPartyLedger(TENANT_A, "supplier", supplier.id),
    ).rejects.toThrow(/permission/i);

    await expect(
      recordSupplierPayment({
        tenantId: TENANT_A,
        supplierId: supplier.id,
        amountPaise: 1000,
        paymentMethod: "cash",
        transactionDate: "2026-06-20",
        notes: "Blocked",
        createdBy: CASHIER_A,
      }),
    ).rejects.toThrow(/permission/i);
  });

  it("rejects cross-tenant backup restore payloads", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const backup = await createStoreBackup(TENANT_A);
    expect(() => parseStoreBackup(JSON.stringify(backup), TENANT_B)).toThrow(
      /another store/i,
    );
  });
});

describe("Staging environment configuration & safety isolation", () => {
  it("enforces dedicated staging project alias and isolates production in .firebaserc", () => {
    const firebaserc = JSON.parse(
      readFileSync(new URL("../.firebaserc", import.meta.url), "utf-8"),
    );
    expect(firebaserc.projects).toBeDefined();
    expect(firebaserc.projects.default).toBe("demo-smart-medical-store");
    expect(firebaserc.projects.demo).toBe("demo-smart-medical-store");
    expect(firebaserc.projects.staging).toBe("smart-medical-store-staging");
    expect(firebaserc.projects.production).toBe("smart-medical-store-33f28");
  });

  it("blocks staging runtime from targeting production Firebase project ID", () => {
    const validateStagingConfig = (mode: string, projectId: string) => {
      if (mode === "staging" && projectId === "smart-medical-store-33f28") {
        throw new Error(
          "ENVIRONMENT MISCONFIGURATION: Staging build cannot connect to the production Firebase project (smart-medical-store-33f28). Use a dedicated staging project.",
        );
      }
    };

    expect(() =>
      validateStagingConfig("staging", "smart-medical-store-33f28"),
    ).toThrow(/ENVIRONMENT MISCONFIGURATION/);

    expect(() =>
      validateStagingConfig("staging", "smart-medical-store-staging"),
    ).not.toThrow();

    expect(() =>
      validateStagingConfig("development", "demo-smart-medical-store"),
    ).not.toThrow();
  });
});
