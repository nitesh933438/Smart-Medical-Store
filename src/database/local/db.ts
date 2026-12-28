
import Dexie, { type Table } from "dexie";

import type {
  AuditLogRecord,
  BatchRecord,
  CustomerRecord,
  ExpenseRecord,
  MedicineRecord,
  PurchaseItemRecord,
  PurchaseRecord,
  SaleItemRecord,
  SaleRecord,
  StockMovementRecord,
  SupplierRecord,
  SyncCheckpointRecord,
  SyncConflictRecord,
  SyncOperation,
  TenantRecord,
} from "../../types/domain";
import type { PaymentAllocationRecord } from "../../types/paymentLedgerTypes";
import type {
  DrugLicenceRecord,
  GstNoteRecord,
  PrescriptionRecord,
  RestrictedRegisterEntry,
} from "../../types/complianceTypes";
import type {
  AccountRecord,
  BankStatementLineRecord,
  JournalEntryRecord,
  ReconciliationHistoryRecord,
  ReconciliationRecord,
} from "../../types/accountingTypes";

export const BATCHES_INDEXES_V12 =
  "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth], [tenantId+medicineId+expiryYear+expiryMonth]";

export const BATCHES_INDEXES_V14 =
  "id, tenantId, medicineId, batchNumber, batchBarcode, status, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+batchBarcode], [tenantId+expiryYear+expiryMonth], [tenantId+medicineId+expiryYear+expiryMonth]";

export const SYNC_QUEUE_INDEXES_V13 =
  "id, tenantId, entity, recordId, operation, status, operationId, nextRetryAt, createdAt, [tenantId+status], [tenantId+operationId], [tenantId+status+nextRetryAt]";

export const PAYMENT_ALLOCATIONS_INDEXES_V13 =
  "id, tenantId, operationId, ledgerEntryId, partyType, partyId, targetType, targetId, createdAt, [tenantId+targetType+targetId], [tenantId+partyType+partyId], [tenantId+ledgerEntryId], [tenantId+operationId]";

export const DRUG_LICENCES_INDEXES_V14 =
  "id, tenantId, licenceNumber, category, status, validUntil, retentionFeeDueDate, [tenantId+status], [tenantId+category]";

export const PRESCRIPTIONS_INDEXES_V14 =
  "id, tenantId, referenceNumber, prescriptionDate, customerId, createdAt, [tenantId+prescriptionDate], [tenantId+referenceNumber], [tenantId+customerId]";

export const RESTRICTED_REGISTER_INDEXES_V14 =
  "id, tenantId, operationId, schedule, saleId, saleDate, medicineId, batchId, prescriptionId, createdAt, [tenantId+schedule+saleDate], [tenantId+saleId], [tenantId+prescriptionId]";

export const GST_NOTES_INDEXES_V14 =
  "id, tenantId, operationId, noteType, noteNumber, financialYear, noteDate, referenceId, returnId, createdAt, [tenantId+noteType+noteDate], [tenantId+financialYear], [tenantId+referenceId]";

export const ACCOUNTS_INDEXES_V15 =
  "id, tenantId, code, group, subType, isActive, [tenantId+code], [tenantId+group], [tenantId+subType]";

export const JOURNAL_ENTRIES_INDEXES_V15 =
  "id, tenantId, operationId, entryNumber, entryDate, financialYear, sourceType, sourceId, status, createdAt, [tenantId+operationId], [tenantId+entryDate], [tenantId+sourceType+sourceId], [tenantId+financialYear], [tenantId+status]";

export const RECONCILIATIONS_INDEXES_V15 =
  "id, tenantId, operationId, accountId, bookType, status, periodStart, periodEnd, [tenantId+accountId], [tenantId+status]";

export const BANK_STATEMENT_LINES_INDEXES_V15 =
  "id, tenantId, reconciliationId, accountId, lineDate, fingerprint, matchStatus, [tenantId+reconciliationId], [tenantId+fingerprint], [tenantId+accountId]";

