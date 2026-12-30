import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  ArrowUp,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Eye,
  Languages,
  LogOut,
  Menu,
  Monitor,
  Moon,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Store,
  Sun,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
} from "firebase/firestore";
import { signOut } from "firebase/auth";

import { auth, firestore } from "../database/cloud/firebase";
import {
  approveStoreApplication,
  getStoreApplications,
  rejectStoreApplication,
} from "../database/cloud/storeApplicationAdmin";
import { updateStoreStatus } from "../database/cloud/storeManagement";
import type { StoreApplication } from "../types/domain";
import {
  APP_LANG_CHANGE_EVENT,
  applyLangToDocument,
  readAppLang,
  saveAppLang,
  type AppLang,
} from "../utils/i18n";
import { SUPER_ADMIN_DICT } from "../utils/i18nShellAdmin";
import { translateDict, useModuleT } from "../utils/useAppLang";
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
import { useAccessibleDialog } from "./useAccessibleDialog";

import "./SuperAdminDashboard.css";

interface StoreItem {
  id: string;
  name: string;
  status: string;
  ownerId?: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  createdAt?: number;
}

type AdminSection = "overview" | "applications" | "stores" | "system";
type StoreStatus = "active" | "suspended";
type StoreFilter = "all" | "active" | "suspended";
type ApplicationFilter = "all" | "pending" | "approved" | "rejected";
type SortOrder = "newest" | "oldest" | "name";
type ListenerState = "loading" | "connected" | "permission-denied" | "error";

type ConfirmAction =
  | { kind: "approve"; application: StoreApplication }
  | { kind: "reject"; application: StoreApplication }
  | { kind: "suspend"; store: StoreItem }
  | { kind: "activate"; store: StoreItem };

function formatDate(timestamp?: number, lang: AppLang = "en"): string {
  if (!timestamp || !Number.isFinite(timestamp)) {
    return translateDict(SUPER_ADMIN_DICT, "notAvailable", lang);
  }

  return new Date(timestamp).toLocaleDateString(
    lang === "hi" ? "hi-IN" : "en-IN",
    { day: "2-digit", month: "short", year: "numeric" },
  );
}

function getPermissionMessage(target: "stores" | "applications", lang: AppLang): string {
  return translateDict(
    SUPER_ADMIN_DICT,
    target === "applications" ? "errPermApps" : "errPermStores",
    lang,
  );
}

