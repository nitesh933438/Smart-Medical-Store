import {
  BookOpen,
  Boxes,
  Building2,
  Calculator,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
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
  PanelLeftClose,
  PanelLeftOpen,
  Pill,
  ReceiptText,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Sun,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { AppFooter } from "./AppFooter";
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
  getStoreInitials,
  getUserInitials,
  readStoreBranding,
  resizeImageFileToDataUrl,
  saveStoreBranding,
  subscribeStoreBranding,
  syncBrandingProfileCache,
  type StoreBrandingData,
} from "../utils/storeBranding";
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
import {
  lazyWithRetry,
  prefetchModule,
  type PrefetchLoader,
} from "../utils/lazyWithRetry";

// Route-level code splitting with retry for faster initial load and resilient chunk fetching.
const PAGE_LOADERS = {
  Overview: () => import("./DashboardOverview"),
  Medicines: () => import("./MedicinesPage"),
  "Inventory & Batches": () => import("./InventoryPage"),
  "New Sale": () => import("./SalesPage"),
  Purchases: () => import("./PurchasesPage"),
  "Sales Returns": () => import("./SalesReturnsPage"),
  "Purchase Returns": () => import("./PurchaseReturnsPage"),
  "Payment Ledger": () => import("./PaymentLedgerPage"),
  Expenses: () => import("./ExpensesPage"),
  Customers: () => import("./CustomersPage"),
  Suppliers: () => import("./SuppliersPage"),
  Reports: () => import("./ReportsPage"),
  Accounting: () => import("./AccountingPage"),
  "Bank Reconciliation": () => import("./ReconciliationPage"),
  "Staff & Permissions": () => import("./StaffPage"),
  "Audit Logs": () => import("./AuditLogsPage"),
  "Backup & Restore": () => import("./BackupRestorePage"),
  Compliance: () => import("./CompliancePage"),
  Settings: () => import("./SettingsPage"),
} satisfies Record<StorePage, PrefetchLoader>;

const SuperAdminDashboard = lazyWithRetry(() => import("./SuperAdminDashboard"));
const DashboardOverview = lazyWithRetry(PAGE_LOADERS.Overview);
const MedicinesPage = lazyWithRetry(PAGE_LOADERS.Medicines);
const InventoryPage = lazyWithRetry(PAGE_LOADERS["Inventory & Batches"]);
const SalesPage = lazyWithRetry(PAGE_LOADERS["New Sale"]);
const PurchasesPage = lazyWithRetry(PAGE_LOADERS.Purchases);
const SuppliersPage = lazyWithRetry(PAGE_LOADERS.Suppliers);
const CustomersPage = lazyWithRetry(PAGE_LOADERS.Customers);
const ReportsPage = lazyWithRetry(PAGE_LOADERS.Reports);
const ExpensesPage = lazyWithRetry(PAGE_LOADERS.Expenses);
const AuditLogsPage = lazyWithRetry(PAGE_LOADERS["Audit Logs"]);
const StaffPage = lazyWithRetry(PAGE_LOADERS["Staff & Permissions"]);
const SettingsPage = lazyWithRetry(PAGE_LOADERS.Settings);
const BackupRestorePage = lazyWithRetry(PAGE_LOADERS["Backup & Restore"]);
const SalesReturnsPage = lazyWithRetry(PAGE_LOADERS["Sales Returns"]);
const PurchaseReturnsPage = lazyWithRetry(PAGE_LOADERS["Purchase Returns"]);
const PaymentLedgerPage = lazyWithRetry(PAGE_LOADERS["Payment Ledger"]);
const CompliancePage = lazyWithRetry(PAGE_LOADERS.Compliance);
const AccountingPage = lazyWithRetry(PAGE_LOADERS.Accounting);
const ReconciliationPage = lazyWithRetry(PAGE_LOADERS["Bank Reconciliation"]);

const PAGE_ICONS: Record<StorePage, typeof LayoutDashboard> = {
  Overview: LayoutDashboard,
  Medicines: Pill,
  "Inventory & Batches": Boxes,
  "New Sale": ShoppingCart,
  Purchases: PackagePlus,
  "Sales Returns": RotateCcw,
  "Purchase Returns": RotateCcw,
  "Payment Ledger": BookOpen,
  Expenses: ReceiptText,
  Customers: Users,
  Suppliers: Building2,
  Reports: ChartNoAxesCombined,
  Accounting: Calculator,
  "Bank Reconciliation": Landmark,
  "Staff & Permissions": ShieldCheck,
  "Audit Logs": History,
  "Backup & Restore": DatabaseBackup,
  Compliance: FileCheck2,
  Settings: Settings,
};

interface NavHub {
  id: string;
  labelKey: keyof typeof APP_SHELL_DICT;
  icon: typeof LayoutDashboard;
  pages: StorePage[];
}

