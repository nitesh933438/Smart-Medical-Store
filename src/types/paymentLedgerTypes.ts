import type { PaymentMethod } from "./domain";

export type LedgerPartyType = "customer" | "supplier";

export type LedgerEntryType =
  | "customer_receipt"
  | "supplier_payment"
  | "sales_return_credit"
  | "sales_return_refund"
  | "purchase_return_credit"
  | "customer_opening_balance"
  | "supplier_opening_balance"
  | "customer_opening_adjustment"
  | "supplier_opening_adjustment"
  | "customer_receipt_reversal"
  | "supplier_payment_reversal";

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

export type AllocationTargetType = "sale" | "purchase" | "opening_balance";
export type AllocationDirection = "apply" | "reverse";

/**
 * Immutable append-only record linking a paymentLedger entry to a specific
 * invoice (sale/purchase) or opening balance. Invoice paidPaise/duePaise are
 * derived from the immutable invoice snapshot + returns + allocations.
 */
export interface PaymentAllocationRecord {
  id: string;
  tenantId: string;
  operationId: string;
  ledgerEntryId: string;
  partyType: LedgerPartyType;
  partyId: string;
  targetType: AllocationTargetType;
  targetId: string;
  amountPaise: number;
  direction: AllocationDirection;
  createdAt: number;
  createdBy: string;
  notes?: string;
}

export interface DerivedInvoiceBalance {
  originalTotalPaise: number;
  originalPaidPaise: number;
  originalDuePaise: number;
  returnedPaise: number;
  netTotalPaise: number;
  allocatedPaymentsPaise: number;
  reversedPaymentsPaise: number;
  refundedReturnPaise: number;
  paidPaise: number;
  duePaise: number;
}

export interface DerivedOpeningBalance {
  originalPaise: number;
  increaseAdjustmentsPaise: number;
  decreaseAdjustmentsPaise: number;
  netOpeningPaise: number;
  allocatedPaise: number;
  outstandingPaise: number;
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

export interface ReversePaymentLedgerInput {
  tenantId: string;
  ledgerEntryId: string;
  reason: string;
  transactionDate: string;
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