async function loadStoreRecords(): Promise<StoreItem[]> {
  const db = firestore;
  if (!db) {
    throw new Error(
      translateDict(SUPER_ADMIN_DICT, "errFirebaseMissing", readAppLang()),
    );
  }

  const snapshot = await getDocs(collection(db, "tenants"));

  const records = await Promise.all(
    snapshot.docs.map(async (item): Promise<StoreItem> => {
      const data = item.data();
      const ownerId =
        typeof data.ownerId === "string" ? data.ownerId : undefined;

      let ownerName: string | undefined;
      let ownerEmail: string | undefined;
      let ownerPhone: string | undefined;

      if (ownerId && auth?.currentUser) {
        try {
          const ownerSnapshot = await getDoc(doc(db, "users", ownerId));
          if (ownerSnapshot.exists()) {
            const owner = ownerSnapshot.data();
            ownerName = typeof owner.name === "string" ? owner.name : undefined;
            ownerEmail =
              typeof owner.email === "string" ? owner.email : undefined;
            ownerPhone =
              typeof owner.phone === "string" ? owner.phone : undefined;
          }
        } catch {
          // Owner profile enrichment is best-effort.
        }
      }

      return {
        id: item.id,
        name:
          typeof data.name === "string"
            ? data.name
            : translateDict(SUPER_ADMIN_DICT, "unnamedStore", readAppLang()),
        status: typeof data.status === "string" ? data.status : "unknown",
        ownerId,
        ownerName,
        ownerEmail,
        ownerPhone,
        createdAt:
          typeof data.createdAt === "number" ? data.createdAt : undefined,
      };
    }),
  );

  return records.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

function CopyIdButton({
  value,
  copiedKey,
  onCopy,
  label,
  lang,
}: {
  value?: string;
  copiedKey: string;
  onCopy: (text: string) => void;
  label: string;
  lang: AppLang;
}) {
  if (!value) return null;
  const isCopied = copiedKey === value;
  const ariaLabel = isCopied
    ? translateDict(SUPER_ADMIN_DICT, "copiedLabel", lang, { label })
    : translateDict(SUPER_ADMIN_DICT, "copyLabel", lang, { label });
  const titleText = isCopied
    ? translateDict(SUPER_ADMIN_DICT, "copied", lang)
    : ariaLabel;
  return (
    <button
      type="button"
      className="sa-copy-btn"
      onClick={() => onCopy(value)}
      aria-label={ariaLabel}
      title={titleText}
    >
      {isCopied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
    </button>
  );
}

export default function SuperAdminDashboard() {
  const [section, setSection] = useState<AdminSection>("overview");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [themePreference, setThemePreference] = useState<ThemePreference>(
    readSavedThemePreference,
  );
  const [systemDark, setSystemDark] = useState<boolean>(getSystemPrefersDark);
  const { lang, tx } = useModuleT(SUPER_ADMIN_DICT);
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  const [isMobileDrawerMode, setIsMobileDrawerMode] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 900px)").matches
      : false,
  );

  const [stores, setStores] = useState<StoreItem[]>([]);
  const [applications, setApplications] = useState<StoreApplication[]>([]);

  const [loading, setLoading] = useState<boolean>(Boolean(firestore && auth?.currentUser));
  const [refreshing, setRefreshing] = useState(false);

  const [storesStatus, setStoresStatus] = useState<ListenerState>(
    firestore && auth?.currentUser ? "loading" : "error",
  );
  const [appsStatus, setAppsStatus] = useState<ListenerState>(
    firestore && auth?.currentUser ? "loading" : "error",
  );
  const [storesError, setStoresError] = useState("");
  const [appsError, setAppsError] = useState("");

  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [processingId, setProcessingId] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  const [selectedStore, setSelectedStore] = useState<StoreItem | null>(null);
  const [selectedApplication, setSelectedApplication] =
    useState<StoreApplication | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  const [storeSearch, setStoreSearch] = useState("");
  const [storeStatusFilter, setStoreStatusFilter] = useState<StoreFilter>("all");
  const [storeSort, setStoreSort] = useState<SortOrder>("newest");

  const [appSearch, setAppSearch] = useState("");
  const [appStatusFilter, setAppStatusFilter] =
    useState<ApplicationFilter>("pending");
  const [appSort, setAppSort] = useState<SortOrder>("newest");

  const listenerCleanupRef = useRef<(() => void) | null>(null);
  const signingOutRef = useRef(false);
  const menuToggleRef = useRef<HTMLButtonElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const resolvedTheme = resolveTheme(themePreference, systemDark);

  const drawerDialogRef = useAccessibleDialog<HTMLElement>({
    open: isMobileDrawerMode && drawerOpen,
    onClose: () => setDrawerOpen(false),
    restoreFocusRef: menuToggleRef,
  });

  const storeModalRef = useAccessibleDialog<HTMLDivElement>({
    open: Boolean(selectedStore) && !confirmAction,
    onClose: () => setSelectedStore(null),
    disabled: Boolean(processingId),
  });

  const applicationModalRef = useAccessibleDialog<HTMLDivElement>({
    open: Boolean(selectedApplication) && !confirmAction,
    onClose: () => setSelectedApplication(null),
    disabled: Boolean(processingId),
  });

  const confirmModalRef = useAccessibleDialog<HTMLDivElement>({
    open: Boolean(confirmAction),
    onClose: () => setConfirmAction(null),
    disabled: Boolean(processingId),
  });

  const copyToClipboard = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(text);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === text ? "" : current));
      }, 1800);
    } catch {
      setActionError(tx("errCopyClipboard"));
    }
  }, [tx]);

  // Sync theme globally
  useEffect(() => {
    applyResolvedThemeToDocument(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => setSystemDark(mq.matches);
    const onExternalTheme = (event: Event) => {
      const detail = (event as CustomEvent<ThemePreference>).detail;
      if (isThemePreference(detail)) {
        setThemePreference(detail);
      }
    };
    mq.addEventListener("change", onScheme);
    window.addEventListener(THEME_CHANGE_EVENT, onExternalTheme);
    return () => {
      mq.removeEventListener("change", onScheme);
      window.removeEventListener(THEME_CHANGE_EVENT, onExternalTheme);
    };
  }, []);

  // Sync document language attribute
  useEffect(() => {
    applyLangToDocument(lang);
  }, [lang]);

  // Online / Offline indicator
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // Responsive drawer breakpoint (matches @media (max-width: 900px))
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(max-width: 900px)");
    const sync = () => {
      setIsMobileDrawerMode(mq.matches);
      if (!mq.matches) {
        setDrawerOpen(false);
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

  // Keep closed mobile drawer genuinely inert / hidden from AT
  useEffect(() => {
    const el = drawerDialogRef.current;
    if (!el) return;
    if (isMobileDrawerMode && !drawerOpen) {
      el.setAttribute("inert", "");
      el.inert = true;
      el.setAttribute("aria-hidden", "true");
    } else {
      el.removeAttribute("inert");
      el.inert = false;
      el.removeAttribute("aria-hidden");
    }
  }, [isMobileDrawerMode, drawerOpen, drawerDialogRef]);

  const handleThemeChange = useCallback((next: ThemePreference) => {
    setThemePreference(next);
    setGlobalThemePreference(next);
  }, []);

  const handleCycleTheme = useCallback(() => {
    const order: ThemePreference[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(themePreference) + 1) % order.length];
    handleThemeChange(next);
  }, [themePreference, handleThemeChange]);

  const handleToggleLang = useCallback(() => {
    const next: AppLang = lang === "en" ? "hi" : "en";
    saveAppLang(next);
    applyLangToDocument(next);
    window.dispatchEvent(new CustomEvent<AppLang>(APP_LANG_CHANGE_EVENT, { detail: next }));
  }, [lang]);

  const navigateTo = useCallback((next: AdminSection) => {
    setSection(next);
    setDrawerOpen(false);
    setActionError("");
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduced ? "auto" : "smooth";
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior });
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior });
    }
  }, []);

  const handleSignOut = useCallback(() => {
    signingOutRef.current = true;
    listenerCleanupRef.current?.();
    listenerCleanupRef.current = null;

    if (auth) {
      void signOut(auth);
    }
  }, []);

  // Manual refresh: independently updates stores and applications.
  const loadData = useCallback(async () => {
    if (signingOutRef.current || !auth?.currentUser) {
      return;
    }
    if (!firestore) {
      setStoresError(tx("errFirebaseMissing"));
      setAppsError(tx("errFirebaseMissing"));
      setStoresStatus("error");
      setAppsStatus("error");
      setLoading(false);
      return;
    }

    setRefreshing(true);

    const [storesResult, appsResult] = await Promise.allSettled([
      loadStoreRecords(),
      getStoreApplications(),
    ]);

    if (signingOutRef.current || !auth?.currentUser) return;

    if (storesResult.status === "fulfilled") {
      const storeRecords = storesResult.value;
      setStores(storeRecords);
      setStoresStatus("connected");
      setStoresError("");
      setSelectedStore((current) =>
        current
          ? storeRecords.find((store) => store.id === current.id) ?? null
          : null,
      );
    } else {
      const code = (storesResult.reason as { code?: string })?.code;
      setStoresStatus(code === "permission-denied" ? "permission-denied" : "error");
      setStoresError(
        code === "permission-denied"
          ? getPermissionMessage("stores", lang)
          : tx("errLoadStores"),
      );
    }

    if (appsResult.status === "fulfilled") {
      const applicationRecords = [...appsResult.value].sort(
        (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0),
      );
      setApplications(applicationRecords);
      setAppsStatus("connected");
      setAppsError("");
      setSelectedApplication((current) =>
        current
          ? applicationRecords.find((app) => app.id === current.id) ?? null
          : null,
      );
    } else {
      const code = (appsResult.reason as { code?: string })?.code;
      setAppsStatus(code === "permission-denied" ? "permission-denied" : "error");
      setAppsError(
        code === "permission-denied"
          ? getPermissionMessage("applications", lang)
          : tx("errLoadApps"),
      );
    }

    if (!signingOutRef.current) {
      setLoading(false);
      setRefreshing(false);
    }
  }, [lang, tx]);

  // Live Firestore listeners.
  useEffect(() => {
    if (!firestore || !auth?.currentUser) {
      return;
    }

    signingOutRef.current = false;

    let storesReady = false;
    let applicationsReady = false;
    let isMounted = true;

    const updateInitialLoading = () => {
      if (isMounted && (storesReady || applicationsReady)) {
        setLoading(false);
      }
    };

    const unsubscribeStores = onSnapshot(
      collection(firestore, "tenants"),
      async (snapshot) => {
        try {
          const records = await Promise.all(
            snapshot.docs.map(async (item): Promise<StoreItem> => {
              const data = item.data();
              const ownerId =
                typeof data.ownerId === "string" ? data.ownerId : undefined;

              let ownerName: string | undefined;
              let ownerEmail: string | undefined;
              let ownerPhone: string | undefined;

              if (ownerId && auth?.currentUser && !signingOutRef.current) {
                try {
                  const ownerSnapshot = await getDoc(
                    doc(firestore!, "users", ownerId),
                  );
                  if (ownerSnapshot.exists()) {
                    const owner = ownerSnapshot.data();
                    ownerName =
                      typeof owner.name === "string" ? owner.name : undefined;
                    ownerEmail =
                      typeof owner.email === "string" ? owner.email : undefined;
                    ownerPhone =
                      typeof owner.phone === "string" ? owner.phone : undefined;
                  }
                } catch (ownerError) {
                  if (isMounted && !signingOutRef.current && auth?.currentUser) {
                    console.error("Unable to load owner profile:", ownerError);
                  }
                }
              }

              return {
                id: item.id,
                name:
                  typeof data.name === "string"
                    ? data.name
                    : translateDict(SUPER_ADMIN_DICT, "unnamedStore", readAppLang()),
                status:
                  typeof data.status === "string" ? data.status : "unknown",
                ownerId,
                ownerName,
                ownerEmail,
                ownerPhone,
                createdAt:
                  typeof data.createdAt === "number"
                    ? data.createdAt
                    : undefined,
              };
            }),
          );

          if (!isMounted) return;

          records.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
          setStores(records);
          setStoresStatus("connected");
          setStoresError("");
          setSelectedStore((current) =>
            current
              ? records.find((store) => store.id === current.id) ?? null
              : null,
          );

          storesReady = true;
          updateInitialLoading();
        } catch (err) {
          if (!isMounted || signingOutRef.current || !auth?.currentUser) return;
          console.error("Live store update failed:", err);
          setStoresStatus("error");
          setStoresError(
            translateDict(SUPER_ADMIN_DICT, "errLiveStores", readAppLang()),
          );
          storesReady = true;
          updateInitialLoading();
        }
      },
      (err) => {
        if (!isMounted || signingOutRef.current || !auth?.currentUser) return;
        console.error("Store listener failed:", err);

        const code = (err as { code?: string })?.code;
        setStoresStatus(code === "permission-denied" ? "permission-denied" : "error");
        setStoresError(
          code === "permission-denied"
            ? getPermissionMessage("stores", readAppLang())
            : translateDict(SUPER_ADMIN_DICT, "errStorePermissions", readAppLang()),
        );
        storesReady = true;
        updateInitialLoading();
      },
    );

    const unsubscribeApplications = onSnapshot(
      collection(firestore, "storeApplications"),
      (snapshot) => {
        const records = snapshot.docs.map(
          (item) =>
            ({
              ...item.data(),
              id: item.id,
            }) as StoreApplication,
        );

        records.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

        if (!isMounted) return;

        setApplications(records);
        setAppsStatus("connected");
        setAppsError("");
        setSelectedApplication((current) =>
          current
            ? records.find((app) => app.id === current.id) ?? null
            : null,
        );

        applicationsReady = true;
        updateInitialLoading();
      },
      (err) => {
        if (!isMounted || signingOutRef.current || !auth?.currentUser) return;
        console.error("Application listener failed:", err);

        const code = (err as { code?: string })?.code;
        setAppsStatus(code === "permission-denied" ? "permission-denied" : "error");
        setAppsError(
          code === "permission-denied"
            ? getPermissionMessage("applications", readAppLang())
            : translateDict(SUPER_ADMIN_DICT, "errAppPermissions", readAppLang()),
        );
        applicationsReady = true;
        updateInitialLoading();
      },
    );

    const cleanup = () => {
      unsubscribeStores();
      unsubscribeApplications();
    };
    listenerCleanupRef.current = cleanup;

    return () => {
      isMounted = false;
      cleanup();
      if (listenerCleanupRef.current === cleanup) {
        listenerCleanupRef.current = null;
      }
    };
  }, []);

  // Execute confirmed action via in-app modal (works inside iframes & mobile)
  const executeConfirmedAction = async () => {
    if (!confirmAction || processingId) return;

    const targetId =
      confirmAction.kind === "approve" || confirmAction.kind === "reject"
        ? confirmAction.application.id
        : confirmAction.store.id;

    setProcessingId(targetId);
    setActionError("");
    setActionSuccess("");

    try {
      if (confirmAction.kind === "approve") {
        await approveStoreApplication(confirmAction.application);
        setActionSuccess(
          tx("successApproved", { store: confirmAction.application.storeName }),
        );
        setSelectedApplication(null);
      } else if (confirmAction.kind === "reject") {
        await rejectStoreApplication(confirmAction.application);
        setActionSuccess(
          tx("successRejected", { store: confirmAction.application.storeName }),
        );
        setSelectedApplication(null);
      } else {
        const nextStatus: StoreStatus =
          confirmAction.kind === "suspend" ? "suspended" : "active";
        await updateStoreStatus(confirmAction.store.id, nextStatus);
        setSelectedStore((current) =>
          current?.id === confirmAction.store.id
            ? { ...current, status: nextStatus }
            : current,
        );
        setActionSuccess(
          nextStatus === "suspended"
            ? tx("successSuspended", { store: confirmAction.store.name })
            : tx("successActivated", { store: confirmAction.store.name }),
        );
      }
      setConfirmAction(null);
    } catch (err) {
      console.error("Admin action failed:", err);
      const code = (err as { code?: string })?.code;
      setActionError(
        code === "permission-denied"
          ? tx("errActionPermission")
          : tx("errActionGeneric"),
      );
      setConfirmAction(null);
    } finally {
      setProcessingId("");
    }
  };

  // Filtered & sorted lists
  const pendingApplications = useMemo(
    () => applications.filter((app) => app.status === "pending"),
    [applications],
  );
  const approvedApplicationsCount = useMemo(
    () => applications.filter((app) => app.status === "approved").length,
    [applications],
  );
  const rejectedApplicationsCount = useMemo(
    () => applications.filter((app) => app.status === "rejected").length,
    [applications],
  );

  const activeCount = useMemo(
    () => stores.filter((store) => store.status === "active").length,
    [stores],
  );
  const suspendedCount = useMemo(
    () => stores.filter((store) => store.status === "suspended").length,
    [stores],
  );

  const filteredApplications = useMemo(() => {
    const query = appSearch.trim().toLowerCase();
    const list = applications.filter((app) => {
      const matchesStatus =
        appStatusFilter === "all" || app.status === appStatusFilter;
      const matchesSearch =
        !query ||
        app.storeName.toLowerCase().includes(query) ||
        app.ownerName.toLowerCase().includes(query) ||
        app.ownerEmail.toLowerCase().includes(query) ||
        app.phone.toLowerCase().includes(query) ||
        app.city.toLowerCase().includes(query) ||
        app.state.toLowerCase().includes(query) ||
        app.id.toLowerCase().includes(query);
      return matchesStatus && matchesSearch;
    });
    return [...list].sort((a, b) => {
      if (appSort === "name") return a.storeName.localeCompare(b.storeName);
      if (appSort === "oldest") return (a.createdAt ?? 0) - (b.createdAt ?? 0);
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });
  }, [applications, appSearch, appStatusFilter, appSort]);

  const filteredStores = useMemo(() => {
    const query = storeSearch.trim().toLowerCase();
    const list = stores.filter((store) => {
      const matchesStatus =
        storeStatusFilter === "all" || store.status === storeStatusFilter;
      const matchesSearch =
        !query ||
        store.name.toLowerCase().includes(query) ||
        store.id.toLowerCase().includes(query) ||
        (store.ownerId || "").toLowerCase().includes(query) ||
        (store.ownerName || "").toLowerCase().includes(query) ||
        (store.ownerEmail || "").toLowerCase().includes(query) ||
        (store.ownerPhone || "").toLowerCase().includes(query);
      return matchesStatus && matchesSearch;
    });
    return [...list].sort((a, b) => {
      if (storeSort === "name") return a.name.localeCompare(b.name);
      if (storeSort === "oldest") return (a.createdAt ?? 0) - (b.createdAt ?? 0);
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });
  }, [stores, storeSearch, storeStatusFilter, storeSort]);

  const hasPermissionIssue =
    storesStatus === "permission-denied" || appsStatus === "permission-denied";

  const adminUser = auth?.currentUser ?? null;
  const adminEmail = adminUser?.email || tx("adminFallback");
  const adminUid = adminUser?.uid || "—";

  const labels = {
    brand: tx("brand"),
    tagline: tx("tagline"),
    platform: tx("platform"),
    navOverview: tx("navOverview"),
    navApps: tx("navApps"),
    navStores: tx("navStores"),
    navSystem: tx("navSystem"),
    refresh: tx("refresh"),
    signOut: tx("signOut"),
    viewDetails: tx("viewDetails"),
    approve: tx("approve"),
    reject: tx("reject"),
    suspend: tx("suspend"),
    activate: tx("activate"),
    close: tx("close"),
    cancel: tx("cancel"),
    retry: tx("retry"),
    clear: tx("clear"),
    newest: tx("newest"),
    oldest: tx("oldest"),
    byName: tx("byName"),
    all: tx("all"),
    pending: tx("pending"),
    approved: tx("approved"),
    rejected: tx("rejected"),
    active: tx("active"),
    suspended: tx("suspended"),
    online: tx("online"),
    offline: tx("offline"),
  };

  const sectionTitle =
    section === "overview"
      ? labels.navOverview
      : section === "applications"
        ? labels.navApps
        : section === "stores"
          ? labels.navStores
          : labels.navSystem;

  const statusTextLabel = (status: string) => {
    if (status === "active") return labels.active;
    if (status === "suspended") return labels.suspended;
    if (status === "pending") return labels.pending;
    if (status === "approved") return labels.approved;
    if (status === "rejected") return labels.rejected;
    return status;
  };

  const renderApplicationRows = (rows: StoreApplication[]) => (
    <>
      <div className="sa-table-wrap">
        <table className="sa-table">
          <thead>
            <tr>
              <th>{tx("thStore")}</th>
              <th>{tx("thOwner")}</th>
              <th>{tx("thLocation")}</th>
              <th>{tx("thStatus")}</th>
              <th>{tx("thSubmitted")}</th>
              <th>{tx("thActions")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((application) => (
              <tr key={application.id}>
                <td>
                  <span className="sa-cell-primary">{application.storeName}</span>
                  <span className="sa-id-line">
                    <span>{application.id}</span>
                    <CopyIdButton
                      value={application.id}
                      copiedKey={copiedKey}
                      onCopy={(txt) => void copyToClipboard(txt)}
                      label={tx("labelApplicationId")}
                      lang={lang}
                    />
                  </span>
                </td>
                <td>
                  <span className="sa-cell-primary">{application.ownerName}</span>
                  <span className="sa-cell-sub">{application.ownerEmail}</span>
                </td>
                <td>
                  <span className="sa-cell-primary">
                    {application.city}, {application.state}
                  </span>
                  <span className="sa-cell-sub">{application.postalCode}</span>
                </td>
                <td>
                  <span className={`sa-status-text ${application.status}`}>
                    {statusTextLabel(application.status)}
                  </span>
                </td>
                <td>{formatDate(application.createdAt, lang)}</td>
                <td>
                  <div className="sa-actions">
                    <button
                      type="button"
                      className="sa-btn info"
                      onClick={() => setSelectedApplication(application)}
                    >
                      <Eye size={14} aria-hidden="true" />
                      {labels.viewDetails}
                    </button>
                    {application.status === "pending" && (
                      <>
                        <button
                          type="button"
                          className="sa-btn approve"
                          disabled={Boolean(processingId)}
                          onClick={() =>
                            setConfirmAction({ kind: "approve", application })
                          }
                        >
                          <CheckCircle2 size={14} aria-hidden="true" />
                          {labels.approve}
                        </button>
                        <button
                          type="button"
                          className="sa-btn danger"
                          disabled={Boolean(processingId)}
                          onClick={() =>
                            setConfirmAction({ kind: "reject", application })
                          }
                        >
                          <XCircle size={14} aria-hidden="true" />
                          {labels.reject}
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="sa-card-list">
        {rows.map((application) => (
          <article className="sa-mobile-card" key={`m-${application.id}`}>
            <div className="sa-mobile-card-head">
              <div>
                <span className="sa-cell-primary">{application.storeName}</span>
                <span className="sa-cell-sub">{application.ownerName}</span>
              </div>
              <span className={`sa-status-text ${application.status}`}>
                {statusTextLabel(application.status)}
              </span>
            </div>
            <dl className="sa-mobile-card-meta">
              <div>
                <dt>{tx("dtEmail")}</dt>
                <dd>{application.ownerEmail}</dd>
              </div>
              <div>
                <dt>{tx("dtPhone")}</dt>
                <dd>{application.phone || "—"}</dd>
              </div>
              <div>
                <dt>{tx("thLocation")}</dt>
                <dd>
                  {application.city}, {application.state}
                </dd>
              </div>
              <div>
                <dt>{tx("thSubmitted")}</dt>
                <dd>{formatDate(application.createdAt, lang)}</dd>
              </div>
            </dl>
            <div className="sa-mobile-card-actions">
              <button
                type="button"
                className="sa-btn info"
                onClick={() => setSelectedApplication(application)}
              >
                <Eye size={15} aria-hidden="true" />
                {labels.viewDetails}
              </button>
              {application.status === "pending" && (
                <>
                  <button
                    type="button"
                    className="sa-btn approve"
                    disabled={Boolean(processingId)}
                    onClick={() =>
                      setConfirmAction({ kind: "approve", application })
                    }
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    {labels.approve}
                  </button>
                  <button
                    type="button"
                    className="sa-btn danger"
                    disabled={Boolean(processingId)}
                    onClick={() =>
                      setConfirmAction({ kind: "reject", application })
                    }
                  >
                    <XCircle size={15} aria-hidden="true" />
                    {labels.reject}
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
    </>
  );

  const renderStoreRows = (rows: StoreItem[]) => (
    <>
      <div className="sa-table-wrap">
        <table className="sa-table">
          <thead>
            <tr>
              <th>{tx("thStore")}</th>
              <th>{tx("thStoreId")}</th>
              <th>{tx("thOwner")}</th>
              <th>{tx("thStatus")}</th>
              <th>{tx("thCreated")}</th>
              <th>{tx("thActions")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((store) => (
              <tr key={store.id}>
                <td>
                  <span className="sa-cell-primary">{store.name}</span>
                </td>
                <td>
                  <span className="sa-id-line">
                    <span>{store.id}</span>
                    <CopyIdButton
                      value={store.id}
                      copiedKey={copiedKey}
                      onCopy={(txt) => void copyToClipboard(txt)}
                      label={tx("labelStoreId")}
                      lang={lang}
                    />
                  </span>
                </td>
                <td>
                  <span className="sa-cell-primary">
                    {store.ownerName || tx("notAvailable")}
                  </span>
                  <span className="sa-cell-sub">
                    {store.ownerEmail || store.ownerId || "—"}
                  </span>
                </td>
                <td>
                  <span className={`sa-status-text ${store.status}`}>
                    {statusTextLabel(store.status)}
                  </span>
                </td>
                <td>{formatDate(store.createdAt, lang)}</td>
                <td>
                  <div className="sa-actions">
                    <button
                      type="button"
                      className="sa-btn info"
                      onClick={() => setSelectedStore(store)}
                    >
                      <Eye size={14} aria-hidden="true" />
                      {labels.viewDetails}
                    </button>
                    {store.status === "active" ? (
                      <button
                        type="button"
                        className="sa-btn danger"
                        disabled={Boolean(processingId)}
                        onClick={() =>
                          setConfirmAction({ kind: "suspend", store })
                        }
                      >
                        {labels.suspend}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="sa-btn approve"
                        disabled={Boolean(processingId)}
                        onClick={() =>
                          setConfirmAction({ kind: "activate", store })
                        }
                      >
                        {labels.activate}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="sa-card-list">
        {rows.map((store) => (
          <article className="sa-mobile-card" key={`m-${store.id}`}>
            <div className="sa-mobile-card-head">
              <div>
                <span className="sa-cell-primary">{store.name}</span>
                <span className="sa-cell-sub">
                  {store.ownerName || store.ownerEmail || store.id}
                </span>
              </div>
              <span className={`sa-status-text ${store.status}`}>
                {statusTextLabel(store.status)}
              </span>
            </div>
            <dl className="sa-mobile-card-meta">
              <div>
                <dt>{tx("thStoreId")}</dt>
                <dd>{store.id}</dd>
              </div>
              <div>
                <dt>{tx("thCreated")}</dt>
                <dd>{formatDate(store.createdAt, lang)}</dd>
              </div>
            </dl>
            <div className="sa-mobile-card-actions">
              <button
                type="button"
                className="sa-btn info"
                onClick={() => setSelectedStore(store)}
              >
                <Eye size={15} aria-hidden="true" />
                {labels.viewDetails}
              </button>
              {store.status === "active" ? (
                <button
                  type="button"
                  className="sa-btn danger"
                  disabled={Boolean(processingId)}
                  onClick={() =>
                    setConfirmAction({ kind: "suspend", store })
                  }
                >
                  {labels.suspend}
                </button>
              ) : (
                <button
                  type="button"
                  className="sa-btn approve"
                  disabled={Boolean(processingId)}
                  onClick={() =>
                    setConfirmAction({ kind: "activate", store })
                  }
                >
                  {labels.activate}
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </>
  );

  const renderListenerStatus = (status: ListenerState) => {
    if (status === "connected") {
      return (
        <span className="sa-status-text active">{tx("statusConnected")}</span>
      );
    }
    if (status === "permission-denied") {
      return (
        <span className="sa-status-text suspended">
          {tx("statusPermDenied")}
        </span>
      );
    }
    if (status === "loading") {
      return (
        <span className="sa-status-text pending">{tx("statusLoading")}</span>
      );
    }
    return (
      <span className="sa-status-text suspended">{tx("statusError")}</span>
    );
  };

  return (
    <div className="sa-page">
      {isMobileDrawerMode && drawerOpen && (
        <div
          className="sa-drawer-backdrop"
          aria-hidden="true"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      <aside
        id="sa-sidebar"
        ref={drawerDialogRef}
        className={`sa-sidebar${isMobileDrawerMode && drawerOpen ? " open" : ""}`}
        aria-label={tx("ariaSidebarNav")}
        role={isMobileDrawerMode && drawerOpen ? "dialog" : undefined}
        aria-modal={isMobileDrawerMode && drawerOpen ? true : undefined}
      >
        <div className="sa-brand-row">
          <div className="sa-brand">
            <div className="sa-brand-icon" aria-hidden="true">
              <ShieldCheck size={21} />
            </div>
            <div>
              <strong>{labels.brand}</strong>
              <small>{labels.tagline}</small>
            </div>
          </div>

          <button
            type="button"
            className="sa-drawer-close"
            onClick={() => setDrawerOpen(false)}
            aria-label={labels.close}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <nav className="sa-nav" aria-label={tx("ariaAdminSections")}>
          <p className="sa-nav-label">{labels.platform}</p>

          <button
            type="button"
            className={`sa-nav-item${section === "overview" ? " active" : ""}`}
            aria-current={section === "overview" ? "page" : undefined}
            onClick={() => navigateTo("overview")}
          >
            <Activity size={18} aria-hidden="true" />
            <span className="sa-nav-item-text">{labels.navOverview}</span>
          </button>

          <button
            type="button"
            className={`sa-nav-item${section === "applications" ? " active" : ""}`}
            aria-current={section === "applications" ? "page" : undefined}
            onClick={() => navigateTo("applications")}
          >
            <ClipboardList size={18} aria-hidden="true" />
            <span className="sa-nav-item-text">{labels.navApps}</span>
            {pendingApplications.length > 0 && (
              <span className="sa-nav-count">{pendingApplications.length}</span>
            )}
          </button>

          <button
            type="button"
            className={`sa-nav-item${section === "stores" ? " active" : ""}`}
            aria-current={section === "stores" ? "page" : undefined}
            onClick={() => navigateTo("stores")}
          >
            <Building2 size={18} aria-hidden="true" />
            <span className="sa-nav-item-text">{labels.navStores}</span>
          </button>

          <button
            type="button"
            className={`sa-nav-item${section === "system" ? " active" : ""}`}
            aria-current={section === "system" ? "page" : undefined}
            onClick={() => navigateTo("system")}
          >
            <Settings2 size={18} aria-hidden="true" />
            <span className="sa-nav-item-text">{labels.navSystem}</span>
          </button>
        </nav>

        <div className="sa-sidebar-bottom">
          <div className="sa-admin-profile">
            <div className="sa-admin-avatar" aria-hidden="true">
              SA
            </div>
            <div className="sa-admin-profile-meta">
              <strong>{tx("superAdmin")}</strong>
              <small title={adminEmail}>{adminEmail}</small>
            </div>
          </div>

          <button type="button" className="sa-logout" onClick={handleSignOut}>
            <LogOut size={16} aria-hidden="true" />
            {labels.signOut}
          </button>
        </div>
      </aside>

      <div className="sa-main">
        <header className="sa-topbar">
          <div className="sa-topbar-left">
            <button
              ref={menuToggleRef}
              type="button"
              className="sa-menu-btn"
              aria-label={tx("ariaOpenMenu")}
              aria-controls="sa-sidebar"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
            >
              <Menu size={19} aria-hidden="true" />
            </button>

            <div className="sa-breadcrumb">
              <span className="sa-breadcrumb-root">
                <span>{labels.platform}</span>
                <span aria-hidden="true">/</span>
              </span>
              <strong>{sectionTitle}</strong>
            </div>
          </div>

          <div className="sa-topbar-right">
            <button
              type="button"
              className="sa-lang-btn"
              onClick={handleToggleLang}
              aria-label={lang === "en" ? tx("ariaSwitchToHi") : tx("ariaSwitchToEn")}
              title={lang === "en" ? tx("ariaSwitchToHi") : tx("ariaSwitchToEn")}
            >
              <Languages size={15} aria-hidden="true" />
              <span className="sa-lang-full">{lang === "en" ? "हिंदी" : "EN"}</span>
              <span className="sa-lang-short" aria-hidden="true">
                {lang === "en" ? "हिं" : "EN"}
              </span>
            </button>

            <div
              className="sa-theme-group"
              role="group"
              aria-label={tx("ariaThemeSelection")}
            >
              {(
                [
                  { id: "light", label: tx("themeLight"), Icon: Sun },
                  { id: "dark", label: tx("themeDark"), Icon: Moon },
                  { id: "system", label: tx("themeSystem"), Icon: Monitor },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`sa-theme-btn${themePreference === id ? " active" : ""}`}
                  aria-label={tx("themeOptionTitle", { theme: label })}
                  aria-pressed={themePreference === id}
                  title={tx("themeOptionTitle", { theme: label })}
                  onClick={() => handleThemeChange(id)}
                >
                  <Icon size={15} aria-hidden="true" />
                </button>
              ))}
            </div>

            <button
              type="button"
              className="sa-theme-cycle-btn"
              onClick={handleCycleTheme}
              aria-label={tx("themeOptionTitle", {
                theme:
                  themePreference === "light"
                    ? tx("themeLight")
                    : themePreference === "dark"
                      ? tx("themeDark")
                      : tx("themeSystem"),
              })}
              title={tx("themeOptionTitle", {
                theme:
                  themePreference === "light"
                    ? tx("themeLight")
                    : themePreference === "dark"
                      ? tx("themeDark")
                      : tx("themeSystem"),
              })}
            >
              {themePreference === "light" ? (
                <Sun size={16} aria-hidden="true" />
              ) : themePreference === "dark" ? (
                <Moon size={16} aria-hidden="true" />
              ) : (
                <Monitor size={16} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="sa-refresh"
              onClick={() => void loadData()}
              disabled={refreshing || Boolean(processingId)}
              aria-label={labels.refresh}
              title={labels.refresh}
            >
              <RefreshCw
                size={15}
                className={refreshing || loading ? "sa-spinning" : ""}
                aria-hidden="true"
              />
              <span className="sa-refresh-label">{labels.refresh}</span>
            </button>
          </div>
        </header>

        <main ref={scrollContainerRef} className="sa-scroll">
          <div className="sa-content">
            <section className="sa-heading">
              <div>
                <h1>{sectionTitle}</h1>
                <p>
                  {section === "overview" && tx("subtitleOverview")}
                  {section === "applications" && tx("subtitleApplications")}
                  {section === "stores" && tx("subtitleStores")}
                  {section === "system" && tx("subtitleSystem")}
                </p>
              </div>

              <div className="sa-heading-meta">
                <span className={`sa-conn-label${online ? "" : " offline"}`}>
                  {online ? labels.online : labels.offline}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {resolvedTheme === "dark"
                    ? tx("themeDarkMode")
                    : tx("themeLightMode")}
                </span>
              </div>
            </section>

            {actionSuccess && (
              <div className="sa-banner success" role="status" aria-live="polite">
                <CheckCircle2 size={18} aria-hidden="true" />
                <div className="sa-banner-body">{actionSuccess}</div>
                <button
                  type="button"
                  className="sa-banner-btn"
                  onClick={() => setActionSuccess("")}
                >
                  {labels.close}
                </button>
              </div>
            )}

            {actionError && (
              <div className="sa-banner error" role="alert">
                <AlertCircle size={18} aria-hidden="true" />
                <div className="sa-banner-body">{actionError}</div>
                <button
                  type="button"
                  className="sa-banner-btn"
                  onClick={() => setActionError("")}
                >
                  {labels.close}
                </button>
              </div>
            )}

            {/* ---------------- OVERVIEW ---------------- */}
            {section === "overview" && (
              <>
                <section className="sa-stats" aria-label={tx("ariaPlatformMetrics")}>
                  <button
                    type="button"
                    className="sa-stat"
                    onClick={() => {
                      setStoreStatusFilter("all");
                      navigateTo("stores");
                    }}
                  >
                    <div className="sa-stat-top">
                      <div className="sa-stat-icon blue" aria-hidden="true">
                        <Store size={19} />
                      </div>
                      <ArrowRight size={16} className="sa-stat-arrow" aria-hidden="true" />
                    </div>
                    <span className="sa-stat-label">{tx("statTotalStores")}</span>
                    <strong>{loading && storesStatus === "loading" ? "—" : stores.length}</strong>
                    <small>{tx("statViewAllStores")}</small>
                  </button>

                  <button
                    type="button"
                    className="sa-stat"
                    onClick={() => {
                      setStoreStatusFilter("active");
                      navigateTo("stores");
                    }}
                  >
                    <div className="sa-stat-top">
                      <div className="sa-stat-icon green" aria-hidden="true">
                        <Activity size={19} />
                      </div>
                      <ArrowRight size={16} className="sa-stat-arrow" aria-hidden="true" />
                    </div>
                    <span className="sa-stat-label">{tx("statActiveStores")}</span>
                    <strong>{loading && storesStatus === "loading" ? "—" : activeCount}</strong>
                    <small>{tx("statFilterActive")}</small>
                  </button>

                  <button
                    type="button"
                    className="sa-stat"
                    onClick={() => {
                      setStoreStatusFilter("suspended");
                      navigateTo("stores");
                    }}
                  >
                    <div className="sa-stat-top">
                      <div className="sa-stat-icon amber" aria-hidden="true">
                        <AlertCircle size={19} />
                      </div>
                      <ArrowRight size={16} className="sa-stat-arrow" aria-hidden="true" />
                    </div>
                    <span className="sa-stat-label">{tx("statSuspendedStores")}</span>
                    <strong>{loading && storesStatus === "loading" ? "—" : suspendedCount}</strong>
                    <small>{tx("statFilterSuspended")}</small>
                  </button>

                  <button
                    type="button"
                    className="sa-stat"
                    onClick={() => {
                      setAppStatusFilter("pending");
                      navigateTo("applications");
                    }}
                  >
                    <div className="sa-stat-top">
                      <div className="sa-stat-icon purple" aria-hidden="true">
                        <Users size={19} />
                      </div>
                      <ArrowRight size={16} className="sa-stat-arrow" aria-hidden="true" />
                    </div>
                    <span className="sa-stat-label">{tx("statPendingApps")}</span>
                    <strong>{loading && appsStatus === "loading" ? "—" : pendingApplications.length}</strong>
                    <small>{tx("statReviewQueue")}</small>
                  </button>
                </section>

                {/* Applications preview panel */}
                <section className="sa-panel">
                  <div className="sa-panel-heading">
                    <div>
                      <h2>{tx("panelPendingAppsTitle")}</h2>
                      <p>{tx("panelPendingAppsSub")}</p>
                    </div>
                    <button
                      type="button"
                      className="sa-link-btn"
                      onClick={() => {
                        setAppStatusFilter("all");
                        navigateTo("applications");
                      }}
                    >
                      {tx("viewAll")}
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>

                  {appsError ? (
                    <div className="sa-modal-body">
                      <div className="sa-banner error" role="alert">
                        <AlertCircle size={18} aria-hidden="true" />
                        <div className="sa-banner-body">
                          <strong>{tx("appsUnavailable")}</strong>
                          {appsError}
                        </div>
                        <div className="sa-banner-actions">
                          <button
                            type="button"
                            className="sa-banner-btn"
                            onClick={() => navigateTo("system")}
                          >
                            {tx("fixGuide")}
                          </button>
                          <button
                            type="button"
                            className="sa-banner-btn"
                            onClick={() => void loadData()}
                          >
                            {labels.retry}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : appsStatus === "loading" ? (
                    <div className="sa-skeleton-list" aria-busy="true">
                      <div className="sa-skeleton-row" />
                      <div className="sa-skeleton-row" />
                    </div>
                  ) : pendingApplications.length === 0 ? (
                    <div className="sa-empty">
                      <div className="sa-empty-icon" aria-hidden="true">
                        <CheckCircle2 size={22} />
                      </div>
                      <strong>{tx("noPendingAppsTitle")}</strong>
                      <p>{tx("noPendingAppsSub")}</p>
                    </div>
                  ) : (
                    renderApplicationRows(pendingApplications.slice(0, 5))
                  )}
                </section>

                {/* Stores preview panel */}
                <section className="sa-panel">
                  <div className="sa-panel-heading">
                    <div>
                      <h2>{tx("panelRecentStoresTitle")}</h2>
                      <p>{tx("panelRecentStoresSub")}</p>
                    </div>
                    <button
                      type="button"
                      className="sa-link-btn"
                      onClick={() => {
                        setStoreStatusFilter("all");
                        navigateTo("stores");
                      }}
                    >
                      {tx("manageAllStores")}
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>

                  {storesError ? (
                    <div className="sa-modal-body">
                      <div className="sa-banner error" role="alert">
                        <AlertCircle size={18} aria-hidden="true" />
                        <div className="sa-banner-body">
                          <strong>{tx("storesUnavailable")}</strong>
                          {storesError}
                        </div>
                        <div className="sa-banner-actions">
                          <button
                            type="button"
                            className="sa-banner-btn"
                            onClick={() => navigateTo("system")}
                          >
                            {tx("fixGuide")}
                          </button>
                          <button
                            type="button"
                            className="sa-banner-btn"
                            onClick={() => void loadData()}
                          >
                            {labels.retry}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : storesStatus === "loading" ? (
                    <div className="sa-skeleton-list" aria-busy="true">
                      <div className="sa-skeleton-row" />
                      <div className="sa-skeleton-row" />
                    </div>
                  ) : stores.length === 0 ? (
                    <div className="sa-empty">
                      <div className="sa-empty-icon" aria-hidden="true">
                        <Building2 size={22} />
                      </div>
                      <strong>{tx("noStoresTitle")}</strong>
                      <p>{tx("noStoresSub")}</p>
                    </div>
                  ) : (
                    renderStoreRows(stores.slice(0, 5))
                  )}
                </section>
              </>
            )}

            {/* ---------------- APPLICATIONS ---------------- */}
            {section === "applications" && (
              <section className="sa-panel">
                <div className="sa-toolbar">
                  <div
                    className="sa-segmented"
                    role="tablist"
                    aria-label={tx("ariaFilterApps")}
                  >
                    {(
                      [
                        { id: "pending", label: labels.pending, count: pendingApplications.length },
                        { id: "approved", label: labels.approved, count: approvedApplicationsCount },
                        { id: "rejected", label: labels.rejected, count: rejectedApplicationsCount },
                        { id: "all", label: labels.all, count: applications.length },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={appStatusFilter === tab.id}
                        className={`sa-seg-btn${appStatusFilter === tab.id ? " active" : ""}`}
                        onClick={() => setAppStatusFilter(tab.id)}
                      >
                        {tab.label} ({tab.count})
                      </button>
                    ))}
                  </div>

                  <div className="sa-search-row">
                    <div className="sa-search-wrap">
                      <Search size={15} className="sa-search-icon" aria-hidden="true" />
                      <input
                        type="search"
                        aria-label={tx("ariaSearchApps")}
                        placeholder={tx("placeholderSearchApps")}
                        value={appSearch}
                        onChange={(e) => setAppSearch(e.target.value)}
                      />
                    </div>

                    <select
                      className="sa-select"
                      aria-label={tx("ariaSortApps")}
                      value={appSort}
                      onChange={(e) => setAppSort(e.target.value as SortOrder)}
                    >
                      <option value="newest">{labels.newest}</option>
                      <option value="oldest">{labels.oldest}</option>
                      <option value="name">{labels.byName}</option>
                    </select>

                    {(appSearch || appStatusFilter !== "all") && (
                      <button
                        type="button"
                        className="sa-clear-btn"
                        onClick={() => {
                          setAppSearch("");
                          setAppStatusFilter("all");
                        }}
                      >
                        {labels.clear}
                      </button>
                    )}
                  </div>
                </div>

                {appsError ? (
                  <div className="sa-modal-body">
                    <div className="sa-banner error" role="alert">
                      <AlertCircle size={18} aria-hidden="true" />
                      <div className="sa-banner-body">{appsError}</div>
                      <button
                        type="button"
                        className="sa-banner-btn"
                        onClick={() => void loadData()}
                      >
                        {labels.retry}
                      </button>
                    </div>
                  </div>
                ) : appsStatus === "loading" ? (
                  <div className="sa-skeleton-list" aria-busy="true">
                    <div className="sa-skeleton-row" />
                    <div className="sa-skeleton-row" />
                    <div className="sa-skeleton-row" />
                  </div>
                ) : filteredApplications.length === 0 ? (
                  <div className="sa-empty">
                    <div className="sa-empty-icon" aria-hidden="true">
                      <ClipboardList size={22} />
                    </div>
                    <strong>{tx("noMatchAppsTitle")}</strong>
                    <p>{tx("noMatchAppsSub")}</p>
                    {(appSearch || appStatusFilter !== "all") && (
                      <button
                        type="button"
                        className="sa-btn"
                        onClick={() => {
                          setAppSearch("");
                          setAppStatusFilter("all");
                        }}
                      >
                        {labels.clear}
                      </button>
                    )}
                  </div>
                ) : (
                  renderApplicationRows(filteredApplications)
                )}
              </section>
            )}

            {/* ---------------- STORES ---------------- */}
            {section === "stores" && (
              <section className="sa-panel">
                <div className="sa-toolbar">
                  <div
                    className="sa-segmented"
                    role="tablist"
                    aria-label={tx("ariaFilterStores")}
                  >
                    {(
                      [
                        { id: "all", label: labels.all, count: stores.length },
                        { id: "active", label: labels.active, count: activeCount },
                        { id: "suspended", label: labels.suspended, count: suspendedCount },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={storeStatusFilter === tab.id}
                        className={`sa-seg-btn${storeStatusFilter === tab.id ? " active" : ""}`}
                        onClick={() => setStoreStatusFilter(tab.id)}
                      >
                        {tab.label} ({tab.count})
                      </button>
                    ))}
                  </div>

                  <div className="sa-search-row">
                    <div className="sa-search-wrap">
                      <Search size={15} className="sa-search-icon" aria-hidden="true" />
                      <input
                        type="search"
                        aria-label={tx("ariaSearchStores")}
                        placeholder={tx("placeholderSearchStores")}
                        value={storeSearch}
                        onChange={(e) => setStoreSearch(e.target.value)}
                      />
                    </div>

                    <select
                      className="sa-select"
                      aria-label={tx("ariaSortStores")}
                      value={storeSort}
                      onChange={(e) => setStoreSort(e.target.value as SortOrder)}
                    >
                      <option value="newest">{labels.newest}</option>
                      <option value="oldest">{labels.oldest}</option>
                      <option value="name">{labels.byName}</option>
                    </select>

                    {(storeSearch || storeStatusFilter !== "all") && (
                      <button
                        type="button"
                        className="sa-clear-btn"
                        onClick={() => {
                          setStoreSearch("");
                          setStoreStatusFilter("all");
                        }}
                      >
                        {labels.clear}
                      </button>
                    )}
                  </div>
                </div>

                {storesError ? (
                  <div className="sa-modal-body">
                    <div className="sa-banner error" role="alert">
                      <AlertCircle size={18} aria-hidden="true" />
                      <div className="sa-banner-body">{storesError}</div>
                      <button
                        type="button"
                        className="sa-banner-btn"
                        onClick={() => void loadData()}
                      >
                        {labels.retry}
                      </button>
                    </div>
                  </div>
                ) : storesStatus === "loading" ? (
                  <div className="sa-skeleton-list" aria-busy="true">
                    <div className="sa-skeleton-row" />
                    <div className="sa-skeleton-row" />
                    <div className="sa-skeleton-row" />
                  </div>
                ) : filteredStores.length === 0 ? (
                  <div className="sa-empty">
                    <div className="sa-empty-icon" aria-hidden="true">
                      <Building2 size={22} />
                    </div>
                    <strong>
                      {stores.length === 0
                        ? tx("noStoresTitle")
                        : tx("noMatchStoresTitle")}
                    </strong>
                    <p>
                      {stores.length === 0
                        ? tx("noStoresYetSub")
                        : tx("noMatchStoresSub")}
                    </p>
                    {(storeSearch || storeStatusFilter !== "all") && (
                      <button
                        type="button"
                        className="sa-btn"
                        onClick={() => {
                          setStoreSearch("");
                          setStoreStatusFilter("all");
                        }}
                      >
                        {labels.clear}
                      </button>
                    )}
                  </div>
                ) : (
                  renderStoreRows(filteredStores)
                )}
              </section>
            )}

            {/* ---------------- SYSTEM & ACCESS ---------------- */}
            {section === "system" && (
              <>
                <div className="sa-system-grid">
                  <section className="sa-panel">
                    <div className="sa-panel-heading">
                      <div>
                        <h2>{tx("adminSessionTitle")}</h2>
                        <p>{tx("adminSessionSub")}</p>
                      </div>
                    </div>
                    <dl className="sa-info-list">
                      <div className="sa-info-row">
                        <dt>{tx("dtEmail")}</dt>
                        <dd>{adminEmail}</dd>
                      </div>
                      <div className="sa-info-row">
                        <dt>UID</dt>
                        <dd>
                          <span className="sa-id-line">
                            <span>{adminUid}</span>
                            <CopyIdButton
                              value={adminUser?.uid}
                              copiedKey={copiedKey}
                              onCopy={(txt) => void copyToClipboard(txt)}
                              label={tx("labelAdminUid")}
                              lang={lang}
                            />
                          </span>
                        </dd>
                      </div>
                      <div className="sa-info-row">
                        <dt>{tx("roleLabel")}</dt>
                        <dd>{tx("superAdmin")}</dd>
                      </div>
                      <div className="sa-info-row">
                        <dt>{tx("networkLabel")}</dt>
                        <dd>
                          <span className={`sa-status-text ${online ? "active" : "pending"}`}>
                            {online ? labels.online : labels.offline}
                          </span>
                        </dd>
                      </div>
                    </dl>
                  </section>

                  <section className="sa-panel">
                    <div className="sa-panel-heading">
                      <div>
                        <h2>{tx("listenersTitle")}</h2>
                        <p>{tx("listenersSub")}</p>
                      </div>
                      <button
                        type="button"
                        className="sa-btn"
                        disabled={refreshing}
                        onClick={() => void loadData()}
                      >
                        <RefreshCw
                          size={14}
                          className={refreshing ? "sa-spinning" : ""}
                          aria-hidden="true"
                        />
                        {labels.refresh}
                      </button>
                    </div>
                    <dl className="sa-info-list">
                      <div className="sa-info-row">
                        <dt>tenants</dt>
                        <dd>{renderListenerStatus(storesStatus)}</dd>
                      </div>
                      <div className="sa-info-row">
                        <dt>storeApplications</dt>
                        <dd>{renderListenerStatus(appsStatus)}</dd>
                      </div>
                      <div className="sa-info-row">
                        <dt>{tx("themeLabel")}</dt>
                        <dd>
                          {themePreference === "light"
                            ? tx("themeLight")
                            : themePreference === "dark"
                              ? tx("themeDark")
                              : tx("themeSystem")}
                        </dd>
                      </div>
                      <div className="sa-info-row">
                        <dt>{tx("languageLabel")}</dt>
                        <dd>{tx("currentLangValue")}</dd>
                      </div>
                    </dl>
                  </section>
                </div>

                {hasPermissionIssue && (
                  <section className="sa-panel">
                    <div className="sa-panel-heading">
                      <div>
                        <h2>{tx("fixPermTitle")}</h2>
                        <p>{tx("fixPermSub")}</p>
                      </div>
                    </div>
                    <ol className="sa-steps">
                      <li>
                        {tx("fixPermStep1a")}
                        <code>firestore.rules</code>
                        {tx("fixPermStep1b")}
                        <code>firebase deploy --only firestore:rules</code>
                        {tx("fixPermStep1c")}
                      </li>
                      <li>
                        {tx("fixPermStep2a")}
                        <code>platformAdmins/{adminUid}</code>
                        {tx("fixPermStep2b")}
                        <code>status: "active"</code>
                        {tx("fixPermStep2c")}
                      </li>
                    </ol>
                  </section>
                )}

                <section className="sa-panel">
                  <div className="sa-panel-heading">
                    <div>
                      <h2>{tx("prefsTitle")}</h2>
                      <p>{tx("prefsSub")}</p>
                    </div>
                  </div>
                  <div className="sa-prefs-actions">
                    <button
                      type="button"
                      className={`sa-btn${themePreference === "light" ? " primary" : ""}`}
                      onClick={() => handleThemeChange("light")}
                    >
                      <Sun size={15} aria-hidden="true" />
                      {tx("themeLight")}
                    </button>
                    <button
                      type="button"
                      className={`sa-btn${themePreference === "dark" ? " primary" : ""}`}
                      onClick={() => handleThemeChange("dark")}
                    >
                      <Moon size={15} aria-hidden="true" />
                      {tx("themeDark")}
                    </button>
                    <button
                      type="button"
                      className={`sa-btn${themePreference === "system" ? " primary" : ""}`}
                      onClick={() => handleThemeChange("system")}
                    >
                      <Monitor size={15} aria-hidden="true" />
                      {tx("themeSystem")}
                    </button>
                    <button type="button" className="sa-btn" onClick={handleToggleLang}>
                      <Languages size={15} aria-hidden="true" />
                      {tx("switchToHindiBtn")}
                    </button>
                    <button type="button" className="sa-btn danger" onClick={handleSignOut}>
                      <LogOut size={15} aria-hidden="true" />
                      {labels.signOut}
                    </button>
                  </div>
                </section>
              </>
            )}

            <footer className="sa-footer">
              <div className="sa-footer-meta">
                <span>© {new Date().getFullYear()} Smart Medical Store · v0.1.0</span>
                <span aria-hidden="true">·</span>
                <span>{labels.tagline}</span>
                <span aria-hidden="true">·</span>
                <strong className="sa-footer-creator">
                  {lang === "hi" ? "डेवलपर: नितेश कुमार" : "Developed by Nitesh Kumar"}
                </strong>
              </div>
              <button
                type="button"
                className="sa-btn sa-footer-top-btn"
                onClick={() => {
                  const reduced =
                    typeof window !== "undefined" &&
                    typeof window.matchMedia === "function" &&
                    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                  const behavior: ScrollBehavior = reduced ? "auto" : "smooth";
                  if (scrollContainerRef.current) {
                    scrollContainerRef.current.scrollTo({ top: 0, behavior });
                  }
                  if (typeof window !== "undefined") {
                    window.scrollTo({ top: 0, behavior });
                  }
                }}
              >
                <ArrowUp size={14} aria-hidden="true" />
                <span>{lang === "hi" ? "ऊपर जाएँ" : "Back to top"}</span>
              </button>
            </footer>
          </div>
        </main>
      </div>

      {/* ---------------- STORE DETAILS MODAL ---------------- */}
      {selectedStore && !confirmAction && (
        <div
          className="sa-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !processingId) {
              setSelectedStore(null);
            }
          }}
        >
          <div
            ref={storeModalRef}
            className="sa-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sa-store-modal-title"
          >
            <div className="sa-modal-head">
              <div>
                <h2 id="sa-store-modal-title">{selectedStore.name}</h2>
                <p>{tx("storeModalSub")}</p>
              </div>
              <button
                type="button"
                className="sa-modal-close"
                aria-label={labels.close}
                onClick={() => setSelectedStore(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="sa-modal-body">
              <dl className="sa-detail-grid">
                <div className="sa-detail-item">
                  <dt>{tx("thStatus")}</dt>
                  <dd>
                    <span className={`sa-status-text ${selectedStore.status}`}>
                      {statusTextLabel(selectedStore.status)}
                    </span>
                  </dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{tx("dtRegDate")}</dt>
                  <dd>{formatDate(selectedStore.createdAt, lang)}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{tx("thStoreId")}</dt>
                  <dd>
                    <span>{selectedStore.id}</span>
                    <CopyIdButton
                      value={selectedStore.id}
                      copiedKey={copiedKey}
                      onCopy={(txt) => void copyToClipboard(txt)}
                      label={tx("labelStoreId")}
                      lang={lang}
                    />
                  </dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{tx("dtOwnerName")}</dt>
                  <dd>{selectedStore.ownerName || "—"}</dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{tx("dtOwnerPhone")}</dt>
                  <dd>{selectedStore.ownerPhone || "—"}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{tx("dtOwnerEmail")}</dt>
                  <dd>{selectedStore.ownerEmail || "—"}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{tx("dtOwnerUid")}</dt>
                  <dd>
                    <span>{selectedStore.ownerId || "—"}</span>
                    <CopyIdButton
                      value={selectedStore.ownerId}
                      copiedKey={copiedKey}
                      onCopy={(txt) => void copyToClipboard(txt)}
                      label={tx("labelOwnerUid")}
                      lang={lang}
                    />
                  </dd>
                </div>
              </dl>
            </div>
            <div className="sa-modal-foot">
              <button
                type="button"
                className="sa-btn"
                onClick={() => setSelectedStore(null)}
              >
                {labels.close}
              </button>
              {selectedStore.status === "active" ? (
                <button
                  type="button"
                  className="sa-btn danger"
                  disabled={Boolean(processingId)}
                  onClick={() =>
                    setConfirmAction({ kind: "suspend", store: selectedStore })
                  }
                >
                  {labels.suspend}
                </button>
              ) : (
                <button
                  type="button"
                  className="sa-btn approve"
                  disabled={Boolean(processingId)}
                  onClick={() =>
                    setConfirmAction({ kind: "activate", store: selectedStore })
                  }
                >
                  {labels.activate}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- APPLICATION DETAILS MODAL ---------------- */}
      {selectedApplication && !confirmAction && (
        <div
          className="sa-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !processingId) {
              setSelectedApplication(null);
            }
          }}
        >
          <div
            ref={applicationModalRef}
            className="sa-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sa-app-modal-title"
          >
            <div className="sa-modal-head">
              <div>
                <h2 id="sa-app-modal-title">{selectedApplication.storeName}</h2>
                <p>{tx("appModalSub")}</p>
              </div>
              <button
                type="button"
                className="sa-modal-close"
                aria-label={labels.close}
                onClick={() => setSelectedApplication(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="sa-modal-body">
              <dl className="sa-detail-grid">
                <div className="sa-detail-item">
                  <dt>{tx("thStatus")}</dt>
                  <dd>
                    <span className={`sa-status-text ${selectedApplication.status}`}>
                      {statusTextLabel(selectedApplication.status)}
                    </span>
                  </dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{tx("thSubmitted")}</dt>
                  <dd>{formatDate(selectedApplication.createdAt, lang)}</dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{tx("thOwner")}</dt>
                  <dd>{selectedApplication.ownerName}</dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{tx("dtPhone")}</dt>
                  <dd>{selectedApplication.phone}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{tx("dtEmail")}</dt>
                  <dd>{selectedApplication.ownerEmail}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{tx("dtAddress")}</dt>
                  <dd>
                    {selectedApplication.address}, {selectedApplication.city},{" "}
                    {selectedApplication.state} – {selectedApplication.postalCode}
                  </dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{tx("dtAppIdUid")}</dt>
                  <dd>
                    <span>{selectedApplication.id}</span>
                    <CopyIdButton
                      value={selectedApplication.id}
                      copiedKey={copiedKey}
                      onCopy={(txt) => void copyToClipboard(txt)}
                      label={tx("labelApplicationId")}
                      lang={lang}
                    />
                  </dd>
                </div>
                {selectedApplication.tenantId && (
                  <div className="sa-detail-item full">
                    <dt>{tx("dtLinkedStoreId")}</dt>
                    <dd>
                      <span>{selectedApplication.tenantId}</span>
                      <CopyIdButton
                        value={selectedApplication.tenantId}
                        copiedKey={copiedKey}
                        onCopy={(txt) => void copyToClipboard(txt)}
                        label={tx("labelStoreId")}
                        lang={lang}
                      />
                    </dd>
                  </div>
                )}
              </dl>
            </div>
            <div className="sa-modal-foot">
              <button
                type="button"
                className="sa-btn"
                onClick={() => setSelectedApplication(null)}
              >
                {labels.close}
              </button>
              {selectedApplication.status === "pending" && (
                <>
                  <button
                    type="button"
                    className="sa-btn danger"
                    disabled={Boolean(processingId)}
                    onClick={() =>
                      setConfirmAction({
                        kind: "reject",
                        application: selectedApplication,
                      })
                    }
                  >
                    <XCircle size={14} aria-hidden="true" />
                    {labels.reject}
                  </button>
                  <button
                    type="button"
                    className="sa-btn approve"
                    disabled={Boolean(processingId)}
                    onClick={() =>
                      setConfirmAction({
                        kind: "approve",
                        application: selectedApplication,
                      })
                    }
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    {labels.approve}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- IN-APP CONFIRMATION MODAL ---------------- */}
      {confirmAction && (
        <div
          className="sa-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !processingId) {
              setConfirmAction(null);
            }
          }}
        >
          <div
            ref={confirmModalRef}
            className="sa-modal is-confirm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sa-confirm-title"
          >
            <div className="sa-modal-head">
              <div>
                <h2 id="sa-confirm-title">
                  {confirmAction.kind === "approve" && tx("confirmApproveTitle")}
                  {confirmAction.kind === "reject" && tx("confirmRejectTitle")}
                  {confirmAction.kind === "suspend" && tx("confirmSuspendTitle")}
                  {confirmAction.kind === "activate" && tx("confirmActivateTitle")}
                </h2>
              </div>
              <button
                type="button"
                className="sa-modal-close"
                aria-label={labels.close}
                disabled={Boolean(processingId)}
                onClick={() => setConfirmAction(null)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="sa-modal-body">
              <p className="sa-confirm-text">
                {confirmAction.kind === "approve" &&
                  tx("confirmApproveBody", {
                    store: confirmAction.application.storeName,
                    owner: confirmAction.application.ownerName,
                  })}
                {confirmAction.kind === "reject" &&
                  tx("confirmRejectBody", {
                    store: confirmAction.application.storeName,
                  })}
                {confirmAction.kind === "suspend" &&
                  tx("confirmSuspendBody", { store: confirmAction.store.name })}
                {confirmAction.kind === "activate" &&
                  tx("confirmActivateBody", { store: confirmAction.store.name })}
              </p>
              <p className="sa-confirm-note">
                {confirmAction.kind === "approve" && tx("confirmApproveNote")}
                {confirmAction.kind === "reject" && tx("confirmRejectNote")}
                {confirmAction.kind === "suspend" && tx("confirmSuspendNote")}
                {confirmAction.kind === "activate" && tx("confirmActivateNote")}
              </p>
            </div>
            <div className="sa-modal-foot">
              <button
                type="button"
                className="sa-btn"
                disabled={Boolean(processingId)}
                onClick={() => setConfirmAction(null)}
              >
                {labels.cancel}
              </button>
              <button
                type="button"
                className={`sa-btn ${confirmAction.kind === "approve" || confirmAction.kind === "activate" ? "approve" : "danger"}`}
                disabled={Boolean(processingId)}
                onClick={() => void executeConfirmedAction()}
              >
                {processingId
                  ? tx("processing")
                  : confirmAction.kind === "approve"
                    ? labels.approve
                    : confirmAction.kind === "reject"
                      ? labels.reject
                      : confirmAction.kind === "suspend"
                        ? labels.suspend
                        : labels.activate}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
