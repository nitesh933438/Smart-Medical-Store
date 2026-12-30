
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Building2,
  ChartNoAxesCombined,
  ClipboardList,
  IndianRupee,
  Pill,
  RefreshCw,
  ShieldAlert,
  Users,
} from "lucide-react";

import {
  getSales,
  getDailySalesSummary,
} from "../database/local/salesService";
import { getPurchases } from "../database/local/purchaseService";
import {
  getBatches,
  getInventorySummary,
} from "../database/local/inventoryService";
import { isBatchExpired } from "../database/local/complianceService";
import { getAuditLogs } from "../database/local/auditService";
import { getMedicines } from "../database/local/medicineService";
import { useStoreAccess } from "./storeAccessContext";
import { canAccessPage, type StorePage } from "./permissions";
import type { AuditLogRecord } from "../types/domain";
import type { AppLang } from "../utils/i18n";
import { getIstDayBoundsMs } from "../utils/format";
import { DASHBOARD_DICT } from "../utils/i18nCore";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";

import "./DashboardOverview.css";

interface Props {
  tenantId: string;
  onOpenPage?: (page: StorePage) => void;
}

interface DailySalesPoint {
  date: string;
  label: string;
  salesCount: number;
  revenuePaise: number;
  collectedPaise: number;
}

interface DashboardData {
  todaySalesPaise: number;
  todaySalesCount: number;
  estimatedGrossProfitPaise: number;
  profitMatchedItems: number;
  profitTotalItems: number;
  totalMedicines: number;
  lowStockItems: number;
  outOfStockItems: number;
  customerDuePaise: number;
  supplierDuePaise: number;
  expiredBatches: number;
  expiringSoon: number;
  recalledQuarantinedBatches: number;
  stockValuePaise: number;
  activities: AuditLogRecord[];
  dailySales: DailySalesPoint[];
}

const emptyData: DashboardData = {
  todaySalesPaise: 0,
  todaySalesCount: 0,
  estimatedGrossProfitPaise: 0,
  profitMatchedItems: 0,
  profitTotalItems: 0,
  totalMedicines: 0,
  lowStockItems: 0,
  outOfStockItems: 0,
  customerDuePaise: 0,
  supplierDuePaise: 0,
  expiredBatches: 0,
  expiringSoon: 0,
  recalledQuarantinedBatches: 0,
  stockValuePaise: 0,
  activities: [],
  dailySales: [],
};

function formatMoney(paise: number, lang: AppLang) {
  return new Intl.NumberFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

function formatCompactMoney(paise: number, lang: AppLang) {
  return new Intl.NumberFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(paise / 100);
}

function formatDate(timestamp: number, lang: AppLang) {
  return new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(timestamp));
}

