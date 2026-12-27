import { localDb } from "./db";

localDb.version(11).stores({
  salesReturns:
    "id, tenantId, saleId, invoiceNumber, customerId, returnDate, status, createdAt, [tenantId+saleId], [tenantId+returnDate]",

  salesReturnItems:
    "id, tenantId, returnId, saleId, saleItemId, medicineId, batchId, createdAt, [tenantId+saleItemId], [tenantId+returnId]",

  purchaseReturns:
    "id, tenantId, purchaseId, invoiceNumber, supplierId, returnDate, status, createdAt, [tenantId+purchaseId], [tenantId+returnDate]",

  purchaseReturnItems:
    "id, tenantId, returnId, purchaseId, purchaseItemId, medicineId, batchId, createdAt, [tenantId+purchaseItemId], [tenantId+returnId]",

  paymentLedger:
    "id, tenantId, partyType, partyId, entryType, referenceId, transactionDate, createdAt, [tenantId+partyType+partyId], [tenantId+transactionDate], [tenantId+referenceId]",
});