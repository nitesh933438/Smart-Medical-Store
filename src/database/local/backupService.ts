import "./returnsDatabase";


import { assertTenantAccess } from "./serviceAccess";

import { localDb } from "./db";

const BACKUP_FORMAT = "smart-medical-store-backup";
const BACKUP_VERSION = 2;

const BACKUP_TABLES = [
  "medicines",
  "batches",
  "stockMovements",
  "purchases",
  "purchaseItems",
  "suppliers",
  "customers",
  "sales",
  "saleItems",
  "expenses",
  "auditLogs",
  "syncQueue",
  "salesReturns",
  "salesReturnItems",
  "purchaseReturns",
  "purchaseReturnItems",
  "paymentLedger",
] as const;

type BackupTableName = (typeof BACKUP_TABLES)[number];

interface BackupRecord {
  id: string;
  tenantId: string;
  [key: string]: unknown;
}

export interface StoreBackup {
  format: string;
  schemaVersion: number;
  tenantId: string;
  exportedAt: string;
  data: Record<BackupTableName, BackupRecord[]>;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getTenantRecords(value: unknown, tenantId: string): BackupRecord[] {
  if (!Array.isArray(value)) {
    throw new Error("Backup file contains invalid data.");
  }

  return value.map((record) => {
    if (
      !isObject(record) ||
      typeof record.id !== "string" ||
      typeof record.tenantId !== "string" ||
      record.tenantId !== tenantId
    ) {
      throw new Error("Backup contains invalid or mismatched store records.");
    }

    return record as BackupRecord;
  });
}

export async function createStoreBackup(
  tenantId: string,
): Promise<StoreBackup> {
  assertTenantAccess(tenantId, "Backup & Restore", "manage");

  if (!tenantId.trim()) {
    throw new Error("Store information is missing.");
  }

  const [
    medicines,
    batches,
    stockMovements,
    purchases,
    purchaseItems,
    suppliers,
    customers,
    sales,
    saleItems,
    expenses,
    auditLogs,
    syncQueue,
    salesReturns,
    salesReturnItems,
    purchaseReturns,
    purchaseReturnItems,
    paymentLedger,
  ] = await Promise.all([
    localDb.medicines.where("tenantId").equals(tenantId).toArray(),
    localDb.batches.where("tenantId").equals(tenantId).toArray(),
    localDb.stockMovements.where("tenantId").equals(tenantId).toArray(),
    localDb.purchases.where("tenantId").equals(tenantId).toArray(),
    localDb.purchaseItems.where("tenantId").equals(tenantId).toArray(),
    localDb.suppliers.where("tenantId").equals(tenantId).toArray(),
    localDb.customers.where("tenantId").equals(tenantId).toArray(),
    localDb.sales.where("tenantId").equals(tenantId).toArray(),
    localDb.saleItems.where("tenantId").equals(tenantId).toArray(),
    localDb.expenses.where("tenantId").equals(tenantId).toArray(),
    localDb.auditLogs.where("tenantId").equals(tenantId).toArray(),
    localDb.syncQueue.where("tenantId").equals(tenantId).toArray(),
    localDb.table("salesReturns").where("tenantId").equals(tenantId).toArray(),
    localDb.table("salesReturnItems").where("tenantId").equals(tenantId).toArray(),
    localDb.table("purchaseReturns").where("tenantId").equals(tenantId).toArray(),
    localDb.table("purchaseReturnItems").where("tenantId").equals(tenantId).toArray(),
    localDb.table("paymentLedger").where("tenantId").equals(tenantId).toArray(),
  ]);

  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_VERSION,
    tenantId,
    exportedAt: new Date().toISOString(),
    data: {
      medicines: medicines.map((record) => ({ ...record })),
      batches: batches.map((record) => ({ ...record })),
      stockMovements: stockMovements.map((record) => ({ ...record })),
      purchases: purchases.map((record) => ({ ...record })),
      purchaseItems: purchaseItems.map((record) => ({ ...record })),
      suppliers: suppliers.map((record) => ({ ...record })),
      customers: customers.map((record) => ({ ...record })),
      sales: sales.map((record) => ({ ...record })),
      saleItems: saleItems.map((record) => ({ ...record })),
      expenses: expenses.map((record) => ({ ...record })),
      auditLogs: auditLogs.map((record) => ({ ...record })),
      syncQueue: syncQueue.map((record) => ({ ...record })),
      salesReturns: salesReturns.map((record) => ({ ...record })),
      salesReturnItems: salesReturnItems.map((record) => ({ ...record })),
      purchaseReturns: purchaseReturns.map((record) => ({ ...record })),
      purchaseReturnItems: purchaseReturnItems.map((record) => ({ ...record })),
      paymentLedger: paymentLedger.map((record) => ({ ...record })),
    },
  };
}

