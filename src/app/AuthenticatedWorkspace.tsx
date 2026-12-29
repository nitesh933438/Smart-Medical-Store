import {
  BookOpen,
  Boxes,
  Building2,
  Calculator,
  ChartNoAxesCombined,
  CircleHelp,
  DatabaseBackup,
  FileCheck2,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  PackagePlus,
  Pill,
  ReceiptText,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sun,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { useAuthActions } from "./authActionsContext";
import { useStoreAccess } from "./storeAccessContext";
import { ModuleErrorBoundary } from "./ErrorBoundary";
import { OfflineBanner } from "./OfflineBanner";
import { PWAInstallButton } from "./PWAInstallButton";
import {
  LoadingState,
  PermissionDeniedCard,
  StatusBanner,
} from "./StateFeedback";
import { SyncHealthRows, SyncStatusButton } from "./SyncStatusPanel";
import { useAccessibleDialog } from "./useAccessibleDialog";

import { firebaseConfigured } from "../database/cloud/firebase";
import { localizeError, logAndLocalizeError } from "../utils/errorLocalization";
import { getStoreSettings } from "../database/cloud/storeSettings";
import {
  startTenantSyncScheduler,
  stopTenantSyncScheduler,
} from "../database/cloud/syncScheduler";
import {
  getPendingRecoveryTerminalState,
  RESTRICTED_RECOVERY_EVENT,
  type PendingRestrictedRecoveryRecord,
  type RestrictedRecoveryLockSummary,
  type VolatileRestrictedRecoveryRecord,
} from "../database/local/restrictedRecoveryStore";
import type { ComplianceGstNoteSeed } from "./CompliancePage";

import {
  APP_LANG_CHANGE_EVENT,
  applyLangToDocument,
  readAppLang,
  saveAppLang,
  t,
  tNav,
  tRole,
  type AppLang,
} from "../utils/i18n";
import { APP_SHELL_DICT } from "../utils/i18nShellAdmin";
import { translateDict, useAppLang } from "../utils/useAppLang";
import {
  applyResolvedThemeToDocument,
  getSystemPrefersDark,
  hasExplicitSavedThemePreference,
  isThemePreference,
  readSavedThemePreference,
  resolveTheme,
  setGlobalThemePreference,
  THEME_CHANGE_EVENT,
  type ThemePreference,
} from "../utils/theme";
import { getIstDayBoundsMs } from "../utils/format";
import {
  applyPwaUpdate,
  dismissPwaUpdate,
  getPwaUpdateState,
  PWA_UPDATE_EVENT,
  type PwaUpdateState,
} from "../utils/pwaUpdate";
import { canAccessPage, canManagePage, type StorePage } from "./permissions";

// Route-level code splitting for faster initial load (precached offline by Workbox).
const SuperAdminDashboard = lazy(() => import("./SuperAdminDashboard"));
const DashboardOverview = lazy(() => import("./DashboardOverview"));
const MedicinesPage = lazy(() => import("./MedicinesPage"));
const InventoryPage = lazy(() => import("./InventoryPage"));
const SalesPage = lazy(() => import("./SalesPage"));
const PurchasesPage = lazy(() => import("./PurchasesPage"));
const SuppliersPage = lazy(() => import("./SuppliersPage"));
const CustomersPage = lazy(() => import("./CustomersPage"));
const ReportsPage = lazy(() => import("./ReportsPage"));
const ExpensesPage = lazy(() => import("./ExpensesPage"));
const AuditLogsPage = lazy(() => import("./AuditLogsPage"));
const StaffPage = lazy(() => import("./StaffPage"));
const SettingsPage = lazy(() => import("./SettingsPage"));
const BackupRestorePage = lazy(() => import("./BackupRestorePage"));
const SalesReturnsPage = lazy(() => import("./SalesReturnsPage"));
const PurchaseReturnsPage = lazy(() => import("./PurchaseReturnsPage"));
const PaymentLedgerPage = lazy(() => import("./PaymentLedgerPage"));
const CompliancePage = lazy(() => import("./CompliancePage"));
const AccountingPage = lazy(() => import("./AccountingPage"));
const ReconciliationPage = lazy(() => import("./ReconciliationPage"));

const nav: {
  label: StorePage;
  icon: typeof LayoutDashboard;
}[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Medicines", icon: Pill },
  { label: "Inventory & Batches", icon: Boxes },
  { label: "New Sale", icon: ShoppingCart },
  { label: "Purchases", icon: PackagePlus },
  { label: "Sales Returns", icon: RotateCcw },
  { label: "Purchase Returns", icon: RotateCcw },
  { label: "Payment Ledger", icon: BookOpen },
  { label: "Expenses", icon: ReceiptText },
  { label: "Customers", icon: Users },
  { label: "Suppliers", icon: Building2 },
  { label: "Reports", icon: ChartNoAxesCombined },
  { label: "Accounting", icon: Calculator },
  { label: "Bank Reconciliation", icon: Landmark },
  { label: "Staff & Permissions", icon: ShieldCheck },
  { label: "Audit Logs", icon: History },
  { label: "Backup & Restore", icon: DatabaseBackup },
  { label: "Compliance", icon: FileCheck2 },
  { label: "Settings", icon: Settings },
];

function Dashboard() {
  const { access } = useStoreAccess();
  const authActions = useAuthActions();

  const [themePreference, setThemePreference] = useState<ThemePreference>(
    readSavedThemePreference,
  );
  const [systemDark, setSystemDark] = useState<boolean>(getSystemPrefersDark);
  const [lang, setLang] = useState<AppLang>(readAppLang);
  const tx = useCallback(
    (key: keyof typeof APP_SHELL_DICT, vars?: Record<string, string | number>) =>
      translateDict(APP_SHELL_DICT, key, lang, vars),
    [lang],
  );

  const resolvedTheme = resolveTheme(themePreference, systemDark);
  const dark = resolvedTheme === "dark";

  const [menuOpen, setMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [activePage, setActivePage] = useState<StorePage>("Overview");
  const [pendingGstNoteSeed, setPendingGstNoteSeed] =
    useState<ComplianceGstNoteSeed | null>(null);

  const [pendingRecoveries, setPendingRecoveries] = useState<
    Array<PendingRestrictedRecoveryRecord | VolatileRestrictedRecoveryRecord>
  >([]);
  const [otherUserLocks, setOtherUserLocks] = useState<
    RestrictedRecoveryLockSummary[]
  >([]);
  const [recoveryDbError, setRecoveryDbError] = useState("");
  const [recoveringSaleId, setRecoveringSaleId] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryNotice, setRecoveryNotice] = useState("");

  const [online, setOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [pwaUpdate, setPwaUpdate] = useState<PwaUpdateState>(getPwaUpdateState);

  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 760px)").matches
      : false,
  );

  const menuToggleRef = useRef<HTMLButtonElement | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const helpDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: helpOpen,
    onClose: () => setHelpOpen(false),
  });
  const mobileDrawerRef = useAccessibleDialog<HTMLElement>({
    open: isMobileViewport && menuOpen,
    onClose: () => setMenuOpen(false),
    restoreFocusRef: menuToggleRef,
  });

  const visibleNav = nav.filter((item) =>
    canAccessPage(access.role, item.label),
  );
  const effectiveActivePage: StorePage = canAccessPage(access.role, activePage)
    ? activePage
    : "Overview";

  // Apply resolved theme globally across html, auth, gates, and meta theme-color
  useEffect(() => {
    applyResolvedThemeToDocument(resolvedTheme);
  }, [resolvedTheme]);

  // Sync document language attribute & external language toggles
  useEffect(() => {
    applyLangToDocument(lang);
    const handleLangChange = (event: Event) => {
      const next = (event as CustomEvent<AppLang>).detail;
      if (next === "en" || next === "hi") {
        setLang(next);
      }
    };
    window.addEventListener(APP_LANG_CHANGE_EVENT, handleLangChange);
    return () => {
      window.removeEventListener(APP_LANG_CHANGE_EVENT, handleLangChange);
    };
  }, [lang]);

  // Track mobile drawer breakpoint (matches @media (max-width: 760px) in global.css)
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(max-width: 760px)");
    const sync = () => {
      setIsMobileViewport(mq.matches);
      if (!mq.matches) {
        setMenuOpen(false);
      }
    };
    sync();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
      return () => mq.removeEventListener("change", sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  // Ensure closed off-screen mobile sidebar is genuinely unavailable to keyboard and AT.
  useEffect(() => {
    const el = mobileDrawerRef.current;
    if (!el) return;
    const hideMobileDrawer = isMobileViewport && !menuOpen;
    if (hideMobileDrawer) {
      el.setAttribute("inert", "");
      if (typeof el.inert === "boolean") el.inert = true;
    } else {
      el.removeAttribute("inert");
      if (typeof el.inert === "boolean") el.inert = false;
    }
  }, [isMobileViewport, menuOpen, mobileDrawerRef]);

  // Close theme popover on outside click or Escape
  useEffect(() => {
    if (!themeMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        themeMenuRef.current &&
        !themeMenuRef.current.contains(event.target as Node)
      ) {
        setThemeMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setThemeMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [themeMenuOpen]);

  // Network status
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);

    window.addEventListener("online", on);
    window.addEventListener("offline", off);

    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  // Safe PWA update prompt listener
  useEffect(() => {
    const syncUpdateState = () => {
      setPwaUpdate(getPwaUpdateState());
    };
    window.addEventListener(PWA_UPDATE_EVENT, syncUpdateState);
    return () => {
      window.removeEventListener(PWA_UPDATE_EVENT, syncUpdateState);
    };
  }, []);

  // Background offline-to-cloud sync scheduler bound to verified store session
  useEffect(() => {
    const tenantId = access.tenantId;
    const userId = access.userId;

    if (
      !tenantId ||
      !userId ||
      access.isSuperAdmin ||
      access.role === "super_admin"
    ) {
      stopTenantSyncScheduler();
      return;
    }

    const controller = startTenantSyncScheduler(tenantId, userId, {
      role: access.role,
    });
    return () => {
      stopTenantSyncScheduler(controller);
    };
  }, [access.tenantId, access.userId, access.isSuperAdmin, access.role]);

  const loadPendingRecoveries = useCallback(async () => {
    if (
      !access.tenantId ||
      !access.userId ||
      access.isSuperAdmin ||
      access.role === "super_admin"
    ) {
      setPendingRecoveries([]);
      setOtherUserLocks([]);
      setRecoveryDbError("");
      return;
    }

    try {
      const state = await getPendingRecoveryTerminalState(
        access.tenantId,
        access.userId,
        access.role,
      );
      const recoverable = canManagePage(access.role, "New Sale")
        ? [...state.recoverableVolatile, ...state.recoverableDurable]
        : [];
      setPendingRecoveries(recoverable);
      setOtherUserLocks(state.summaries.filter((s) => !s.canCurrentUserRecover));
      setRecoveryDbError(
        state.recoveryDbError
          ? localizeError(state.recoveryDbError, lang, tx("errReadRecoveryStore"))
          : "",
      );
      if (recoverable.length === 0 && !state.recoveryDbError) {
        setRecoveryError("");
      }
    } catch (err) {
      setRecoveryDbError(
        logAndLocalizeError(
          "App.loadPendingRecoveries",
          err,
          lang,
          tx("errReadRecoveryStore"),
        ),
      );
    }
  }, [access.tenantId, access.userId, access.isSuperAdmin, access.role, lang, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadPendingRecoveries();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadPendingRecoveries]);

  useEffect(() => {
    const handleRecoveryChanged = () => {
      void loadPendingRecoveries();
    };
    window.addEventListener(RESTRICTED_RECOVERY_EVENT, handleRecoveryChanged);
    return () => {
      window.removeEventListener(
        RESTRICTED_RECOVERY_EVENT,
        handleRecoveryChanged,
      );
    };
  }, [loadPendingRecoveries]);

  const hasVolatileRecovery =
    pendingRecoveries.some((r) => "recoveryError" in r) ||
    otherUserLocks.some((s) => s.source === "volatile");

  useEffect(() => {
    if (pendingRecoveries.length === 0 && !hasVolatileRecovery) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [pendingRecoveries.length, hasVolatileRecovery]);

  // Operating system theme changes
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateTheme = () => setSystemDark(media.matches);

    updateTheme();
    media.addEventListener("change", updateTheme);

    return () => media.removeEventListener("change", updateTheme);
  }, []);

  // Theme changes from SettingsPage or AuthGate
  useEffect(() => {
    const handleThemeChange = (event: Event) => {
      const nextTheme = (event as CustomEvent<ThemePreference>).detail;
      if (!isThemePreference(nextTheme)) return;
      setThemePreference(nextTheme);
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleThemeChange);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, handleThemeChange);
  }, []);

  // Load saved store theme from Firestore
  useEffect(() => {
    if (!access.tenantId) return;
    let cancelled = false;

    async function loadTheme() {
      try {
        const settings = await getStoreSettings(access.tenantId!);
        if (!settings || cancelled) return;
        if (!hasExplicitSavedThemePreference()) {
          setThemePreference(settings.theme);
          setGlobalThemePreference(settings.theme);
        }
      } catch {
        // Keep locally saved preference.
      }
    }

    void loadTheme();
    return () => {
      cancelled = true;
    };
  }, [access.tenantId]);

  const today = new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date());

  const hour = getIstDayBoundsMs().hour;
  const greeting =
    hour < 12
      ? t("greetingMorning", lang)
      : hour < 17
        ? t("greetingAfternoon", lang)
        : t("greetingEvening", lang);

  const storeName = access.tenantName || tx("fallbackStoreName");
  const role = tRole(access.role, lang);

  function openPage(page: StorePage) {
    if (!canAccessPage(access.role, page)) {
      setMenuOpen(false);
      return;
    }

    if (
      page !== effectiveActivePage &&
      pendingRecoveries.some((r) => "recoveryError" in r)
    ) {
      setRecoveryError(
        tx("navBlockedRecovery", { invoice: pendingRecoveries[0].invoiceNumber }),
      );
      setMenuOpen(false);
      return;
    }

    if (
      effectiveActivePage === "New Sale" &&
      page !== "New Sale" &&
      pendingRecoveries.length > 0
    ) {
      setRecoveryError(
        tx("navBlockedRecoveryShort", { invoice: pendingRecoveries[0].invoiceNumber }),
      );
      setMenuOpen(false);
      return;
    }

    setActivePage(page);
    setMenuOpen(false);
  }

  async function handleDashboardRecovery(
    recovery: PendingRestrictedRecoveryRecord | VolatileRestrictedRecoveryRecord,
  ) {
    if (!access.tenantId || !access.userId) return;
    try {
      setRecoveringSaleId(recovery.id);
      setRecoveryError("");
      setRecoveryNotice("");
      const { reconcileCommittedRestrictedSaleBundle } = await import(
        "../database/local/salesService"
      );
      const result = await reconcileCommittedRestrictedSaleBundle(
        access.tenantId,
        recovery.bundle,
      );
      await loadPendingRecoveries();
      setRecoveryNotice(
        result.alreadySavedLocally
          ? tx("recoveryAlreadyVerified", { invoice: result.sale.invoiceNumber })
          : tx("recoverySavedVerified", { invoice: result.sale.invoiceNumber }),
      );
    } catch (err) {
      await loadPendingRecoveries();
      setRecoveryError(
        tx("recoveryFailedBanner", {
          invoice: recovery.invoiceNumber,
          detail: logAndLocalizeError(
            "App.retryLocalSave",
            err,
            lang,
            tx("recoveryFailedDefault", { invoice: recovery.invoiceNumber }),
          ),
        }),
      );
    } finally {
      setRecoveringSaleId(null);
    }
  }

  function selectTheme(nextTheme: ThemePreference) {
    setThemePreference(nextTheme);
    setGlobalThemePreference(nextTheme);
    setThemeMenuOpen(false);
  }

  function toggleLang() {
    const next: AppLang = lang === "en" ? "hi" : "en";
    setLang(next);
    saveAppLang(next);
  }

  function renderActivePage() {
    switch (effectiveActivePage) {
      case "Overview":
        return (
          <>
            <section className="welcome">
              <div>
                <div className="eyebrow">{today}</div>
                <h1>
                  {greeting}, {role}!
                </h1>
                <p>
                  {storeName} — {t("welcomeSubtitle", lang)}
                </p>
              </div>
            </section>

            <DashboardOverview tenantId={access.tenantId ?? ""} />

            <section className="section-grid">
              <article className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>{t("quickActions", lang)}</h2>
                    <p>{t("quickActionsSubtitle", lang)}</p>
                  </div>
                </div>

                <div className="quick-grid">
                  {canManagePage(access.role, "New Sale") && (
                    <button type="button" onClick={() => openPage("New Sale")}>
                      <span className="quick-icon teal" aria-hidden="true">
                        <ShoppingCart />
                      </span>
                      <b>{tNav("New Sale", lang)}</b>
                      <small>{tx("qaOpenSalesSub")}</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Medicines") && (
                    <button type="button" onClick={() => openPage("Medicines")}>
                      <span className="quick-icon blue" aria-hidden="true">
                        <PackagePlus />
                      </span>
                      <b>{tNav("Medicines", lang)}</b>
                      <small>{tx("qaOpenMedicinesSub")}</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Purchases") && (
                    <button type="button" onClick={() => openPage("Purchases")}>
                      <span className="quick-icon purple" aria-hidden="true">
                        <Boxes />
                      </span>
                      <b>{tNav("Purchases", lang)}</b>
                      <small>{tx("qaOpenPurchasesSub")}</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Customers") && (
                    <button type="button" onClick={() => openPage("Customers")}>
                      <span className="quick-icon amber" aria-hidden="true">
                        <Users />
                      </span>
                      <b>{tNav("Customers", lang)}</b>
                      <small>{tx("qaOpenCustomersSub")}</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Payment Ledger") &&
                    !canManagePage(access.role, "Purchases") && (
                      <button type="button" onClick={() => openPage("Payment Ledger")}>
                        <span className="quick-icon purple" aria-hidden="true">
                          <BookOpen />
                        </span>
                        <b>{tNav("Payment Ledger", lang)}</b>
                        <small>{tx("qaOpenPaymentsSub")}</small>
                      </button>
                    )}

                  {canManagePage(access.role, "Accounting") &&
                    !canManagePage(access.role, "New Sale") && (
                      <>
                        <button type="button" onClick={() => openPage("Accounting")}>
                          <span className="quick-icon teal" aria-hidden="true">
                            <Calculator />
                          </span>
                          <b>{tNav("Accounting", lang)}</b>
                          <small>{tx("qaOpenAccountingSub")}</small>
                        </button>

                        <button type="button" onClick={() => openPage("Bank Reconciliation")}>
                          <span className="quick-icon blue" aria-hidden="true">
                            <Landmark />
                          </span>
                          <b>{tNav("Bank Reconciliation", lang)}</b>
                          <small>{tx("qaOpenBankSub")}</small>
                        </button>

                        <button type="button" onClick={() => openPage("Expenses")}>
                          <span className="quick-icon amber" aria-hidden="true">
                            <ReceiptText />
                          </span>
                          <b>{tNav("Expenses", lang)}</b>
                          <small>{tx("qaOpenExpensesSub")}</small>
                        </button>
                      </>
                    )}

                  {!canManagePage(access.role, "New Sale") &&
                    !canManagePage(access.role, "Medicines") &&
                    !canManagePage(access.role, "Purchases") &&
                    !canManagePage(access.role, "Customers") &&
                    !canManagePage(access.role, "Accounting") &&
                    !canManagePage(access.role, "Payment Ledger") && (
                      <>
                        {canAccessPage(access.role, "Medicines") && (
                          <button type="button" onClick={() => openPage("Medicines")}>
                            <span className="quick-icon blue" aria-hidden="true">
                              <Pill />
                            </span>
                            <b>{tNav("Medicines", lang)}</b>
                            <small>{tx("qaViewMedicinesSub")}</small>
                          </button>
                        )}
                        {canAccessPage(access.role, "Inventory & Batches") && (
                          <button type="button" onClick={() => openPage("Inventory & Batches")}>
                            <span className="quick-icon teal" aria-hidden="true">
                              <Boxes />
                            </span>
                            <b>{tNav("Inventory & Batches", lang)}</b>
                            <small>{tx("qaViewInventorySub")}</small>
                          </button>
                        )}
                      </>
                    )}
                </div>
              </article>

              <article className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>{t("storeHealth", lang)}</h2>
                    <p>{t("storeHealthSubtitle", lang)}</p>
                  </div>
                  <span className="muted-tag">
                    {online ? t("online", lang) : t("offline", lang)}
                  </span>
                </div>

                <div className="health-row">
                  <span>{tx("healthNetwork")}</span>
                  <b className={online ? "good" : "pending"}>
                    {online ? t("online", lang) : t("offline", lang)}
                  </b>
                </div>

                <div className="health-row">
                  <span>{tx("healthFirebaseConfig")}</span>
                  <b className={firebaseConfigured ? "good" : "pending"}>
                    {firebaseConfigured
                      ? tx("healthConfigured")
                      : tx("healthNotConfigured")}
                  </b>
                </div>

                <div className="health-row">
                  <span>{tx("healthStoreAccess")}</span>
                  <b className="good">
                    {tx("healthVerified")}
                  </b>
                </div>

                <SyncHealthRows />

                <div className="health-foot">
                  <ShieldCheck size={16} aria-hidden="true" />
                  <span>{tx("healthFooter")}</span>
                </div>
              </article>
            </section>
          </>
        );

      case "Medicines":
        return <MedicinesPage />;
      case "Inventory & Batches":
        return <InventoryPage />;
      case "New Sale":
        return <SalesPage />;
      case "Purchases":
        return <PurchasesPage />;
      case "Sales Returns":
        return (
          <SalesReturnsPage
            onIssueCreditNote={(ret) => {
              setPendingGstNoteSeed({
                noteType: "credit_note",
                referenceId: ret.saleId,
                returnId: ret.id,
                reason:
                  ret.reason ||
                  tx("salesReturnReasonDefault", { invoice: ret.invoiceNumber }),
              });
              setActivePage("Compliance");
            }}
          />
        );
      case "Purchase Returns":
        return (
          <PurchaseReturnsPage
            onIssueDebitNote={(ret) => {
              setPendingGstNoteSeed({
                noteType: "debit_note",
                referenceId: ret.purchaseId,
                returnId: ret.id,
                reason:
                  ret.reason ||
                  tx("purchaseReturnReasonDefault", { invoice: ret.invoiceNumber }),
              });
              setActivePage("Compliance");
            }}
          />
        );
      case "Payment Ledger":
        return <PaymentLedgerPage />;
      case "Expenses":
        return <ExpensesPage />;
      case "Customers":
        return <CustomersPage />;
      case "Suppliers":
        return <SuppliersPage />;
      case "Reports":
        return <ReportsPage />;
      case "Accounting":
        return <AccountingPage />;
      case "Bank Reconciliation":
        return <ReconciliationPage />;
      case "Staff & Permissions":
        return <StaffPage />;
      case "Audit Logs":
        return <AuditLogsPage />;
      case "Backup & Restore":
        return <BackupRestorePage />;
      case "Compliance":
        return (
          <CompliancePage
            initialGstNoteSeed={pendingGstNoteSeed}
            onClearGstNoteSeed={() => setPendingGstNoteSeed(null)}
          />
        );
      case "Settings":
        return <SettingsPage />;
      default:
        return (
          <PermissionDeniedCard
            title={t("accessRestrictedTitle", lang)}
            subtitle={t("accessRestrictedSubtitle", lang)}
            body={t("accessRestrictedBody", lang)}
          />
        );
    }
  }

  return (
    <div className={dark ? "app dark" : "app"}>
      <a href="#main-content" className="skip-link">
        {t("skipToMain", lang)}
      </a>

      <aside
        ref={mobileDrawerRef}
        className={`sidebar ${menuOpen ? "open" : ""}`}
        aria-label={tx("ariaPrimaryNav")}
        aria-hidden={isMobileViewport && !menuOpen ? true : undefined}
      >
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Pill size={21} />
          </div>
          <div>
            <b>{t("brandName", lang)}</b>
            <small>{t("brandTagline", lang)}</small>
          </div>
        </div>

        <div className="store-switch">
          <div className="store-avatar" aria-hidden="true">
            SM
          </div>
          <div className="store-name">
            <b title={storeName}>{storeName}</b>
            <small>{role}</small>
          </div>
        </div>

        <div className="nav-caption">{t("workspace", lang)}</div>

        <nav aria-label={tx("ariaStoreModules")}>
          {visibleNav.map(({ label, icon: Icon }) => {
            const isActive = effectiveActivePage === label;
            return (
              <button
                key={label}
                type="button"
                className={`nav-link ${isActive ? "active" : ""}`}
                aria-current={isActive ? "page" : undefined}
                onClick={() => openPage(label)}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{tNav(label, lang)}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <PWAInstallButton lang={lang} />

          <button
            type="button"
            className="help-card-btn"
            onClick={() => {
              setMenuOpen(false);
              setHelpOpen(true);
            }}
          >
            <CircleHelp size={18} aria-hidden="true" />
            <div>
              <b>{t("helpTitle", lang)}</b>
              <small>{t("helpSubtitle", lang)}</small>
            </div>
          </button>

          <div className="user-row">
            <div className="user-avatar" aria-hidden="true">
              {role.charAt(0)}
            </div>
            <div className="user-row-info">
              <b title={authActions?.userLabel || role}>
                {authActions?.userLabel || role}
              </b>
              <small>{role}</small>
            </div>
            {canAccessPage(access.role, "Settings") && (
              <button
                type="button"
                className="sidebar-icon-btn"
                aria-label={tNav("Settings", lang)}
                title={tNav("Settings", lang)}
                onClick={() => openPage("Settings")}
              >
                <Settings size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          {authActions && (
            <button
              type="button"
              className="sidebar-signout-btn"
              onClick={() => void authActions.signOutSafely()}
            >
              <LogOut size={15} aria-hidden="true" />
              <span>{t("signOut", lang)}</span>
            </button>
          )}
        </div>
      </aside>

      {menuOpen && (
        <button
          type="button"
          aria-label={t("close", lang)}
          className="scrim"
          onClick={() => {
            setMenuOpen(false);
            menuToggleRef.current?.focus({ preventScroll: true });
          }}
        />
      )}

      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              ref={menuToggleRef}
              type="button"
              aria-label={menuOpen ? tx("ariaCloseMenu") : tx("ariaOpenMenu")}
              aria-expanded={menuOpen}
              className="icon-btn mobile-menu"
              onClick={() => setMenuOpen((value) => !value)}
            >
              <Menu size={20} aria-hidden="true" />
            </button>

            <div className="crumb" aria-label={tx("ariaBreadcrumb")}>
              {t("workspace", lang)} <span>/</span>{" "}
              <strong>{tNav(effectiveActivePage, lang)}</strong>
            </div>
          </div>

          <div className="top-actions">
            <div
              className={`connection ${online ? "online" : "offline"}`}
              role="status"
              aria-live="polite"
            >
              {online ? (
                <Wifi size={15} aria-hidden="true" />
              ) : (
                <WifiOff size={15} aria-hidden="true" />
              )}
              <span>{online ? t("online", lang) : t("offline", lang)}</span>
            </div>

            <SyncStatusButton />

            <button
              type="button"
              className="sms-lang-toggle"
              aria-label={
                lang === "en" ? tx("ariaSwitchToHi") : tx("ariaSwitchToEn")
              }
              title={t("languageLabel", lang)}
              onClick={toggleLang}
            >
              {lang === "en" ? "हिं" : "EN"}
            </button>

            <div className="sms-theme-menu-wrap" ref={themeMenuRef}>
              <button
                type="button"
                className="icon-btn"
                aria-label={`${t("themeLabel", lang)}: ${
                  themePreference === "light"
                    ? t("themeLight", lang)
                    : themePreference === "dark"
                      ? t("themeDark", lang)
                      : t("themeSystem", lang)
                }`}
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                title={`${t("themeLabel", lang)}: ${
                  themePreference === "light"
                    ? t("themeLight", lang)
                    : themePreference === "dark"
                      ? t("themeDark", lang)
                      : t("themeSystem", lang)
                }`}
                onClick={() => setThemeMenuOpen((value) => !value)}
              >
                {themePreference === "system" ? (
                  <Monitor size={17} aria-hidden="true" />
                ) : dark ? (
                  <Sun size={17} aria-hidden="true" />
                ) : (
                  <Moon size={17} aria-hidden="true" />
                )}
              </button>

              {themeMenuOpen && (
                <div
                  className="sms-menu-popover"
                  role="menu"
                  aria-label={t("themeLabel", lang)}
                >
                  {(
                    [
                      { value: "light", label: t("themeLight", lang), Icon: Sun },
                      { value: "dark", label: t("themeDark", lang), Icon: Moon },
                      {
                        value: "system",
                        label: t("themeSystem", lang),
                        Icon: Monitor,
                      },
                    ] as const
                  ).map(({ value, label, Icon }) => (
                    <button
                      key={value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={themePreference === value}
                      onClick={() => selectTheme(value)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="top-avatar" aria-hidden="true">
              {role.charAt(0)}
            </div>
          </div>
        </header>

        <OfflineBanner online={online} lang={lang} />

        <main id="main-content" className="content" tabIndex={-1}>
          {pwaUpdate.updateAvailable && (
            <StatusBanner
              tone="info"
              title={t("pwaUpdateTitle", lang)}
              onDismiss={dismissPwaUpdate}
              actions={
                <>
                  <button
                    type="button"
                    className="sms-btn-secondary"
                    disabled={pwaUpdate.refreshing}
                    onClick={dismissPwaUpdate}
                  >
                    {t("pwaUpdateLater", lang)}
                  </button>
                  <button
                    type="button"
                    className="sms-btn-primary"
                    disabled={
                      pwaUpdate.refreshing ||
                      pendingRecoveries.length > 0 ||
                      hasVolatileRecovery
                    }
                    onClick={() => void applyPwaUpdate().catch(() => undefined)}
                  >
                    {t("pwaUpdateNow", lang)}
                  </button>
                </>
              }
            >
              {t("pwaUpdateBody", lang)}
            </StatusBanner>
          )}

          {recoveryDbError && (
            <StatusBanner tone="error" title={tx("recoveryStoreWarningTitle")}>
              {recoveryDbError}
            </StatusBanner>
          )}

          {pendingRecoveries.length > 0 && (
            <StatusBanner
              tone="error"
              title={
                "recoveryError" in pendingRecoveries[0]
                  ? tx("recoveryBannerStrictTitle", {
                      count: pendingRecoveries.length,
                    })
                  : tx("recoveryBannerPendingTitle", {
                      count: pendingRecoveries.length,
                    })
              }
              actions={
                <>
                  {effectiveActivePage !== "New Sale" &&
                    canAccessPage(access.role, "New Sale") && (
                      <button
                        type="button"
                        className="sms-btn-secondary"
                        onClick={() => openPage("New Sale")}
                      >
                        {t("openSalesPage", lang)}
                      </button>
                    )}
                  <button
                    type="button"
                    className="sms-btn-primary"
                    disabled={recoveringSaleId !== null}
                    onClick={() =>
                      void handleDashboardRecovery(pendingRecoveries[0])
                    }
                  >
                    {recoveringSaleId === pendingRecoveries[0].id
                      ? t("recovering", lang)
                      : t("retryLocalSave", lang)}
                  </button>
                </>
              }
            >
              <p>
                {tx("recoveryBannerBody", {
                  invoice: pendingRecoveries[0].invoiceNumber,
                  supervisorNote:
                    pendingRecoveries[0].userId !== access.userId
                      ? tx("recoverySupervisorNote")
                      : "",
                })}
                {recoveryError ? ` ${recoveryError}` : ""}
              </p>
            </StatusBanner>
          )}

          {otherUserLocks.length > 0 && (
            <StatusBanner
              tone="warning"
              title={tx("terminalLockTitle", { count: otherUserLocks.length })}
            >
              {tx("terminalLockBody", {
                invoices: otherUserLocks.map((s) => s.invoiceNumber).join(", "),
              })}
            </StatusBanner>
          )}

          {recoveryNotice && (
            <StatusBanner
              tone="success"
              onDismiss={() => setRecoveryNotice("")}
              dismissLabel={t("dismiss", lang)}
            >
              {recoveryNotice}
            </StatusBanner>
          )}

          {!canAccessPage(access.role, effectiveActivePage) ? (
            <PermissionDeniedCard
              title={t("accessRestrictedTitle", lang)}
              subtitle={t("accessRestrictedSubtitle", lang)}
              body={t("accessRestrictedBody", lang)}
            />
          ) : (
            <ModuleErrorBoundary
              resetKey={effectiveActivePage}
              title={t("chunkErrorTitle", lang)}
              description={t("chunkErrorBody", lang)}
              retryLabel={t("retry", lang)}
              reloadLabel={t("reload", lang)}
            >
              <Suspense
                fallback={
                  <LoadingState label={t("loadingModule", lang)} />
                }
              >
                {renderActivePage()}
              </Suspense>
            </ModuleErrorBoundary>
          )}

          <footer>
            <span>© {new Date().getFullYear()} Smart Medical Store</span>
            <span>{t("footerTagline", lang)}</span>
          </footer>
        </main>
      </div>

      {helpOpen && (
        <div
          className="sms-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHelpOpen(false);
          }}
        >
          <div
            ref={helpDialogRef}
            className="sms-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sms-help-title"
          >
            <div className="sms-modal-head">
              <h2 id="sms-help-title">{t("helpTitle", lang)}</h2>
              <button
                type="button"
                className="sms-icon-dismiss"
                aria-label={t("close", lang)}
                onClick={() => setHelpOpen(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <ul className="sms-help-list">
              <li>
                <strong>{tx("helpKeyboardTitle")}</strong>
                {tx("helpKeyboardBody")}
              </li>
              <li>
                <strong>{tx("helpOfflineTitle")}</strong>
                {tx("helpOfflineBody")}
              </li>
              <li>
                <strong>{tx("helpBackupTitle")}</strong>
                {tx("helpBackupBody")}
              </li>
            </ul>
            <div className="sms-modal-foot">
              <PWAInstallButton lang={lang} showInstalledBadge />
              <button
                type="button"
                className="sms-btn-primary"
                onClick={() => setHelpOpen(false)}
              >
                {t("close", lang)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AuthenticatedWorkspace() {
  const { access } = useStoreAccess();
  const lang = useAppLang();

  if (access.isSuperAdmin) {
    return (
      <ModuleErrorBoundary resetKey="super-admin">
        <Suspense
          fallback={
            <LoadingState
              label={translateDict(APP_SHELL_DICT, "loadingPlatformConsole", lang)}
            />
          }
        >
          <SuperAdminDashboard />
        </Suspense>
      </ModuleErrorBoundary>
    );
  }

  return (
    <Dashboard
      key={`${access.tenantId ?? "none"}:${access.userId}:${access.role ?? "none"}`}
    />
  );
}