const PRIMARY_HUBS: NavHub[] = [
  {
    id: "dashboard",
    labelKey: "navGroupDashboard",
    icon: LayoutDashboard,
    pages: ["Overview"],
  },
  {
    id: "billing",
    labelKey: "navGroupBilling",
    icon: ShoppingCart,
    pages: ["New Sale", "Sales Returns"],
  },
  {
    id: "medicines",
    labelKey: "navGroupMedicinesStock",
    icon: Pill,
    pages: ["Medicines", "Inventory & Batches"],
  },
  {
    id: "purchases",
    labelKey: "navGroupPurchaseSuppliers",
    icon: PackagePlus,
    pages: ["Purchases", "Purchase Returns", "Suppliers"],
  },
  {
    id: "customers",
    labelKey: "navGroupCustomers",
    icon: Users,
    pages: ["Customers"],
  },
  {
    id: "payments",
    labelKey: "navGroupPaymentsExpenses",
    icon: BookOpen,
    pages: ["Payment Ledger", "Expenses"],
  },
  {
    id: "reports",
    labelKey: "navGroupReports",
    icon: ChartNoAxesCombined,
    pages: ["Reports"],
  },
  {
    id: "settings",
    labelKey: "navGroupSettingsBackup",
    icon: Settings,
    pages: ["Settings", "Backup & Restore"],
  },
];

const ADVANCED_PAGES: StorePage[] = [
  "Compliance",
  "Accounting",
  "Bank Reconciliation",
  "Staff & Permissions",
  "Audit Logs",
];

const SIDEBAR_COLLAPSE_KEY = "sms-sidebar-collapsed";

