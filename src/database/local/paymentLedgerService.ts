import "./returnsDatabase";

import type { Table } from "dexie";

import { localDb } from "./db";
import {
  deriveOpeningBalance,
  derivePurchaseBalance,
  deriveSaleBalance,
  openingBalanceReferenceId,
  openingBalanceTargetId,
} from "./accountingService";
import { postPaymentLedgerJournalInTx } from "./accountingEngine";
import { buildSyncOperation } from "./syncQueueService";
import { assertPermission, assertTenantAccess } from "./serviceAccess";
import {
  canRecordCustomerPayment,
  canRecordSupplierPayment,
  canViewSupplierLedger,
} from "../../app/permissions";

import type {
  AuditAction,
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
  PaymentAllocationRecord,
  PaymentLedgerRecord,
  ReversePaymentLedgerInput,
} from "../../types/paymentLedgerTypes";

import type {
  PurchaseReturnRecord,
  SalesReturnRecord,
} from "../../types/returnsTypes";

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

function createAuditRecord(
  tenantId: string,
  entityId: string,
  action: AuditAction,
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
    action,
    description,
    performedBy: userId,
    performedByName: userId,
    createdAt: now,
    metadata,
  };
}

function sortOldestFirst<T extends { createdAt?: number }>(records: T[]): void {
  records.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

function getOpeningEntryType(
  partyType: LedgerPartyType,
): "customer_opening_balance" | "supplier_opening_balance" {
  return partyType === "customer"
    ? "customer_opening_balance"
    : "supplier_opening_balance";
}

function getOpeningAdjustmentType(
  partyType: LedgerPartyType,
): "customer_opening_adjustment" | "supplier_opening_adjustment" {
  return partyType === "customer"
    ? "customer_opening_adjustment"
    : "supplier_opening_adjustment";
}

type OpeningParty = CustomerRecord | SupplierRecord;

/**
 * Ensures an immutable opening balance entry exists if a legacy party has a
 * non-zero `openingBalancePaise`. Never mutates existing paymentLedger rows:
 * any discrepancy vs legacy party field is recorded as an append-only opening
 * balance adjustment entry.
 */
async function ensureOpeningBalanceLedger(
  ledgerTable: Table<PaymentLedgerRecord>,
  allocationsTable: Table<PaymentAllocationRecord>,
  syncTable: Table<SyncOperation>,
  auditTable: Table<AuditLogRecord>,
  partyType: LedgerPartyType,
  party: OpeningParty,
  userId: string,
  now: number,
): Promise<void> {
  const referenceId = openingBalanceReferenceId(partyType, party.id);
  const entryType = getOpeningEntryType(partyType);

  const partyLedger = await ledgerTable
    .where("[tenantId+partyType+partyId]")
    .equals([party.tenantId, partyType, party.id])
    .toArray();

  const existingOpening = partyLedger.find(
    (record) =>
      record.entryType === entryType &&
      record.referenceId === referenceId,
  );

  const legacyAmount = party.openingBalancePaise ?? 0;

  if (!Number.isSafeInteger(legacyAmount) || legacyAmount < 0) {
    throw new Error("The party opening balance contains an invalid amount.");
  }

  if (existingOpening) {
    const existingAllocations = await allocationsTable
      .where("[tenantId+partyType+partyId]")
      .equals([party.tenantId, partyType, party.id])
      .toArray();

    const derived = deriveOpeningBalance(
      partyType,
      party.id,
      partyLedger,
      existingAllocations,
      legacyAmount,
    );

    if (legacyAmount < derived.allocatedPaise) {
      throw new Error(
        "Opening balance cannot be lower than the amount already adjusted through payments.",
      );
    }

    const delta = legacyAmount - derived.netOpeningPaise;
    if (delta === 0) return;

    const adjRecord: PaymentLedgerRecord = {
      id: createId(),
      tenantId: party.tenantId,
      partyType,
      partyId: party.id,
      partyName: party.name,
      entryType: getOpeningAdjustmentType(partyType),
      amountPaise: Math.abs(delta),
      allocatedPaise: 0,
      advancePaise: 0,
      paymentMethod: "credit",
      referenceId: `opening_adj:${delta > 0 ? "inc" : "dec"}:${party.id}:${now}`,
      referenceNumber: "OPENING ADJ",
      notes: `${partyType === "customer" ? "Customer" : "Supplier"} opening balance adjusted (${delta > 0 ? "+" : "-"}${Math.abs(delta)} paise)`,
      transactionDate: getLocalDate(now),
      createdAt: now,
      createdBy: userId,
    };

    await ledgerTable.add(adjRecord);
    await syncTable.add(
      buildSyncOperation({
        tenantId: party.tenantId,
        entity: "paymentLedger",
        recordId: adjRecord.id,
        operation: "create",
        payload: adjRecord,
        actorId: userId,
        createdAt: now,
      }),
    );

    const auditRecord = createAuditRecord(
      party.tenantId,
      adjRecord.id,
      "opening_balance",
      `${partyType === "customer" ? "Customer" : "Supplier"} opening balance adjusted for ${party.name} via immutable entry.`,
      userId,
      now,
      {
        partyType,
        partyId: party.id,
        previousOpeningPaise: derived.netOpeningPaise,
        newOpeningPaise: legacyAmount,
        deltaPaise: delta,
      },
    );

    await auditTable.add(auditRecord);
    await syncTable.add(
      buildSyncOperation({
        tenantId: party.tenantId,
        entity: "auditLog",
        recordId: auditRecord.id,
        operation: "create",
        payload: auditRecord,
        actorId: userId,
        createdAt: now,
      }),
    );
    await postPaymentLedgerJournalInTx({
      entry: adjRecord,
      actorId: userId,
      queueSync: true,
    });
    return;
  }

  if (legacyAmount === 0) return;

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
    buildSyncOperation({
      tenantId: party.tenantId,
      entity: "paymentLedger",
      recordId: ledgerRecord.id,
      operation: "create",
      payload: ledgerRecord,
      actorId: userId,
      createdAt: now,
    }),
  );

  const auditRecord = createAuditRecord(
    party.tenantId,
    ledgerRecord.id,
    "opening_balance",
    `${partyType === "customer" ? "Customer" : "Supplier"} legacy opening balance migrated for ${party.name}.`,
    userId,
    now,
    {
      partyType,
      partyId: party.id,
      amountPaise: legacyAmount,
      referenceId,
      migration: "legacy_opening_balance",
    },
  );

  await auditTable.add(auditRecord);
  await syncTable.add(
    buildSyncOperation({
      tenantId: party.tenantId,
      entity: "auditLog",
      recordId: auditRecord.id,
      operation: "create",
      payload: auditRecord,
      actorId: userId,
      createdAt: now,
    }),
  );
  await postPaymentLedgerJournalInTx({
    entry: ledgerRecord,
    actorId: userId,
    queueSync: true,
  });
}

