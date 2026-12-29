import { buildSafeCsv } from "../utils/csv";
import type {
  ExpenseCategory,
  ExpenseRecord,
  PurchaseRecord,
  SaleRecord,
} from "../types/domain";

const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: "Shop rent",
  salary: "Staff salary",
  electricity: "Electricity",
  transport: "Transport",
  maintenance: "Maintenance",
  office_supplies: "Office supplies",
  other: "Other",
};

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
  });
}

export function getCategoryLabel(category: ExpenseCategory): string {
  return EXPENSE_CATEGORY_LABELS[category] ?? category;
}

export function buildSalesReportCsv(sales: SaleRecord[]): string {
  return buildSafeCsv(
    [
      "Invoice",
      "Date",
      "Customer",
      "Payment Method",
      "Subtotal (₹)",
      "Discount (₹)",
      "Tax (₹)",
      "Total (₹)",
      "Paid (₹)",
      "Due (₹)",
      "Status",
    ],
    sales.map((sale) => [
      sale.invoiceNumber,
      formatDate(sale.saleDate),
      sale.customerName,
      sale.paymentMethod,
      (sale.subtotalPaise / 100).toFixed(2),
      (sale.discountPaise / 100).toFixed(2),
      (sale.taxPaise / 100).toFixed(2),
      (sale.totalPaise / 100).toFixed(2),
      (sale.paidPaise / 100).toFixed(2),
      (sale.duePaise / 100).toFixed(2),
      sale.status,
    ]),
    { alwaysQuote: true },
  );
}

export function buildPurchasesReportCsv(purchases: PurchaseRecord[]): string {
  return buildSafeCsv(
    [
      "Invoice",
      "Date",
      "Supplier",
      "Total (₹)",
      "Paid (₹)",
      "Due (₹)",
      "Status",
    ],
    purchases.map((purchase) => [
      purchase.invoiceNumber,
      formatDate(purchase.purchaseDate),
      purchase.supplierName,
      (purchase.totalPaise / 100).toFixed(2),
      (purchase.paidPaise / 100).toFixed(2),
      (purchase.duePaise / 100).toFixed(2),
      purchase.status,
    ]),
    { alwaysQuote: true },
  );
}

export function buildExpensesReportCsv(expenses: ExpenseRecord[]): string {
  return buildSafeCsv(
    [
      "Title",
      "Category",
      "Date",
      "Payment Method",
      "Amount (₹)",
      "Reference Number",
      "Description",
    ],
    expenses.map((expense) => [
      expense.title,
      getCategoryLabel(expense.category),
      formatDate(expense.expenseDate),
      expense.paymentMethod,
      (expense.amountPaise / 100).toFixed(2),
      expense.referenceNumber ?? "",
      expense.description ?? "",
    ]),
    { alwaysQuote: true },
  );
}
