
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
  SyncOperation,
  TenantRecord,
} from "../../types/domain";

export const BATCHES_INDEXES_V12 =
  "id, tenantId, medicineId, batchNumber, expiryYear, expiryMonth, quantity, [tenantId+medicineId], [tenantId+expiryYear+expiryMonth], [tenantId+medicineId+expiryYear+expiryMonth]";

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


  }
}

export const localDb = new SmartMedicalDB();