function readSidebarCollapsed(): boolean {
  try {
    return typeof localStorage !== "undefined" &&
      localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    readSidebarCollapsed,
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);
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

  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const menuToggleRef = useRef<HTMLButtonElement | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const advancedSectionRef = useRef<HTMLDivElement | null>(null);
  const helpDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: helpOpen,
    onClose: () => setHelpOpen(false),
    lockScroll: false,
  });
  const mobileDrawerRef = useAccessibleDialog<HTMLElement>({
    open: isMobileViewport && menuOpen,
    onClose: () => setMenuOpen(false),
    restoreFocusRef: menuToggleRef,
    lockScroll: false,
  });

  const visibleHubs = PRIMARY_HUBS.map((hub) => ({
    ...hub,
    pages: hub.pages.filter((page) => canAccessPage(access.role, page)),
  })).filter((hub) => hub.pages.length > 0);
  const visibleAdvancedPages = ADVANCED_PAGES.filter((page) =>
    canAccessPage(access.role, page),
  );
  const effectiveActivePage: StorePage = canAccessPage(access.role, activePage)
    ? activePage
    : "Overview";
  const activeHub = visibleHubs.find((hub) =>
    hub.pages.includes(effectiveActivePage),
  );
  const isAdvancedActive = visibleAdvancedPages.includes(effectiveActivePage);
  const showAdvancedList = advancedOpen || isAdvancedActive;

  function toggleSidebarCollapse() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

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

  const [brandingState, setBrandingState] = useState<{
    tenantId: string | null;
    data: StoreBrandingData | null;
  }>(() => ({
    tenantId: access.tenantId,
    data: readStoreBranding(access.tenantId),
  }));

  useEffect(() => {
    return subscribeStoreBranding(access.tenantId, (next) => {
      setBrandingState({ tenantId: access.tenantId, data: next });
    });
  }, [access.tenantId]);

  const storeBranding =
    brandingState.tenantId === access.tenantId
      ? brandingState.data
      : readStoreBranding(access.tenantId);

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

  // Lock background scroll while mobile drawer or help dialog is open (coordinated via shared counter).
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!(isMobileViewport && menuOpen) && !helpOpen) return;
    const count = Number(document.body.dataset.smsScrollLocks ?? "0") + 1;
    if (count === 1) {
      document.body.dataset.smsPrevOverflow = document.body.style.overflow;
      document.body.dataset.smsPrevPaddingRight = document.body.style.paddingRight;
      if (typeof window !== "undefined") {
        const docEl = document.documentElement;
        const scrollbarWidth = Math.max(0, window.innerWidth - docEl.clientWidth);
        if (scrollbarWidth > 0 && docEl.scrollHeight > docEl.clientHeight) {
          const computedPr = parseFloat(window.getComputedStyle(document.body).paddingRight) || 0;
          document.body.style.paddingRight = `${computedPr + scrollbarWidth}px`;
        }
      }
    }
    document.body.dataset.smsScrollLocks = String(count);
    document.body.style.overflow = "hidden";

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const nextCount = Math.max(
        0,
        Number(document.body.dataset.smsScrollLocks ?? "1") - 1,
      );
      if (nextCount === 0) {
        document.body.style.overflow = document.body.dataset.smsPrevOverflow ?? "";
        document.body.style.paddingRight =
          document.body.dataset.smsPrevPaddingRight ?? "";
        delete document.body.dataset.smsScrollLocks;
        delete document.body.dataset.smsPrevOverflow;
        delete document.body.dataset.smsPrevPaddingRight;
      } else {
        document.body.dataset.smsScrollLocks = String(nextCount);
      }
    };
  }, [isMobileViewport, menuOpen, helpOpen]);

  // Reset main page scroll position when navigating between store modules.
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [effectiveActivePage]);

  // Smoothly reveal newly expanded Advanced items inside the sidebar container only.
  useEffect(() => {
    if (!advancedOpen) return;
    const sidebarEl = mobileDrawerRef.current;
    const sectionEl = advancedSectionRef.current;
    if (!sidebarEl || !sectionEl || typeof requestAnimationFrame !== "function") {
      return;
    }
    const rafId = requestAnimationFrame(() => {
      const sidebarRect = sidebarEl.getBoundingClientRect();
      const sectionRect = sectionEl.getBoundingClientRect();
      const overflowBottom = sectionRect.bottom - (sidebarRect.bottom - 12);
      if (overflowBottom > 0) {
        const reduced =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        sidebarEl.scrollBy({
          top: overflowBottom,
          behavior: reduced ? "auto" : "smooth",
        });
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [advancedOpen, mobileDrawerRef]);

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
        syncBrandingProfileCache(access.tenantId!, settings);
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

  const storeName =
    storeBranding?.storeName?.trim() || access.tenantName || tx("fallbackStoreName");
  const storeInitials = getStoreInitials(storeName);
  const role = tRole(access.role, lang);
  const userDisplayName =
    storeBranding?.ownerName?.trim() || authActions?.userLabel || role;
  const userInitials = getUserInitials(
    storeBranding?.ownerName?.trim() || authActions?.userLabel,
    role,
  );
  const profilePhotoUrl =
    storeBranding?.ownerPhotoDataUrl || authActions?.userPhotoUrl;
  const showProfilePhoto = Boolean(
    profilePhotoUrl && failedPhotoUrl !== profilePhotoUrl,
  );

  async function handleTopAvatarFileChange(file: File | undefined) {
    if (!file || !access.tenantId) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, {
        maxWidth: 160,
        maxHeight: 160,
      });
      saveStoreBranding(access.tenantId, { ownerPhotoDataUrl: dataUrl });
      setFailedPhotoUrl(null);
    } catch (err) {
      setRecoveryError(
        err instanceof Error
          ? err.message
          : lang === "hi"
            ? "फ़ोटो सहेजा नहीं जा सका।"
            : "Could not save profile photo.",
      );
    }
  }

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

    setMenuOpen(false);
    if (page === effectiveActivePage && typeof window !== "undefined") {
      const reduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
      return;
    }
    setActivePage(page);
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

  function cycleTheme() {
    const order: ThemePreference[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(themePreference) + 1) % order.length];
    selectTheme(next);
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

            <DashboardOverview
              tenantId={access.tenantId ?? ""}
              onOpenPage={openPage}
            />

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
        className={`sidebar ${menuOpen ? "open" : ""} ${sidebarCollapsed ? "collapsed" : ""}`}
        aria-label={tx("ariaPrimaryNav")}
        aria-hidden={isMobileViewport && !menuOpen ? true : undefined}
      >
        <div className="brand-row">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <Pill size={21} />
            </div>
            <div>
              <b>{t("brandName", lang)}</b>
              <small>{t("brandTagline", lang)}</small>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-collapse-btn"
            onClick={toggleSidebarCollapse}
            aria-label={
              sidebarCollapsed ? tx("sidebarExpand") : tx("sidebarCollapse")
            }
            title={
              sidebarCollapsed ? tx("sidebarExpand") : tx("sidebarCollapse")
            }
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen size={16} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={16} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            className="sidebar-mobile-close-btn"
            aria-label={tx("ariaCloseMenu")}
            title={t("close", lang)}
            onClick={() => {
              setMenuOpen(false);
              menuToggleRef.current?.focus({ preventScroll: true });
            }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="store-switch">
          <div className="store-avatar" aria-hidden="true">
            {storeBranding?.logoDataUrl ? (
              <img
                src={storeBranding.logoDataUrl}
                alt=""
                className="store-avatar-img"
                referrerPolicy="no-referrer"
              />
            ) : (
              storeInitials
            )}
          </div>
          <div className="store-name">
            <b title={storeName}>{storeName}</b>
            <small>{storeBranding?.ownerName?.trim() || role}</small>
          </div>
        </div>

        <div className="nav-caption">{t("workspace", lang)}</div>

        <nav aria-label={tx("ariaStoreModules")}>
          {visibleHubs.map((hub) => {
            const Icon = hub.icon;
            const label = tx(hub.labelKey);
            const isActive = hub.pages.includes(effectiveActivePage);
            const targetPage = isActive ? effectiveActivePage : hub.pages[0];
            return (
              <button
                key={hub.id}
                type="button"
                className={`nav-link ${isActive ? "active" : ""}`}
                aria-current={isActive ? "page" : undefined}
                title={label}
                aria-label={label}
                onMouseEnter={() => prefetchModule(PAGE_LOADERS[targetPage])}
                onFocus={() => prefetchModule(PAGE_LOADERS[targetPage])}
                onClick={() => openPage(targetPage)}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}

          {visibleAdvancedPages.length > 0 && (
            <div className="nav-advanced-divider" ref={advancedSectionRef}>
              <button
                type="button"
                className="nav-advanced-toggle"
                aria-expanded={showAdvancedList}
                title={tx("navGroupAdvanced")}
                aria-label={tx("navGroupAdvanced")}
                onClick={() => setAdvancedOpen((prev) => !prev)}
              >
                <span>
                  <SlidersHorizontal size={15} aria-hidden="true" />
                  <span className="nav-advanced-toggle-label">
                    {tx("navGroupAdvanced")}
                  </span>
                </span>
                <span className="nav-advanced-chevron" aria-hidden="true">
                  {showAdvancedList ? (
                    <ChevronDown size={14} />
                  ) : (
                    <ChevronRight size={14} />
                  )}
                </span>
              </button>

              {showAdvancedList && (
                <div className="nav-advanced-list">
                  {visibleAdvancedPages.map((page) => {
                    const Icon = PAGE_ICONS[page];
                    const isActive = effectiveActivePage === page;
                    const label = tNav(page, lang);
                    return (
                      <button
                        key={page}
                        type="button"
                        className={`nav-link sub ${isActive ? "active" : ""}`}
                        aria-current={isActive ? "page" : undefined}
                        title={label}
                        aria-label={label}
                        onMouseEnter={() => prefetchModule(PAGE_LOADERS[page])}
                        onFocus={() => prefetchModule(PAGE_LOADERS[page])}
                        onClick={() => openPage(page)}
                      >
                        <Icon size={16} aria-hidden="true" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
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
            <div
              className="user-avatar"
              aria-hidden="true"
              title={`${userDisplayName} (${role})`}
            >
              {userInitials}
            </div>
            <div className="user-row-info">
              <b title={userDisplayName}>
                {userDisplayName}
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
              <span className="crumb-root">
                {t("workspace", lang)} <span>/</span>{" "}
              </span>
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

            <div className="top-avatar">
              <button
                type="button"
                className="top-avatar-btn"
                title={
                  lang === "hi"
                    ? `${userDisplayName} (${role}) — फ़ोटो बदलने के लिए क्लिक करें`
                    : `${userDisplayName} (${role}) — Click to change photo`
                }
                aria-label={
                  lang === "hi"
                    ? `${userDisplayName} फ़ोटो बदलें`
                    : `Change profile photo for ${userDisplayName}`
                }
                onClick={() => avatarInputRef.current?.click()}
              >
                {showProfilePhoto ? (
                  <img
                    src={profilePhotoUrl}
                    alt={userDisplayName}
                    className="top-avatar-img"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedPhotoUrl(profilePhotoUrl ?? null)}
                  />
                ) : (
                  userInitials
                )}
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="top-avatar-file-input"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => {
                  void handleTopAvatarFileChange(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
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
            <>
              {activeHub && activeHub.pages.length > 1 && (
                <div
                  className="sms-hub-tabs"
                  role="tablist"
                  aria-label={tx(activeHub.labelKey)}
                >
                  {activeHub.pages.map((page) => {
                    const Icon = PAGE_ICONS[page];
                    const selected = effectiveActivePage === page;
                    return (
                      <button
                        key={page}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        className={`sms-hub-tab ${selected ? "active" : ""}`}
                        onClick={() => openPage(page)}
                      >
                        <Icon size={15} aria-hidden="true" />
                        <span>{tNav(page, lang)}</span>
                      </button>
                    );
                  })}
                </div>
              )}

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
                  <div className="sms-page-enter" key={effectiveActivePage}>
                    {renderActivePage()}
                  </div>
                </Suspense>
              </ModuleErrorBoundary>
            </>
          )}

          <AppFooter
            storeName={storeName}
            storeBranding={storeBranding}
            role={access.role}
            lang={lang}
            online={online}
            themePreference={themePreference}
            onNavigate={openPage}
            onOpenHelp={() => setHelpOpen(true)}
            onToggleLang={toggleLang}
            onCycleTheme={cycleTheme}
          />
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
              <PWAInstallButton lang={lang} showInstalledBadge showManualGuide />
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
