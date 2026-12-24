import type { PaymentMethod } from "./domain";

export type ReturnStatus = "completed" | "cancelled";

export interface SalesReturnItemRecord {
  id: string;
  tenantId: string;
  returnId: string;
  saleId: string;
  saleItemId: string;
  medicineId: string;
  batchId: string;
  medicineName: string;
  batchNumber: string;
  quantity: number;
  unitPricePaise: number;
  returnAmountPaise: number;
  restockable: boolean;
  createdAt: number;
}

export interface SalesReturnRecord {
  id: string;
  tenantId: string;
  saleId: string;
  invoiceNumber: string;
  customerId?: string;
  customerName: string;
  returnDate: string;
  items: SalesReturnItemRecord[];
  totalReturnPaise: number;
  refundMethod: PaymentMethod;
  status: ReturnStatus;
  reason: string;
  notes: string;
  createdAt: number;
  createdBy: string;
}

export interface PurchaseReturnItemRecord {
  id: string;
  tenantId: string;
  returnId: string;
  purchaseId: string;
  purchaseItemId: string;
  medicineId: string;
  batchId: string;
  medicineName: string;
  batchNumber: string;
  quantity: number;
  purchasePricePaise: number;
  returnAmountPaise: number;
  createdAt: number;
}

export interface PurchaseReturnRecord {
  id: string;
  tenantId: string;
  purchaseId: string;
  invoiceNumber: string;
  supplierId: string;
  supplierName: string;
  returnDate: string;
  items: PurchaseReturnItemRecord[];
  totalReturnPaise: number;
  status: ReturnStatus;
  reason: string;
  notes: string;
  createdAt: number;
  createdBy: string;
}

export interface CreateSalesReturnItemInput {
  saleItemId: string;
  quantity: number;
  restockable: boolean;
}

export interface CreateSalesReturnInput {
  tenantId: string;
  saleId: string;
  returnDate: string;
  items: CreateSalesReturnItemInput[];
  refundMethod?: PaymentMethod;
  reason?: string;
  notes?: string;
  createdBy: string;
}

export interface CreatePurchaseReturnItemInput {
  purchaseItemId: string;
  quantity: number;
}

export interface CreatePurchaseReturnInput {
  tenantId: string;
  purchaseId: string;
  returnDate: string;
  items: CreatePurchaseReturnItemInput[];
  reason?: string;
  notes?: string;
  createdBy: string;
}