import { beforeEach, describe, expect, it } from "vitest";
import { localDb } from "../src/database/local/db";
import "../src/database/local/returnsDatabase";
import { clearServiceAccess, setServiceAccess } from "../src/database/local/serviceAccess";
import {
  DEFAULT_PHARMACY_COA,
  SYSTEM_ACCOUNT_CODES,
  adjustAccountOpeningBalance,
  backfillAccountingLedger,
  createAccount,
  createManualJournalEntry,
  deleteDraftJournalEntry,
  ensureDefaultChartOfAccounts,
  getChartOfAccounts,
  getJournalEntries,
  postDraftJournalEntry,
  reverseJournalEntry,
  systemAccountId,
  updateAccountDetails,
  updateDraftJournalEntry,
} from "../src/database/local/accountingEngine";
import {
  buildProfitAndLossCsv,
  buildStockValuationCsv,
  buildTrialBalanceCsv,
  getAccountLedgerReport,
  getBalanceSheetReport,
  getBankBookReport,
  getCashBookReport,
  getCashFlowStatementReport,
  getCreditDebitNoteSummaryReport,
  getCustomerOutstandingReport,
  getDailySalesAndPurchaseSummaryReport,
  getExpenseSummaryReport,
  getGeneralLedgerReport,
  getGrossProfitMarginReport,
  getGstAndHsnReport,
  getPayablesAgeingReport,
  getPaymentAndCollectionReport,
  getProfitAndLossReport,
  getReceivablesAgeingReport,
  getStockMovementReport,
  getStockValuationReport,
  getSupplierOutstandingReport,
  getTrialBalanceReport,
  verifyLedgerIntegrity,
} from "../src/database/local/financialReportsService";
import {
  closeReconciliation,
  createReconciliationSession,
  getReconciliationDetail,
  importBankStatementLines,
  matchStatementLine,
  parseBankStatementCsv,
  reopenReconciliation,
  unmatchStatementLine,
} from "../src/database/local/reconciliationService";
import {
  BACKUP_DB_VERSION,
  BACKUP_TABLES,
  BACKUP_VERSION,
  computeBackupChecksum,
  createStoreBackup,
  exportCloudStoreBackup,
  fetchTenantCollectionPaginated,
  parseStoreBackup,
  restoreStoreBackup,
  restoreStoreBackupFromJson,
  validateAndPreviewStoreBackup,
  type StoreBackup,
} from "../src/database/local/backupService";
import { addMedicine } from "../src/database/local/medicineService";
import { addBatch, adjustBatchStock } from "../src/database/local/inventoryService";
import { addCustomer } from "../src/database/local/customerService";
import { addSupplier } from "../src/database/local/supplierService";
import { createPurchase } from "../src/database/local/purchaseService";
import {
  createRestrictedSaleOnline,
  createSale,
  recoverPendingRestrictedSaleLocally,
  verifyCommittedRestrictedSaleLocally,
} from "../src/database/local/salesService";
import { createSalesReturn } from "../src/database/local/salesReturnService";
import { createPurchaseReturn } from "../src/database/local/purchaseReturnService";
import { addExpense, deleteExpense, updateExpense } from "../src/database/local/expenseService";
import {
  receiveCustomerPayment,
  recordSupplierPayment,
  reversePaymentLedgerEntry,
} from "../src/database/local/paymentLedgerService";
import { createGstNote } from "../src/database/local/complianceService";
import { addPrescription } from "../src/database/local/prescriptionService";
import { addDrugLicence, verifyDrugLicencePharmacist } from "../src/database/local/drugLicenceService";
import {
  clearAllVolatileRestrictedRecoveries,
  deletePendingRestrictedRecovery,
  recoveryDb,
  savePendingRestrictedRecovery,
} from "../src/database/local/restrictedRecoveryStore";
import {
  canRoleSyncOperation,
  syncPendingOperations,
} from "../src/database/cloud/syncEngine";
import type { CloudSyncAdapter } from "../src/database/cloud/syncAdapter";
import type { AtomicRestrictedSaleCommitInput } from "../src/database/cloud/restrictedDispensing";
import {
  canCloseReconciliation,
  canManageChartOfAccounts,
  canPostJournalEntry,
  canReopenReconciliation,
} from "../src/app/permissions";
import type { StoreRole, SyncOperation } from "../src/types/domain";

const TENANT_A = "tenant-p4-a";
const TENANT_B = "tenant-p4-b";
const OWNER_A = "uid-p4-owner";
const ACCOUNTANT_A = "uid-p4-acct";
const CASHIER_A = "uid-p4-cashier";
const STAFF_A = "uid-p4-staff";

function asRole(userId: string, tenantId: string, role: StoreRole) {
  setServiceAccess({ userId, tenantId, role });
}

async function clearAll() {
  clearServiceAccess();
  clearAllVolatileRestrictedRecoveries();
  await localDb.open();
  await Promise.all(localDb.tables.map((t) => t.clear()));
  await recoveryDb.open();
  await Promise.all(recoveryDb.tables.map((t) => t.clear()));
}

function makeSyncOp(
  entity: string,
  operation: SyncOperation["operation"],
  payload: Record<string, unknown> = {},
): SyncOperation {
  return {
    id: crypto.randomUUID(),
    operationId: crypto.randomUUID(),
    tenantId: TENANT_A,
    entity,
    recordId: "rec-1",
    operation,
    payload,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    attempts: 0,
    status: "pending",
    schemaVersion: 1,
  };
}

