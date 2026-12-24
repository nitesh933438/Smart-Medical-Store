import type { PaymentMethod } from "./domain";

export type LedgerPartyType = "customer" | "supplier";

export type LedgerEntryType =
  | "customer_receipt"
  | "supplier_payment"
  | "sales_return_credit"
  | "sales_return_refund"
  | "purchase_return_credit"
  | "customer_opening_balance"
  | "supplier_opening_balance";

export interface PaymentLedgerRecord {
  id: string;
  tenantId: string;
  partyType: LedgerPartyType;
  partyId: string;
  partyName: string;
  entryType: LedgerEntryType;
  amountPaise: number;
  allocatedPaise: number;
  advancePaise: number;
  paymentMethod: PaymentMethod;
  referenceId?: string;
  referenceNumber?: string;
  notes: string;
  transactionDate: string;
  createdAt: number;
  createdBy: string;
}

export interface CreateCustomerReceiptInput {
  tenantId: string;
  customerId: string;
  amountPaise: number;
  paymentMethod: Exclude<PaymentMethod, "credit">;
  transactionDate: string;
  notes?: string;
  createdBy: string;
}

export interface CreateSupplierPaymentInput {
  tenantId: string;
  supplierId: string;
  amountPaise: number;
  paymentMethod: Exclude<PaymentMethod, "credit">;
  transactionDate: string;
  notes?: string;
  createdBy: string;
}

export interface SetOpeningBalanceInput {
  tenantId: string;
  partyId: string;
  partyName: string;
  openingBalancePaise: number;
  createdBy: string;
}

export interface LedgerSummary {
  totalCustomerReceiptsPaise: number;
  totalSupplierPaymentsPaise: number;
  totalCustomerAdvancePaise: number;
  totalSupplierAdvancePaise: number;
  customerOpeningBalancePaise: number;
  supplierOpeningBalancePaise: number;
  customerInvoiceDuePaise: number;
  supplierInvoiceDuePaise: number;
  customerOutstandingPaise: number;
  supplierPayablePaise: number;
  entryCount: number;
}