/**
 * Computes how much of a payment can be allocated to a party's opening balance
 * purely from immutable records (without mutating the opening ledger entry).
 */
async function computeOpeningAllocationAmount(
  ledgerTable: Table<PaymentLedgerRecord>,
  allocationsTable: Table<PaymentAllocationRecord>,
  tenantId: string,
  partyType: LedgerPartyType,
  party: OpeningParty,
  remainingPaise: number,
): Promise<number> {
  if (remainingPaise <= 0) return 0;

  const [partyLedger, partyAllocations] = await Promise.all([
    ledgerTable
      .where("[tenantId+partyType+partyId]")
      .equals([tenantId, partyType, party.id])
      .toArray(),
    allocationsTable
      .where("[tenantId+partyType+partyId]")
      .equals([tenantId, partyType, party.id])
      .toArray(),
  ]);

  const derived = deriveOpeningBalance(
    partyType,
    party.id,
    partyLedger,
    partyAllocations,
    party.openingBalancePaise ?? 0,
  );

  return Math.min(remainingPaise, derived.outstandingPaise);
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
    const dateDifference = b.transactionDate.localeCompare(a.transactionDate);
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
    const dateDifference = a.transactionDate.localeCompare(b.transactionDate);
    return dateDifference || a.createdAt - b.createdAt;
  });
}

