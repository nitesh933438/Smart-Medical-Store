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

import AuthGate, { useAuthActions } from "./AuthGate";
import { useStoreAccess } from "./AccessGate";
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
import { reconcileCommittedRestrictedSaleBundle } from "../database/local/salesService";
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
import {
  applyResolvedThemeToDocument,
  getSystemPrefersDark,
  isThemePreference,
  readSavedThemePreference,
  resolveTheme,
  setGlobalThemePreference,
  THEME_CHANGE_EVENT,
  type ThemePreference,
} from "../utils/theme";
import { canAccessPage, canManagePage, type StorePage } from "./permissions";

import "./ExpensesPage.css";
import "./AuditLogsPage.css";
import "./StaffPage.css";
import "./SettingsPage.css";
import "./BackupRestorePage.css";
import "./ReturnsLedgerPage.css";
import "./AccountingPage.css";
import "./ReconciliationPage.css";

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

  useEffect(() => {
    if (!canAccessPage(access.role, activePage)) {
      setActivePage("Overview");
    }
  }, [access.role, activePage]);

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

    const controller = startTenantSyncScheduler(tenantId, userId);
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
      setRecoveryDbError(state.recoveryDbError ?? "");
      if (recoverable.length === 0 && !state.recoveryDbError) {
        setRecoveryError("");
      }
    } catch (err) {
      setRecoveryDbError(
        err instanceof Error
          ? err.message
          : "Unable to read local recovery store.",
      );
    }
  }, [access.tenantId, access.userId, access.isSuperAdmin, access.role]);

  useEffect(() => {
    void loadPendingRecoveries();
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
        setThemePreference(settings.theme);
        setGlobalThemePreference(settings.theme);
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
  }).format(new Date());

  const hour = new Date().getHours();
  const greeting =
    hour < 12
      ? t("greetingMorning", lang)
      : hour < 17
        ? t("greetingAfternoon", lang)
        : t("greetingEvening", lang);

  const storeName = access.tenantName || "My Medical Store";
  const role = tRole(access.role, lang);

  function openPage(page: StorePage) {
    if (!canAccessPage(access.role, page)) {
      setMenuOpen(false);
      return;
    }

    if (
      page !== activePage &&
      pendingRecoveries.some((r) => "recoveryError" in r)
    ) {
      setRecoveryError(
        `CLOUD COMMITTED — LOCAL RECOVERY REQUIRED for invoice ${pendingRecoveries[0].invoiceNumber}. Complete local recovery before switching pages.`,
      );
      setMenuOpen(false);
      return;
    }

    if (
      activePage === "New Sale" &&
      page !== "New Sale" &&
      pendingRecoveries.length > 0
    ) {
      setRecoveryError(
        `Complete local save recovery for cloud-committed invoice ${pendingRecoveries[0].invoiceNumber} before navigating away from New Sale.`,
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
      const result = await reconcileCommittedRestrictedSaleBundle(
        access.tenantId,
        recovery.bundle,
      );
      await loadPendingRecoveries();
      setRecoveryNotice(
        result.alreadySavedLocally
          ? `Cloud-committed invoice ${result.sale.invoiceNumber} was already saved and verified locally.`
          : `Cloud-committed invoice ${result.sale.invoiceNumber} saved and verified locally.`,
      );
    } catch (err) {
      await loadPendingRecoveries();
      setRecoveryError(
        err instanceof Error
          ? `CLOUD COMMITTED — LOCAL RECOVERY REQUIRED (${recovery.invoiceNumber}): ${err.message}`
          : `Local recovery failed for ${recovery.invoiceNumber}. Do not create a duplicate sale.`,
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
    switch (activePage) {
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
                      <small>{lang === "hi" ? "बिक्री कार्यक्षेत्र खोलें" : "Open sales workspace"}</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Medicines") && (
                    <button type="button" onClick={() => openPage("Medicines")}>
                      <span className="quick-icon blue" aria-hidden="true">
                        <PackagePlus />
                      </span>
                      <b>{tNav("Medicines", lang)}</b>
                      <small>{lang === "hi" ? "दवा सूची खोलें" : "Open medicine catalog"}</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Purchases") && (
                    <button type="button" onClick={() => openPage("Purchases")}>
                      <span className="quick-icon purple" aria-hidden="true">
                        <Boxes />
                      </span>
                      <b>{tNav("Purchases", lang)}</b>
                      <small>{lang === "hi" ? "खरीद दर्ज करें" : "Open purchase workspace"}</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Customers") && (
                    <button type="button" onClick={() => openPage("Customers")}>
                      <span className="quick-icon amber" aria-hidden="true">
                        <Users />
                      </span>
                      <b>{tNav("Customers", lang)}</b>
                      <small>{lang === "hi" ? "ग्राहक रिकॉर्ड खोलें" : "Open customer records"}</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Payment Ledger") &&
                    !canManagePage(access.role, "Purchases") && (
                      <button type="button" onClick={() => openPage("Payment Ledger")}>
                        <span className="quick-icon purple" aria-hidden="true">
                          <BookOpen />
                        </span>
                        <b>{tNav("Payment Ledger", lang)}</b>
                        <small>{lang === "hi" ? "भुगतान खाता देखें" : "Record & review payments"}</small>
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
                          <small>{lang === "hi" ? "बही-खाता खोलें" : "Open ledgers & journals"}</small>
                        </button>

                        <button type="button" onClick={() => openPage("Bank Reconciliation")}>
                          <span className="quick-icon blue" aria-hidden="true">
                            <Landmark />
                          </span>
                          <b>{tNav("Bank Reconciliation", lang)}</b>
                          <small>{lang === "hi" ? "बैंक मिलान खोलें" : "Reconcile bank statements"}</small>
                        </button>

                        <button type="button" onClick={() => openPage("Expenses")}>
                          <span className="quick-icon amber" aria-hidden="true">
                            <ReceiptText />
                          </span>
                          <b>{tNav("Expenses", lang)}</b>
                          <small>{lang === "hi" ? "खर्च दर्ज करें" : "Track store expenses"}</small>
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
                            <small>{lang === "hi" ? "दवा सूची देखें (केवल पढ़ने हेतु)" : "View medicine catalog"}</small>
                          </button>
                        )}
                        {canAccessPage(access.role, "Inventory & Batches") && (
                          <button type="button" onClick={() => openPage("Inventory & Batches")}>
                            <span className="quick-icon teal" aria-hidden="true">
                              <Boxes />
                            </span>
                            <b>{tNav("Inventory & Batches", lang)}</b>
                            <small>{lang === "hi" ? "स्टॉक और बैच देखें" : "View stock & batches"}</small>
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
                  <span>{lang === "hi" ? "नेटवर्क कनेक्शन" : "Network connection"}</span>
                  <b className={online ? "good" : "pending"}>
                    {online ? t("online", lang) : t("offline", lang)}
                  </b>
                </div>

                <div className="health-row">
                  <span>{lang === "hi" ? "फायरबेस कॉन्फ़िगरेशन" : "Firebase configuration"}</span>
                  <b className={firebaseConfigured ? "good" : "pending"}>
                    {firebaseConfigured
                      ? lang === "hi"
                        ? "कॉन्फ़िगर किया गया"
                        : "Configured"
                      : lang === "hi"
                        ? "कॉन्फ़िगर नहीं"
                        : "Not configured"}
                  </b>
                </div>

                <div className="health-row">
                  <span>{lang === "hi" ? "स्टोर पहुँच" : "Store access"}</span>
                  <b className="good">
                    {lang === "hi" ? "सत्यापित" : "Verified"}
                  </b>
                </div>

                <SyncHealthRows />

                <div className="health-foot">
                  <ShieldCheck size={16} aria-hidden="true" />
                  <span>
                    {lang === "hi"
                      ? "एक्सेस कंट्रोल लेयर द्वारा स्टोर पहुँच सत्यापित है।"
                      : "Store access is verified through the access control layer."}
                  </span>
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
                reason: ret.reason || `Sales return for ${ret.invoiceNumber}`,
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
                reason: ret.reason || `Purchase return for ${ret.invoiceNumber}`,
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
        aria-label={lang === "hi" ? "मुख्य नेविगेशन" : "Primary navigation"}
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

        <nav aria-label={lang === "hi" ? "स्टोर मॉड्यूल" : "Store modules"}>
          {visibleNav.map(({ label, icon: Icon }) => {
            const isActive = activePage === label;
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
              aria-label={
                menuOpen
                  ? lang === "hi"
                    ? "मेनू बंद करें"
                    : "Close navigation menu"
                  : lang === "hi"
                    ? "मेनू खोलें"
                    : "Open navigation menu"
              }
              aria-expanded={menuOpen}
              className="icon-btn mobile-menu"
              onClick={() => setMenuOpen((value) => !value)}
            >
              <Menu size={20} aria-hidden="true" />
            </button>

            <div className="crumb" aria-label="Breadcrumb">
              {t("workspace", lang)} <span>/</span>{" "}
              <strong>{tNav(activePage, lang)}</strong>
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
                lang === "en" ? "Switch language to Hindi" : "भाषा अंग्रेजी में बदलें"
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
                aria-label={`${t("themeLabel", lang)}: ${themePreference}`}
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                title={`${t("themeLabel", lang)}: ${themePreference}`}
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
          {recoveryDbError && (
            <StatusBanner tone="error" title="Recovery store warning">
              {recoveryDbError}
            </StatusBanner>
          )}

          {pendingRecoveries.length > 0 && (
            <StatusBanner
              tone="error"
              title={
                "recoveryError" in pendingRecoveries[0]
                  ? `CLOUD COMMITTED — LOCAL RECOVERY REQUIRED (${pendingRecoveries.length})`
                  : `Pending Cloud-Committed Sale Recovery (${pendingRecoveries.length})`
              }
              actions={
                <>
                  {activePage !== "New Sale" &&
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
                Invoice <strong>{pendingRecoveries[0].invoiceNumber}</strong> was
                committed in Firestore but still needs verified local persistence.
                {pendingRecoveries[0].userId !== access.userId
                  ? " Supervisor recovery preserves original dispenser attribution."
                  : ""}{" "}
                Do not re-bill.
                {recoveryError ? ` ${recoveryError}` : ""}
              </p>
            </StatusBanner>
          )}

          {otherUserLocks.length > 0 && (
            <StatusBanner
              tone="warning"
              title={`Terminal Local Recovery Lock (${otherUserLocks.length})`}
            >
              Invoice{" "}
              <strong>
                {otherUserLocks.map((s) => s.invoiceNumber).join(", ")}
              </strong>{" "}
              was committed in Firestore by another user and still awaits local
              save. Have the original pharmacist or a store owner/manager sign in
              to recover it (patient/Rx details hidden).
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

          {!canAccessPage(access.role, activePage) ? (
            <PermissionDeniedCard
              title={t("accessRestrictedTitle", lang)}
              subtitle={t("accessRestrictedSubtitle", lang)}
              body={t("accessRestrictedBody", lang)}
            />
          ) : (
            <ModuleErrorBoundary
              resetKey={activePage}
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
                <strong>{lang === "hi" ? "कीबोर्ड नेविगेशन" : "Keyboard navigation"}</strong>
                {lang === "hi"
                  ? "सभी नियंत्रणों के लिए Tab / Shift+Tab, मेनू व डायलॉग बंद करने के लिए Escape का उपयोग करें।"
                  : "Use Tab / Shift+Tab to move between controls, Enter/Space to activate, and Escape to close drawers or dialogs."}
              </li>
              <li>
                <strong>{lang === "hi" ? "ऑफ़लाइन सुरक्षा" : "Offline safety"}</strong>
                {lang === "hi"
                  ? "स्थानीय कार्य सुरक्षित रहते हैं। शेड्यूल H/H1/X और प्रिस्क्रिप्शन दवाओं की बिक्री के लिए सक्रिय इंटरनेट आवश्यक है।"
                  : "Local OTC records remain stored safely on this device and sync when online. Schedule H/H1/X and Rx dispensing requires an active online connection."}
              </li>
              <li>
                <strong>{lang === "hi" ? "बैकअप और रीस्टोर" : "Backup & Restore"}</strong>
                {lang === "hi"
                  ? "नियमित रूप से SHA-256 सत्यापित बैकअप डाउनलोड करें।"
                  : "Download SHA-256 verified Backups regularly before changing devices or clearing browser storage."}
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

function AuthenticatedRouter() {
  const { access } = useStoreAccess();

  if (access.isSuperAdmin) {
    return (
      <ModuleErrorBoundary resetKey="super-admin">
        <Suspense fallback={<LoadingState label="Loading platform console…" />}>
          <SuperAdminDashboard />
        </Suspense>
      </ModuleErrorBoundary>
    );
  }

  return <Dashboard />;
}

export default function App() {
  return (
    <AuthGate>
      <AuthenticatedRouter />
    </AuthGate>
  );
}