export const RECONCILIATION_HISTORY_INDEXES_V15 =
  "id, tenantId, reconciliationId, action, createdAt, [tenantId+reconciliationId], [tenantId+createdAt]";

export const SYNC_CHECKPOINTS_INDEXES_V16 =
  "id, tenantId, collection, lastPulledAt, [tenantId+collection]";

export const SYNC_CONFLICTS_INDEXES_V16 =
  "id, tenantId, collection, recordId, status, reason, createdAt, [tenantId+status], [tenantId+collection+recordId]";

export class SmartMedicalDB extends Dexie {
  tenants!: Table<TenantRecord, string>;
  medicines!: Table<MedicineRecord, string>;
  batches!: Table<BatchRecord, string>;
  stockMovements!: Table<StockMovementRecord, string>;
  purchases!: Table<PurchaseRecord, string>;
  purchaseItems!: Table<PurchaseItemRecord, string>;
  suppliers!: Table<SupplierRecord, string>;
  customers!: Table<CustomerRecord, string>;
  sales!: Table<SaleRecord, string>;
  saleItems!: Table<SaleItemRecord, string>;
  expenses!: Table<ExpenseRecord, string>;
  syncQueue!: Table<SyncOperation, string>;
  auditLogs!: Table<AuditLogRecord, string>;
  paymentAllocations!: Table<PaymentAllocationRecord, string>;
  drugLicences!: Table<DrugLicenceRecord, string>;
  prescriptions!: Table<PrescriptionRecord, string>;
  restrictedRegister!: Table<RestrictedRegisterEntry, string>;
  gstNotes!: Table<GstNoteRecord, string>;
  accounts!: Table<AccountRecord, string>;
  journalEntries!: Table<JournalEntryRecord, string>;
  reconciliations!: Table<ReconciliationRecord, string>;
  bankStatementLines!: Table<BankStatementLineRecord, string>;
  reconciliationHistory!: Table<ReconciliationHistoryRecord, string>;
  syncCheckpoints!: Table<SyncCheckpointRecord, string>;
  syncConflicts!: Table<SyncConflictRecord, string>;

