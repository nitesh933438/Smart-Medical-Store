# Smart Medical Store — Phase 4 Accounting Model
## Chart of Accounts, Posting Rules, Immutability & Financial Reports

**Date:** 2026-12-26  
**Precision Standard:** All ledger amounts, balances, taxes, and report totals use **signed/non-negative safe integer paise** (`Number.isSafeInteger`). No floating-point arithmetic is used for storage or aggregation.

---

## 1. Seeded 29-Account Indian Pharmacy Chart of Accounts

Seeded idempotently per tenant by `ensureDefaultChartOfAccounts` (`coa:{tenantId}:{code}`):

| Code | Account Name | Group | Normal Balance | SubType |
|---|---|---|---|---|
| `1010` | Cash in Hand | asset | debit | `cash` |
| `1020` | Bank Account | asset | debit | `bank` |
| `1100` | Accounts Receivable | asset | debit | `receivable` |
| `1200` | Medicine Inventory | asset | debit | `inventory` |
| `1310` | Input CGST | asset | debit | `tax_input` |
| `1320` | Input SGST | asset | debit | `tax_input` |
| `1330` | Input IGST | asset | debit | `tax_input` |
| `1410` | Supplier Advances | asset | debit | `supplier_advance` |
| `2010` | Accounts Payable | liability | credit | `payable` |
| `2110` | Output CGST | liability | credit | `tax_output` |
| `2120` | Output SGST | liability | credit | `tax_output` |
| `2130` | Output IGST | liability | credit | `tax_output` |
| `2210` | Customer Advances | liability | credit | `customer_advance` |
| `3010` | Owner Capital | equity | credit | `capital` |
| `3090` | Opening Balance Offset | equity | credit | `opening_equity` |
| `4010` | Pharmacy Sales Revenue | income | credit | `sales_revenue` |
| `4020` | Sales Returns & Allowances | income | debit | `sales_return` |
| `4900` | Other Operating Income | income | credit | `other_income` |
| `5010` | Cost of Goods Sold | expense | debit | `cogs` |
| `5020` | Purchase Credits & Discounts | expense | credit | `discount_received` |
| `5110` | Inventory Adjustments & Write-Offs | expense | debit | `inventory_adjustment` |
| `5210` | Shop Rent Expense | expense | debit | `operating_expense` |
| `5220` | Staff Salaries | expense | debit | `operating_expense` |
| `5230` | Electricity & Utilities | expense | debit | `operating_expense` |
| `5240` | Freight & Transport | expense | debit | `operating_expense` |
| `5250` | Repairs & Maintenance | expense | debit | `operating_expense` |
| `5260` | Office & Store Supplies | expense | debit | `operating_expense` |
| `5270` | General Operating Expenses | expense | debit | `operating_expense` |
| `5900` | Round Off Adjustment | expense | debit | `round_off` |

System accounts (`isSystem: true`) cannot be deactivated or have their code/group/subType altered; custom accounts added by owner/manager/accountant must have unique codes per tenant and are never hard-deleted once referenced.

---

## 2. Automated Double-Entry Posting Rules

Every operational posting runs inside the **same Dexie read-write transaction** as the source business record and uses deterministic `operationId` (`je:{sourceType}:{sourceId}[:{suffix}]`) so replays/backfills never double-post.

1. **Sales (`salesService.ts` -> `postSaleJournalInTx` & `restrictedDispensing.ts`)**:
   - **Revenue & Settlement legs:**
     - Dr `1010 Cash in Hand` (if `paymentMethod === "cash"` and `paidPaise > 0`) OR Dr `1020 Bank Account` (if UPI/card/bank transfer) for `paidPaise`
     - Dr `1100 Accounts Receivable` for `duePaise`
     - Cr `4010 Pharmacy Sales Revenue` for total taxable value (`subtotalPaise - discountPaise` net of GST on inclusive items)
     - Cr `2110 Output CGST`, `2120 Output SGST`, `2130 Output IGST` per invoice GST breakdown
   - **Perpetual COGS leg:**
     - Dr `5010 Cost of Goods Sold` = `sum(saleItem.quantity * batch.purchasePaise)`
     - Cr `1200 Medicine Inventory` = same COGS paise
   - **Online Restricted Sales:** `buildSaleJournalEntry` builds the identical deterministic `je:sale:${sale.id}` entry, which is committed atomically in the Firestore restricted-sale transaction and saved/verified locally without creating a redundant `syncQueue` upload.
2. **Purchases (`purchaseService.ts` -> `postPurchaseJournalInTx`)**:
   - Uses explicit `PurchaseRecord.paymentMethod` (`"cash" | "upi" | "card" | "bank_transfer"`, defaulting safely to `"cash"` when omitted on legacy records).
   - Dr `1200 Medicine Inventory` for net taxable purchase value
   - Dr `1310 Input CGST`, `1320 Input SGST`, `1330 Input IGST` per purchase GST breakdown
   - Cr `1010 Cash in Hand` (for `"cash"`) / `1020 Bank Account` (for `"upi" | "card" | "bank_transfer"`) for `paidPaise`
   - Cr `2010 Accounts Payable` for `duePaise`