export async function getPaymentAllocations(
  tenantId: string,
  ledgerEntryId?: string,
): Promise<PaymentAllocationRecord[]> {
  const access = assertTenantAccess(tenantId, "Payment Ledger", "view");
  const allowSuppliers = canViewSupplierLedger(access.role);

  const rows = ledgerEntryId
    ? await localDb.paymentAllocations
        .where("[tenantId+ledgerEntryId]")
        .equals([tenantId, ledgerEntryId])
        .toArray()
    : await localDb.paymentAllocations
        .where("tenantId")
        .equals(tenantId)
        .toArray();

  return allowSuppliers
    ? rows
    : rows.filter((row) => row.partyType === "customer");
}

export async function getPaymentLedgerSummary(
  tenantId: string,
): Promise<LedgerSummary> {
  const access = assertTenantAccess(tenantId, "Payment Ledger", "view");
  const allowSuppliers = canViewSupplierLedger(access.role);

  const [
    rawRecords,
    allocations,
    sales,
    salesReturns,
    purchases,
    purchaseReturns,
    customers,
    suppliers,
  ] = await Promise.all([
    localDb.table<PaymentLedgerRecord>("paymentLedger")
      .where("tenantId").equals(tenantId).toArray(),
    localDb.paymentAllocations.where("tenantId").equals(tenantId).toArray(),
    localDb.sales.where("tenantId").equals(tenantId).toArray(),
    localDb.table<SalesReturnRecord>("salesReturns")
      .where("tenantId").equals(tenantId).toArray(),
    allowSuppliers
      ? localDb.purchases.where("tenantId").equals(tenantId).toArray()
      : Promise.resolve([]),
    allowSuppliers
      ? localDb.table<PurchaseReturnRecord>("purchaseReturns")
          .where("tenantId").equals(tenantId).toArray()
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
    } else if (record.entryType === "customer_receipt_reversal") {
      summary.totalCustomerReceiptsPaise = Math.max(
        0,
        summary.totalCustomerReceiptsPaise - record.amountPaise,
      );
      summary.totalCustomerAdvancePaise = Math.max(
        0,
        summary.totalCustomerAdvancePaise - record.advancePaise,
      );
    } else if (record.entryType === "supplier_payment") {
      summary.totalSupplierPaymentsPaise += record.amountPaise;
      summary.totalSupplierAdvancePaise += record.advancePaise;
    } else if (record.entryType === "supplier_payment_reversal") {
      summary.totalSupplierPaymentsPaise = Math.max(
        0,
        summary.totalSupplierPaymentsPaise - record.amountPaise,
      );
      summary.totalSupplierAdvancePaise = Math.max(
        0,
        summary.totalSupplierAdvancePaise - record.advancePaise,
      );
    } else if (record.entryType === "sales_return_credit") {
      summary.totalCustomerAdvancePaise += record.advancePaise;
    } else if (record.entryType === "purchase_return_credit") {
      summary.totalSupplierAdvancePaise += record.advancePaise;
    }
  }

  for (const customer of customers) {
    const derived = deriveOpeningBalance(
      "customer",
      customer.id,
      records,
      allocations,
      customer.openingBalancePaise ?? 0,
    );
    summary.customerOpeningBalancePaise += derived.outstandingPaise;
  }

  for (const supplier of suppliers) {
    const derived = deriveOpeningBalance(
      "supplier",
      supplier.id,
      records,
      allocations,
      supplier.openingBalancePaise ?? 0,
    );
    summary.supplierOpeningBalancePaise += derived.outstandingPaise;
  }

  for (const sale of sales) {
    if (sale.status === "completed") {
      const balance = deriveSaleBalance(sale, salesReturns, allocations);
      summary.customerInvoiceDuePaise += balance.duePaise;
    }
  }

  for (const purchase of purchases) {
    if (purchase.status === "completed") {
      const balance = derivePurchaseBalance(purchase, purchaseReturns, allocations);
      summary.supplierInvoiceDuePaise += balance.duePaise;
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
  const returnsTable = localDb.table<SalesReturnRecord>("salesReturns");
  const ledgerTable = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const allocationsTable = localDb.paymentAllocations;
  const customersTable = localDb.table<CustomerRecord>("customers");
  const syncTable = localDb.table<SyncOperation>("syncQueue");
  const auditTable = localDb.table<AuditLogRecord>("auditLogs");

  const now = Date.now();
  const ledgerId = createId();

  return localDb.transaction(
    "rw",
    [
      salesTable,
      returnsTable,
      ledgerTable,
      allocationsTable,
      customersTable,
      syncTable,
      auditTable,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const customer = await customersTable.get(input.customerId);

      if (!customer || customer.tenantId !== input.tenantId) {
        throw new Error("The selected customer was not found.");
      }

      await ensureOpeningBalanceLedger(
        ledgerTable,
        allocationsTable,
        syncTable,
        auditTable,
        "customer",
        customer,
        access.userId,
        now,
      );

      let remainingPaise = input.amountPaise;
      let allocatedPaise = 0;
      const newAllocations: PaymentAllocationRecord[] = [];

      const openingAllocation = await computeOpeningAllocationAmount(
        ledgerTable,
        allocationsTable,
        input.tenantId,
        "customer",
        customer,
        remainingPaise,
      );

      if (openingAllocation > 0) {
        newAllocations.push({
          id: createId(),
          tenantId: input.tenantId,
          operationId: createId(),
          ledgerEntryId: ledgerId,
          partyType: "customer",
          partyId: customer.id,
          targetType: "opening_balance",
          targetId: openingBalanceTargetId("customer", customer.id),
          amountPaise: openingAllocation,
          direction: "apply",
          createdAt: now,
          createdBy: access.userId,
          notes: "Applied to customer opening balance",
        });
        remainingPaise -= openingAllocation;
        allocatedPaise += openingAllocation;
      }

      const [customerSales, tenantReturns, customerAllocations] = await Promise.all([
        salesTable
          .where("tenantId")
          .equals(input.tenantId)
          .filter(
            (sale) =>
              sale.customerId === input.customerId &&
              sale.status === "completed",
          )
          .toArray(),
        returnsTable.where("tenantId").equals(input.tenantId).toArray(),
        allocationsTable
          .where("[tenantId+partyType+partyId]")
          .equals([input.tenantId, "customer", input.customerId])
          .toArray(),
      ]);

      sortOldestFirst(customerSales);

      // Completed sale records are strictly immutable: record append-only
      // PaymentAllocationRecord rows instead of mutating sale paidPaise/duePaise.
      for (const sale of customerSales) {
        if (remainingPaise <= 0) break;

        const derived = deriveSaleBalance(
          sale,
          tenantReturns,
          customerAllocations,
        );
        if (derived.duePaise <= 0) continue;

        const allocation = Math.min(remainingPaise, derived.duePaise);
        if (allocation <= 0) continue;

        newAllocations.push({
          id: createId(),
          tenantId: input.tenantId,
          operationId: createId(),
          ledgerEntryId: ledgerId,
          partyType: "customer",
          partyId: customer.id,
          targetType: "sale",
          targetId: sale.id,
          amountPaise: allocation,
          direction: "apply",
          createdAt: now,
          createdBy: access.userId,
          notes: `Applied to sale invoice ${sale.invoiceNumber}`,
        });

        allocatedPaise += allocation;
        remainingPaise -= allocation;
      }

      const ledgerRecord: PaymentLedgerRecord = {
        id: ledgerId,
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
        buildSyncOperation({
          tenantId: input.tenantId,
          entity: "paymentLedger",
          recordId: ledgerRecord.id,
          operation: "create",
          payload: ledgerRecord,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      if (newAllocations.length > 0) {
        await allocationsTable.bulkAdd(newAllocations);
        for (const alloc of newAllocations) {
          await syncTable.add(
            buildSyncOperation({
              tenantId: input.tenantId,
              entity: "paymentAllocation",
              recordId: alloc.id,
              operation: "create",
              payload: alloc,
              operationId: alloc.operationId,
              actorId: access.userId,
              createdAt: now,
            }),
          );
        }
      }

      const auditRecord = createAuditRecord(
        input.tenantId,
        ledgerRecord.id,
        "payment",
        `Customer payment received: ${input.amountPaise} paise.`,
        access.userId,
        now,
        {
          customerId: input.customerId,
          amountPaise: input.amountPaise,
          openingBalanceAllocationPaise: openingAllocation,
          allocatedPaise,
          advancePaise: remainingPaise,
          allocationCount: newAllocations.length,
          paymentMethod: input.paymentMethod,
        },
      );

      await auditTable.add(auditRecord);
      await syncTable.add(
        buildSyncOperation({
          tenantId: input.tenantId,
          entity: "auditLog",
          recordId: auditRecord.id,
          operation: "create",
          payload: auditRecord,
          actorId: access.userId,
          createdAt: now,
        }),
      );
      await postPaymentLedgerJournalInTx({
        entry: ledgerRecord,
        actorId: access.userId,
        queueSync: true,
      });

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
  const returnsTable = localDb.table<PurchaseReturnRecord>("purchaseReturns");
  const ledgerTable = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const allocationsTable = localDb.paymentAllocations;
  const suppliersTable = localDb.table<SupplierRecord>("suppliers");
  const syncTable = localDb.table<SyncOperation>("syncQueue");
  const auditTable = localDb.table<AuditLogRecord>("auditLogs");

  const now = Date.now();
  const ledgerId = createId();

  return localDb.transaction(
    "rw",
    [
      purchasesTable,
      returnsTable,
      ledgerTable,
      allocationsTable,
      suppliersTable,
      syncTable,
      auditTable,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const supplier = await suppliersTable.get(input.supplierId);

      if (!supplier || supplier.tenantId !== input.tenantId) {
        throw new Error("The selected supplier was not found.");
      }

      await ensureOpeningBalanceLedger(
        ledgerTable,
        allocationsTable,
        syncTable,
        auditTable,
        "supplier",
        supplier,
        access.userId,
        now,
      );

      let remainingPaise = input.amountPaise;
      let allocatedPaise = 0;
      const newAllocations: PaymentAllocationRecord[] = [];

      const openingAllocation = await computeOpeningAllocationAmount(
        ledgerTable,
        allocationsTable,
        input.tenantId,
        "supplier",
        supplier,
        remainingPaise,
      );

      if (openingAllocation > 0) {
        newAllocations.push({
          id: createId(),
          tenantId: input.tenantId,
          operationId: createId(),
          ledgerEntryId: ledgerId,
          partyType: "supplier",
          partyId: supplier.id,
          targetType: "opening_balance",
          targetId: openingBalanceTargetId("supplier", supplier.id),
          amountPaise: openingAllocation,
          direction: "apply",
          createdAt: now,
          createdBy: access.userId,
          notes: "Applied to supplier opening balance",
        });
        remainingPaise -= openingAllocation;
        allocatedPaise += openingAllocation;
      }

      const [supplierPurchases, tenantReturns, supplierAllocations] =
        await Promise.all([
          purchasesTable
            .where("tenantId")
            .equals(input.tenantId)
            .filter(
              (purchase) =>
                purchase.supplierId === input.supplierId &&
                purchase.status === "completed",
            )
            .toArray(),
          returnsTable.where("tenantId").equals(input.tenantId).toArray(),
          allocationsTable
            .where("[tenantId+partyType+partyId]")
            .equals([input.tenantId, "supplier", input.supplierId])
            .toArray(),
        ]);

      sortOldestFirst(supplierPurchases);

      // Completed purchase records are strictly immutable: record append-only
      // PaymentAllocationRecord rows instead of mutating purchase paidPaise/duePaise.
      for (const purchase of supplierPurchases) {
        if (remainingPaise <= 0) break;

        const derived = derivePurchaseBalance(
          purchase,
          tenantReturns,
          supplierAllocations,
        );
        if (derived.duePaise <= 0) continue;

        const allocation = Math.min(remainingPaise, derived.duePaise);
        if (allocation <= 0) continue;

        newAllocations.push({
          id: createId(),
          tenantId: input.tenantId,
          operationId: createId(),
          ledgerEntryId: ledgerId,
          partyType: "supplier",
          partyId: supplier.id,
          targetType: "purchase",
          targetId: purchase.id,
          amountPaise: allocation,
          direction: "apply",
          createdAt: now,
          createdBy: access.userId,
          notes: `Applied to purchase invoice ${purchase.invoiceNumber}`,
        });

        allocatedPaise += allocation;
        remainingPaise -= allocation;
      }

      const ledgerRecord: PaymentLedgerRecord = {
        id: ledgerId,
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
        buildSyncOperation({
          tenantId: input.tenantId,
          entity: "paymentLedger",
          recordId: ledgerRecord.id,
          operation: "create",
          payload: ledgerRecord,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      if (newAllocations.length > 0) {
        await allocationsTable.bulkAdd(newAllocations);
        for (const alloc of newAllocations) {
          await syncTable.add(
            buildSyncOperation({
              tenantId: input.tenantId,
              entity: "paymentAllocation",
              recordId: alloc.id,
              operation: "create",
              payload: alloc,
              operationId: alloc.operationId,
              actorId: access.userId,
              createdAt: now,
            }),
          );
        }
      }

      const auditRecord = createAuditRecord(
        input.tenantId,
        ledgerRecord.id,
        "payment",
        `Supplier payment recorded: ${input.amountPaise} paise.`,
        access.userId,
        now,
        {
          supplierId: input.supplierId,
          amountPaise: input.amountPaise,
          openingBalanceAllocationPaise: openingAllocation,
          allocatedPaise,
          advancePaise: remainingPaise,
          allocationCount: newAllocations.length,
          paymentMethod: input.paymentMethod,
        },
      );

      await auditTable.add(auditRecord);
      await syncTable.add(
        buildSyncOperation({
          tenantId: input.tenantId,
          entity: "auditLog",
          recordId: auditRecord.id,
          operation: "create",
          payload: auditRecord,
          actorId: access.userId,
          createdAt: now,
        }),
      );
      await postPaymentLedgerJournalInTx({
        entry: ledgerRecord,
        actorId: access.userId,
        queueSync: true,
      });

      return ledgerRecord;
    },
  );
}

/**
 * Reverses a customer receipt or supplier payment strictly via append-only
 * compensating records (never edits or deletes the original ledger entry or
 * allocations). Prevents double-reversal.
 */
export async function reversePaymentLedgerEntry(
  input: ReversePaymentLedgerInput,
): Promise<PaymentLedgerRecord> {
  const access = assertTenantAccess(
    input.tenantId,
    "Payment Ledger",
    "manage",
  );
  assertPermission(
    access.role === "owner" ||
      access.role === "manager" ||
      access.role === "accountant",
    "Only owner, manager, or accountant can reverse payment ledger entries.",
  );

  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the reversal actor.");
  }

  const reason = input.reason.trim();
  if (!reason) {
    throw new Error("A reason is required to reverse a payment entry.");
  }

  validateDate(input.transactionDate);

  const ledgerTable = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const allocationsTable = localDb.paymentAllocations;
  const syncTable = localDb.table<SyncOperation>("syncQueue");
  const auditTable = localDb.table<AuditLogRecord>("auditLogs");

  const now = Date.now();
  const reversalId = createId();
  const reversalRef = `reversal:${input.ledgerEntryId}`;

  return localDb.transaction(
    "rw",
    [
      ledgerTable,
      allocationsTable,
      syncTable,
      auditTable,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const original = await ledgerTable.get(input.ledgerEntryId);
      if (!original || original.tenantId !== input.tenantId) {
        throw new Error("Original payment ledger entry not found.");
      }

      if (
        original.entryType !== "customer_receipt" &&
        original.entryType !== "supplier_payment"
      ) {
        throw new Error(
          "Only customer receipts and supplier payments can be reversed.",
        );
      }

      const existingReversal = await ledgerTable
        .where("[tenantId+referenceId]")
        .equals([input.tenantId, reversalRef])
        .first();

      if (existingReversal) {
        throw new Error("This payment ledger entry has already been reversed.");
      }

      const originalAllocations = await allocationsTable
        .where("[tenantId+ledgerEntryId]")
        .equals([input.tenantId, original.id])
        .toArray();

      const reversalAllocations: PaymentAllocationRecord[] = originalAllocations
        .filter((alloc) => alloc.direction === "apply")
        .map((alloc) => ({
          id: createId(),
          tenantId: input.tenantId,
          operationId: createId(),
          ledgerEntryId: reversalId,
          partyType: alloc.partyType,
          partyId: alloc.partyId,
          targetType: alloc.targetType,
          targetId: alloc.targetId,
          amountPaise: alloc.amountPaise,
          direction: "reverse",
          createdAt: now,
          createdBy: access.userId,
          notes: `Reversal of allocation ${alloc.id}: ${reason}`,
        }));

      const reversalRecord: PaymentLedgerRecord = {
        id: reversalId,
        tenantId: input.tenantId,
        partyType: original.partyType,
        partyId: original.partyId,
        partyName: original.partyName,
        entryType:
          original.entryType === "customer_receipt"
            ? "customer_receipt_reversal"
            : "supplier_payment_reversal",
        amountPaise: original.amountPaise,
        allocatedPaise: original.allocatedPaise,
        advancePaise: original.advancePaise,
        paymentMethod: original.paymentMethod,
        referenceId: reversalRef,
        referenceNumber: original.referenceNumber || original.id.slice(0, 8),
        notes: `Reversal: ${reason}`,
        transactionDate: input.transactionDate,
        createdAt: now,
        createdBy: access.userId,
      };

      await ledgerTable.add(reversalRecord);
      await syncTable.add(
        buildSyncOperation({
          tenantId: input.tenantId,
          entity: "paymentLedger",
          recordId: reversalRecord.id,
          operation: "create",
          payload: reversalRecord,
          actorId: access.userId,
          createdAt: now,
        }),
      );

      if (reversalAllocations.length > 0) {
        await allocationsTable.bulkAdd(reversalAllocations);
        for (const alloc of reversalAllocations) {
          await syncTable.add(
            buildSyncOperation({
              tenantId: input.tenantId,
              entity: "paymentAllocation",
              recordId: alloc.id,
              operation: "create",
              payload: alloc,
              operationId: alloc.operationId,
              actorId: access.userId,
              createdAt: now,
            }),
          );
        }
      }

      const auditRecord = createAuditRecord(
        input.tenantId,
        reversalRecord.id,
        "reversal",
        `Reversed ${original.entryType} (${original.amountPaise} paise): ${reason}`,
        access.userId,
        now,
        {
          reversedLedgerEntryId: original.id,
          partyType: original.partyType,
          partyId: original.partyId,
          amountPaise: original.amountPaise,
          reversedAllocationCount: reversalAllocations.length,
          reason,
        },
      );

      await auditTable.add(auditRecord);
      await syncTable.add(
        buildSyncOperation({
          tenantId: input.tenantId,
          entity: "auditLog",
          recordId: auditRecord.id,
          operation: "create",
          payload: auditRecord,
          actorId: access.userId,
          createdAt: now,
        }),
      );
      await postPaymentLedgerJournalInTx({
        entry: reversalRecord,
        actorId: access.userId,
        queueSync: true,
      });

      return reversalRecord;
    },
  );
}