  constructor(databaseName = "SmartMedicalStoreDB") {
    super(databaseName);

    this.version(1).stores({
      tenants: "id, name, status, createdAt",
      medicines:
        "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
      batches:
        "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
      stockMovements:
        "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
      syncQueue:
        "id, tenantId, entity, recordId, operation, status, createdAt",
    });

    this.version(2).stores({
      tenants: "id, name, status, createdAt",
      medicines:
        "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
      batches:
        "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
      stockMovements:
        "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
      syncQueue:
        "id, tenantId, entity, recordId, operation, status, createdAt",
    });

    this.version(3).stores({
      tenants: "id, name, status, createdAt",
      medicines:
        "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
      batches:
        "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
      stockMovements:
        "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
      syncQueue:
        "id, tenantId, entity, recordId, operation, status, createdAt",
    });

    this.version(4).stores({
      tenants: "id, name, status, createdAt",
      medicines:
        "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
      batches:
        "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
      stockMovements:
        "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
      syncQueue:
        "id, tenantId, entity, recordId, operation, status, createdAt",
    });

    this.version(5).stores({
      tenants: "id, name, status, createdAt",
      medicines:
        "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
      batches:
        "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
      stockMovements:
        "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
      purchases:
        "id, tenantId, supplierId, invoiceNumber, purchaseDate, status, createdAt, [tenantId+purchaseDate], [tenantId+supplierId]",
      purchaseItems:
        "id, tenantId, purchaseId, medicineId, batchId, createdAt, [tenantId+purchaseId]",
      syncQueue:
        "id, tenantId, entity, recordId, operation, status, createdAt",
    });

    this.version(6).stores({
      tenants: "id, name, status, createdAt",
      medicines:
        "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
      batches:
        "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
      stockMovements:
        "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
      purchases:
        "id, tenantId, supplierId, invoiceNumber, purchaseDate, status, createdAt, [tenantId+purchaseDate], [tenantId+supplierId]",
      purchaseItems:
        "id, tenantId, purchaseId, medicineId, batchId, createdAt, [tenantId+purchaseId]",
      suppliers:
        "id, tenantId, name, phone, email, gstin, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
      syncQueue:
        "id, tenantId, entity, recordId, operation, status, createdAt",
    });

    this.version(7).stores({
      tenants: "id, name, status, createdAt",
      medicines:
        "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
      batches:
        "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
      stockMovements:
        "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
      purchases:
        "id, tenantId, supplierId, invoiceNumber, purchaseDate, status, createdAt, [tenantId+purchaseDate], [tenantId+supplierId]",
      purchaseItems:
        "id, tenantId, purchaseId, medicineId, batchId, createdAt, [tenantId+purchaseId]",
      suppliers:
        "id, tenantId, name, phone, email, gstin, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
      customers:
        "id, tenantId, name, phone, email, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
      syncQueue:
        "id, tenantId, entity, recordId, operation, status, createdAt",
    });

    this.version(8).stores({
      tenants: "id, name, status, createdAt",
      medicines:
        "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
      batches:
        "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
      stockMovements:
        "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
      purchases:
        "id, tenantId, supplierId, invoiceNumber, purchaseDate, status, createdAt, [tenantId+purchaseDate], [tenantId+supplierId]",
      purchaseItems:
        "id, tenantId, purchaseId, medicineId, batchId, createdAt, [tenantId+purchaseId]",
      suppliers:
        "id, tenantId, name, phone, email, gstin, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
      customers:
        "id, tenantId, name, phone, email, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
      sales:
        "id, tenantId, invoiceNumber, customerId, saleDate, status, paymentMethod, createdAt, [tenantId+saleDate], [tenantId+customerId], [tenantId+invoiceNumber]",
      saleItems:
        "id, tenantId, saleId, medicineId, batchId, createdAt, [tenantId+saleId], [tenantId+medicineId]",
      syncQueue:
        "id, tenantId, entity, recordId, operation, status, createdAt",
    });

    this.version(9).stores({
      tenants: "id, name, status, createdAt",
      medicines:
        "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
      batches:
        "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
      stockMovements:
        "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
      purchases:
        "id, tenantId, supplierId, invoiceNumber, purchaseDate, status, createdAt, [tenantId+purchaseDate], [tenantId+supplierId]",
      purchaseItems:
        "id, tenantId, purchaseId, medicineId, batchId, createdAt, [tenantId+purchaseId]",
      suppliers:
        "id, tenantId, name, phone, email, gstin, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
      customers:
        "id, tenantId, name, phone, email, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
      sales:
        "id, tenantId, invoiceNumber, customerId, saleDate, status, paymentMethod, createdAt, [tenantId+saleDate], [tenantId+customerId], [tenantId+invoiceNumber]",
      saleItems:
        "id, tenantId, saleId, medicineId, batchId, createdAt, [tenantId+saleId], [tenantId+medicineId]",
      expenses:
        "id, tenantId, category, expenseDate, paymentMethod, createdAt, [tenantId+expenseDate], [tenantId+category], [tenantId+paymentMethod]",
      syncQueue:
        "id, tenantId, entity, recordId, operation, status, createdAt",
    });


this.version(10).stores({
  tenants: "id, name, status, createdAt",
  medicines:
    "id, tenantId, name, genericName, manufacturer, sku, category, barcode, status, createdAt, updatedAt, [tenantId+name], [tenantId+sku]",
  batches:
    "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth]",
  stockMovements:
    "id, tenantId, medicineId, batchId, type, operationId, createdAt, [tenantId+batchId+createdAt], [tenantId+createdAt]",
  purchases:
    "id, tenantId, supplierId, invoiceNumber, purchaseDate, status, createdAt, [tenantId+purchaseDate], [tenantId+supplierId]",
  purchaseItems:
    "id, tenantId, purchaseId, medicineId, batchId, createdAt, [tenantId+purchaseId]",
  suppliers:
    "id, tenantId, name, phone, email, gstin, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
  customers:
    "id, tenantId, name, phone, email, status, createdAt, updatedAt, [tenantId+name], [tenantId+phone], [tenantId+status]",
  sales:
    "id, tenantId, invoiceNumber, customerId, saleDate, status, paymentMethod, createdAt, [tenantId+saleDate], [tenantId+customerId], [tenantId+invoiceNumber]",
  saleItems:
    "id, tenantId, saleId, medicineId, batchId, createdAt, [tenantId+saleId], [tenantId+medicineId]",
  expenses:
    "id, tenantId, category, expenseDate, paymentMethod, createdAt, [tenantId+expenseDate], [tenantId+category], [tenantId+paymentMethod]",
  auditLogs:
    "id, tenantId, entity, entityId, action, performedBy, createdAt, [tenantId+createdAt], [tenantId+entity+createdAt]",
  syncQueue:
    "id, tenantId, entity, recordId, operation, status, createdAt",
});

// Version 11 is registered in returnsDatabase.ts (salesReturns, salesReturnItems,
// purchaseReturns, purchaseReturnItems, paymentLedger) and inherited automatically
// here because omitted stores are preserved across Dexie upgrades.
// Version 12 adds the compound index required by purchaseService.createPurchase.
this.version(12).stores({
  batches: BATCHES_INDEXES_V12,
});

// Version 13 adds idempotent syncQueue indexes and append-only paymentAllocations
// so completed invoices and paymentLedger entries remain strictly immutable.
this.version(13)
  .stores({
    syncQueue: SYNC_QUEUE_INDEXES_V13,
    paymentAllocations: PAYMENT_ALLOCATIONS_INDEXES_V13,
  })
  .upgrade(async (tx) => {
    const now = Date.now();
    await tx
      .table<SyncOperation>("syncQueue")
      .toCollection()
      .modify((op) => {
        if (!op.operationId) {
          op.operationId = `legacy:${op.id}`;
        }
        if (!op.updatedAt) {
          op.updatedAt = op.createdAt || now;
        }
        if (!op.schemaVersion) {
          op.schemaVersion = 1;
        }
      });
  });

// Version 14 adds Indian pharmacy compliance stores (drugLicences, prescriptions,
// restrictedRegister, gstNotes) and batchBarcode/status indexes on batches.
// All v1-v13 data is preserved unchanged.
this.version(14).stores({
  batches: BATCHES_INDEXES_V14,
  drugLicences: DRUG_LICENCES_INDEXES_V14,
  prescriptions: PRESCRIPTIONS_INDEXES_V14,
  restrictedRegister: RESTRICTED_REGISTER_INDEXES_V14,
  gstNotes: GST_NOTES_INDEXES_V14,
});

// Version 15 adds Phase 4 double-entry accounting (accounts, journalEntries)
// and cash/bank reconciliation (reconciliations, bankStatementLines,
// reconciliationHistory). All v1-v14 data is preserved unchanged.
this.version(15).stores({
  accounts: ACCOUNTS_INDEXES_V15,
  journalEntries: JOURNAL_ENTRIES_INDEXES_V15,
  reconciliations: RECONCILIATIONS_INDEXES_V15,
  bankStatementLines: BANK_STATEMENT_LINES_INDEXES_V15,
  reconciliationHistory: RECONCILIATION_HISTORY_INDEXES_V15,
});

// Version 16 adds per-device inbound sync checkpoints and explicit conflict
// records for multi-device reconciliation. All v1-v15 data is preserved unchanged.
this.version(16).stores({
  syncCheckpoints: SYNC_CHECKPOINTS_INDEXES_V16,
  syncConflicts: SYNC_CONFLICTS_INDEXES_V16,
});


  }
}

export const localDb = new SmartMedicalDB();