3. **Sales Returns (`salesReturnService.ts` -> `postSalesReturnJournalInTx`)**:
   - Uses exact per-item GST slab matching via `splitTaxForReturn` across `saleItems` + `returnItems` (preserving exact integer-paise conservation across mixed-GST invoices) instead of invoice-wide proportional averages.
   - Dr `4020 Sales Returns & Allowances` (taxable return value)
   - Dr `2110/2120/2130 Output GST` (CGST/SGST/IGST reversed per returned line)
   - Cr `1100 Accounts Receivable` (credit/due reduction) and/or `1010 Cash` / `1020 Bank` / `2210 Customer Advances` per settlement allocation
   - For restockable returned units (`restockable: true`): Dr `1200 Medicine Inventory` / Cr `5010 Cost of Goods Sold` at original batch cost.
4. **Purchase Returns (`purchaseReturnService.ts` -> `postPurchaseReturnJournalInTx`)**:
   - Uses exact per-item GST slab matching (`splitTaxForReturn` with `purchaseItems` + `returnItems`) for mixed-GST purchase returns.
   - Dr `2010 Accounts Payable` / `1010 Cash` / `1020 Bank` / `1410 Supplier Advances` per settlement method
   - Cr `1200 Medicine Inventory` (taxable cost returned)
   - Cr `1310/1320/1330 Input GST` (CGST/SGST/IGST reversed per returned line)
5. **Operating Expenses (`expenseService.ts`)**:
   - Create: Dr Category Expense (`5210`–`5270`) / Cr `1010 Cash` or `1020 Bank`.
   - Update: Reverses previous expense journal via compensating reversal (`reverseExpenseJournalInTx`) preserving `originalExpenseDate` on the reversal entry so prior-period totals net cleanly, then posts updated journal on the new `expenseDate` (preserving deterministic `je:expense:${id}` for legacy unjournaled first-time edits or `String(now)` replacement operation IDs on subsequent edits).
   - Delete: Reverses expense journal on `existing.expenseDate` cleanly without erasing immutable ledger history.
6. **Customer Receipts, Supplier Payments & Reversals (`paymentLedgerService.ts`)**:
   - Customer Receipt: Dr `1010 Cash` or `1020 Bank` / Cr `1100 Accounts Receivable` (allocated) + Cr `2210 Customer Advances` (unallocated excess).
   - Supplier Payment: Dr `2010 Accounts Payable` (allocated) + Dr `1410 Supplier Advances` (excess) / Cr `1010 Cash` or `1020 Bank`.
   - Payment Reversal: Automatically posts exact inverse compensating journal.
7. **Opening Balances (`customerService.ts`, `supplierService.ts`, `inventoryService.ts`, `accountingEngine.ts`)**:
   - Customer Opening Balance: Dr `1100 Accounts Receivable` / Cr `3090 Opening Balance Offset`.
   - Supplier Opening Balance: Dr `3090 Opening Balance Offset` / Cr `2010 Accounts Payable`.
   - Opening Stock (`addBatch`): Dr `1200 Medicine Inventory` / Cr `3090 Opening Balance Offset`.
   - COA Account Opening Balance Adjustment: Balanced against `3090 Opening Balance Offset` (reversible, never mutated silently).
8. **Standalone GST Credit / Debit Notes (`complianceService.ts` -> `postGstNoteJournalInTx`)**:
   - Only posts an incremental accounting entry when the GST note is **not** already covered by a linked `returnId` (preventing double-counting GST & revenue/inventory on return-linked CN/DN).
   - Credit Note (standalone): Dr `4020 Sales Returns & Allowances` + Dr Output GST / Cr `1100 Accounts Receivable`.
   - Debit Note (standalone): Dr `2010 Accounts Payable` / Cr `5020 Purchase Credits & Discounts` + Cr Input GST.
9. **Inventory Stock Adjustments (`inventoryService.ts` -> `adjustBatchStock`)**:
   - Positive adjustment: Dr `1200 Medicine Inventory` / Cr `5110 Inventory Adjustments & Write-Offs`.
   - Negative adjustment (shrinkage/damage/expiry write-off): Dr `5110 Inventory Adjustments & Write-Offs` / Cr `1200 Medicine Inventory`.
10. **Ledger Backfill (`accountingEngine.ts` -> `backfillAccountingLedger`)**:
    - Processes transactions chronologically (returns ordered cleanly), skips already-journaled edited legacy expenses (`updatedAt !== createdAt` where any `je:expense:${id}` already exists), and records an audited `auditLogs` entry (`entity: "journal_entry"`, `action: "post"`, `metadata.operation: "ledger_backfill"`).

---

## 3. Journal Entry Lifecycle & Immutability