export default function DashboardOverview({ tenantId, onOpenPage }: Props) {
  const { access } = useStoreAccess();
  const { lang, tx } = useModuleT(DASHBOARD_DICT);
  const role = access.role;

  const [data, setData] = useState<DashboardData>(emptyData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const requestInProgress = useRef(false);
  const mounted = useRef(true);

  const loadDashboard = useCallback(async () => {
    if (!tenantId || requestInProgress.current) {
      return;
    }

    requestInProgress.current = true;

    if (mounted.current) {
      setLoading(true);
      setError("");
    }

    try {
      const canViewSales = canAccessPage(role, "New Sale");
      const canViewPurchases = canAccessPage(role, "Purchases");
      const canViewInventory = canAccessPage(role, "Inventory & Batches");
      const canViewMedicines = canAccessPage(role, "Medicines");
      const canViewAuditLogs = canAccessPage(role, "Audit Logs");

      const [
        sales,
        purchases,
        batches,
        medicines,
        activities,
        inventorySummary,
        dailySales,
      ] = await Promise.all([
        canViewSales ? getSales(tenantId) : Promise.resolve([]),
        canViewPurchases ? getPurchases(tenantId) : Promise.resolve([]),
        canViewInventory ? getBatches(tenantId) : Promise.resolve([]),
        canViewMedicines ? getMedicines(tenantId) : Promise.resolve([]),
        canViewAuditLogs ? getAuditLogs(tenantId, 8) : Promise.resolve([]),
        canViewInventory
          ? getInventorySummary(tenantId)
          : Promise.resolve({
              totalBatches: 0,
              totalUnits: 0,
              expiredBatches: 0,
              expiringSoon: 0,
              stockValuePaise: 0,
            }),
        canViewSales ? getDailySalesSummary(tenantId, 7) : Promise.resolve([]),
      ]);

      const { startMs: startOfDay, endMs: endOfDay } = getIstDayBoundsMs();

      const todaySales = sales.filter(
        (sale) =>
          sale.status === "completed" &&
          sale.saleDate >= startOfDay &&
          sale.saleDate < endOfDay,
      );

      const nowMs = Date.now();
      const recalledQuarantinedBatches = batches.filter(
        (batch) =>
          batch.status === "recalled" || batch.status === "quarantined",
      ).length;
      const usableStock = batches.filter(
        (batch) =>
          !isBatchExpired(batch, nowMs) &&
          batch.status !== "recalled" &&
          batch.status !== "quarantined" &&
          batch.quantity > 0,
      );

      const stockByMedicine = new Map<string, number>();

      for (const batch of usableStock) {
        stockByMedicine.set(
          batch.medicineId,
          (stockByMedicine.get(batch.medicineId) ?? 0) +
            batch.quantity,
        );
      }

      // Compute estimated gross profit strictly from matched batch purchase cost (integer paise).
      const batchCostById = new Map<string, number>();
      for (const batch of batches) {
        if (
          typeof batch.purchasePaise === "number" &&
          Number.isFinite(batch.purchasePaise) &&
          batch.purchasePaise >= 0
        ) {
          batchCostById.set(batch.id, Math.round(batch.purchasePaise));
        }
      }

      let estimatedGrossProfitPaise = 0;
      let profitMatchedItems = 0;
      let profitTotalItems = 0;
      if (canViewSales && canViewInventory && canViewPurchases) {
        for (const sale of todaySales) {
          for (const item of sale.items) {
            profitTotalItems++;
            const unitCostPaise = batchCostById.get(item.batchId);
            if (unitCostPaise === undefined) continue;
            const netSalesPaise =
              typeof item.taxableValuePaise === "number"
                ? Math.round(item.taxableValuePaise)
                : Math.round(
                    item.quantity * item.unitPricePaise - item.discountPaise,
                  );
            estimatedGrossProfitPaise +=
              netSalesPaise - item.quantity * unitCostPaise;
            profitMatchedItems++;
          }
        }
      }

      const activeMedicines = medicines.filter(
        (medicine) => medicine.status !== "inactive",
      );

      let lowStockItems = 0;
      let outOfStockItems = 0;

      for (const medicine of activeMedicines) {
        const quantity = stockByMedicine.get(medicine.id) ?? 0;

        if (quantity === 0) {
          outOfStockItems++;
        } else if (quantity <= 10) {
          lowStockItems++;
        }
      }

      const completedSales = sales.filter(
        (sale) => sale.status === "completed",
      );

      const completedPurchases = purchases.filter(
        (purchase) => purchase.status === "completed",
      );

      const dashboardData: DashboardData = {
        todaySalesPaise: todaySales.reduce(
          (total, sale) => total + sale.totalPaise,
          0,
        ),

        todaySalesCount: todaySales.length,

        estimatedGrossProfitPaise,

        profitMatchedItems,

        profitTotalItems,

        totalMedicines: activeMedicines.length,

        lowStockItems,

        outOfStockItems,

        customerDuePaise: completedSales.reduce(
          (total, sale) => total + sale.duePaise,
          0,
        ),

        supplierDuePaise: completedPurchases.reduce(
          (total, purchase) => total + purchase.duePaise,
          0,
        ),

        expiredBatches: inventorySummary.expiredBatches,

        expiringSoon: inventorySummary.expiringSoon,

        recalledQuarantinedBatches,

        stockValuePaise: inventorySummary.stockValuePaise,

        activities,

        dailySales,
      };

      if (mounted.current) {
        setData(dashboardData);
      }
    } catch (err) {
      if (mounted.current) {
        setError(
          logAndLocalizeError("DashboardOverview.load", err, lang, tx("errLoad")),
        );
      }
    } finally {
      requestInProgress.current = false;

      if (mounted.current) {
        setLoading(false);
      }
    }
  }, [tenantId, role, lang, tx]);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;

    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadDashboard();
      }
    });

    const refreshInterval = window.setInterval(() => {
      void loadDashboard();
    }, 30000);

    const handleFocus = () => {
      void loadDashboard();
    };

    window.addEventListener("focus", handleFocus);

    return () => {
      cancelled = true;
      mounted.current = false;
      window.clearInterval(refreshInterval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [loadDashboard]);

  const canViewSales = canAccessPage(role, "New Sale");
  const canViewPurchases = canAccessPage(role, "Purchases");
  const canViewInventory = canAccessPage(role, "Inventory & Batches");
  const canViewMedicines = canAccessPage(role, "Medicines");
  const canViewAuditLogs = canAccessPage(role, "Audit Logs");

  const pendingPayments =
    (canViewSales ? data.customerDuePaise : 0) +
    (canViewPurchases ? data.supplierDuePaise : 0);

  const maxDailyValue = Math.max(
    0,
    ...data.dailySales.map((day) =>
      Math.max(day.revenuePaise, day.collectedPaise),
    ),
  );

  return (
    <div className="dashboard-overview">
      <div className="dashboard-data-heading">
        <div>
          <h2>{tx("title")}</h2>
          <p>{tx("subtitle")}</p>
        </div>

        <button
          type="button"
          className="dashboard-refresh"
          onClick={() => void loadDashboard()}
          disabled={loading}
        >
          <RefreshCw size={15} />
          {tx("refresh")}
        </button>
      </div>

      {error && (
        <div className="dashboard-error" role="alert">
          <AlertTriangle size={17} />
          {error}
        </div>
      )}

      <section className="stats">
        {[
          ...(canViewSales
            ? [
                {
                  key: "todaySales",
                  title: tx("todaySales"),
                  value: formatMoney(data.todaySalesPaise, lang),
                  note: tx("todaySalesNote", { count: data.todaySalesCount }),
                  icon: ChartNoAxesCombined,
                  color: "teal",
                },
              ]
            : []),
          ...(canViewMedicines
            ? [
                {
                  key: "totalMedicines",
                  title: tx("totalMedicines"),
                  value: data.totalMedicines.toLocaleString(
                    lang === "hi" ? "hi-IN" : "en-IN",
                  ),
                  note: tx("totalMedicinesNote"),
                  icon: Pill,
                  color: "blue",
                },
              ]
            : []),
          ...(canViewMedicines && canViewInventory
            ? [
                {
                  key: "lowStock",
                  title: tx("lowStockItems"),
                  value: (
                    data.lowStockItems + data.outOfStockItems
                  ).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN"),
                  note: tx("lowStockNote", {
                    out: data.outOfStockItems,
                    low: data.lowStockItems,
                  }),
                  icon: AlertTriangle,
                  color: "amber",
                },
              ]
            : []),
          ...(canViewSales && canViewInventory && canViewPurchases
            ? [
                {
                  key: "estGrossProfit",
                  title: tx("estGrossProfit"),
                  value:
                    data.profitTotalItems === 0 || data.profitMatchedItems > 0
                      ? formatMoney(data.estimatedGrossProfitPaise, lang)
                      : "—",
                  note:
                    data.profitTotalItems > 0 && data.profitMatchedItems === 0
                      ? tx("estGrossProfitUnmatched")
                      : tx("estGrossProfitNote", {
                          matched: data.profitMatchedItems,
                          total: data.profitTotalItems,
                        }),
                  icon: IndianRupee,
                  color: "teal",
                },
              ]
            : []),
          ...(canViewSales || canViewPurchases
            ? [
                {
                  key: "pendingPayments",
                  title: tx("pendingPayments"),
                  value: formatMoney(pendingPayments, lang),
                  note:
                    canViewSales && canViewPurchases
                      ? tx("pendingPaymentsNote", {
                          customer: formatMoney(data.customerDuePaise, lang),
                          supplier: formatMoney(data.supplierDuePaise, lang),
                        })
                      : canViewSales
                        ? tx("customerDuesNote")
                        : tx("supplierDuesNote"),
                  icon: ClipboardList,
                  color: "purple",
                },
              ]
            : []),
        ].map(({ key, title, value, note, icon: Icon, color }) => (
          <article className="stat-card" key={key}>
            <div className={`stat-icon ${color}`}>
              <Icon size={19} />
            </div>

            <span>{title}</span>
            <strong>{loading ? tx("loading") : value}</strong>
            <small>{note}</small>
          </article>
        ))}
      </section>

      {/* Seven-day sales chart (only for roles with Sales access) */}
      {canViewSales && (
      <section className="panel dashboard-sales-chart">
        <div className="panel-heading">
          <div>
            <h2>{tx("salesPerformance")}</h2>
            <p>{tx("salesPerformanceSub")}</p>
          </div>
          <ChartNoAxesCombined size={21} />
        </div>

        <div className="dashboard-chart-legend">
          <span>
            <i className="revenue-dot" />
            {tx("salesRevenue")}
          </span>
          <span>
            <i className="collected-dot" />
            {tx("collected")}
          </span>
        </div>

        {loading ? (
          <div className="dashboard-chart-empty">
            <RefreshCw size={22} />
            <span>{tx("loadingChart")}</span>
          </div>
        ) : data.dailySales.length === 0 ||
          maxDailyValue === 0 ? (
          <div className="dashboard-chart-empty">
            <ChartNoAxesCombined size={25} />
            <b>{tx("noSalesTitle")}</b>
            <span>{tx("noSalesDesc")}</span>
          </div>
        ) : (
          <>
            <div className="dashboard-chart-scale">
              <span>{formatCompactMoney(maxDailyValue, lang)}</span>
              <span>
                {formatCompactMoney(maxDailyValue / 2, lang)}
              </span>
              <span>₹0</span>
            </div>

            <div className="dashboard-chart">
              {data.dailySales.map((day) => {
                const revenueHeight =
                  maxDailyValue > 0
                    ? (day.revenuePaise / maxDailyValue) * 100
                    : 0;

                const collectedHeight =
                  maxDailyValue > 0
                    ? (day.collectedPaise / maxDailyValue) * 100
                    : 0;

                return (
                  <div className="dashboard-chart-day" key={day.date}>
                    <div className="dashboard-chart-bars">
                      <div
                        className="dashboard-chart-bar revenue"
                        style={{
                          height: `${revenueHeight}%`,
                        }}
                        title={tx("salesTooltip", {
                          amount: formatMoney(day.revenuePaise, lang),
                        })}
                      />
                      <div
                        className="dashboard-chart-bar collected"
                        style={{
                          height: `${collectedHeight}%`,
                        }}
                        title={tx("collectedTooltip", {
                          amount: formatMoney(day.collectedPaise, lang),
                        })}
                      />
                    </div>

                    <span className="dashboard-chart-label">
                      {day.label}
                    </span>
                    <small>{tx("salesCount", { count: day.salesCount })}</small>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
      )}

      {/* Expiry & Recall alerts (only for roles with Inventory access) */}
      {canViewInventory && (
      <section className="dashboard-expiry-grid">
        <article className="dashboard-expiry-card expired">
          <div className="dashboard-expiry-icon">
            <AlertTriangle size={20} />
          </div>

          <div>
            <span>{tx("expiredBatches")}</span>
            <strong>{loading ? "..." : data.expiredBatches}</strong>
            <small>{tx("expiredNote")}</small>
          </div>
        </article>

        <article className="dashboard-expiry-card expiring">
          <div className="dashboard-expiry-icon">
            <Activity size={20} />
          </div>

          <div>
            <span>{tx("expiringSoon")}</span>
            <strong>{loading ? "..." : data.expiringSoon}</strong>
            <small>{tx("expiringSoonNote")}</small>
          </div>
        </article>

        <article className="dashboard-expiry-card recalled">
          <div className="dashboard-expiry-icon">
            <ShieldAlert size={20} />
          </div>

          <div>
            <span>{tx("recalledQuarantined")}</span>
            <strong>{loading ? "..." : data.recalledQuarantinedBatches}</strong>
            <small>{tx("recalledQuarantinedNote")}</small>
          </div>
        </article>
      </section>
      )}

      {/* Actionable Pending Tasks */}
      {!loading &&
        (canViewInventory || canViewSales || canViewPurchases) &&
        (() => {
          const tasks: {
            key: string;
            tone: "danger" | "warning" | "info";
            text: string;
            target: StorePage;
          }[] = [];

          if (canViewInventory && data.expiredBatches > 0) {
            tasks.push({
              key: "expired",
              tone: "danger",
              text: tx("taskExpiredStock", { count: data.expiredBatches }),
              target: "Inventory & Batches",
            });
          }
          if (canViewInventory && data.recalledQuarantinedBatches > 0) {
            tasks.push({
              key: "recalled",
              tone: "danger",
              text: tx("taskRecalledStock", {
                count: data.recalledQuarantinedBatches,
              }),
              target: "Inventory & Batches",
            });
          }
          if (canViewInventory && data.expiringSoon > 0) {
            tasks.push({
              key: "expiring",
              tone: "warning",
              text: tx("taskExpiringSoon", { count: data.expiringSoon }),
              target: "Inventory & Batches",
            });
          }
          if (
            canViewMedicines &&
            canViewInventory &&
            data.lowStockItems + data.outOfStockItems > 0
          ) {
            tasks.push({
              key: "lowStock",
              tone: "warning",
              text: tx("taskLowStock", {
                count: data.lowStockItems + data.outOfStockItems,
              }),
              target: "Medicines",
            });
          }
          if (canViewSales && data.customerDuePaise > 0) {
            tasks.push({
              key: "customerDue",
              tone: "info",
              text: tx("taskCustomerDue", {
                amount: formatMoney(data.customerDuePaise, lang),
              }),
              target: canAccessPage(role, "Payment Ledger")
                ? "Payment Ledger"
                : "New Sale",
            });
          }
          if (canViewPurchases && data.supplierDuePaise > 0) {
            tasks.push({
              key: "supplierDue",
              tone: "info",
              text: tx("taskSupplierDue", {
                amount: formatMoney(data.supplierDuePaise, lang),
              }),
              target: canAccessPage(role, "Payment Ledger")
                ? "Payment Ledger"
                : "Purchases",
            });
          }

          return (
            <section className="panel dashboard-tasks-panel">
              <div className="panel-heading">
                <div>
                  <h2>{tx("pendingTasksTitle")}</h2>
                  <p>{tx("pendingTasksSub")}</p>
                </div>
              </div>

              {tasks.length === 0 ? (
                <div className="dashboard-tasks-clear">
                  {tx("pendingTasksAllClear")}
                </div>
              ) : (
                <div className="dashboard-tasks-list">
                  {tasks.map((task) => (
                    <div className="dashboard-task-row" key={task.key}>
                      <div className="dashboard-task-main">
                        <span
                          className={`dashboard-task-icon ${task.tone}`}
                          aria-hidden="true"
                        >
                          {task.tone === "danger" ? (
                            <AlertTriangle size={16} />
                          ) : (
                            <ClipboardList size={16} />
                          )}
                        </span>
                        <span>{task.text}</span>
                      </div>
                      {onOpenPage && canAccessPage(role, task.target) && (
                        <button
                          type="button"
                          className="dashboard-task-open"
                          onClick={() => onOpenPage(task.target)}
                        >
                          {tx("taskOpenAction")}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })()}

      {/* Payment summaries (gated by Sales / Purchases access) */}
      {(canViewSales || canViewPurchases) && (
      <section className="dashboard-payment-grid">
        {canViewSales && (
        <article className="dashboard-payment-card">
          <div className="dashboard-payment-heading">
            <span>{tx("customerDues")}</span>
            <Users size={19} />
          </div>

          <strong>
            {loading
              ? tx("loading")
              : formatMoney(data.customerDuePaise, lang)}
          </strong>

          <small>{tx("customerDuesNote")}</small>
        </article>
        )}

        {canViewPurchases && (
        <article className="dashboard-payment-card">
          <div className="dashboard-payment-heading">
            <span>{tx("supplierDues")}</span>
            <Building2 size={19} />
          </div>

          <strong>
            {loading
              ? tx("loading")
              : formatMoney(data.supplierDuePaise, lang)}
          </strong>

          <small>{tx("supplierDuesNote")}</small>
        </article>
        )}
      </section>
      )}

      {/* Inventory value (only for roles with both Inventory and Purchases cost access) */}
      {canViewInventory && canViewPurchases && (
      <section className="dashboard-stock-value">
        <div className="dashboard-stock-value-icon">
          <Pill size={22} />
        </div>

        <div>
          <span>{tx("inventoryValue")}</span>

          <strong>
            {loading
              ? tx("loading")
              : formatMoney(data.stockValuePaise, lang)}
          </strong>

          <small>{tx("inventoryValueNote")}</small>
        </div>
      </section>
      )}

      {/* Recent activity (only for roles with Audit Logs access) */}
      {canViewAuditLogs && (
      <section className="panel bottom-panel">
        <div className="panel-heading">
          <div>
            <h2>{tx("recentActivity")}</h2>
            <p>{tx("recentActivitySub")}</p>
          </div>
        </div>

        {loading ? (
          <div className="empty-state">
            <RefreshCw size={22} />
            <b>{tx("loadingActivity")}</b>
          </div>
        ) : data.activities.length === 0 ? (
          <div className="empty-state">
            <div>
              <ClipboardList size={25} />
            </div>

            <b>{tx("noActivityTitle")}</b>
            <p>{tx("noActivityDesc")}</p>
          </div>
        ) : (
          <div className="dashboard-activity-list">
            {data.activities.map((activity) => (
              <div className="dashboard-activity" key={activity.id}>
                <div className="dashboard-activity-icon">
                  <Activity size={17} />
                </div>

                <div className="dashboard-activity-content">
                  <b>{activity.description}</b>

                  <span>
                    {activity.performedByName} · {activity.entity}
                  </span>
                </div>

                <time>{formatDate(activity.createdAt, lang)}</time>
              </div>
            ))}
          </div>
        )}
      </section>
      )}
    </div>
  );
}
