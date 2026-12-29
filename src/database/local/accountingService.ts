import "./returnsDatabase";
import { localDb } from "./db";
import type {
  BatchRecord,
  PurchaseRecord,
  SaleRecord,
  StockMovementRecord,
} from "../../types/domain";
import type {
  DerivedInvoiceBalance,
  DerivedOpeningBalance,
  LedgerPartyType,
  PaymentAllocationRecord,
  PaymentLedgerRecord,
} from "../../types/paymentLedgerTypes";
import type {
  PurchaseReturnRecord,
  SalesReturnRecord,
} from "../../types/returnsTypes";

export function openingBalanceTargetId(
  partyType: LedgerPartyType,
  partyId: string,
): string {
  return `opening:${partyType}:${partyId}`;
}

export function openingBalanceReferenceId(
  partyType: LedgerPartyType,
  partyId: string,
): string {
  return `opening:${partyType}:${partyId}`;
}

function assertSafeNonNegInt(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a valid non-negative integer in paise.`);
  }
  return value;
}

/**
 * Pure integer-paise derivation of a sale invoice's current paid/due/net
 * balance from its immutable creation snapshot + completed sales returns +
 * append-only payment allocations.
 */
export function deriveSaleBalance(
  sale: Pick<SaleRecord, "id" | "totalPaise" | "paidPaise" | "duePaise">,
  returns: Array<
    Pick<SalesReturnRecord, "saleId" | "totalReturnPaise" | "status" | "createdAt"> & {
      id?: string;
    }
  >,
  allocations: Array<
    Pick<
      PaymentAllocationRecord,
      "targetType" | "targetId" | "amountPaise" | "direction" | "createdAt"
    > & { id?: string }
  >,
): DerivedInvoiceBalance {
  const originalTotalPaise = assertSafeNonNegInt(sale.totalPaise, "Sale total");
  const originalPaidPaise = assertSafeNonNegInt(sale.paidPaise, "Sale paid amount");
  const originalDuePaise = assertSafeNonNegInt(sale.duePaise, "Sale due amount");

  type BalanceEvent =
    | { kind: "return"; createdAt: number; id: string; amountPaise: number }
    | {
        kind: "allocation";
        createdAt: number;
        id: string;
        amountPaise: number;
        direction: "apply" | "reverse";
      };

  const events: BalanceEvent[] = [];

  for (const ret of returns) {
    if (ret.saleId !== sale.id || ret.status !== "completed") continue;
    events.push({
      kind: "return",
      createdAt: ret.createdAt,
      id: ret.id ?? "",
      amountPaise: assertSafeNonNegInt(ret.totalReturnPaise, "Sales return amount"),
    });
  }

  for (const alloc of allocations) {
    if (alloc.targetType !== "sale" || alloc.targetId !== sale.id) continue;
    events.push({
      kind: "allocation",
      createdAt: alloc.createdAt,
      id: alloc.id ?? "",
      amountPaise: assertSafeNonNegInt(alloc.amountPaise, "Payment allocation"),
      direction: alloc.direction,
    });
  }

  events.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

  let paidPaise = originalPaidPaise;
  let duePaise = originalDuePaise;
  let returnedPaise = 0;
  let allocatedPaymentsPaise = 0;
  let reversedPaymentsPaise = 0;
  let refundedReturnPaise = 0;

  for (const event of events) {
    if (event.kind === "return") {
      returnedPaise += event.amountPaise;
      const dueReduction = Math.min(duePaise, event.amountPaise);
      const refund = event.amountPaise - dueReduction;
      duePaise -= dueReduction;
      const actualRefund = Math.min(paidPaise, refund);
      paidPaise -= actualRefund;
      refundedReturnPaise += actualRefund;
    } else if (event.direction === "apply") {
      const applied = Math.min(duePaise, event.amountPaise);
      duePaise -= applied;
      paidPaise += applied;
      allocatedPaymentsPaise += applied;
    } else {
      const settledBaselinePaise = originalPaidPaise + originalDuePaise;
      const netTotalSoFar = Math.max(0, settledBaselinePaise - returnedPaise);
      const maxReversible = Math.min(paidPaise, event.amountPaise);
      paidPaise -= maxReversible;
      duePaise = Math.min(netTotalSoFar, duePaise + maxReversible);
      reversedPaymentsPaise += maxReversible;
    }
  }

  const netTotalPaise = Math.max(0, originalTotalPaise - returnedPaise);

  return {
    originalTotalPaise,
    originalPaidPaise,
    originalDuePaise,
    returnedPaise,
    netTotalPaise,
    allocatedPaymentsPaise,
    reversedPaymentsPaise,
    refundedReturnPaise,
    paidPaise,
    duePaise,
  };
}

/**
 * Pure integer-paise derivation of a purchase invoice's current paid/due/net
 * balance from its immutable creation snapshot + completed purchase returns +
 * append-only payment allocations.
 */
export function derivePurchaseBalance(
  purchase: Pick<PurchaseRecord, "id" | "totalPaise" | "paidPaise" | "duePaise">,
  returns: Array<
    Pick<
      PurchaseReturnRecord,
      "purchaseId" | "totalReturnPaise" | "status" | "createdAt"
    > & { id?: string }
  >,
  allocations: Array<
    Pick<
      PaymentAllocationRecord,
      "targetType" | "targetId" | "amountPaise" | "direction" | "createdAt"
    > & { id?: string }
  >,
): DerivedInvoiceBalance {
  const originalTotalPaise = assertSafeNonNegInt(purchase.totalPaise, "Purchase total");
  const originalPaidPaise = assertSafeNonNegInt(purchase.paidPaise, "Purchase paid amount");
  const originalDuePaise = assertSafeNonNegInt(purchase.duePaise, "Purchase due amount");

  type BalanceEvent =
    | { kind: "return"; createdAt: number; id: string; amountPaise: number }
    | {
        kind: "allocation";
        createdAt: number;
        id: string;
        amountPaise: number;
        direction: "apply" | "reverse";
      };

  const events: BalanceEvent[] = [];

  for (const ret of returns) {
    if (ret.purchaseId !== purchase.id || ret.status !== "completed") continue;
    events.push({
      kind: "return",
      createdAt: ret.createdAt,
      id: ret.id ?? "",
      amountPaise: assertSafeNonNegInt(ret.totalReturnPaise, "Purchase return amount"),
    });
  }

  for (const alloc of allocations) {
    if (alloc.targetType !== "purchase" || alloc.targetId !== purchase.id) continue;
    events.push({
      kind: "allocation",
      createdAt: alloc.createdAt,
      id: alloc.id ?? "",
      amountPaise: assertSafeNonNegInt(alloc.amountPaise, "Payment allocation"),
      direction: alloc.direction,
    });
  }

  events.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

  let paidPaise = originalPaidPaise;
  let duePaise = originalDuePaise;
  let returnedPaise = 0;
  let allocatedPaymentsPaise = 0;
  let reversedPaymentsPaise = 0;
  let refundedReturnPaise = 0;

  for (const event of events) {
    if (event.kind === "return") {
      returnedPaise += event.amountPaise;
      const dueReduction = Math.min(duePaise, event.amountPaise);
      const refund = event.amountPaise - dueReduction;
      duePaise -= dueReduction;
      const actualRefund = Math.min(paidPaise, refund);
      paidPaise -= actualRefund;
      refundedReturnPaise += actualRefund;
    } else if (event.direction === "apply") {
      const applied = Math.min(duePaise, event.amountPaise);
      duePaise -= applied;
      paidPaise += applied;
      allocatedPaymentsPaise += applied;
    } else {
      const settledBaselinePaise = originalPaidPaise + originalDuePaise;
      const netTotalSoFar = Math.max(0, settledBaselinePaise - returnedPaise);
      const maxReversible = Math.min(paidPaise, event.amountPaise);
      paidPaise -= maxReversible;
      duePaise = Math.min(netTotalSoFar, duePaise + maxReversible);
      reversedPaymentsPaise += maxReversible;
    }
  }

  const netTotalPaise = Math.max(0, originalTotalPaise - returnedPaise);

  return {
    originalTotalPaise,
    originalPaidPaise,
    originalDuePaise,
    returnedPaise,
    netTotalPaise,
    allocatedPaymentsPaise,
    reversedPaymentsPaise,
    refundedReturnPaise,
    paidPaise,
    duePaise,
  };
}

/**
 * Pure integer-paise derivation of a customer or supplier opening balance
 * outstanding amount from immutable opening balance entries, opening
 * adjustment entries, and append-only payment allocations.
 */
export function deriveOpeningBalance(
  partyType: LedgerPartyType,
  partyId: string,
  ledgerEntries: PaymentLedgerRecord[],
  allocations: PaymentAllocationRecord[],
  legacyPartyOpeningPaise = 0,
): DerivedOpeningBalance {
  const openingType =
    partyType === "customer"
      ? "customer_opening_balance"
      : "supplier_opening_balance";
  const adjustmentType =
    partyType === "customer"
      ? "customer_opening_adjustment"
      : "supplier_opening_adjustment";
  const targetId = openingBalanceTargetId(partyType, partyId);

  let originalPaise = 0;
  let hasOpeningEntry = false;
  let increaseAdjustmentsPaise = 0;
  let decreaseAdjustmentsPaise = 0;
  let legacyAllocatedPaise = 0;

  for (const entry of ledgerEntries) {
    if (entry.partyType !== partyType || entry.partyId !== partyId) continue;
    if (entry.entryType === openingType) {
      hasOpeningEntry = true;
      originalPaise += entry.amountPaise;
      legacyAllocatedPaise += entry.allocatedPaise;
    } else if (entry.entryType === adjustmentType) {
      const ref = entry.referenceId ?? "";
      if (ref.startsWith("opening_adj:dec:")) {
        decreaseAdjustmentsPaise += entry.amountPaise;
      } else {
        increaseAdjustmentsPaise += entry.amountPaise;
      }
    }
  }

  if (!hasOpeningEntry && legacyPartyOpeningPaise > 0) {
    originalPaise = legacyPartyOpeningPaise;
  }

  const netOpeningPaise = Math.max(
    0,
    originalPaise + increaseAdjustmentsPaise - decreaseAdjustmentsPaise,
  );

  let allocatedFromTable = 0;
  for (const alloc of allocations) {
    if (
      alloc.partyType !== partyType ||
      alloc.partyId !== partyId ||
      alloc.targetType !== "opening_balance" ||
      alloc.targetId !== targetId
    ) {
      continue;
    }
    if (alloc.direction === "apply") {
      allocatedFromTable += alloc.amountPaise;
    } else {
      allocatedFromTable -= alloc.amountPaise;
    }
  }

  const allocatedPaise = Math.max(
    0,
    legacyAllocatedPaise + allocatedFromTable,
  );
  const outstandingPaise = Math.max(0, netOpeningPaise - allocatedPaise);

  return {
    originalPaise,
    increaseAdjustmentsPaise,
    decreaseAdjustmentsPaise,
    netOpeningPaise,
    allocatedPaise,
    outstandingPaise,
  };
}

/**
 * Derives batch quantity strictly from append-only stock movement records.
 * Deduplicates by `operationId` (when present) so duplicate replays cannot
 * double-count stock changes.
 */
export function deriveBatchStockFromMovements(
  movements: Array<
    Pick<StockMovementRecord, "id" | "operationId" | "quantityChange">
  >,
): { derivedQuantity: number; uniqueMovementCount: number; duplicateCount: number } {
  const seen = new Set<string>();
  let derivedQuantity = 0;
  let uniqueMovementCount = 0;
  let duplicateCount = 0;

  for (const movement of movements) {
    const dedupeKey = movement.operationId?.trim() || movement.id;
    if (seen.has(dedupeKey)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(dedupeKey);
    derivedQuantity += movement.quantityChange;
    uniqueMovementCount += 1;
  }

  return {
    derivedQuantity,
    uniqueMovementCount,
    duplicateCount,
  };
}

export interface BatchStockReconciliationRow {
  batchId: string;
  medicineId: string;
  batchNumber: string;
  projectedQuantity: number;
  derivedQuantity: number;
  variance: number;
  duplicateMovements: number;
  consistent: boolean;
}

export interface TenantStockReconciliation {
  tenantId: string;
  totalBatches: number;
  consistentBatches: number;
  mismatchedBatches: number;
  rows: BatchStockReconciliationRow[];
}

export async function reconcileTenantStock(
  tenantId: string,
): Promise<TenantStockReconciliation> {
  const [batches, movements] = await Promise.all([
    localDb.batches.where("tenantId").equals(tenantId).toArray(),
    localDb.stockMovements.where("tenantId").equals(tenantId).toArray(),
  ]);

  const byBatch = new Map<string, StockMovementRecord[]>();
  for (const movement of movements) {
    const list = byBatch.get(movement.batchId);
    if (list) list.push(movement);
    else byBatch.set(movement.batchId, [movement]);
  }

  const rows: BatchStockReconciliationRow[] = batches.map((batch: BatchRecord) => {
    const batchMovements = byBatch.get(batch.id) ?? [];
    const { derivedQuantity, duplicateCount } =
      deriveBatchStockFromMovements(batchMovements);
    const variance = batch.quantity - derivedQuantity;
    return {
      batchId: batch.id,
      medicineId: batch.medicineId,
      batchNumber: batch.batchNumber,
      projectedQuantity: batch.quantity,
      derivedQuantity,
      variance,
      duplicateMovements: duplicateCount,
      consistent: variance === 0 && duplicateCount === 0,
    };
  });

  const consistentBatches = rows.filter((row) => row.consistent).length;
  return {
    tenantId,
    totalBatches: rows.length,
    consistentBatches,
    mismatchedBatches: rows.length - consistentBatches,
    rows,
  };
}

export interface DerivedSaleRecord extends SaleRecord {
  derivedBalance: DerivedInvoiceBalance;
}

export interface DerivedPurchaseRecord extends PurchaseRecord {
  derivedBalance: DerivedInvoiceBalance;
}

export async function getDerivedSalesForTenant(
  tenantId: string,
): Promise<DerivedSaleRecord[]> {
  const [sales, returns, allocations] = await Promise.all([
    localDb.sales.where("tenantId").equals(tenantId).toArray(),
    localDb.table<SalesReturnRecord>("salesReturns").where("tenantId").equals(tenantId).toArray(),
    localDb.paymentAllocations.where("tenantId").equals(tenantId).toArray(),
  ]);

  return sales
    .map((sale) => {
      const balance = deriveSaleBalance(sale, returns, allocations);
      return {
        ...sale,
        paidPaise: balance.paidPaise,
        duePaise: balance.duePaise,
        derivedBalance: balance,
      };
    })
    .sort((a, b) => b.saleDate - a.saleDate);
}

export async function getDerivedPurchasesForTenant(
  tenantId: string,
): Promise<DerivedPurchaseRecord[]> {
  const [purchases, returns, allocations] = await Promise.all([
    localDb.purchases.where("tenantId").equals(tenantId).toArray(),
    localDb.table<PurchaseReturnRecord>("purchaseReturns").where("tenantId").equals(tenantId).toArray(),
    localDb.paymentAllocations.where("tenantId").equals(tenantId).toArray(),
  ]);

  return purchases
    .map((purchase) => {
      const balance = derivePurchaseBalance(purchase, returns, allocations);
      return {
        ...purchase,
        paidPaise: balance.paidPaise,
        duePaise: balance.duePaise,
        derivedBalance: balance,
      };
    })
    .sort((a, b) => b.purchaseDate - a.purchaseDate);
}

export async function getDerivedSaleById(
  tenantId: string,
  saleId: string,
): Promise<DerivedSaleRecord | null> {
  const sale = await localDb.sales.get(saleId);
  if (!sale || sale.tenantId !== tenantId) return null;

  const [returns, allocations] = await Promise.all([
    localDb
      .table<SalesReturnRecord>("salesReturns")
      .where("[tenantId+saleId]")
      .equals([tenantId, saleId])
      .toArray(),
    localDb.paymentAllocations
      .where("[tenantId+targetType+targetId]")
      .equals([tenantId, "sale", saleId])
      .toArray(),
  ]);

  const balance = deriveSaleBalance(sale, returns, allocations);
  return {
    ...sale,
    paidPaise: balance.paidPaise,
    duePaise: balance.duePaise,
    derivedBalance: balance,
  };
}

export async function getDerivedPurchaseById(
  tenantId: string,
  purchaseId: string,
): Promise<DerivedPurchaseRecord | null> {
  const purchase = await localDb.purchases.get(purchaseId);
  if (!purchase || purchase.tenantId !== tenantId) return null;

  const [returns, allocations] = await Promise.all([
    localDb
      .table<PurchaseReturnRecord>("purchaseReturns")
      .where("[tenantId+purchaseId]")
      .equals([tenantId, purchaseId])
      .toArray(),
    localDb.paymentAllocations
      .where("[tenantId+targetType+targetId]")
      .equals([tenantId, "purchase", purchaseId])
      .toArray(),
  ]);

  const balance = derivePurchaseBalance(purchase, returns, allocations);
  return {
    ...purchase,
    paidPaise: balance.paidPaise,
    duePaise: balance.duePaise,
    derivedBalance: balance,
  };
}
