
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Building2,
  ChartNoAxesCombined,
  ClipboardList,
  Pill,
  RefreshCw,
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
import { getAuditLogs } from "../database/local/auditService";
import { getMedicines } from "../database/local/medicineService";
import { useStoreAccess } from "./AccessGate";
import { canAccessPage } from "./permissions";
import type { AuditLogRecord } from "../types/domain";
import type { AppLang } from "../utils/i18n";
import { DASHBOARD_DICT } from "../utils/i18nCore";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";

import "./DashboardOverview.css";

interface Props {
  tenantId: string;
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
  totalMedicines: number;
  lowStockItems: number;
  outOfStockItems: number;
  customerDuePaise: number;
  supplierDuePaise: number;
  expiredBatches: number;
  expiringSoon: number;
  stockValuePaise: number;
  activities: AuditLogRecord[];
  dailySales: DailySalesPoint[];
}

const emptyData: DashboardData = {
  todaySalesPaise: 0,
  todaySalesCount: 0,
  totalMedicines: 0,
  lowStockItems: 0,
  outOfStockItems: 0,
  customerDuePaise: 0,
  supplierDuePaise: 0,
  expiredBatches: 0,
  expiringSoon: 0,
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
  }).format(new Date(timestamp));
}

export default function DashboardOverview({ tenantId }: Props) {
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

      const now = new Date();

      const startOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
      ).getTime();

      const endOfDay = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
      ).getTime();

      const todaySales = sales.filter(
        (sale) =>
          sale.status === "completed" &&
          sale.saleDate >= startOfDay &&
          sale.saleDate < endOfDay,
      );

      const currentMonth = now.getMonth() + 1;
      const currentYear = now.getFullYear();

      const usableStock = batches.filter((batch) => {
        const notExpired =
          batch.expiryYear > currentYear ||
          (batch.expiryYear === currentYear &&
            batch.expiryMonth >= currentMonth);

        return notExpired && batch.quantity > 0;
      });

      const stockByMedicine = new Map<string, number>();

      for (const batch of usableStock) {
        stockByMedicine.set(
          batch.medicineId,
          (stockByMedicine.get(batch.medicineId) ?? 0) +
            batch.quantity,
        );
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
  }, [tenantId, role, tx]);

  useEffect(() => {
    mounted.current = true;

    void loadDashboard();

    const refreshInterval = window.setInterval(() => {
      void loadDashboard();
    }, 30000);

    const handleFocus = () => {
      void loadDashboard();
    };

    window.addEventListener("focus", handleFocus);

    return () => {
      mounted.current = false;
      window.clearInterval(refreshInterval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [loadDashboard]);

  const pendingPayments =
    data.customerDuePaise + data.supplierDuePaise;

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
        <div className="dashboard-error">
          <AlertTriangle size={17} />
          {error}
        </div>
      )}

      <section className="stats">
        {[
          {
            key: "todaySales",
            title: tx("todaySales"),
            value: formatMoney(data.todaySalesPaise, lang),
            note: tx("todaySalesNote", { count: data.todaySalesCount }),
            icon: ChartNoAxesCombined,
            color: "teal",
          },
          {
            key: "totalMedicines",
            title: tx("totalMedicines"),
            value: data.totalMedicines.toLocaleString(lang === "hi" ? "hi-IN" : "en-IN"),
            note: tx("totalMedicinesNote"),
            icon: Pill,
            color: "blue",
          },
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
          {
            key: "pendingPayments",
            title: tx("pendingPayments"),
            value: formatMoney(pendingPayments, lang),
            note: tx("pendingPaymentsNote", {
              customer: formatMoney(data.customerDuePaise, lang),
              supplier: formatMoney(data.supplierDuePaise, lang),
            }),
            icon: ClipboardList,
            color: "purple",
          },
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

      {/* Seven-day sales chart */}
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

      {/* Expiry alerts */}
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
      </section>

      {/* Payment summaries */}
      <section className="dashboard-payment-grid">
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
      </section>

      {/* Inventory value */}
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

      {/* Recent activity */}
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
    </div>
  );
}