- **`draft`**: Editable and deletable (`updateDraftJournalEntry`, `deleteDraftJournalEntry`). Excluded from all financial statements and Trial Balance.
- **`posted`**: Validated (`lines.length >= 2`, `totalDebitPaise === totalCreditPaise > 0`, valid accounts). Strictly immutable (`update`/`delete` rejected in both local services and `firestore.rules`).
- **`reversed`**: Only valid transition from `posted` via `reverseJournalEntry`, which atomically marks the original entry `status: "reversed"` (with `reversalEntryId`, `reversedBy`, `reversedAt`, `reversalReason`) and posts a new inverted entry (`reversedEntryId`). Sync uploads pair pending reversal creation + original update into an atomic Firestore batch (`commitJournalReversalPair`), and `firestore.rules` verifies symmetric link fields (`reversalEntryId` <-> `reversedEntryId`) and `totalDebitPaise` parity via `get`/`getAfter`.

---

## 4. The 20 Financial & Operational Reports & Ledger Verification

Implemented in `src/database/local/financialReportsService.ts` with strict `YYYY-YY` Indian financial year validation (`resolveReportDateBounds`):

1. **Profit & Loss Statement** (`getProfitAndLossReport`)
2. **Balance Sheet** (`getBalanceSheetReport`, verifying Assets == Liabilities + Equity including current-period net profit/retained earnings)
3. **Trial Balance** (`getTrialBalanceReport`, opening, movement, and closing debit/credit columns)
4. **Account Ledger** (`getAccountLedgerReport`, running balance per COA account)
5. **Cash Book** (`getCashBookReport`, backed by account `1010`)
6. **Bank Book** (`getBankBookReport`, backed by account `1020`)
7. **Cash Flow Statement** (`getCashFlowStatementReport`, direct cash & bank movement tie-out)
8. **General Ledger** (`getGeneralLedgerReport`, chronological posted lines)
9. **Customer Outstanding** (`getCustomerOutstandingReport`, derived from immutable invoices + returns + allocations + opening balance)
10. **Supplier Outstanding** (`getSupplierOutstandingReport`)
11. **Receivables Ageing** (`getReceivablesAgeingReport`: 0–30, 31–60, 61–90, 90+ days; supports `asOfDate`/`endDate`, includes customer opening balances, and tracks `unallocatedAdvancePaise` so total net receivable matches Customer Outstanding)
12. **Payables Ageing** (`getPayablesAgeingReport`: 0–30, 31–60, 61–90, 90+ days; supports `asOfDate`/`endDate`, includes supplier opening balances, and tracks `unallocatedAdvancePaise` so total net payable matches Supplier Outstanding)
13. **Daily Sales & Purchase Summary** (`getDailySalesAndPurchaseSummaryReport`)
14. **Gross Profit Margin Report** (`getGrossProfitMarginReport`, computes `returnTaxPaise` using the exact same rounding rule as `splitTaxForReturn` and subtracts from `returnAmountPaise` for exact 1-paisa parity with P&L)
15. **Expense Summary Report** (`getExpenseSummaryReport`, uses `getSettlementAccountCode` consistently across all `paymentMethod` values—including `"other"` -> `1010` Cash—for zero ledger variance)
16. **Stock Valuation Report** (`getStockValuationReport`: separates **Active Sellable** cost/MRP vs **Expired** vs **Recalled/Quarantined** excluded inventory, plus movement integrity check)
17. **Stock Movement Report** (`getStockMovementReport`)
18. **GST & HSN Summary Report** (`getGstAndHsnReport`)
19. **Credit & Debit Note Summary Report** (`getCreditDebitNoteSummaryReport`)
20. **Payment & Collection Report** (`getPaymentAndCollectionReport`, reflects `purchase.paymentMethod ?? "cash"` and walk-in cash sales return outflows `walkin-sr-...`)

**Subledger & GL Control Verification (`verifyLedgerIntegrity`):** Verifies Trial Balance balance, Balance Sheet equation, and checks drift between GL control accounts and subledgers: `1100 Accounts Receivable` vs Customer Subledger, `2010 Accounts Payable` vs Supplier Subledger, and `1200 Medicine Inventory` vs Batch Stock Valuation.

---

## 5. Known Operational Scope & Honest Boundaries

- **Offline Cashier Accounting Transactions:** Because `cashier` roles cannot write to cloud `journalEntries`, local operational JEs created on a cashier terminal are filtered out from `syncEngine` upload (`canRoleSyncOperation`) and synced/reconciled when an `owner`, `manager`, or `accountant` signs in or runs `backfillAccountingLedger`.
- **Tax-Inclusive Batch Costing Warning:** When batches store tax-inclusive `purchasePaise` while Inventory (`1200`) debits taxable value, `verifyLedgerIntegrity` surfaces an inventory valuation drift warning.
- **Statutory Tax / Audit Disclaimer:** Reports assist store accounting and reconciliation, but do not replace external Chartered Accountant audit, statutory Income Tax filings, or GSTN portal reconciliation (GSTR-2B / GSTR-3B / annual GSTR-9).