describe("Phase 4 — Double-Entry Accounting, 20 Financial Reports, Bank Reconciliation & Backup v5", () => {
  beforeEach(async () => {
    await clearAll();
  });

  it("seeds 29 default Indian pharmacy accounts, enforces COA validations, and records audited opening balance adjustments", async () => {
    asRole(ACCOUNTANT_A, TENANT_A, "accountant");

    const seeded = await ensureDefaultChartOfAccounts(TENANT_A, ACCOUNTANT_A);
    expect(seeded).toHaveLength(DEFAULT_PHARMACY_COA.length);
    expect(seeded.every((a) => a.isSystem && a.isActive)).toBe(true);

    // Idempotent second call
    const second = await ensureDefaultChartOfAccounts(TENANT_A, ACCOUNTANT_A);
    expect(second).toHaveLength(DEFAULT_PHARMACY_COA.length);

    // Custom account with opening balance creates balanced opening journal entry
    const hdfc = await createAccount({
      tenantId: TENANT_A,
      code: "1025",
      name: "HDFC Pharmacy Current A/c",
      group: "asset",
      subType: "bank",
      openingBalancePaise: 150_000,
      openingDate: "2026-04-01",
      createdBy: ACCOUNTANT_A,
    });
    expect(hdfc.isSystem).toBe(false);
    expect(hdfc.openingBalancePaise).toBe(150_000);

    const journalsAfterCreate = await getJournalEntries(TENANT_A);
    expect(journalsAfterCreate).toHaveLength(1);
    expect(journalsAfterCreate[0].totalDebitPaise).toBe(150_000);
    expect(journalsAfterCreate[0].totalCreditPaise).toBe(150_000);

    // Duplicate code rejected
    await expect(
      createAccount({
        tenantId: TENANT_A,
        code: "1025",
        name: "Duplicate",
        group: "asset",
        subType: "bank",
        createdBy: ACCOUNTANT_A,
      }),
    ).rejects.toThrow(/already exists/i);

    // System control accounts cannot be deactivated
    await expect(
      updateAccountDetails(
        TENANT_A,
        systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.CASH),
        { isActive: false },
        ACCOUNTANT_A,
      ),
    ).rejects.toThrow(/cannot be deactivated/i);

    // Custom account can be updated and deactivated
    const deactivated = await updateAccountDetails(
      TENANT_A,
      hdfc.id,
      { name: "HDFC Current Main", isActive: false },
      ACCOUNTANT_A,
    );
    expect(deactivated.name).toBe("HDFC Current Main");
    expect(deactivated.isActive).toBe(false);

    // Opening balance adjustment posts delta journal entry + audit log
    const cashId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.CASH);
    const adj = await adjustAccountOpeningBalance(
      TENANT_A,
      cashId,
      50_000,
      "2026-04-01",
      "Till float count on 1st April",
      ACCOUNTANT_A,
    );
    expect(adj.account.openingBalancePaise).toBe(50_000);
    expect(adj.journalEntry?.totalDebitPaise).toBe(50_000);

    const accounts = await getChartOfAccounts(TENANT_A);
    expect(accounts.find((a) => a.id === cashId)?.openingBalancePaise).toBe(50_000);

    // Staff/cashier cannot manage COA
    asRole(CASHIER_A, TENANT_A, "cashier");
    await expect(
      createAccount({
        tenantId: TENANT_A,
        code: "1099",
        name: "Unauthorized",
        group: "asset",
        subType: "cash",
        createdBy: CASHIER_A,
      }),
    ).rejects.toThrow(/permission/i);
  });

  it("enforces double-entry balance validation, draft lifecycle, posted immutability, and compensating reversal", async () => {
    asRole(ACCOUNTANT_A, TENANT_A, "accountant");
    await ensureDefaultChartOfAccounts(TENANT_A, ACCOUNTANT_A);

    const cashId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.CASH);
    const capitalId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.OWNER_CAPITAL);

    // Rejects fewer than 2 lines
    await expect(
      createManualJournalEntry({
        tenantId: TENANT_A,
        entryDate: "2026-05-01",
        narration: "Single line invalid",
        lines: [{ accountId: cashId, debitPaise: 1000, creditPaise: 0 }],
        createdBy: ACCOUNTANT_A,
      }),
    ).rejects.toThrow(/at least 2 lines/i);

    // Rejects unbalanced lines
    await expect(
      createManualJournalEntry({
        tenantId: TENANT_A,
        entryDate: "2026-05-01",
        narration: "Unbalanced",
        lines: [
          { accountId: cashId, debitPaise: 1000, creditPaise: 0 },
          { accountId: capitalId, debitPaise: 0, creditPaise: 900 },
        ],
        createdBy: ACCOUNTANT_A,
      }),
    ).rejects.toThrow(/unbalanced/i);

    // Draft -> edit -> delete lifecycle
    const draftToDelete = await createManualJournalEntry({
      tenantId: TENANT_A,
      entryDate: "2026-05-01",
      narration: "Temp draft",
      postImmediately: false,
      lines: [
        { accountId: cashId, debitPaise: 2000, creditPaise: 0 },
        { accountId: capitalId, debitPaise: 0, creditPaise: 2000 },
      ],
      createdBy: ACCOUNTANT_A,
    });
    expect(draftToDelete.status).toBe("draft");

    const editedDraft = await updateDraftJournalEntry(
      TENANT_A,
      draftToDelete.id,
      {
        narration: "Updated temp draft",
        lines: [
          { accountId: cashId, debitPaise: 3000, creditPaise: 0 },
          { accountId: capitalId, debitPaise: 0, creditPaise: 3000 },
        ],
      },
      ACCOUNTANT_A,
    );
    expect(editedDraft.totalDebitPaise).toBe(3000);
    await deleteDraftJournalEntry(TENANT_A, editedDraft.id, ACCOUNTANT_A);
    expect(await localDb.journalEntries.get(editedDraft.id)).toBeUndefined();

    // Draft -> Post -> Immutable -> Reversal
    const draftToPost = await createManualJournalEntry({
      tenantId: TENANT_A,
      entryDate: "2026-05-02",
      narration: "Owner capital infusion",
      postImmediately: false,
      lines: [
        { accountId: cashId, debitPaise: 100_000, creditPaise: 0 },
        { accountId: capitalId, debitPaise: 0, creditPaise: 100_000 },
      ],
      createdBy: ACCOUNTANT_A,
    });
    const posted = await postDraftJournalEntry(TENANT_A, draftToPost.id, ACCOUNTANT_A);
    expect(posted.status).toBe("posted");

    // Posted entry cannot be edited or deleted directly
    await expect(
      updateDraftJournalEntry(
        TENANT_A,
        posted.id,
        { narration: "Tamper" },
        ACCOUNTANT_A,
      ),
    ).rejects.toThrow(/strictly immutable/i);
    await expect(
      deleteDraftJournalEntry(TENANT_A, posted.id, ACCOUNTANT_A),
    ).rejects.toThrow(/immutable/i);

    // Reverse posted entry creates swapped compensating entry
    const rev = await reverseJournalEntry({
      tenantId: TENANT_A,
      entryId: posted.id,
      reversalDate: "2026-05-03",
      reason: "Entered wrong date",
      reversedBy: ACCOUNTANT_A,
    });
    expect(rev.original.status).toBe("reversed");
    expect(rev.original.reversalEntryId).toBe(rev.reversal.id);
    expect(rev.reversal.status).toBe("posted");
    expect(rev.reversal.reversedEntryId).toBe(posted.id);
    expect(rev.reversal.totalDebitPaise).toBe(100_000);

    // Trial balance zeroes out after full reversal
    const tb = await getTrialBalanceReport({ tenantId: TENANT_A });
    expect(tb.isBalanced).toBe(true);
    expect(tb.totalClosingDebitPaise).toBe(0);
    expect(tb.totalClosingCreditPaise).toBe(0);
  });

  it("posts automated double-entry journals across purchases, sales, returns, expenses, payments, GST notes, and stock adjustments, and generates all 20 balanced reports", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    await ensureDefaultChartOfAccounts(TENANT_A, OWNER_A);

    // Capital deposit via manual journal so cash & bank start solvent
    const bankId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.BANK);
    const cashId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.CASH);
    const capId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.OWNER_CAPITAL);
    await createManualJournalEntry({
      tenantId: TENANT_A,
      entryDate: "2026-05-01",
      narration: "Initial pharmacy capital",
      lines: [
        { accountId: bankId, debitPaise: 500_000, creditPaise: 0 },
        { accountId: cashId, debitPaise: 100_000, creditPaise: 0 },
        { accountId: capId, debitPaise: 0, creditPaise: 600_000 },
      ],
      createdBy: OWNER_A,
    });

    const supplier = await addSupplier({
      tenantId: TENANT_A,
      name: "Cipla Distributors",
      phone: "9876500001",
      openingBalancePaise: 20_000,
      status: "active",
      createdBy: OWNER_A,
    });
    const customer = await addCustomer({
      tenantId: TENANT_A,
      name: "Rohan Verma",
      phone: "9876500002",
      openingBalancePaise: 15_000,
      status: "active",
      createdBy: OWNER_A,
    });

    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Amoxicillin 500",
      schedule: "OTC",
      prescriptionRequired: false,
      hsnCode: "300410",
      gstRateBps: 500,
      gstInclusive: true,
      status: "active",
    });

    // 1. Purchase on partial credit (10 units @ ₹100 + 5% GST = ₹1,050; paid ₹550 via UPI)
    const purchase = await createPurchase({
      tenantId: TENANT_A,
      supplierId: supplier.id,
      invoiceNumber: "PUR-1001",
      purchaseDate: Date.parse("2026-05-05T10:00:00Z"),
      supplyType: "intra_state",
      items: [
        {
          medicineId: med.id,
          batchNumber: "AMX-01",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 10,
          purchasePricePaise: 10_000,
          mrpPaise: 15_750,
          taxPaise: 5_000, // 5% on 1,00,000
        },
      ],
      paymentMethod: "upi",
      paidPaise: 55_000,
      createdBy: OWNER_A,
    });

    // Also seed a historical expired batch and add a recalled batch to verify Stock Valuation exclusion
    const expiredBatchId = crypto.randomUUID();
    await localDb.batches.add({
      id: expiredBatchId,
      tenantId: TENANT_A,
      medicineId: med.id,
      batchNumber: "AMX-EXP",
      expiryMonth: 1,
      expiryYear: 2020,
      purchasePaise: 5_000,
      mrpPaise: 8_000,
      quantity: 2,
      status: "active",
      createdAt: Date.parse("2019-06-01T00:00:00Z"),
      updatedAt: Date.parse("2019-06-01T00:00:00Z"),
    });
    await localDb.stockMovements.add({
      id: crypto.randomUUID(),
      tenantId: TENANT_A,
      medicineId: med.id,
      batchId: expiredBatchId,
      type: "purchase",
      quantityChange: 2,
      operationId: `seed-exp-${expiredBatchId}`,
      note: "Historical expired batch",
      createdAt: Date.parse("2019-06-01T00:00:00Z"),
      createdBy: OWNER_A,
    });
    const recalledBatch = await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "AMX-REC",
        expiryMonth: 12,
        expiryYear: 2029,
        purchasePaise: 6_000,
        mrpPaise: 9_000,
        quantity: 1,
        status: "recalled",
        recallReason: "Manufacturer recall",
      },
      OWNER_A,
    );
    expect(recalledBatch.status).toBe("recalled");

    // 2. Sale of 4 units (MRP 157.50 incl 5% GST => 63,000 paise total; 30,000 cash + 33,000 due)
    const sale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/2627/0001",
      customerId: customer.id,
      customerName: customer.name,
      saleDate: Date.parse("2026-05-10T11:00:00Z"),
      supplyType: "intra_state",
      items: [
        {
          medicineId: med.id,
          quantity: 4,
          unitPricePaise: 15_750,
        },
      ],
      paymentMethod: "cash",
      paidPaise: 30_000,
      createdBy: OWNER_A,
    });

    // 3. Sales Return (1 unit returned, cash refund)
    const sr = await createSalesReturn({
      tenantId: TENANT_A,
      saleId: sale.id,
      returnDate: "2026-05-12",
      refundMethod: "cash",
      reason: "Customer overpurchased",
      items: [
        {
          saleItemId: sale.items[0].id,
          quantity: 1,
          restockable: true,
        },
      ],
      createdBy: OWNER_A,
    });

    // 4. Purchase Return (1 unit returned from original batch)
    const purItem = await localDb.purchaseItems
      .where("purchaseId")
      .equals(purchase.id)
      .first();
    const pr = await createPurchaseReturn({
      tenantId: TENANT_A,
      purchaseId: purchase.id,
      returnDate: "2026-05-13",
      settlementMethod: "credit_adjustment",
      reason: "Box dented",
      items: [
        {
          purchaseItemId: purItem!.id,
          quantity: 1,
        },
      ],
      createdBy: OWNER_A,
    });

    // 5. GST Credit Note linked to Sales Return & Debit Note linked to Purchase Return
    await createGstNote({
      tenantId: TENANT_A,
      noteType: "credit_note",
      noteDate: "2026-05-12",
      referenceType: "sale",
      referenceId: sale.id,
      referenceInvoiceNumber: sale.invoiceNumber,
      returnId: sr.id,
      partyType: "customer",
      partyName: customer.name,
      supplyType: "intra_state",
      taxableValuePaise: 15_000,
      cgstPaise: 375,
      sgstPaise: 375,
      igstPaise: 0,
      reason: "Sales return credit note",
      createdBy: OWNER_A,
    });
    await createGstNote({
      tenantId: TENANT_A,
      noteType: "debit_note",
      noteDate: "2026-05-13",
      referenceType: "purchase",
      referenceId: purchase.id,
      referenceInvoiceNumber: purchase.invoiceNumber,
      returnId: pr.id,
      partyType: "supplier",
      partyName: supplier.name,
      supplyType: "intra_state",
      taxableValuePaise: 10_000,
      cgstPaise: 250,
      sgstPaise: 250,
      igstPaise: 0,
      reason: "Purchase return debit note",
      createdBy: OWNER_A,
    });

    // 6. Expense add, update (auto-reversal + re-post), delete (auto-reversal)
    const rentExp = await addExpense({
      tenantId: TENANT_A,
      title: "May Shop Rent",
      category: "rent",
      amountPaise: 12_000,
      paymentMethod: "upi",
      expenseDate: Date.parse("2026-05-14T12:00:00Z"),
      createdBy: OWNER_A,
    });
    await updateExpense(TENANT_A, rentExp.id, { amountPaise: 15_000 });
    const tempExp = await addExpense({
      tenantId: TENANT_A,
      title: "Mistake Petty Expense",
      category: "other",
      amountPaise: 2_000,
      paymentMethod: "cash",
      expenseDate: Date.parse("2026-05-14T13:00:00Z"),
      createdBy: OWNER_A,
    });
    await deleteExpense(TENANT_A, tempExp.id);

    // 7. Customer receipt, Supplier payment, and Payment reversal
    const custReceipt = await receiveCustomerPayment({
      tenantId: TENANT_A,
      customerId: customer.id,
      amountPaise: 20_000,
      paymentMethod: "upi",
      transactionDate: "2026-05-15",
      notes: "UPI collection",
      createdBy: OWNER_A,
    });
    const supPay = await recordSupplierPayment({
      tenantId: TENANT_A,
      supplierId: supplier.id,
      amountPaise: 10_000,
      paymentMethod: "bank_transfer",
      transactionDate: "2026-05-16",
      notes: "NEFT partial payment",
      createdBy: OWNER_A,
    });
    await reversePaymentLedgerEntry({
      tenantId: TENANT_A,
      ledgerEntryId: supPay.id,
      transactionDate: "2026-05-17",
      reason: "NEFT bounced",
      createdBy: OWNER_A,
    });

    // 8. Stock adjustment journal
    await adjustBatchStock(
      TENANT_A,
      purItem!.batchId,
      -1,
      "Damaged strip write-off",
      OWNER_A,
    );

    // Ledger Integrity & Balanced Accounting Reports
    const integrity = await verifyLedgerIntegrity(TENANT_A);
    expect(integrity.trialBalanceBalanced).toBe(true);
    expect(integrity.balanceSheetBalanced).toBe(true);
    expect(integrity.stockMovementMismatches).toBe(0);
    expect(integrity.paymentAllocationIssues).toBe(0);
    expect(integrity.unpostedSalesCount).toBe(0);
    expect(integrity.unpostedPurchasesCount).toBe(0);

    // Exercise ALL 20 Financial Reports
    const filter = { tenantId: TENANT_A, financialYear: "2026-27" };
    const pnl = await getProfitAndLossReport(filter);
    const bs = await getBalanceSheetReport(filter);
    const tb = await getTrialBalanceReport(filter);
    const accLedger = await getAccountLedgerReport({ ...filter, accountId: bankId });
    const cashBook = await getCashBookReport(filter);
    const bankBook = await getBankBookReport(filter);
    const cashFlow = await getCashFlowStatementReport(filter);
    const gl = await getGeneralLedgerReport(filter);
    const custOut = await getCustomerOutstandingReport(filter);
    const supOut = await getSupplierOutstandingReport(filter);
    const recAge = await getReceivablesAgeingReport(filter);
    const payAge = await getPayablesAgeingReport(filter);
    const daily = await getDailySalesAndPurchaseSummaryReport(filter);
    const grossMargin = await getGrossProfitMarginReport(filter);
    const expReport = await getExpenseSummaryReport(filter);
    const stockVal = await getStockValuationReport(filter);
    const stockMov = await getStockMovementReport(filter);
    const gstHsn = await getGstAndHsnReport(filter);
    const cdnSummary = await getCreditDebitNoteSummaryReport(filter);
    const payCollect = await getPaymentAndCollectionReport(filter);

    // Core accounting identities
    expect(tb.isBalanced).toBe(true);
    expect(tb.totalClosingDebitPaise).toBe(tb.totalClosingCreditPaise);
    expect(bs.isBalanced).toBe(true);
    expect(bs.totalAssetsPaise).toBe(bs.totalLiabilitiesAndEquityPaise);
    expect(cashFlow.tieOutMatched).toBe(true);
    expect(gl.isBalanced).toBe(true);

    expect(pnl.netProfitPaise).toBe(pnl.grossProfitPaise - pnl.operatingExpensesPaise);
    expect(accLedger.openingBalancePaise).toBe(0);
    expect(cashBook.rows.length).toBeGreaterThan(0);
    expect(bankBook.rows.length).toBeGreaterThan(0);
    expect(custOut.rows.length).toBeGreaterThan(0);
    expect(supOut.rows.length).toBeGreaterThan(0);
    expect(recAge.rows.length).toBeGreaterThan(0);
    expect(payAge.rows.length).toBeGreaterThan(0);
    expect(daily.rows.length).toBeGreaterThan(0);
    expect(grossMargin.rows.length).toBeGreaterThan(0);
    expect(expReport.totalExpensesPaise).toBe(15_000);
    expect(expReport.ledgerExpensesTotalPaise).toBe(15_000);
    expect(expReport.variancePaise).toBe(0);

    // Stock Valuation separates sellable vs expired vs recalled
    expect(stockVal.expiredUnits).toBe(2);
    expect(stockVal.expiredCostPaise).toBe(10_000);
    expect(stockVal.recalledOrQuarantinedUnits).toBe(1);
    expect(stockVal.recalledOrQuarantinedCostPaise).toBe(6_000);
    expect(stockVal.sellableUnits).toBe(5); // 10 purchased - 4 sold + 1 sales return - 1 purchase return - 1 adj
    expect(stockVal.mismatchedStockBatches).toBe(0);

    expect(stockMov.rows.length).toBeGreaterThan(0);
    expect(gstHsn.salesCount).toBe(1);
    expect(cdnSummary.creditNotesCount).toBe(1);
    expect(cdnSummary.debitNotesCount).toBe(1);
    expect(payCollect.rows.some((e) => e.id === custReceipt.id)).toBe(true);

    // CSV Builders work and contain no unsanitized formulas
    expect(buildTrialBalanceCsv(tb)).toContain("Cash in Hand");
    expect(buildProfitAndLossCsv(pnl)).toContain("Gross Profit");
    expect(buildStockValuationCsv(stockVal)).toContain("Amoxicillin 500");

    // Backfill idempotency when legacy records lack JEs
    const deletedCount = await localDb.journalEntries
      .where("operationId")
      .equals(`je:sale:${sale.id}`)
      .delete();
    expect(deletedCount).toBe(1);
    const backfillFirst = await backfillAccountingLedger(TENANT_A, OWNER_A);
    expect(backfillFirst.journalEntriesCreated).toBe(1);
    const backfillSecond = await backfillAccountingLedger(TENANT_A, OWNER_A);
    expect(backfillSecond.journalEntriesCreated).toBe(0);
    expect(backfillSecond.accountsSeeded).toBe(0);
  });

  it("handles Bank Reconciliation CSV parsing, deduplication, partial/full matching, unmatch reason, close lock, and owner-only reopen", async () => {
    asRole(ACCOUNTANT_A, TENANT_A, "accountant");
    await ensureDefaultChartOfAccounts(TENANT_A, ACCOUNTANT_A);
    const bankId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.BANK);
    const capId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.OWNER_CAPITAL);

    const je1 = await createManualJournalEntry({
      tenantId: TENANT_A,
      entryDate: "2026-06-05",
      narration: "Bank deposit 1",
      lines: [
        { accountId: bankId, debitPaise: 50_000, creditPaise: 0 },
        { accountId: capId, debitPaise: 0, creditPaise: 50_000 },
      ],
      createdBy: ACCOUNTANT_A,
    });

    // Pure CSV parser validations
    expect(() => parseBankStatementCsv("", bankId)).toThrow(/empty/i);
    expect(() =>
      parseBankStatementCsv("Date,Particulars,Debit,Credit\n2026-06-05,Bad,0,0", bankId),
    ).toThrow(/zero|both|invalid/i);

    const csv = [
      "Date,Description,Reference,Debit,Credit,Balance",
      "05/06/2026,NEFT Deposit UPI,UTR-1001,0,500.00,1500.00",
      "06/06/2026,Bank Charges,CHG-01,25.00,0,1475.00",
    ].join("\n");
    const parsedRows = parseBankStatementCsv(csv, bankId);
    expect(parsedRows).toHaveLength(2);
    expect(parsedRows[0].lineDate).toBe("2026-06-05");
    expect(parsedRows[0].creditPaise).toBe(50_000);

    const session = await createReconciliationSession({
      tenantId: TENANT_A,
      accountId: bankId,
      bookType: "bank",
      periodStart: "2026-06-01",
      periodEnd: "2026-06-30",
      statementOpeningBalancePaise: 100_000,
      statementClosingBalancePaise: 147_500,
      createdBy: ACCOUNTANT_A,
    });

    const imp1 = await importBankStatementLines({
      tenantId: TENANT_A,
      reconciliationId: session.id,
      csvText: csv,
      importedBy: ACCOUNTANT_A,
    });
    expect(imp1.importedCount).toBe(2);
    expect(imp1.duplicateCount).toBe(0);

    // Re-importing identical CSV skips duplicates cleanly
    const imp2 = await importBankStatementLines({
      tenantId: TENANT_A,
      reconciliationId: session.id,
      csvText: csv,
      importedBy: ACCOUNTANT_A,
    });
    expect(imp2.importedCount).toBe(0);
    expect(imp2.duplicateCount).toBe(2);

    const detail1 = await getReconciliationDetail(TENANT_A, session.id);
    const depositLine = detail1.lines.find((l) => l.creditPaise === 50_000)!;

    // Partial match -> Unmatch (requires reason) -> Full match
    const partial = await matchStatementLine({
      tenantId: TENANT_A,
      reconciliationId: session.id,
      statementLineId: depositLine.id,
      journalEntryIds: [je1.id],
      matchedAmountPaise: 30_000,
      performedBy: ACCOUNTANT_A,
    });
    expect(partial.line.matchStatus).toBe("partially_matched");

    await expect(
      unmatchStatementLine({
        tenantId: TENANT_A,
        reconciliationId: session.id,
        statementLineId: depositLine.id,
        reason: "   ",
        performedBy: ACCOUNTANT_A,
      }),
    ).rejects.toThrow(/reason/i);

    await unmatchStatementLine({
      tenantId: TENANT_A,
      reconciliationId: session.id,
      statementLineId: depositLine.id,
      reason: "Adjusting to full amount",
      performedBy: ACCOUNTANT_A,
    });

    const full = await matchStatementLine({
      tenantId: TENANT_A,
      reconciliationId: session.id,
      statementLineId: depositLine.id,
      journalEntryIds: [je1.id],
      performedBy: ACCOUNTANT_A,
    });
    expect(full.line.matchStatus).toBe("matched");
    expect(full.reconciliation.matchedCount).toBe(1);

    // Close locks edits
    const closed = await closeReconciliation({
      tenantId: TENANT_A,
      reconciliationId: session.id,
      closedBy: ACCOUNTANT_A,
      notes: "June statement locked",
    });
    expect(closed.status).toBe("closed");

    await expect(
      unmatchStatementLine({
        tenantId: TENANT_A,
        reconciliationId: session.id,
        statementLineId: depositLine.id,
        reason: "Try after close",
        performedBy: ACCOUNTANT_A,
      }),
    ).rejects.toThrow(/closed/i);

    // Accountant CANNOT reopen; Owner CAN reopen with reason
    await expect(
      reopenReconciliation({
        tenantId: TENANT_A,
        reconciliationId: session.id,
        reason: "Accountant attempt",
        reopenedBy: ACCOUNTANT_A,
      }),
    ).rejects.toThrow(/owner or manager/i);

    asRole(OWNER_A, TENANT_A, "owner");
    const reopened = await reopenReconciliation({
      tenantId: TENANT_A,
      reconciliationId: session.id,
      reason: "Adding missed bank charge entry",
      reopenedBy: OWNER_A,
    });
    expect(reopened.status).toBe("open");

    const finalDetail = await getReconciliationDetail(TENANT_A, session.id);
    expect(finalDetail.history.map((h) => h.action)).toEqual(
      expect.arrayContaining([
        "create",
        "import",
        "partial_match",
        "unmatch",
        "match",
        "close",
        "reopen",
      ]),
    );
  });

  it("hardens Backup v5 with 27 tables, SHA-256 tamper detection, prototype pollution defense, secret stripping, legacy v1/v4 compatibility, and immutable history guard", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    await ensureDefaultChartOfAccounts(TENANT_A, OWNER_A);
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Backup Test Med",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
    });

    const backup = await createStoreBackup(TENANT_A);
    expect(backup.schemaVersion).toBe(BACKUP_VERSION);
    expect(BACKUP_TABLES).toHaveLength(27);
    expect(backup.manifest?.sha256Checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(backup.data.accounts.length).toBe(DEFAULT_PHARMACY_COA.length);

    // Preview passes checksum verification
    const rawJson = JSON.stringify(backup);
    const preview = await validateAndPreviewStoreBackup(rawJson, TENANT_A);
    expect(preview.checksumStatus).toBe("verified");
    expect(preview.sourceSchemaVersion).toBe(5);

    // Tampered payload rejected by SHA-256 verification
    const tampered = structuredClone(backup);
    tampered.data.medicines[0].name = "Tampered Name";
    const tamperedPreview = await validateAndPreviewStoreBackup(
      JSON.stringify(tampered),
      TENANT_A,
    );
    expect(tamperedPreview.checksumStatus).toBe("mismatch");
    await expect(
      restoreStoreBackupFromJson(TENANT_A, JSON.stringify(tampered)),
    ).rejects.toThrow(/checksum mismatch/i);

    // Prototype pollution rejected
    const protoPayload = `{"format":"smart-medical-store-backup","schemaVersion":5,"tenantId":"${TENANT_A}","exportedAt":"2026-06-01T00:00:00.000Z","data":{"__proto__":{"polluted":true}}}`;
    await expect(
      validateAndPreviewStoreBackup(protoPayload, TENANT_A),
    ).rejects.toThrow(/forbidden key "__proto__"/i);

    // Sensitive secret keys stripped on sanitize/parse
    const withSecret = structuredClone(backup);
    (withSecret.data.medicines[0] as Record<string, unknown>).apiKey = "SECRET_SHOULD_STRIP";
    const parsedStripped = parseStoreBackup(JSON.stringify(withSecret), TENANT_A);
    expect("apiKey" in parsedStripped.data.medicines[0]).toBe(false);

    // Cross-tenant backup rejected
    expect(() => parseStoreBackup(rawJson, TENANT_B)).toThrow(/another store/i);

    // History replacement guard: post a manual journal after backup -> restore without allowReplaceHistory blocked
    const cashId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.CASH);
    const capId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.OWNER_CAPITAL);
    await createManualJournalEntry({
      tenantId: TENANT_A,
      entryDate: "2026-06-10",
      narration: "Post-backup ledger entry",
      lines: [
        { accountId: cashId, debitPaise: 5_000, creditPaise: 0 },
        { accountId: capId, debitPaise: 0, creditPaise: 5_000 },
      ],
      createdBy: OWNER_A,
    });

    const historyPreview = await validateAndPreviewStoreBackup(rawJson, TENANT_A);
    expect(historyPreview.requiresHistoryReplacementConfirmation).toBe(true);
    expect(historyPreview.missingProtectedCounts.journalEntries).toBeGreaterThan(0);

    await expect(
      restoreStoreBackupFromJson(TENANT_A, rawJson),
    ).rejects.toThrow(/immutable/i);

    // Existing data preserved cleanly on failed restore
    expect((await localDb.medicines.get(med.id))?.name).toBe("Backup Test Med");

    // Explicit allowReplaceHistory succeeds and logs restore audit event
    await restoreStoreBackupFromJson(TENANT_A, rawJson, {
      allowReplaceHistory: true,
    });
    const auditsAfterRestore = await localDb.auditLogs
      .where("tenantId")
      .equals(TENANT_A)
      .toArray();
    expect(auditsAfterRestore.some((a) => a.entity === "backup" && a.action === "restore")).toBe(true);

    // Legacy v1 restore compatibility (requires explicit unverified legacy confirmation)
    const legacyV1 = {
      format: "smart-medical-store-backup",
      schemaVersion: 1,
      tenantId: TENANT_A,
      exportedAt: "2025-01-01T00:00:00.000Z",
      data: {
        medicines: [{ ...med }],
        batches: [],
        stockMovements: [],
        purchases: [],
        purchaseItems: [],
        suppliers: [],
        customers: [],
        sales: [],
        saleItems: [],
        expenses: [],
        auditLogs: [],
        syncQueue: [],
      },
    };
    const v1Preview = await validateAndPreviewStoreBackup(JSON.stringify(legacyV1), TENANT_A);
    expect(v1Preview.checksumStatus).toBe("missing_legacy");
    await expect(
      restoreStoreBackup(TENANT_A, v1Preview.backup, { allowReplaceHistory: true }),
    ).rejects.toThrow(/unverified legacy/i);
    await restoreStoreBackup(TENANT_A, v1Preview.backup, {
      allowReplaceHistory: true,
      allowUnverifiedLegacyRestore: true,
    });
    expect((await localDb.medicines.get(med.id))?.name).toBe("Backup Test Med");

    // Cloud snapshot throws explicit message when Firestore is unconfigured or unauthenticated
    await expect(exportCloudStoreBackup(TENANT_A)).rejects.toThrow(
      /not configured|permissions/i,
    );
  });

  it("enforces Phase 4 RBAC permissions and role-scoped sync engine rules", () => {
    expect(canManageChartOfAccounts("owner")).toBe(true);
    expect(canManageChartOfAccounts("manager")).toBe(true);
    expect(canManageChartOfAccounts("accountant")).toBe(true);
    expect(canManageChartOfAccounts("pharmacist")).toBe(false);
    expect(canManageChartOfAccounts("cashier")).toBe(false);

    expect(canPostJournalEntry("accountant")).toBe(true);
    expect(canPostJournalEntry("cashier")).toBe(false);

    expect(canCloseReconciliation("accountant")).toBe(true);
    expect(canReopenReconciliation("accountant")).toBe(false);
    expect(canReopenReconciliation("owner")).toBe(true);
    expect(canReopenReconciliation("manager")).toBe(true);

    // Sync queue role scoping
    expect(
      canRoleSyncOperation("accountant", "accounts", makeSyncOp("account", "create")),
    ).toBe(true);
    expect(
      canRoleSyncOperation(
        "accountant",
        "journalEntries",
        makeSyncOp("journalEntry", "delete"),
      ),
    ).toBe(true);
    expect(
      canRoleSyncOperation(
        "accountant",
        "reconciliations",
        makeSyncOp("reconciliation", "update"),
      ),
    ).toBe(true);
    expect(
      canRoleSyncOperation("cashier", "journalEntries", makeSyncOp("journalEntry", "create")),
    ).toBe(false);
    expect(
      canRoleSyncOperation(
        "pharmacist",
        "journalEntries",
        makeSyncOp("journalEntry", "create"),
      ),
    ).toBe(false);
    expect(
      canRoleSyncOperation("cashier", "sales", makeSyncOp("sale", "create")),
    ).toBe(true);
    expect(
      canRoleSyncOperation("staff", "accounts", makeSyncOp("account", "create")),
    ).toBe(false);

    void STAFF_A;
  });

  it("HIGH-1: includes journalEntry atomically in online restricted sales and verifies/recovers local journal on retry", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const h1Med = await addMedicine({
      tenantId: TENANT_A,
      name: "Codeine H1 Syrup",
      schedule: "H1",
      prescriptionRequired: true,
      gstRateBps: 1200,
      gstInclusive: true,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: h1Med.id,
        batchNumber: "H1-J1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 11200,
        purchasePaise: 7000,
        quantity: 10,
      },
      OWNER_A,
    );
    const lic = await addDrugLicence({
      tenantId: TENANT_A,
      licenceNumber: "BR-H1-20",
      category: "form_20",
      licenceType: "retail",
      issuingAuthority: "SDC",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      pharmacistName: "Dr. Pharma",
      pharmacistRegNo: "BR-PC-100",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: OWNER_A,
      createdBy: OWNER_A,
    });
    await verifyDrugLicencePharmacist(
      TENANT_A,
      lic.id,
      "manually_verified",
      "Verified state council certificate",
      OWNER_A,
    );
    const rx = await addPrescription({
      tenantId: TENANT_A,
      referenceNumber: "RX-H1-JE-1",
      prescriptionDate: "2026-06-10",
      validUntil: "2028-12-31",
      doctorName: "Dr. Sen",
      patientName: "Patient One",
      items: [{ medicineId: h1Med.id, medicineName: h1Med.name, prescribedQuantity: 3 }],
      createdBy: OWNER_A,
    });

    let capturedPayload: AtomicRestrictedSaleCommitInput | null = null;
    const result = await createRestrictedSaleOnline(
      {
        tenantId: TENANT_A,
        invoiceNumber: "INV/2627/H1J1",
        saleDate: Date.parse("2026-06-15"),
        prescriptionId: rx.id,
        prescriptionReference: rx.referenceNumber,
        items: [{ medicineId: h1Med.id, quantity: 2, unitPricePaise: 11200 }],
        paymentMethod: "cash",
        paidPaise: 22400,
        createdBy: OWNER_A,
      },
      {
        isOnline: true,
        ensurePrerequisites: async () => undefined,
        commitToCloud: async (payload) => {
          capturedPayload = payload;
          return { status: "committed", saleId: payload.sale.id };
        },
      },
    );

    expect(capturedPayload?.journalEntry).toBeDefined();
    expect(capturedPayload?.journalEntry?.sourceId).toBe(result.sale.id);
    expect(capturedPayload?.journalEntry?.operationId).toBe(`je:sale:${result.sale.id}`);
    expect(capturedPayload?.journalEntry?.totalDebitPaise).toBe(
      capturedPayload?.journalEntry?.totalCreditPaise,
    );

    // Journal persisted locally and NOT queued to syncQueue as separate un-paired op
    const localJournals = await localDb.journalEntries
      .where("tenantId")
      .equals(TENANT_A)
      .toArray();
    const saleJournal = localJournals.find((j) => j.sourceId === result.sale.id);
    expect(saleJournal?.status).toBe("posted");
    const queuedJe = (
      await localDb.syncQueue.where("tenantId").equals(TENANT_A).toArray()
    ).filter((q) => q.entity === "journalEntry" && q.recordId === saleJournal?.id);
    expect(queuedJe).toHaveLength(0);

    // Partial-local verification fails closed if journal is missing, then recovery restores it
    await localDb.journalEntries.delete(saleJournal!.id);
    const recoveryBundle = {
      sale: result.sale,
      saleItems: await localDb.saleItems
        .where("[tenantId+saleId]")
        .equals([TENANT_A, result.sale.id])
        .toArray(),
      stockMovements: (
        await localDb.stockMovements.where("tenantId").equals(TENANT_A).toArray()
      ).filter((m) => m.referenceId === result.sale.id),
      updatedBatches: [],
      registerEntries: (
        await localDb.restrictedRegister.where("tenantId").equals(TENANT_A).toArray()
      ).filter((r) => r.saleId === result.sale.id),
      complianceAudits: (
        await localDb.auditLogs.where("tenantId").equals(TENANT_A).toArray()
      ).filter((a) => a.entityId === result.sale.id),
      journalEntry: capturedPayload!.journalEntry!,
      batchDeductions: [],
      hasRestrictedOrRxItems: true,
      prescriptionId: rx.id,
      prescriptionItems: [],
    };
    const verifiedMissingJe = await verifyCommittedRestrictedSaleLocally(recoveryBundle);
    expect(verifiedMissingJe).toBe(false);

    // Re-register durable recovery and repair idempotently
    await savePendingRestrictedRecovery({
      id: result.sale.id,
      tenantId: TENANT_A,
      userId: OWNER_A,
      invoiceNumber: result.sale.invoiceNumber,
      bundle: recoveryBundle,
      stableIds: {
        saleId: result.sale.id,
        itemIds: recoveryBundle.saleItems.map((i) => i.id),
        movementIds: recoveryBundle.stockMovements.map((m) => m.id),
        registerIds: recoveryBundle.registerEntries.map((r) => r.id),
        auditIds: recoveryBundle.complianceAudits.map((a) => a.id),
        saleOperationId: result.sale.operationId ?? `op:${result.sale.id}`,
        extras: { saleJournal: saleJournal!.id },
      },
    });
    const repaired = await recoverPendingRestrictedSaleLocally(
      TENANT_A,
      OWNER_A,
      result.sale.id,
    );
    expect(repaired.sale.id).toBe(result.sale.id);
    expect((await localDb.journalEntries.get(saleJournal!.id))?.status).toBe("posted");
  });

  it("HIGH-2 & LOW-1: splits mixed-GST partial sales/purchase return taxes by item slab and matches Gross Profit Margin to P&L", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const supplier = await addSupplier({
      tenantId: TENANT_A,
      name: "Mixed GST Distributor",
      phone: "9876500001",
      createdBy: OWNER_A,
    });
    const med5 = await addMedicine({
      tenantId: TENANT_A,
      name: "Item 5% GST",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
    });
    const med18 = await addMedicine({
      tenantId: TENANT_A,
      name: "Item 18% GST",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 1800,
      gstInclusive: true,
    });

    const p = await createPurchase({
      tenantId: TENANT_A,
      invoiceNumber: "SUP/MIX/1",
      supplierId: supplier.id,
      purchaseDate: Date.parse("2026-06-01"),
      paymentMethod: "cash",
      items: [
        {
          medicineId: med5.id,
          batchNumber: "M5-1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 10,
          purchasePricePaise: 5000,
          mrpPaise: 10500,
          gstRateBps: 500,
          gstInclusive: true,
        },
        {
          medicineId: med18.id,
          batchNumber: "M18-1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 10,
          purchasePricePaise: 10000,
          mrpPaise: 23600,
          gstRateBps: 1800,
          gstInclusive: true,
        },
      ],
      paidPaise: 150000,
      createdBy: OWNER_A,
    });

    const sale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/MIX/1",
      saleDate: Date.parse("2026-06-05"),
      items: [
        { medicineId: med5.id, quantity: 2, unitPricePaise: 10500 },
        { medicineId: med18.id, quantity: 2, unitPricePaise: 23600 },
      ],
      paymentMethod: "cash",
      paidPaise: 68200,
      createdBy: OWNER_A,
    });

    const saleItem5 = sale.items.find((i) => i.medicineId === med5.id)!;
    const saleItem18 = sale.items.find((i) => i.medicineId === med18.id)!;

    // Partial return of 1 unit each (105.00 [tax=5.00] + 236.00 [tax=36.00] = 341.00; tax=41.00; taxable=300.00)
    const sr = await createSalesReturn({
      tenantId: TENANT_A,
      saleId: sale.id,
      returnDate: "2026-06-06",
      refundMethod: "cash",
      reason: "Partial mixed GST return",
      items: [
        { saleItemId: saleItem5.id, quantity: 1, restockable: true },
        { saleItemId: saleItem18.id, quantity: 1, restockable: true },
      ],
      createdBy: OWNER_A,
    });

    const srJournal = (await getJournalEntries(TENANT_A)).find(
      (j) => j.sourceType === "sales_return" && j.sourceId === sr.id && j.status === "posted",
    )!;
    const outCgstLine = srJournal.lines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.OUTPUT_CGST)!;
    const outSgstLine = srJournal.lines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.OUTPUT_SGST)!;
    const salesReturnLine = srJournal.lines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.SALES_RETURNS)!;
    // Exact per-item slab sum: 250 + 1800 = 2050 CGST, 2050 SGST, 30000 Sales Return
    expect(outCgstLine.debitPaise).toBe(2050);
    expect(outSgstLine.debitPaise).toBe(2050);
    expect(salesReturnLine.debitPaise).toBe(30000);

    // Gross profit margin deducts tax-exclusive return value (30000), matching P&L
    const margin = await getGrossProfitMarginReport({
      tenantId: TENANT_A,
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    });
    const pnl = await getProfitAndLossReport({
      tenantId: TENANT_A,
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    });
    expect(margin.totalRevenueExclTaxPaise).toBe(30000);
    expect(margin.totalGrossProfitPaise).toBe(pnl.grossProfitPaise);

    // Mixed-GST partial purchase return
    const pItems = await localDb.purchaseItems.where("purchaseId").equals(p.id).toArray();
    const pr = await createPurchaseReturn({
      tenantId: TENANT_A,
      purchaseId: p.id,
      returnDate: "2026-06-07",
      settlementMethod: "cash_refund",
      reason: "Partial mixed purchase return",
      items: [
        { purchaseItemId: pItems.find((i) => i.medicineId === med5.id)!.id, quantity: 2 },
        { purchaseItemId: pItems.find((i) => i.medicineId === med18.id)!.id, quantity: 1 },
      ],
      createdBy: OWNER_A,
    });
    const prJournal = (await getJournalEntries(TENANT_A)).find(
      (j) => j.sourceType === "purchase_return" && j.sourceId === pr.id && j.status === "posted",
    )!;
    const inCgstLine = prJournal.lines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.INPUT_CGST)!;
    const inSgstLine = prJournal.lines.find((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.INPUT_SGST)!;
    const pItem5 = pItems.find((i) => i.medicineId === med5.id)!;
    const pItem18 = pItems.find((i) => i.medicineId === med18.id)!;
    const prItem5Tax = Math.round((pItem5.taxPaise * 2) / 10);
    const prItem18Tax = Math.round((pItem18.taxPaise * 1) / 10);
    const prItem5Cgst = Math.round((prItem5Tax * pItem5.cgstPaise) / (pItem5.cgstPaise + pItem5.sgstPaise));
    const prItem18Cgst = Math.round((prItem18Tax * pItem18.cgstPaise) / (pItem18.cgstPaise + pItem18.sgstPaise));
    expect(inCgstLine.creditPaise).toBe(prItem5Cgst + prItem18Cgst);
    expect(inSgstLine.creditPaise).toBe(
      (prItem5Tax - prItem5Cgst) + (prItem18Tax - prItem18Cgst),
    );
  });

  it("HIGH-3 & MEDIUM-2: keeps backdated expense reversals on original expenseDate, avoids double-posting edited expenses in backfill, and audits backfill", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const exp = await addExpense({
      tenantId: TENANT_A,
      category: "electricity",
      title: "April Electricity",
      amountPaise: 15_000,
      paymentMethod: "cash",
      expenseDate: Date.parse("2026-04-10"),
      createdBy: OWNER_A,
    });
    // Edit backdated April expense during June -> reversal MUST remain on 2026-04-10
    await updateExpense(TENANT_A, exp.id, {
      amountPaise: 18_000,
      now: Date.parse("2026-06-20T12:00:00Z"),
    });

    const aprPnl = await getProfitAndLossReport({
      tenantId: TENANT_A,
      startDate: "2026-04-01",
      endDate: "2026-04-30",
    });
    const decPnl = await getProfitAndLossReport({
      tenantId: TENANT_A,
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
    expect(aprPnl.operatingExpensesPaise).toBe(18_000);
    expect(decPnl.operatingExpensesPaise).toBe(0);

    const journalsBeforeBackfill = (await getJournalEntries(TENANT_A)).filter(
      (j) => j.sourceId === exp.id || j.sourceType === "reversal",
    );
    expect(journalsBeforeBackfill.filter((j) => j.status === "posted" && j.sourceType === "expense")).toHaveLength(1);
    expect(
      journalsBeforeBackfill
        .filter((j) => j.sourceType === "reversal")
        .every((j) => j.entryDate === "2026-04-10"),
    ).toBe(true);

    // Backfill must NOT double-post an edited expense that already has journals
    const backfillRes = await backfillAccountingLedger(TENANT_A, OWNER_A);
    expect(backfillRes.journalEntriesCreated).toBe(0);

    // Legacy missing-journal expense gets backfilled + audit-logged
    const exp2 = await addExpense({
      tenantId: TENANT_A,
      category: "rent",
      title: "Legacy Rent",
      amountPaise: 25_000,
      paymentMethod: "upi",
      expenseDate: Date.parse("2026-05-01"),
      createdBy: OWNER_A,
    });
    const exp2Je = (await getJournalEntries(TENANT_A)).find(
      (j) => j.sourceType === "expense" && j.sourceId === exp2.id,
    )!;
    await localDb.journalEntries.delete(exp2Je.id);
    const backfillRes2 = await backfillAccountingLedger(TENANT_A, OWNER_A);
    expect(backfillRes2.journalEntriesCreated).toBe(1);

    const audits = await localDb.auditLogs.where("tenantId").equals(TENANT_A).toArray();
    expect(
      audits.some((a) => a.entity === "journal_entry" && a.action === "post" && a.metadata?.operation === "ledger_backfill"),
    ).toBe(true);

    // Delete April expense -> reversal also stays in April
    await deleteExpense(TENANT_A, exp.id);
    const aprPnlAfterDel = await getProfitAndLossReport({
      tenantId: TENANT_A,
      startDate: "2026-04-01",
      endDate: "2026-04-30",
    });
    const decPnlAfterDel = await getProfitAndLossReport({
      tenantId: TENANT_A,
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
    expect(aprPnlAfterDel.operatingExpensesPaise).toBe(0);
    expect(decPnlAfterDel.operatingExpensesPaise).toBe(0);
  });

  it("HIGH-4 & MEDIUM-6: enforces unconditional checksums, v5 missing-checksum rejection, pending recovery blocks, duplicate operationId/line-sum rejection, and drops stale syncQueue", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    await ensureDefaultChartOfAccounts(TENANT_A, OWNER_A);
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Hardened Backup Med",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
    });
    const cashId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.CASH);
    const capId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.OWNER_CAPITAL);
    await createManualJournalEntry({
      tenantId: TENANT_A,
      entryDate: "2026-06-10",
      narration: "Capital 1",
      lines: [
        { accountId: cashId, debitPaise: 5000, creditPaise: 0 },
        { accountId: capId, debitPaise: 0, creditPaise: 5000 },
      ],
      createdBy: OWNER_A,
    });

    const backup = await createStoreBackup(TENANT_A);

    // 1. Direct restoreStoreBackup tamper check (not just FromJson)
    const tamperedDirect = structuredClone(backup);
    tamperedDirect.data.medicines[0].name = "Direct Object Tamper";
    await expect(
      restoreStoreBackup(TENANT_A, tamperedDirect, { allowReplaceHistory: true }),
    ).rejects.toThrow(/checksum mismatch/i);

    // 2. v5 backup with stripped checksum classified as "mismatch" and rejected
    const v5MissingChecksum = structuredClone(backup);
    delete v5MissingChecksum.manifest!.sha256Checksum;
    const missingChecksumPreview = await validateAndPreviewStoreBackup(
      JSON.stringify(v5MissingChecksum),
      TENANT_A,
    );
    expect(missingChecksumPreview.checksumStatus).toBe("mismatch");
    await expect(
      restoreStoreBackup(TENANT_A, missingChecksumPreview.backup, {
        allowReplaceHistory: true,
      }),
    ).rejects.toThrow(/checksum/i);

    const resign = async (b: StoreBackup): Promise<StoreBackup> => {
      const counts = Object.fromEntries(
        Object.entries(b.data).map(([k, v]) => [k, v.length]),
      ) as NonNullable<StoreBackup["manifest"]>["recordCounts"];
      const sha256Checksum = await computeBackupChecksum({
        format: b.format,
        schemaVersion: b.schemaVersion,
        dbVersion: b.dbVersion,
        tenantId: b.tenantId,
        exportedAt: b.exportedAt,
        recordCounts: counts,
        data: b.data,
      });
      return {
        ...b,
        manifest: {
          ...b.manifest!,
          recordCounts: counts,
          totalRecords: Object.values(counts).reduce((s, n) => s + n, 0),
          sha256Checksum,
        },
      };
    };

    // 3. Duplicate journalEntries operationId rejected even with valid checksum
    const dupOpBackup = structuredClone(backup);
    dupOpBackup.data.journalEntries.push({
      ...dupOpBackup.data.journalEntries[0],
      id: "je-dup-op-2",
      entryNumber: "JV/2627/99999",
    });
    await expect(
      restoreStoreBackup(TENANT_A, await resign(dupOpBackup), { allowReplaceHistory: true }),
    ).rejects.toThrow(/duplicate journal operationId/i);

    // 4. Tampered line totals rejected even with valid checksum
    const badLineBackup = structuredClone(backup);
    badLineBackup.data.journalEntries[0] = {
      ...badLineBackup.data.journalEntries[0],
      lines: [
        { ...badLineBackup.data.journalEntries[0].lines[0], debitPaise: 9999 },
        badLineBackup.data.journalEntries[0].lines[1],
      ],
    };
    await expect(
      restoreStoreBackup(TENANT_A, await resign(badLineBackup), { allowReplaceHistory: true }),
    ).rejects.toThrow(/totals do not match line sums/i);

    // 5. Pending restricted recovery blocks preview and restore until cleared
    await savePendingRestrictedRecovery({
      id: "pending-rec-block",
      tenantId: TENANT_A,
      userId: OWNER_A,
      invoiceNumber: "INV/BLOCK/1",
      bundle: {
        sale: {
          id: "pending-rec-block",
          tenantId: TENANT_A,
          invoiceNumber: "INV/BLOCK/1",
          customerName: "Walk-in",
          saleDate: Date.now(),
          items: [],
          subtotalPaise: 100,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 100,
          paidPaise: 100,
          duePaise: 0,
          paymentMethod: "cash",
          status: "completed",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          createdBy: OWNER_A,
        },
        saleItems: [],
        stockMovements: [],
        updatedBatches: [],
        registerEntries: [],
        complianceAudits: [],
        batchDeductions: [],
        hasRestrictedOrRxItems: false,
        prescriptionItems: [],
      },
      stableIds: {
        saleId: "pending-rec-block",
        itemIds: [],
        movementIds: [],
        registerIds: [],
        auditIds: [],
        saleOperationId: "op-pending-block",
        extras: {},
      },
    });
    const blockedPreview = await validateAndPreviewStoreBackup(
      JSON.stringify(backup),
      TENANT_A,
    );
    expect(blockedPreview.pendingRecoveryCount).toBe(1);
    await expect(
      restoreStoreBackup(TENANT_A, backup, { allowReplaceHistory: true }),
    ).rejects.toThrow(/await local recovery/i);
    await deletePendingRestrictedRecovery("pending-rec-block");

    // 6. Stale syncQueue entries inside backup are dropped on restore
    const withStaleSync = structuredClone(backup);
    withStaleSync.data.syncQueue = [makeSyncOp("medicine", "update")];
    const signedStale = await resign(withStaleSync);
    await restoreStoreBackup(TENANT_A, signedStale, { allowReplaceHistory: true });
    expect(
      await localDb.syncQueue.where("tenantId").equals(TENANT_A).count(),
    ).toBe(0);
    expect((await localDb.medicines.get(med.id))?.name).toBe("Hardened Backup Med");
  });

  it("MEDIUM-1: pairs journal reversal create + original update atomically in syncPendingOperations", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    await ensureDefaultChartOfAccounts(TENANT_A, OWNER_A);
    const cashId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.CASH);
    const capId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.OWNER_CAPITAL);
    const je = await createManualJournalEntry({
      tenantId: TENANT_A,
      entryDate: "2026-06-10",
      narration: "Entry to reverse atomically",
      lines: [
        { accountId: cashId, debitPaise: 5_000, creditPaise: 0 },
        { accountId: capId, debitPaise: 0, creditPaise: 5_000 },
      ],
      createdBy: OWNER_A,
    });
    // Clear existing queued ops for clean focus on the reversal pair
    await localDb.syncQueue.where("tenantId").equals(TENANT_A).delete();

    const { reversal } = await reverseJournalEntry({
      tenantId: TENANT_A,
      entryId: je.id,
      reversalDate: "2026-06-11",
      reason: "Test atomic reversal sync",
      reversedBy: OWNER_A,
    });

    const pairCalls: Array<{ revPath: string; origPath: string }> = [];
    const mockAdapter: CloudSyncAdapter = {
      async getDocument() {
        return null;
      },
      async createDocumentIfAbsent() {
        return { status: "created" };
      },
      async commitJournalReversalPair(revPath, revData, _revHash, origPath, origData) {
        pairCalls.push({ revPath, origPath });
        expect(revData.id).toBe(reversal.id);
        expect(revData.sourceType).toBe("reversal");
        expect(origData.status).toBe("reversed");
        expect(origData.reversalEntryId).toBe(reversal.id);
        return { status: "created" };
      },
      async updateDocumentSafe() {
        throw new Error("Individual updateDocumentSafe should NOT be called for paired reversal!");
      },
      async deleteDocument() {},
    };

    const syncRes = await syncPendingOperations(TENANT_A, {
      adapter: mockAdapter,
      skipSessionCheck: true,
      actorRole: "owner",
    });
    expect(pairCalls).toHaveLength(1);
    expect(syncRes.synced).toBe(3);
    expect(syncRes.failed).toBe(0);
    const remainingPending = await localDb.syncQueue
      .where("[tenantId+status]")
      .equals([TENANT_A, "pending"])
      .count();
    expect(remainingPending).toBe(0);
  });

  it("MEDIUM-3, MEDIUM-4, MEDIUM-5, MEDIUM-7 & LOW-2: reconciles paymentMethod filters, opening/advance ageing, purchase paymentMethod & walk-in return cash outflows, strict FY validation, and subledger drift detection", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const custOpen = await addCustomer({
      tenantId: TENANT_A,
      name: "Opening Due Customer",
      phone: "9876511111",
      openingBalancePaise: 50_000,
      createdBy: OWNER_A,
    });
    const custAdv = await addCustomer({
      tenantId: TENANT_A,
      name: "Advance Customer",
      phone: "9876522222",
      createdBy: OWNER_A,
    });
    await receiveCustomerPayment({
      tenantId: TENANT_A,
      customerId: custAdv.id,
      amountPaise: 20_000,
      paymentMethod: "upi",
      transactionDate: "2026-06-05",
      createdBy: OWNER_A,
    });

    const supOpen = await addSupplier({
      tenantId: TENANT_A,
      name: "Opening Payable Supplier",
      phone: "9876533333",
      openingBalancePaise: 30_000,
      createdBy: OWNER_A,
    });
    await recordSupplierPayment({
      tenantId: TENANT_A,
      supplierId: supOpen.id,
      amountPaise: 10_000,
      paymentMethod: "bank_transfer",
      transactionDate: "2026-06-05",
      createdBy: OWNER_A,
    });

    // MEDIUM-4: Ageing matches Customer/Supplier Outstanding (opening + advance)
    const custOut = await getCustomerOutstandingReport({ tenantId: TENANT_A });
    const recAge = await getReceivablesAgeingReport({ tenantId: TENANT_A, asOfDate: "2026-12-31" });
    expect(recAge.openingDuePaise).toBe(50_000);
    expect(recAge.unallocatedAdvancePaise).toBe(20_000);
    expect(recAge.totalDuePaise).toBe(custOut.totalNetOutstandingPaise);
    expect(recAge.rows.some((r) => r.invoiceNumber === "OPENING BALANCE" && r.partyId === custOpen.id)).toBe(true);

    const supOut = await getSupplierOutstandingReport({ tenantId: TENANT_A });
    const payAge = await getPayablesAgeingReport({ tenantId: TENANT_A, asOfDate: "2026-12-31" });
    expect(payAge.totalDuePaise).toBe(supOut.totalNetOutstandingPaise);

    // MEDIUM-5 & LOW-2: Purchase with paymentMethod "upi" + Walk-in cash sales return refund
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Paracetamol Cash/UPI",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
    });
    const pur = await createPurchase({
      tenantId: TENANT_A,
      invoiceNumber: "SUP/UPI/1",
      supplierId: supOpen.id,
      purchaseDate: Date.parse("2026-06-06"),
      paymentMethod: "upi",
      items: [
        {
          medicineId: med.id,
          batchNumber: "UPI-1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 10,
          purchasePricePaise: 4000,
          mrpPaise: 6300,
          gstRateBps: 500,
          gstInclusive: false,
        },
      ],
      paidPaise: 40_000,
      createdBy: OWNER_A,
    });
    const purJe = (await getJournalEntries(TENANT_A)).find(
      (j) => j.sourceType === "purchase" && j.sourceId === pur.id,
    )!;
    expect(purJe.lines.some((l) => l.accountCode === SYSTEM_ACCOUNT_CODES.BANK && l.creditPaise === 40_000)).toBe(true);

    const walkinSale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/WLK/1",
      saleDate: Date.parse("2026-06-07"),
      items: [{ medicineId: med.id, quantity: 2, unitPricePaise: 6300 }],
      paymentMethod: "cash",
      paidPaise: 12_600,
      createdBy: OWNER_A,
    });
    await createSalesReturn({
      tenantId: TENANT_A,
      saleId: walkinSale.id,
      returnDate: "2026-06-08",
      refundMethod: "cash",
      reason: "Walk-in refund",
      items: [{ saleItemId: walkinSale.items[0].id, quantity: 1, restockable: true }],
      createdBy: OWNER_A,
    });

    const pmtReport = await getPaymentAndCollectionReport({
      tenantId: TENANT_A,
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    });
    const upiRow = pmtReport.byPaymentMethod.find((m) => m.paymentMethod === "upi")!;
    expect(upiRow.outflowPaise).toBe(40_000);
    expect(
      pmtReport.rows.some((t) => t.id.startsWith("walkin-sr-") && t.outflowPaise === 6300),
    ).toBe(true);

    // MEDIUM-3: Expense summary filters ledger total by paymentMethod too
    await addExpense({
      tenantId: TENANT_A,
      category: "office_supplies",
      title: "Cash Stationery",
      amountPaise: 5_000,
      paymentMethod: "cash",
      expenseDate: Date.parse("2026-06-10"),
      createdBy: OWNER_A,
    });
    await addExpense({
      tenantId: TENANT_A,
      category: "electricity",
      title: "UPI Broadband",
      amountPaise: 12_000,
      paymentMethod: "upi",
      expenseDate: Date.parse("2026-06-10"),
      createdBy: OWNER_A,
    });
    const expUpi = await getExpenseSummaryReport({
      tenantId: TENANT_A,
      startDate: "2026-06-01",
      endDate: "2026-06-30",
      paymentMethod: "upi",
    });
    expect(expUpi.totalExpensesPaise).toBe(12_000);
    expect(expUpi.ledgerExpensesTotalPaise).toBe(12_000);
    expect(expUpi.variancePaise).toBe(0);

    // MEDIUM-7: Invalid FY throws & verifyLedgerIntegrity catches AR/AP/Inventory subledger drift
    await expect(
      getProfitAndLossReport({ tenantId: TENANT_A, financialYear: "2026-29" }),
    ).rejects.toThrow(/invalid financial year/i);

    const healthyBefore = await verifyLedgerIntegrity(TENANT_A);
    expect(healthyBefore.isHealthy).toBe(true);

    const arId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.ACCOUNTS_RECEIVABLE);
    const revId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.SALES_REVENUE);
    await createManualJournalEntry({
      tenantId: TENANT_A,
      entryDate: "2026-06-12",
      narration: "Unmatched manual AR posting",
      lines: [
        { accountId: arId, debitPaise: 9_000, creditPaise: 0 },
        { accountId: revId, debitPaise: 0, creditPaise: 9_000 },
      ],
      createdBy: OWNER_A,
    });

    const drifted = await verifyLedgerIntegrity(TENANT_A);
    expect(drifted.isHealthy).toBe(false);
    expect(drifted.warnings.some((w) => /Accounts Receivable/i.test(w))).toBe(true);
  });

  it("MEDIUM-8: paginates cloud export collections across multiple pages and enforces cross-tenant/cloudComplianceData integrity", async () => {
    asRole(OWNER_A, TENANT_A, "owner");

    // 1. Multi-page cursor pagination (1205 docs across 3 pages of 500)
    const totalDocs = 1205;
    let pageCalls = 0;
    const fetched = await fetchTenantCollectionPaginated(null, TENANT_A, "medicines", {
      pageSize: 500,
      readPage: async (cursor, pageLimit) => {
        pageCalls += 1;
        const start = typeof cursor === "number" ? cursor : 0;
        const end = Math.min(totalDocs, start + pageLimit);
        const docs = [];
        for (let i = start; i < end; i++) {
          docs.push({
            id: `med-${i}`,
            data: { id: `med-${i}`, tenantId: TENANT_A, name: `Med ${i}` },
            cursorToken: end,
          });
        }
        return docs;
      },
    });
    expect(pageCalls).toBe(3);
    expect(fetched).toHaveLength(totalDocs);

    // 2. exportCloudStoreBackup includes cloudComplianceData and verifiable checksum
    const cloudSnap = await exportCloudStoreBackup(TENANT_A, {
      pageSize: 2,
      readCollectionPage: async (collectionName, cursor) => {
        if (cursor) return [];
        if (collectionName === "prescriptionUsage") {
          return [
            {
              id: "rx1__med1",
              data: { id: "rx1__med1", tenantId: TENANT_A, dispensedQty: 2 },
              cursorToken: null,
            },
          ];
        }
        if (collectionName === "gstNoteNumbers") {
          return [
            {
              id: "cn_2627_CN001",
              data: { id: "cn_2627_CN001", tenantId: TENANT_A, noteNumber: "CN/2627/001" },
              cursorToken: null,
            },
          ];
        }
        return [];
      },
    });
    expect(cloudSnap.cloudComplianceData?.prescriptionUsage).toHaveLength(1);
    expect(cloudSnap.cloudComplianceData?.gstNoteNumbers).toHaveLength(1);
    expect(cloudSnap.manifest?.cloudComplianceCounts).toEqual({
      prescriptionUsage: 1,
      gstNoteNumbers: 1,
    });
    const preview = await validateAndPreviewStoreBackup(JSON.stringify(cloudSnap), TENANT_A);
    expect(preview.checksumStatus).toBe("verified");
  });

  it("final audit regression: Expense Summary 'other' filter maps to 1010 and Gross Profit matches P&L half-paisa return rounding", async () => {
    asRole(OWNER_A, TENANT_A, "owner");

    // 1. Expense Summary paymentMethod === "other" must match 1010 Cash (0 variance)
    await addExpense({
      tenantId: TENANT_A,
      category: "office_supplies",
      title: "Cash Postage",
      amountPaise: 3_000,
      paymentMethod: "cash",
      expenseDate: Date.parse("2026-07-05"),
      createdBy: OWNER_A,
    });
    await addExpense({
      tenantId: TENANT_A,
      category: "other",
      title: "Voucher Petty Expense",
      amountPaise: 4_500,
      paymentMethod: "other",
      expenseDate: Date.parse("2026-07-05"),
      createdBy: OWNER_A,
    });

    const expOther = await getExpenseSummaryReport({
      tenantId: TENANT_A,
      startDate: "2026-07-01",
      endDate: "2026-07-31",
      paymentMethod: "other",
    });
    expect(expOther.totalExpensesPaise).toBe(4_500);
    expect(expOther.ledgerExpensesTotalPaise).toBe(4_500);
    expect(expOther.variancePaise).toBe(0);

    // 2. Half-paisa (.5) rounding parity between Gross Profit Margin & P&L on partial inclusive return
    const medRound = await addMedicine({
      tenantId: TENANT_A,
      name: "Half Paisa Return Med",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
    });
    const sup = await addSupplier({
      tenantId: TENANT_A,
      name: "Rounding Supplier",
      phone: "9999900011",
      createdBy: OWNER_A,
    });
    await createPurchase({
      tenantId: TENANT_A,
      invoiceNumber: "SUP/RND/1",
      supplierId: sup.id,
      purchaseDate: Date.parse("2026-07-01"),
      paymentMethod: "cash",
      items: [
        {
          medicineId: medRound.id,
          batchNumber: "RND-1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 10,
          purchasePricePaise: 6,
          mrpPaise: 10,
          gstRateBps: 500,
          gstInclusive: false,
        },
      ],
      paidPaise: 63,
      createdBy: OWNER_A,
    });
    // 10 units * 10 paise = 100 paise inclusive @ 5% GST => tax = 5 paise, taxable = 95 paise.
    const sale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV/RND/1",
      saleDate: Date.parse("2026-07-10"),
      items: [{ medicineId: medRound.id, quantity: 10, unitPricePaise: 10 }],
      paymentMethod: "cash",
      paidPaise: 100,
      createdBy: OWNER_A,
    });
    // Partial return of 1 unit (10 paise): 10 * 5 / 100 = 0.5 -> returnTax = 1, returnTaxable = 9.
    await createSalesReturn({
      tenantId: TENANT_A,
      saleId: sale.id,
      returnDate: "2026-07-11",
      refundMethod: "cash",
      reason: "Partial rounding parity check",
      items: [{ saleItemId: sale.items[0].id, quantity: 1, restockable: true }],
      createdBy: OWNER_A,
    });

    const pnl = await getProfitAndLossReport({
      tenantId: TENANT_A,
      startDate: "2026-07-01",
      endDate: "2026-07-31",
    });
    const gp = await getGrossProfitMarginReport({
      tenantId: TENANT_A,
      startDate: "2026-07-01",
      endDate: "2026-07-31",
    });
    expect(pnl.netIncomePaise).toBe(86);
    expect(gp.totalRevenueExclTaxPaise).toBe(pnl.netIncomePaise);
    expect(gp.totalGrossProfitPaise).toBe(pnl.grossProfitPaise);
  });

  it("OBS-05: exports dbVersion 16 aligned with Dexie v16, preserves legacy <=16 restores, and rejects future/invalid dbVersions", async () => {
    asRole(OWNER_A, TENANT_A, "owner");
    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "Backup v16 Med",
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 500,
      gstInclusive: true,
      createdBy: OWNER_A,
    });

    const exported = await createStoreBackup(TENANT_A);
    expect(BACKUP_DB_VERSION).toBe(16);
    expect(exported.dbVersion).toBe(16);
    expect(exported.manifest?.dbVersion).toBe(16);

    const preview16 = await validateAndPreviewStoreBackup(
      JSON.stringify(exported),
      TENANT_A,
    );
    expect(preview16.checksumStatus).toBe("verified");
    expect(preview16.manifest.dbVersion).toBe(16);

    // Simulate legacy dbVersion 15 backup with valid checksum
    const legacy15Data = exported.data;
    const legacy15ManifestCounts = exported.manifest!.recordCounts;
    const legacy15Checksum = await computeBackupChecksum({
      format: exported.format,
      schemaVersion: exported.schemaVersion,
      dbVersion: 15,
      tenantId: TENANT_A,
      exportedAt: exported.exportedAt,
      recordCounts: legacy15ManifestCounts,
      data: legacy15Data,
    });
    const legacy15Backup: StoreBackup = {
      ...exported,
      dbVersion: 15,
      manifest: {
        ...exported.manifest!,
        dbVersion: 15,
        sha256Checksum: legacy15Checksum,
      },
    };

    const legacyPreview = await validateAndPreviewStoreBackup(
      JSON.stringify(legacy15Backup),
      TENANT_A,
    );
    expect(legacyPreview.checksumStatus).toBe("verified");
    expect(legacyPreview.manifest.dbVersion).toBe(15);

    // Clear medicines then restore legacy v15 backup cleanly
    await localDb.medicines.where("tenantId").equals(TENANT_A).delete();
    await restoreStoreBackupFromJson(TENANT_A, JSON.stringify(legacy15Backup));
    expect((await localDb.medicines.get(med.id))?.name).toBe("Backup v16 Med");

    // Reject future/unsupported dbVersion (17)
    const futureBackup = {
      ...exported,
      dbVersion: 17,
      manifest: { ...exported.manifest!, dbVersion: 17 },
    };
    expect(() => parseStoreBackup(JSON.stringify(futureBackup), TENANT_A)).toThrow(
      /database version is not supported/i,
    );

    // Reject mismatched header vs manifest dbVersion
    const mismatchedDbBackup = {
      ...exported,
      dbVersion: 15,
      manifest: { ...exported.manifest!, dbVersion: 16 },
    };
    expect(() =>
      parseStoreBackup(JSON.stringify(mismatchedDbBackup), TENANT_A),
    ).toThrow(/database version does not match/i);
  });

  it("HIGH-04 & MED-01: posts balanced ROUND_OFF journal entries for negative cash sales and positive/negative cash purchases", async () => {
    setServiceAccess({ tenantId: TENANT_A, userId: OWNER_A, role: "owner" });

    const med = await addMedicine({
      tenantId: TENANT_A,
      name: "RoundOff Journal Capsule",
      createdBy: OWNER_A,
      schedule: "OTC",
      prescriptionRequired: false,
      gstRateBps: 0,
      gstInclusive: false,
    });
    const supplier = await addSupplier({
      tenantId: TENANT_A,
      name: "RoundOff Journal Pharma",
      phone: "9999900088",
      createdBy: OWNER_A,
    });
    await addBatch(
      {
        tenantId: TENANT_A,
        medicineId: med.id,
        batchNumber: "RJ-B1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 1200,
        purchasePaise: 500,
        quantity: 10,
      },
      OWNER_A,
    );

    const negSale = await createSale({
      tenantId: TENANT_A,
      invoiceNumber: "INV-JE-RND-DOWN",
      saleDate: Date.parse("2026-12-20T06:00:00Z"),
      items: [{ medicineId: med.id, quantity: 1, unitPricePaise: 1040, gstRateBps: 0 }],
      paymentMethod: "cash",
      paidPaise: 1000,
      createdBy: OWNER_A,
    });
    expect(negSale.duePaise).toBe(0);

    const posPurchase = await createPurchase({
      tenantId: TENANT_A,
      invoiceNumber: "PUR-JE-RND-UP",
      supplierId: supplier.id,
      purchaseDate: Date.parse("2026-12-20T06:00:00Z"),
      items: [
        {
          medicineId: med.id,
          batchNumber: "RJ-B2",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 1,
          purchasePricePaise: 1050,
          mrpPaise: 1500,
          gstRateBps: 0,
          gstInclusive: false,
        },
      ],
      paidPaise: 1100,
      paymentMethod: "cash",
      createdBy: OWNER_A,
    });
    expect(posPurchase.duePaise).toBe(0);

    const negPurchase = await createPurchase({
      tenantId: TENANT_A,
      invoiceNumber: "PUR-JE-RND-DOWN",
      supplierId: supplier.id,
      purchaseDate: Date.parse("2026-12-20T06:00:00Z"),
      items: [
        {
          medicineId: med.id,
          batchNumber: "RJ-B3",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 1,
          purchasePricePaise: 1040,
          mrpPaise: 1500,
          gstRateBps: 0,
          gstInclusive: false,
        },
      ],
      paidPaise: 1000,
      paymentMethod: "cash",
      createdBy: OWNER_A,
    });
    expect(negPurchase.duePaise).toBe(0);

    const entries = await getJournalEntries(TENANT_A);
    const roundOffId = systemAccountId(TENANT_A, SYSTEM_ACCOUNT_CODES.ROUND_OFF);

    const saleJe = entries.find((e) => e.sourceType === "sale" && e.sourceId === negSale.id);
    expect(saleJe).toBeDefined();
    expect(saleJe!.totalDebitPaise).toBe(saleJe!.totalCreditPaise);
    expect(saleJe!.lines.find((l) => l.accountId === roundOffId)).toMatchObject({
      debitPaise: 40,
      creditPaise: 0,
    });

    const posPurJe = entries.find((e) => e.sourceType === "purchase" && e.sourceId === posPurchase.id);
    expect(posPurJe).toBeDefined();
    expect(posPurJe!.totalDebitPaise).toBe(posPurJe!.totalCreditPaise);
    expect(posPurJe!.lines.find((l) => l.accountId === roundOffId)).toMatchObject({
      debitPaise: 50,
      creditPaise: 0,
    });

    const negPurJe = entries.find((e) => e.sourceType === "purchase" && e.sourceId === negPurchase.id);
    expect(negPurJe).toBeDefined();
    expect(negPurJe!.totalDebitPaise).toBe(negPurJe!.totalCreditPaise);
    expect(negPurJe!.lines.find((l) => l.accountId === roundOffId)).toMatchObject({
      debitPaise: 0,
      creditPaise: 40,
    });

    const integrity = await verifyLedgerIntegrity(TENANT_A);
    expect(integrity.trialBalanceBalanced).toBe(true);
    expect(integrity.totalDebitPaise).toBe(integrity.totalCreditPaise);
  });
});

