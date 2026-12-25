import "./returnsDatabase";

import type { Table } from "dexie";

import { localDb } from "./db";
import { assertPermission, assertTenantAccess } from "./serviceAccess";
import {
  canRecordCustomerPayment,
  canRecordSupplierPayment,
  canViewSupplierLedger,
} from "../../app/permissions";

import type {
  AuditLogRecord,
  CustomerRecord,
  PurchaseRecord,
  SaleRecord,
  SupplierRecord,
  SyncOperation,
} from "../../types/domain";

import type {
  CreateCustomerReceiptInput,
  CreateSupplierPaymentInput,
  LedgerPartyType,
  LedgerSummary,
  PaymentLedgerRecord,
} from "../../types/paymentLedgerTypes";

function createId(): string {
  return crypto.randomUUID();
}

function validateAmount(amountPaise: number): void {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error("Enter a valid payment amount.");
  }
}

function validateDate(value: string): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    throw new Error("Transaction date must be in YYYY-MM-DD format.");
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error("Please enter a valid calendar date.");
  }
}

function getLocalDate(timestamp = Date.now()): string {
  const date = new Date(timestamp);

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function createSyncEntry(
  tenantId: string,
  entity: string,
  recordId: string,
  operation: "create" | "update",
  payload: unknown,
  now: number,
): SyncOperation {
  return {
    id: createId(),
    tenantId,
    entity,
    recordId,
    operation,
    payload,
    createdAt: now,
    attempts: 0,
    status: "pending",
  };
}

function createAuditRecord(
  tenantId: string,
  entityId: string,
  description: string,
  userId: string,
  now: number,
  metadata: Record<string, unknown>,
): AuditLogRecord {
  return {
    id: createId(),
    tenantId,
    entity: "payment_ledger",
    entityId,
    action: "payment",
    description,
    performedBy: userId,
    performedByName: userId,
    createdAt: now,
    metadata,
  };
}

function sortOldestFirst<T extends { createdAt?: number }>(
  records: T[],
): void {
  records.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

function getOpeningEntryType(
  partyType: LedgerPartyType,
): "customer_opening_balance" | "supplier_opening_balance" {
  return partyType === "customer"
    ? "customer_opening_balance"
    : "supplier_opening_balance";
}

function getOpeningReference(
  partyType: LedgerPartyType,
  partyId: string,
): string {
  return `opening:${partyType}:${partyId}`;
}

type OpeningParty = CustomerRecord | SupplierRecord;

async function ensureOpeningBalanceLedger(
  ledgerTable: Table<PaymentLedgerRecord>,
  syncTable: Table<SyncOperation>,
  auditTable: Table<AuditLogRecord>,
  partyType: LedgerPartyType,
  party: OpeningParty,
  userId: string,
  now: number,
): Promise<PaymentLedgerRecord | undefined> {
  const referenceId = getOpeningReference(partyType, party.id);
  const entryType = getOpeningEntryType(partyType);

  const existingRecords = await ledgerTable
    .where("[tenantId+referenceId]")
    .equals([party.tenantId, referenceId])
    .toArray();

  const existing = existingRecords.find(
    (record) =>
      record.partyType === partyType &&
      record.partyId === party.id &&
      record.entryType === entryType,
  );

  const legacyAmount = party.openingBalancePaise ?? 0;

  if (!Number.isSafeInteger(legacyAmount) || legacyAmount < 0) {
    throw new Error("The party opening balance contains an invalid amount.");
  }

  if (existing) {
    const allocatedPaise = existing.allocatedPaise ?? 0;

    if (
      !Number.isSafeInteger(allocatedPaise) ||
      allocatedPaise < 0 ||
      legacyAmount < allocatedPaise
    ) {
      throw new Error(
        "Opening balance cannot be lower than the amount already adjusted through payments.",
      );
    }

    if (
      existing.amountPaise === legacyAmount &&
      existing.partyName === party.name
    ) {
      return existing;
    }

    const updated: PaymentLedgerRecord = {
      ...existing,
      partyName: party.name,
      amountPaise: legacyAmount,
      allocatedPaise,
    };

    await ledgerTable.put(updated);
    await syncTable.add(
      createSyncEntry(
        party.tenantId,
        "paymentLedger",
        updated.id,
        "update",
        updated,
        now,
      ),
    );

    return updated;
  }

  if (legacyAmount === 0) return undefined;

  const createdAt = party.createdAt || now;

  const ledgerRecord: PaymentLedgerRecord = {
    id: createId(),
    tenantId: party.tenantId,
    partyType,
    partyId: party.id,
    partyName: party.name,
    entryType,
    amountPaise: legacyAmount,
    allocatedPaise: 0,
    advancePaise: 0,
    paymentMethod: "credit",
    referenceId,
    referenceNumber: "OPENING BALANCE",
    notes: `${partyType === "customer" ? "Customer" : "Supplier"} opening balance migrated from legacy record`,
    transactionDate: getLocalDate(createdAt),
    createdAt,
    createdBy: userId,
  };

  await ledgerTable.add(ledgerRecord);
  await syncTable.add(
    createSyncEntry(
      party.tenantId,
      "paymentLedger",
      ledgerRecord.id,
      "create",
      ledgerRecord,
      now,
    ),
  );

  const auditRecord: AuditLogRecord = {
    id: createId(),
    tenantId: party.tenantId,
    entity: "payment_ledger",
    entityId: ledgerRecord.id,
    action: "opening_balance",
    description: `${partyType === "customer" ? "Customer" : "Supplier"} legacy opening balance migrated for ${party.name}.`,
    performedBy: userId,
    performedByName: userId,
    createdAt: now,
    metadata: {
      partyType,
      partyId: party.id,
      amountPaise: legacyAmount,
      referenceId,
      migration: "legacy_opening_balance",
    },
  };

  await auditTable.add(auditRecord);
  await syncTable.add(
    createSyncEntry(
      party.tenantId,
      "auditLog",
      auditRecord.id,
      "create",
      auditRecord,
      now,
    ),
  );

  return ledgerRecord;
}

async function allocateOpeningBalance(
  ledgerTable: Table<PaymentLedgerRecord>,
  syncTable: Table<SyncOperation>,
  tenantId: string,
  partyType: LedgerPartyType,
  partyId: string,
  remainingPaise: number,
  now: number,
): Promise<number> {
  if (remainingPaise <= 0) return 0;

  const referenceId = getOpeningReference(partyType, partyId);

  const records = await ledgerTable
    .where("[tenantId+referenceId]")
    .equals([tenantId, referenceId])
    .toArray();

  const opening = records.find(
    (record) =>
      record.partyType === partyType &&
      record.partyId === partyId &&
      record.entryType === getOpeningEntryType(partyType),
  );

  if (!opening) return 0;

  const outstanding = Math.max(
    0,
    opening.amountPaise - opening.allocatedPaise,
  );

  const allocation = Math.min(remainingPaise, outstanding);

  if (allocation <= 0) return 0;

  const updated: PaymentLedgerRecord = {
    ...opening,
    allocatedPaise: opening.allocatedPaise + allocation,
  };

  await ledgerTable.put(updated);
  await syncTable.add(
    createSyncEntry(
      tenantId,
      "paymentLedger",
      updated.id,
      "update",
      updated,
      now,
    ),
  );

  return allocation;
}

export async function getPaymentLedger(
  tenantId: string,
): Promise<PaymentLedgerRecord[]> {
  const access = assertTenantAccess(tenantId, "Payment Ledger", "view");
  const allowSuppliers = canViewSupplierLedger(access.role);

  const table = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const records = await table
    .where("tenantId")
    .equals(tenantId)
    .toArray();

  const visibleRecords = allowSuppliers
    ? records
    : records.filter((record) => record.partyType === "customer");

  return visibleRecords.sort((a, b) => {
    const dateDifference =
      b.transactionDate.localeCompare(a.transactionDate);

    return dateDifference || b.createdAt - a.createdAt;
  });
}

export async function getPartyLedger(
  tenantId: string,
  partyType: LedgerPartyType,
  partyId: string,
): Promise<PaymentLedgerRecord[]> {
  const access = assertTenantAccess(tenantId, "Payment Ledger", "view");
  if (partyType === "supplier") {
    assertPermission(
      canViewSupplierLedger(access.role),
      "You do not have permission to view supplier ledger records.",
    );
  }

  if (!partyId.trim()) return [];

  const table = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const records = await table
    .where("[tenantId+partyType+partyId]")
    .equals([tenantId, partyType, partyId])
    .toArray();

  return records.sort((a, b) => {
    const dateDifference =
      a.transactionDate.localeCompare(b.transactionDate);

    return dateDifference || a.createdAt - b.createdAt;
  });
}

export async function getPaymentLedgerSummary(
  tenantId: string,
): Promise<LedgerSummary> {
  const access = assertTenantAccess(tenantId, "Payment Ledger", "view");
  const allowSuppliers = canViewSupplierLedger(access.role);

  const [
    rawRecords,
    sales,
    purchases,
    customers,
    suppliers,
  ] = await Promise.all([
    localDb.table<PaymentLedgerRecord>("paymentLedger")
      .where("tenantId").equals(tenantId).toArray(),
    localDb.sales.where("tenantId").equals(tenantId).toArray(),
    allowSuppliers
      ? localDb.purchases.where("tenantId").equals(tenantId).toArray()
      : Promise.resolve([]),
    localDb.customers.where("tenantId").equals(tenantId).toArray(),
    allowSuppliers
      ? localDb.suppliers.where("tenantId").equals(tenantId).toArray()
      : Promise.resolve([]),
  ]);

  const records = allowSuppliers
    ? rawRecords
    : rawRecords.filter((record) => record.partyType === "customer");

  const summary: LedgerSummary = {
    totalCustomerReceiptsPaise: 0,
    totalSupplierPaymentsPaise: 0,
    totalCustomerAdvancePaise: 0,
    totalSupplierAdvancePaise: 0,
    customerOpeningBalancePaise: 0,
    supplierOpeningBalancePaise: 0,
    customerInvoiceDuePaise: 0,
    supplierInvoiceDuePaise: 0,
    customerOutstandingPaise: 0,
    supplierPayablePaise: 0,
    entryCount: records.length,
  };

  for (const record of records) {
    if (record.entryType === "customer_receipt") {
      summary.totalCustomerReceiptsPaise += record.amountPaise;
      summary.totalCustomerAdvancePaise += record.advancePaise;
    }

    if (record.entryType === "supplier_payment") {
      summary.totalSupplierPaymentsPaise += record.amountPaise;
      summary.totalSupplierAdvancePaise += record.advancePaise;
    }

    if (record.entryType === "sales_return_credit") {
      summary.totalCustomerAdvancePaise += record.advancePaise;
    }

    if (record.entryType === "purchase_return_credit") {
      summary.totalSupplierAdvancePaise += record.advancePaise;
    }

    if (record.entryType === "customer_opening_balance") {
      summary.customerOpeningBalancePaise += Math.max(
        0,
        record.amountPaise - record.allocatedPaise,
      );
    }

    if (record.entryType === "supplier_opening_balance") {
      summary.supplierOpeningBalancePaise += Math.max(
        0,
        record.amountPaise - record.allocatedPaise,
      );
    }
  }

  const customerOpeningIds = new Set(
    records
      .filter((record) => record.entryType === "customer_opening_balance")
      .map((record) => record.partyId),
  );

  const supplierOpeningIds = new Set(
    records
      .filter((record) => record.entryType === "supplier_opening_balance")
      .map((record) => record.partyId),
  );

  for (const customer of customers) {
    if (!customerOpeningIds.has(customer.id)) {
      summary.customerOpeningBalancePaise +=
        customer.openingBalancePaise ?? 0;
    }
  }

  for (const supplier of suppliers) {
    if (!supplierOpeningIds.has(supplier.id)) {
      summary.supplierOpeningBalancePaise +=
        supplier.openingBalancePaise ?? 0;
    }
  }

  for (const sale of sales) {
    if (sale.status === "completed") {
      summary.customerInvoiceDuePaise += Math.max(0, sale.duePaise);
    }
  }

  for (const purchase of purchases) {
    if (purchase.status === "completed") {
      summary.supplierInvoiceDuePaise += Math.max(0, purchase.duePaise);
    }
  }

  summary.customerOutstandingPaise = Math.max(
    0,
    summary.customerOpeningBalancePaise +
      summary.customerInvoiceDuePaise -
      summary.totalCustomerAdvancePaise,
  );

  summary.supplierPayablePaise = Math.max(
    0,
    summary.supplierOpeningBalancePaise +
      summary.supplierInvoiceDuePaise -
      summary.totalSupplierAdvancePaise,
  );

  return summary;
}

export async function receiveCustomerPayment(
  input: CreateCustomerReceiptInput,
): Promise<PaymentLedgerRecord> {
  const access = assertTenantAccess(
    input.tenantId,
    "Payment Ledger",
    "manage",
  );
  assertPermission(
    canRecordCustomerPayment(access.role),
    "You do not have permission to record customer payments.",
  );

  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the payment receiver.");
  }

  if (!input.customerId.trim()) {
    throw new Error("Please select a customer.");
  }

  validateAmount(input.amountPaise);
  validateDate(input.transactionDate);

  const salesTable = localDb.table<SaleRecord>("sales");
  const ledgerTable = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const customersTable = localDb.table<CustomerRecord>("customers");
  const syncTable = localDb.table<SyncOperation>("syncQueue");
  const auditTable = localDb.table<AuditLogRecord>("auditLogs");

  const now = Date.now();

  return localDb.transaction(
    "rw",
    salesTable,
    ledgerTable,
    customersTable,
    syncTable,
    auditTable,
    async () => {
      const customer = await customersTable.get(input.customerId);

      if (!customer || customer.tenantId !== input.tenantId) {
        throw new Error("The selected customer was not found.");
      }

      await ensureOpeningBalanceLedger(
        ledgerTable,
        syncTable,
        auditTable,
        "customer",
        customer,
        access.userId,
        now,
      );

      let remainingPaise = input.amountPaise;
      let allocatedPaise = 0;

      const openingAllocation = await allocateOpeningBalance(
        ledgerTable,
        syncTable,
        input.tenantId,
        "customer",
        input.customerId,
        remainingPaise,
        now,
      );

      remainingPaise -= openingAllocation;
      allocatedPaise += openingAllocation;

      const customerSales = await salesTable
        .where("tenantId")
        .equals(input.tenantId)
        .filter(
          (sale) =>
            sale.customerId === input.customerId &&
            sale.status === "completed" &&
            sale.duePaise > 0,
        )
        .toArray();

      sortOldestFirst(customerSales);

      for (const sale of customerSales) {
        if (remainingPaise <= 0) break;

        const allocation = Math.min(remainingPaise, sale.duePaise);
        if (allocation <= 0) continue;

        const updatedSale: SaleRecord = {
          ...sale,
          paidPaise: sale.paidPaise + allocation,
          duePaise: sale.duePaise - allocation,
          updatedAt: now,
        };

        await salesTable.put(updatedSale);
        await syncTable.add(
          createSyncEntry(
            input.tenantId,
            "sale",
            updatedSale.id,
            "update",
            updatedSale,
            now,
          ),
        );

        allocatedPaise += allocation;
        remainingPaise -= allocation;
      }

      const ledgerRecord: PaymentLedgerRecord = {
        id: createId(),
        tenantId: input.tenantId,
        partyType: "customer",
        partyId: input.customerId,
        partyName: customer.name,
        entryType: "customer_receipt",
        amountPaise: input.amountPaise,
        allocatedPaise,
        advancePaise: remainingPaise,
        paymentMethod: input.paymentMethod,
        notes: input.notes?.trim() ?? "",
        transactionDate: input.transactionDate,
        createdAt: now,
        createdBy: access.userId,
      };

      await ledgerTable.add(ledgerRecord);
      await syncTable.add(
        createSyncEntry(
          input.tenantId,
          "paymentLedger",
          ledgerRecord.id,
          "create",
          ledgerRecord,
          now,
        ),
      );

      const auditRecord = createAuditRecord(
        input.tenantId,
        ledgerRecord.id,
        `Customer payment received: ${input.amountPaise} paise.`,
        access.userId,
        now,
        {
          customerId: input.customerId,
          amountPaise: input.amountPaise,
          openingBalanceAllocationPaise: openingAllocation,
          allocatedPaise,
          advancePaise: remainingPaise,
          paymentMethod: input.paymentMethod,
        },
      );

      await auditTable.add(auditRecord);
      await syncTable.add(
        createSyncEntry(
          input.tenantId,
          "auditLog",
          auditRecord.id,
          "create",
          auditRecord,
          now,
        ),
      );

      return ledgerRecord;
    },
  );
}

export async function recordSupplierPayment(
  input: CreateSupplierPaymentInput,
): Promise<PaymentLedgerRecord> {
  const access = assertTenantAccess(
    input.tenantId,
    "Payment Ledger",
    "manage",
  );
  assertPermission(
    canRecordSupplierPayment(access.role),
    "You do not have permission to record supplier payments.",
  );

  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the payment creator.");
  }

  if (!input.supplierId.trim()) {
    throw new Error("Please select a supplier.");
  }

  validateAmount(input.amountPaise);
  validateDate(input.transactionDate);

  const purchasesTable = localDb.table<PurchaseRecord>("purchases");
  const ledgerTable = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const suppliersTable = localDb.table<SupplierRecord>("suppliers");
  const syncTable = localDb.table<SyncOperation>("syncQueue");
  const auditTable = localDb.table<AuditLogRecord>("auditLogs");

  const now = Date.now();

  return localDb.transaction(
    "rw",
    purchasesTable,
    ledgerTable,
    suppliersTable,
    syncTable,
    auditTable,
    async () => {
      const supplier = await suppliersTable.get(input.supplierId);

      if (!supplier || supplier.tenantId !== input.tenantId) {
        throw new Error("The selected supplier was not found.");
      }

      await ensureOpeningBalanceLedger(
        ledgerTable,
        syncTable,
        auditTable,
        "supplier",
        supplier,
        access.userId,
        now,
      );

      let remainingPaise = input.amountPaise;
      let allocatedPaise = 0;

      const openingAllocation = await allocateOpeningBalance(
        ledgerTable,
        syncTable,
        input.tenantId,
        "supplier",
        input.supplierId,
        remainingPaise,
        now,
      );

      remainingPaise -= openingAllocation;
      allocatedPaise += openingAllocation;

      const supplierPurchases = await purchasesTable
        .where("tenantId")
        .equals(input.tenantId)
        .filter(
          (purchase) =>
            purchase.supplierId === input.supplierId &&
            purchase.status === "completed" &&
            purchase.duePaise > 0,
        )
        .toArray();

      sortOldestFirst(supplierPurchases);

      for (const purchase of supplierPurchases) {
        if (remainingPaise <= 0) break;

        const allocation = Math.min(remainingPaise, purchase.duePaise);
        if (allocation <= 0) continue;

        const updatedPurchase: PurchaseRecord = {
          ...purchase,
          paidPaise: purchase.paidPaise + allocation,
          duePaise: purchase.duePaise - allocation,
          updatedAt: now,
        };

        await purchasesTable.put(updatedPurchase);
        await syncTable.add(
          createSyncEntry(
            input.tenantId,
            "purchase",
            updatedPurchase.id,
            "update",
            updatedPurchase,
            now,
          ),
        );

        allocatedPaise += allocation;
        remainingPaise -= allocation;
      }

      const ledgerRecord: PaymentLedgerRecord = {
        id: createId(),
        tenantId: input.tenantId,
        partyType: "supplier",
        partyId: input.supplierId,
        partyName: supplier.name,
        entryType: "supplier_payment",
        amountPaise: input.amountPaise,
        allocatedPaise,
        advancePaise: remainingPaise,
        paymentMethod: input.paymentMethod,
        notes: input.notes?.trim() ?? "",
        transactionDate: input.transactionDate,
        createdAt: now,
        createdBy: access.userId,
      };

      await ledgerTable.add(ledgerRecord);
      await syncTable.add(
        createSyncEntry(
          input.tenantId,
          "paymentLedger",
          ledgerRecord.id,
          "create",
          ledgerRecord,
          now,
        ),
      );

      const auditRecord = createAuditRecord(
        input.tenantId,
        ledgerRecord.id,
        `Supplier payment recorded: ${input.amountPaise} paise.`,
        access.userId,
        now,
        {
          supplierId: input.supplierId,
          amountPaise: input.amountPaise,
          openingBalanceAllocationPaise: openingAllocation,
          allocatedPaise,
          advancePaise: remainingPaise,
          paymentMethod: input.paymentMethod,
        },
      );

      await auditTable.add(auditRecord);
      await syncTable.add(
        createSyncEntry(
          input.tenantId,
          "auditLog",
          auditRecord.id,
          "create",
          auditRecord,
          now,
        ),
      );

      return ledgerRecord;
    },
  );
}