export function parseStoreBackup(
  jsonText: string,
  currentTenantId: string,
): StoreBackup {
  if (!currentTenantId.trim()) {
    throw new Error("Store information is missing.");
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid backup file. Please select a valid JSON file.");
  }

  if (!isObject(parsed)) {
    throw new Error("Invalid backup file structure.");
  }

  if (parsed.format !== BACKUP_FORMAT) {
    throw new Error("This file is not a Smart Medical Store backup.");
  }

  if (
    parsed.schemaVersion !== 1 &&
    parsed.schemaVersion !== BACKUP_VERSION
  ) {
    throw new Error("Backup version is not supported.");
  }

  if (parsed.tenantId !== currentTenantId) {
    throw new Error(
      "This backup belongs to another store. Restore is not allowed.",
    );
  }

  if (!isObject(parsed.data)) {
    throw new Error("Backup data is missing.");
  }

  const data = {} as Record<BackupTableName, BackupRecord[]>;

  for (const tableName of BACKUP_TABLES) {
    const rawRecords = parsed.data[tableName];
    data[tableName] =
      rawRecords === undefined && parsed.schemaVersion === 1
        ? []
        : getTenantRecords(rawRecords, currentTenantId);
  }

  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_VERSION,
    tenantId: currentTenantId,
    exportedAt:
      typeof parsed.exportedAt === "string"
        ? parsed.exportedAt
        : "",
    data,
  };
}

export async function restoreStoreBackup(
  tenantId: string,
  backup: StoreBackup,
): Promise<void> {
  assertTenantAccess(tenantId, "Backup & Restore", "manage");

  if (!tenantId.trim()) {
    throw new Error("Store information is missing.");
  }

  // Validate again before modifying IndexedDB.
  const validated = parseStoreBackup(
    JSON.stringify(backup),
    tenantId,
  );

  await localDb.transaction(
    "rw",
    [
      localDb.medicines,
      localDb.batches,
      localDb.stockMovements,
      localDb.purchases,
      localDb.purchaseItems,
      localDb.suppliers,
      localDb.customers,
      localDb.sales,
      localDb.saleItems,
      localDb.expenses,
      localDb.auditLogs,
      localDb.syncQueue,
      localDb.table("salesReturns"),
      localDb.table("salesReturnItems"),
      localDb.table("purchaseReturns"),
      localDb.table("purchaseReturnItems"),
      localDb.table("paymentLedger"),
    ],
    async () => {
      // Remove only the current store's existing records.
      await Promise.all([
        localDb.medicines.where("tenantId").equals(tenantId).delete(),
        localDb.batches.where("tenantId").equals(tenantId).delete(),
        localDb.stockMovements.where("tenantId").equals(tenantId).delete(),
        localDb.purchases.where("tenantId").equals(tenantId).delete(),
        localDb.purchaseItems.where("tenantId").equals(tenantId).delete(),
        localDb.suppliers.where("tenantId").equals(tenantId).delete(),
        localDb.customers.where("tenantId").equals(tenantId).delete(),
        localDb.sales.where("tenantId").equals(tenantId).delete(),
        localDb.saleItems.where("tenantId").equals(tenantId).delete(),
        localDb.expenses.where("tenantId").equals(tenantId).delete(),
        localDb.auditLogs.where("tenantId").equals(tenantId).delete(),
        localDb.syncQueue.where("tenantId").equals(tenantId).delete(),
        localDb.table("salesReturns").where("tenantId").equals(tenantId).delete(),
        localDb.table("salesReturnItems").where("tenantId").equals(tenantId).delete(),
        localDb.table("purchaseReturns").where("tenantId").equals(tenantId).delete(),
        localDb.table("purchaseReturnItems").where("tenantId").equals(tenantId).delete(),
        localDb.table("paymentLedger").where("tenantId").equals(tenantId).delete(),
      ]);

      // Restore validated records.
      const data = validated.data;

      if (data.medicines.length) await localDb.medicines.bulkAdd(data.medicines as never[]);
      if (data.batches.length) await localDb.batches.bulkAdd(data.batches as never[]);
      if (data.stockMovements.length) await localDb.stockMovements.bulkAdd(data.stockMovements as never[]);
      if (data.purchases.length) await localDb.purchases.bulkAdd(data.purchases as never[]);
      if (data.purchaseItems.length) await localDb.purchaseItems.bulkAdd(data.purchaseItems as never[]);
      if (data.suppliers.length) await localDb.suppliers.bulkAdd(data.suppliers as never[]);
      if (data.customers.length) await localDb.customers.bulkAdd(data.customers as never[]);
      if (data.sales.length) await localDb.sales.bulkAdd(data.sales as never[]);
      if (data.saleItems.length) await localDb.saleItems.bulkAdd(data.saleItems as never[]);
      if (data.expenses.length) await localDb.expenses.bulkAdd(data.expenses as never[]);
      if (data.auditLogs.length) await localDb.auditLogs.bulkAdd(data.auditLogs as never[]);
      if (data.syncQueue.length) await localDb.syncQueue.bulkAdd(data.syncQueue as never[]);
      if (data.salesReturns.length) await localDb.table("salesReturns").bulkAdd(data.salesReturns);
      if (data.salesReturnItems.length) await localDb.table("salesReturnItems").bulkAdd(data.salesReturnItems);
      if (data.purchaseReturns.length) await localDb.table("purchaseReturns").bulkAdd(data.purchaseReturns);
      if (data.purchaseReturnItems.length) await localDb.table("purchaseReturnItems").bulkAdd(data.purchaseReturnItems);
      if (data.paymentLedger.length) await localDb.table("paymentLedger").bulkAdd(data.paymentLedger);
    },
  );
}
