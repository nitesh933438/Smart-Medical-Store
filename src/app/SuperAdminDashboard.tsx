import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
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
    return lang === "hi" ? "उपलब्ध नहीं" : "Not available";
  }

  return new Date(timestamp).toLocaleDateString(
    lang === "hi" ? "hi-IN" : "en-IN",
    { day: "2-digit", month: "short", year: "numeric" },
  );
}

function getPermissionMessage(target: "stores" | "applications", lang: AppLang): string {
  if (lang === "hi") {
    return target === "applications"
      ? "स्टोर आवेदन लोड करने की अनुमति नहीं मिली। Firebase में नवीनतम firestore.rules प्रकाशित करें और सुनिश्चित करें कि आपका UID platformAdmins में active है।"
      : "स्टोर रिकॉर्ड लोड करने की अनुमति नहीं मिली। Firebase में नवीनतम firestore.rules प्रकाशित करें और सुनिश्चित करें कि आपका UID platformAdmins में active है।";
  }
  return target === "applications"
    ? "Permission denied while loading store applications. Publish the latest firestore.rules and verify your UID is active in platformAdmins."
    : "Permission denied while loading stores. Publish the latest firestore.rules and verify your UID is active in platformAdmins.";
}

async function loadStoreRecords(): Promise<StoreItem[]> {
  const db = firestore;
  if (!db) {
    throw new Error("Firebase database is not configured.");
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
        name: typeof data.name === "string" ? data.name : "Unnamed store",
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
}: {
  value?: string;
  copiedKey: string;
  onCopy: (text: string) => void;
  label: string;
}) {
  if (!value) return null;
  const isCopied = copiedKey === value;
  return (
    <button
      type="button"
      className="sa-copy-btn"
      onClick={() => onCopy(value)}
      aria-label={isCopied ? `${label} copied` : `Copy ${label}`}
      title={isCopied ? "Copied" : `Copy ${label}`}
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
  const [lang, setLang] = useState<AppLang>(readAppLang);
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
      setActionError(
        lang === "hi"
          ? "क्लिपबोर्ड पर कॉपी नहीं हो सका।"
          : "Unable to copy to clipboard.",
      );
    }
  }, [lang]);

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

  // Sync language globally
  useEffect(() => {
    applyLangToDocument(lang);
    const onLang = (event: Event) => {
      const next = (event as CustomEvent<AppLang>).detail;
      if (next === "en" || next === "hi") setLang(next);
    };
    window.addEventListener(APP_LANG_CHANGE_EVENT, onLang);
    return () => window.removeEventListener(APP_LANG_CHANGE_EVENT, onLang);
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

  const handleToggleLang = useCallback(() => {
    const next: AppLang = lang === "en" ? "hi" : "en";
    setLang(next);
    saveAppLang(next);
    applyLangToDocument(next);
    window.dispatchEvent(new CustomEvent<AppLang>(APP_LANG_CHANGE_EVENT, { detail: next }));
  }, [lang]);

  const navigateTo = useCallback((next: AdminSection) => {
    setSection(next);
    setDrawerOpen(false);
    setActionError("");
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: "smooth" });
    } else if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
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
      setStoresError("Firebase database is not configured.");
      setAppsError("Firebase database is not configured.");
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
          : lang === "hi"
            ? "स्टोर डेटा लोड नहीं हो सका। अपना इंटरनेट कनेक्शन जांचें।"
            : "Store data could not be loaded. Check your connection and try again.",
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
          : lang === "hi"
            ? "आवेदन डेटा लोड नहीं हो सका। अपना इंटरनेट कनेक्शन जांचें।"
            : "Application data could not be loaded. Check your connection and try again.",
      );
    }

    if (!signingOutRef.current) {
      setLoading(false);
      setRefreshing(false);
    }
  }, [lang]);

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
                  typeof data.name === "string" ? data.name : "Unnamed store",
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
          setStoresError("Unable to receive live store updates.");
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
            : "Store data could not be loaded. Check Firestore permissions.",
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
            : "Application data could not be loaded. Check Firestore permissions.",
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
          lang === "hi"
            ? `${confirmAction.application.storeName} को स्वीकृत कर दिया गया और स्टोर सक्रिय है।`
            : `${confirmAction.application.storeName} approved and store tenant created.`,
        );
        setSelectedApplication(null);
      } else if (confirmAction.kind === "reject") {
        await rejectStoreApplication(confirmAction.application);
        setActionSuccess(
          lang === "hi"
            ? `${confirmAction.application.storeName} का आवेदन अस्वीकार कर दिया गया।`
            : `${confirmAction.application.storeName} application rejected.`,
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
            ? lang === "hi"
              ? `${confirmAction.store.name} को निलंबित कर दिया गया।`
              : `${confirmAction.store.name} has been suspended.`
            : lang === "hi"
              ? `${confirmAction.store.name} को पुनः सक्रिय कर दिया गया।`
              : `${confirmAction.store.name} has been activated.`,
        );
      }
      setConfirmAction(null);
    } catch (err) {
      console.error("Admin action failed:", err);
      const code = (err as { code?: string })?.code;
      setActionError(
        code === "permission-denied"
          ? lang === "hi"
            ? "इस कार्रवाई की अनुमति नहीं मिली। नवीनतम firestore.rules और platformAdmins स्थिति जांचें।"
            : "Permission denied for this action. Verify deployed firestore.rules and active platformAdmins access."
          : lang === "hi"
            ? "कार्रवाई पूरी नहीं हो सकी। कृपया पुनः प्रयास करें।"
            : "Action could not be completed. Please try again.",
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
  const adminEmail = adminUser?.email || (lang === "hi" ? "प्लेटफ़ॉर्म एडमिन" : "Platform administrator");
  const adminUid = adminUser?.uid || "—";

  const labels = {
    brand: lang === "hi" ? "स्मार्ट मेडिकल" : "Smart Medical",
    tagline: lang === "hi" ? "प्लेटफ़ॉर्म एडमिन" : "Platform Admin",
    platform: lang === "hi" ? "प्लेटफ़ॉर्म" : "Platform",
    navOverview: lang === "hi" ? "सारांश" : "Overview",
    navApps: lang === "hi" ? "आवेदन" : "Applications",
    navStores: lang === "hi" ? "स्टोर" : "Stores",
    navSystem: lang === "hi" ? "सिस्टम और एक्सेस" : "System & Access",
    refresh: lang === "hi" ? "रिफ्रेश" : "Refresh",
    signOut: lang === "hi" ? "साइन आउट" : "Sign out",
    viewDetails: lang === "hi" ? "विवरण देखें" : "Details",
    approve: lang === "hi" ? "स्वीकृत करें" : "Approve",
    reject: lang === "hi" ? "अस्वीकार करें" : "Reject",
    suspend: lang === "hi" ? "निलंबित करें" : "Suspend",
    activate: lang === "hi" ? "सक्रिय करें" : "Activate",
    close: lang === "hi" ? "बंद करें" : "Close",
    cancel: lang === "hi" ? "रद्द करें" : "Cancel",
    retry: lang === "hi" ? "पुनः प्रयास" : "Retry",
    clear: lang === "hi" ? "रीसेट" : "Clear",
    newest: lang === "hi" ? "नया पहले" : "Newest first",
    oldest: lang === "hi" ? "पुराना पहले" : "Oldest first",
    byName: lang === "hi" ? "नाम के अनुसार" : "Store name",
    all: lang === "hi" ? "सभी" : "All",
    pending: lang === "hi" ? "लंबित" : "Pending",
    approved: lang === "hi" ? "स्वीकृत" : "Approved",
    rejected: lang === "hi" ? "अस्वीकृत" : "Rejected",
    active: lang === "hi" ? "सक्रिय" : "Active",
    suspended: lang === "hi" ? "निलंबित" : "Suspended",
    online: lang === "hi" ? "ऑनलाइन" : "Online",
    offline: lang === "hi" ? "ऑफ़लाइन" : "Offline",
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
              <th>{lang === "hi" ? "स्टोर" : "Store"}</th>
              <th>{lang === "hi" ? "मालिक" : "Owner"}</th>
              <th>{lang === "hi" ? "स्थान" : "Location"}</th>
              <th>{lang === "hi" ? "स्थिति" : "Status"}</th>
              <th>{lang === "hi" ? "दिनांक" : "Submitted"}</th>
              <th>{lang === "hi" ? "कार्रवाई" : "Actions"}</th>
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
                      label="Application ID"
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
                <dt>{lang === "hi" ? "ईमेल" : "Email"}</dt>
                <dd>{application.ownerEmail}</dd>
              </div>
              <div>
                <dt>{lang === "hi" ? "फ़ोन" : "Phone"}</dt>
                <dd>{application.phone || "—"}</dd>
              </div>
              <div>
                <dt>{lang === "hi" ? "स्थान" : "Location"}</dt>
                <dd>
                  {application.city}, {application.state}
                </dd>
              </div>
              <div>
                <dt>{lang === "hi" ? "दिनांक" : "Submitted"}</dt>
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
              <th>{lang === "hi" ? "स्टोर" : "Store"}</th>
              <th>{lang === "hi" ? "स्टोर आईडी" : "Store ID"}</th>
              <th>{lang === "hi" ? "मालिक" : "Owner"}</th>
              <th>{lang === "hi" ? "स्थिति" : "Status"}</th>
              <th>{lang === "hi" ? "पंजीकरण" : "Created"}</th>
              <th>{lang === "hi" ? "कार्रवाई" : "Actions"}</th>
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
                      label="Store ID"
                    />
                  </span>
                </td>
                <td>
                  <span className="sa-cell-primary">
                    {store.ownerName || (lang === "hi" ? "उपलब्ध नहीं" : "Not available")}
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
                <dt>{lang === "hi" ? "स्टोर आईडी" : "Store ID"}</dt>
                <dd>{store.id}</dd>
              </div>
              <div>
                <dt>{lang === "hi" ? "पंजीकरण" : "Created"}</dt>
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
        <span className="sa-status-text active">
          {lang === "hi" ? "कनेक्टेड" : "Connected"}
        </span>
      );
    }
    if (status === "permission-denied") {
      return (
        <span className="sa-status-text suspended">
          {lang === "hi" ? "अनुमति नहीं" : "Permission denied"}
        </span>
      );
    }
    if (status === "loading") {
      return (
        <span className="sa-status-text pending">
          {lang === "hi" ? "लोड हो रहा है…" : "Loading…"}
        </span>
      );
    }
    return (
      <span className="sa-status-text suspended">
        {lang === "hi" ? "त्रुटि" : "Error"}
      </span>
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
        aria-label="Platform administration navigation"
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

        <nav className="sa-nav" aria-label="Admin sections">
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
              <strong>{lang === "hi" ? "सुपर एडमिन" : "Super Admin"}</strong>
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
              aria-label={lang === "hi" ? "मेनू खोलें" : "Open navigation menu"}
              aria-controls="sa-sidebar"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
            >
              <Menu size={19} aria-hidden="true" />
            </button>

            <div className="sa-breadcrumb">
              <span>{labels.platform}</span>
              <span aria-hidden="true">/</span>
              <strong>{sectionTitle}</strong>
            </div>
          </div>

          <div className="sa-topbar-right">
            <button
              type="button"
              className="sa-lang-btn"
              onClick={handleToggleLang}
              aria-label={lang === "en" ? "Switch to Hindi" : "Switch to English"}
              title={lang === "en" ? "हिंदी में बदलें" : "Switch to English"}
            >
              <Languages size={15} aria-hidden="true" />
              <span>{lang === "en" ? "हिंदी" : "EN"}</span>
            </button>

            <div
              className="sa-theme-group"
              role="group"
              aria-label={lang === "hi" ? "थीम चयन" : "Theme selection"}
            >
              {(
                [
                  { id: "light", label: "Light", Icon: Sun },
                  { id: "dark", label: "Dark", Icon: Moon },
                  { id: "system", label: "System", Icon: Monitor },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`sa-theme-btn${themePreference === id ? " active" : ""}`}
                  aria-label={`${label} theme`}
                  aria-pressed={themePreference === id}
                  title={`${label} theme`}
                  onClick={() => handleThemeChange(id)}
                >
                  <Icon size={15} aria-hidden="true" />
                </button>
              ))}
            </div>

            <button
              type="button"
              className="sa-refresh"
              onClick={() => void loadData()}
              disabled={refreshing || Boolean(processingId)}
              aria-label={labels.refresh}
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
                  {section === "overview" &&
                    (lang === "hi"
                      ? "पंजीकृत मेडिकल स्टोर और नए आवेदनों को एक ही स्थान से नियंत्रित करें।"
                      : "Monitor registered pharmacies, pending applications, and platform controls.")}
                  {section === "applications" &&
                    (lang === "hi"
                      ? "सभी स्टोर पंजीकरण अनुरोध देखें, जांचें, स्वीकृत या अस्वीकार करें।"
                      : "Search, review, approve, or reject store registration requests.")}
                  {section === "stores" &&
                    (lang === "hi"
                      ? "सभी स्वीकृत स्टोर खोजें, विवरण देखें, सक्रिय या निलंबित करें।"
                      : "Search active and suspended pharmacies, inspect details, and toggle access.")}
                  {section === "system" &&
                    (lang === "hi"
                      ? "अपने एडमिन खाते, लाइव कनेक्शन और थीम/भाषा सेटिंग्स का प्रबंधन करें।"
                      : "Inspect your admin session, Firestore listener health, and display preferences.")}
                </p>
              </div>

              <div className="sa-heading-meta">
                <span className={`sa-conn-label${online ? "" : " offline"}`}>
                  {online ? labels.online : labels.offline}
                </span>
                <span aria-hidden="true">·</span>
                <span>{resolvedTheme === "dark" ? (lang === "hi" ? "डार्क मोड" : "Dark") : (lang === "hi" ? "लाइट मोड" : "Light")}</span>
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
                <section className="sa-stats" aria-label="Platform metrics">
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
                    <span className="sa-stat-label">
                      {lang === "hi" ? "कुल स्टोर" : "Total stores"}
                    </span>
                    <strong>{loading && storesStatus === "loading" ? "—" : stores.length}</strong>
                    <small>{lang === "hi" ? "सभी पंजीकृत रिकॉर्ड" : "View all stores"}</small>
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
                    <span className="sa-stat-label">
                      {lang === "hi" ? "सक्रिय स्टोर" : "Active stores"}
                    </span>
                    <strong>{loading && storesStatus === "loading" ? "—" : activeCount}</strong>
                    <small>{lang === "hi" ? "फ़िल्टर: सक्रिय" : "Filter active"}</small>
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
                    <span className="sa-stat-label">
                      {lang === "hi" ? "निलंबित स्टोर" : "Suspended stores"}
                    </span>
                    <strong>{loading && storesStatus === "loading" ? "—" : suspendedCount}</strong>
                    <small>{lang === "hi" ? "फ़िल्टर: निलंबित" : "Filter suspended"}</small>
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
                    <span className="sa-stat-label">
                      {lang === "hi" ? "लंबित आवेदन" : "Pending applications"}
                    </span>
                    <strong>{loading && appsStatus === "loading" ? "—" : pendingApplications.length}</strong>
                    <small>{lang === "hi" ? "समीक्षा करें" : "Review queue"}</small>
                  </button>
                </section>

                {/* Applications preview panel */}
                <section className="sa-panel">
                  <div className="sa-panel-heading">
                    <div>
                      <h2>
                        {lang === "hi"
                          ? "लंबित स्टोर आवेदन"
                          : "Pending store applications"}
                      </h2>
                      <p>
                        {lang === "hi"
                          ? "एक्सेस देने से पहले नए पंजीकरण अनुरोधों की समीक्षा करें।"
                          : "Review new registration requests before granting access."}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="sa-link-btn"
                      onClick={() => {
                        setAppStatusFilter("all");
                        navigateTo("applications");
                      }}
                    >
                      {lang === "hi" ? "सभी आवेदन देखें" : "View all"}
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>

                  {appsError ? (
                    <div className="sa-modal-body">
                      <div className="sa-banner error" role="alert">
                        <AlertCircle size={18} aria-hidden="true" />
                        <div className="sa-banner-body">
                          <strong>{lang === "hi" ? "आवेदन लोड त्रुटि" : "Applications unavailable"}</strong>
                          {appsError}
                        </div>
                        <div className="sa-banner-actions">
                          <button
                            type="button"
                            className="sa-banner-btn"
                            onClick={() => navigateTo("system")}
                          >
                            {lang === "hi" ? "समाधान देखें" : "Fix guide"}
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
                      <strong>
                        {lang === "hi"
                          ? "कोई लंबित आवेदन नहीं"
                          : "No pending applications"}
                      </strong>
                      <p>
                        {lang === "hi"
                          ? "नए स्टोर पंजीकरण अनुरोध यहाँ दिखाई देंगे।"
                          : "New store registration requests will appear here."}
                      </p>
                    </div>
                  ) : (
                    renderApplicationRows(pendingApplications.slice(0, 5))
                  )}
                </section>

                {/* Stores preview panel */}
                <section className="sa-panel">
                  <div className="sa-panel-heading">
                    <div>
                      <h2>
                        {lang === "hi" ? "हालिया पंजीकृत स्टोर" : "Recent registered stores"}
                      </h2>
                      <p>
                        {lang === "hi"
                          ? "Firebase से लाइव अपडेट किए गए स्टोर रिकॉर्ड।"
                          : "Live store records synced from Firebase."}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="sa-link-btn"
                      onClick={() => {
                        setStoreStatusFilter("all");
                        navigateTo("stores");
                      }}
                    >
                      {lang === "hi" ? "सभी स्टोर देखें" : "Manage all stores"}
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>

                  {storesError ? (
                    <div className="sa-modal-body">
                      <div className="sa-banner error" role="alert">
                        <AlertCircle size={18} aria-hidden="true" />
                        <div className="sa-banner-body">
                          <strong>{lang === "hi" ? "स्टोर लोड त्रुटि" : "Stores unavailable"}</strong>
                          {storesError}
                        </div>
                        <div className="sa-banner-actions">
                          <button
                            type="button"
                            className="sa-banner-btn"
                            onClick={() => navigateTo("system")}
                          >
                            {lang === "hi" ? "समाधान देखें" : "Fix guide"}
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
                      <strong>
                        {lang === "hi"
                          ? "अभी कोई स्टोर पंजीकृत नहीं है"
                          : "No stores registered yet"}
                      </strong>
                      <p>
                        {lang === "hi"
                          ? "आवेदन स्वीकृत करने के बाद स्टोर यहाँ दिखेंगे।"
                          : "Approved stores will appear here automatically."}
                      </p>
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
                    aria-label="Filter applications by status"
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
                        aria-label="Search applications"
                        placeholder={
                          lang === "hi"
                            ? "स्टोर, मालिक, ईमेल या शहर खोजें…"
                            : "Search store, owner, email or city…"
                        }
                        value={appSearch}
                        onChange={(e) => setAppSearch(e.target.value)}
                      />
                    </div>

                    <select
                      className="sa-select"
                      aria-label="Sort applications"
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
                    <strong>
                      {lang === "hi"
                        ? "कोई मेल खाने वाला आवेदन नहीं मिला"
                        : "No matching applications"}
                    </strong>
                    <p>
                      {lang === "hi"
                        ? "दूसरा फ़िल्टर या खोज शब्द आज़माएँ।"
                        : "Try a different filter or clear the search box."}
                    </p>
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
                    aria-label="Filter stores by status"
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
                        aria-label="Search registered stores"
                        placeholder={
                          lang === "hi"
                            ? "स्टोर, मालिक, ईमेल या आईडी खोजें…"
                            : "Search store, owner, email or ID…"
                        }
                        value={storeSearch}
                        onChange={(e) => setStoreSearch(e.target.value)}
                      />
                    </div>

                    <select
                      className="sa-select"
                      aria-label="Sort stores"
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
                        ? lang === "hi"
                          ? "अभी कोई स्टोर पंजीकृत नहीं है"
                          : "No stores registered yet"
                        : lang === "hi"
                          ? "कोई मेल खाने वाला स्टोर नहीं मिला"
                          : "No matching stores found"}
                    </strong>
                    <p>
                      {stores.length === 0
                        ? lang === "hi"
                          ? "आवेदन स्वीकृत होने पर स्टोर यहाँ जुड़ेंगे।"
                          : "Approved store applications will appear here."
                        : lang === "hi"
                          ? "दूसरा खोज शब्द या फ़िल्टर आज़माएँ।"
                          : "Try another search term or status filter."}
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
                        <h2>{lang === "hi" ? "एडमिन सत्र" : "Admin session"}</h2>
                        <p>
                          {lang === "hi"
                            ? "वर्तमान लॉग-इन खाता विवरण।"
                            : "Signed-in platform administrator details."}
                        </p>
                      </div>
                    </div>
                    <dl className="sa-info-list">
                      <div className="sa-info-row">
                        <dt>{lang === "hi" ? "ईमेल" : "Email"}</dt>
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
                              label="Admin UID"
                            />
                          </span>
                        </dd>
                      </div>
                      <div className="sa-info-row">
                        <dt>{lang === "hi" ? "भूमिका" : "Role"}</dt>
                        <dd>Super Admin</dd>
                      </div>
                      <div className="sa-info-row">
                        <dt>{lang === "hi" ? "कनेक्शन" : "Network"}</dt>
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
                        <h2>{lang === "hi" ? "लाइव डेटा कनेक्शन" : "Firestore listeners"}</h2>
                        <p>
                          {lang === "hi"
                            ? "रीयल-टाइम कलेक्शन एक्सेस स्थिति।"
                            : "Real-time access status for admin collections."}
                        </p>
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
                        <dt>{lang === "hi" ? "थीम" : "Theme"}</dt>
                        <dd style={{ textTransform: "capitalize" }}>{themePreference}</dd>
                      </div>
                      <div className="sa-info-row">
                        <dt>{lang === "hi" ? "भाषा" : "Language"}</dt>
                        <dd>{lang === "hi" ? "हिंदी" : "English"}</dd>
                      </div>
                    </dl>
                  </section>
                </div>

                {hasPermissionIssue && (
                  <section className="sa-panel">
                    <div className="sa-panel-heading">
                      <div>
                        <h2>
                          {lang === "hi"
                            ? "Permission denied कैसे ठीक करें"
                            : "How to fix permission-denied errors"}
                        </h2>
                        <p>
                          {lang === "hi"
                            ? "Firebase Console में ये दो जाँच करें:"
                            : "Complete these two steps in your Firebase project:"}
                        </p>
                      </div>
                    </div>
                    <ol className="sa-steps">
                      <li>
                        {lang === "hi" ? (
                          <>
                            नवीनतम <code>firestore.rules</code> प्रकाशित करें:{" "}
                            <code>firebase deploy --only firestore:rules</code> या Firebase Console → Firestore Database → Rules → Publish।
                          </>
                        ) : (
                          <>
                            Publish the latest <code>firestore.rules</code> via{" "}
                            <code>firebase deploy --only firestore:rules</code> or Firebase Console → Firestore Database → Rules → Publish.
                          </>
                        )}
                      </li>
                      <li>
                        {lang === "hi" ? (
                          <>
                            Firestore Data में पुष्टि करें कि <code>platformAdmins/{adminUid}</code> दस्तावेज़ मौजूद है और उसमें <code>status: "active"</code> है।
                          </>
                        ) : (
                          <>
                            Confirm <code>platformAdmins/{adminUid}</code> exists in Firestore Data with <code>status: "active"</code>, then refresh this page.
                          </>
                        )}
                      </li>
                    </ol>
                  </section>
                )}

                <section className="sa-panel">
                  <div className="sa-panel-heading">
                    <div>
                      <h2>{lang === "hi" ? "दिखावट और सत्र" : "Preferences & session"}</h2>
                      <p>
                        {lang === "hi"
                          ? "सभी डिवाइस पर तुरंत लागू होता है।"
                          : "Theme and language preferences apply instantly across devices."}
                      </p>
                    </div>
                  </div>
                  <div className="sa-modal-body" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className={`sa-btn${themePreference === "light" ? " primary" : ""}`}
                      onClick={() => handleThemeChange("light")}
                    >
                      <Sun size={15} aria-hidden="true" />
                      Light
                    </button>
                    <button
                      type="button"
                      className={`sa-btn${themePreference === "dark" ? " primary" : ""}`}
                      onClick={() => handleThemeChange("dark")}
                    >
                      <Moon size={15} aria-hidden="true" />
                      Dark
                    </button>
                    <button
                      type="button"
                      className={`sa-btn${themePreference === "system" ? " primary" : ""}`}
                      onClick={() => handleThemeChange("system")}
                    >
                      <Monitor size={15} aria-hidden="true" />
                      System
                    </button>
                    <button type="button" className="sa-btn" onClick={handleToggleLang}>
                      <Languages size={15} aria-hidden="true" />
                      {lang === "en" ? "Switch to हिंदी" : "Switch to English"}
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
              <span>© 2026 Smart Medical Store</span>
              <span>{labels.tagline}</span>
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
                <p>
                  {lang === "hi"
                    ? "पंजीकृत स्टोर विवरण"
                    : "Registered store details"}
                </p>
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
                  <dt>{lang === "hi" ? "स्थिति" : "Status"}</dt>
                  <dd>
                    <span className={`sa-status-text ${selectedStore.status}`}>
                      {statusTextLabel(selectedStore.status)}
                    </span>
                  </dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{lang === "hi" ? "पंजीकरण तिथि" : "Registration date"}</dt>
                  <dd>{formatDate(selectedStore.createdAt, lang)}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{lang === "hi" ? "स्टोर आईडी" : "Store ID"}</dt>
                  <dd>
                    <span>{selectedStore.id}</span>
                    <CopyIdButton
                      value={selectedStore.id}
                      copiedKey={copiedKey}
                      onCopy={(txt) => void copyToClipboard(txt)}
                      label="Store ID"
                    />
                  </dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{lang === "hi" ? "मालिक का नाम" : "Owner name"}</dt>
                  <dd>{selectedStore.ownerName || "—"}</dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{lang === "hi" ? "फ़ोन" : "Owner phone"}</dt>
                  <dd>{selectedStore.ownerPhone || "—"}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{lang === "hi" ? "मालिक का ईमेल" : "Owner email"}</dt>
                  <dd>{selectedStore.ownerEmail || "—"}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{lang === "hi" ? "मालिक UID" : "Owner UID"}</dt>
                  <dd>
                    <span>{selectedStore.ownerId || "—"}</span>
                    <CopyIdButton
                      value={selectedStore.ownerId}
                      copiedKey={copiedKey}
                      onCopy={(txt) => void copyToClipboard(txt)}
                      label="Owner UID"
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
                <p>
                  {lang === "hi"
                    ? "स्टोर पंजीकरण आवेदन विवरण"
                    : "Store registration application"}
                </p>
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
                  <dt>{lang === "hi" ? "स्थिति" : "Status"}</dt>
                  <dd>
                    <span className={`sa-status-text ${selectedApplication.status}`}>
                      {statusTextLabel(selectedApplication.status)}
                    </span>
                  </dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{lang === "hi" ? "आवेदन तिथि" : "Submitted"}</dt>
                  <dd>{formatDate(selectedApplication.createdAt, lang)}</dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{lang === "hi" ? "मालिक" : "Owner"}</dt>
                  <dd>{selectedApplication.ownerName}</dd>
                </div>
                <div className="sa-detail-item">
                  <dt>{lang === "hi" ? "फ़ोन" : "Phone"}</dt>
                  <dd>{selectedApplication.phone}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{lang === "hi" ? "ईमेल" : "Email"}</dt>
                  <dd>{selectedApplication.ownerEmail}</dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{lang === "hi" ? "पता" : "Address"}</dt>
                  <dd>
                    {selectedApplication.address}, {selectedApplication.city},{" "}
                    {selectedApplication.state} – {selectedApplication.postalCode}
                  </dd>
                </div>
                <div className="sa-detail-item full">
                  <dt>{lang === "hi" ? "आवेदन आईडी / UID" : "Application ID / UID"}</dt>
                  <dd>
                    <span>{selectedApplication.id}</span>
                    <CopyIdButton
                      value={selectedApplication.id}
                      copiedKey={copiedKey}
                      onCopy={(txt) => void copyToClipboard(txt)}
                      label="Application ID"
                    />
                  </dd>
                </div>
                {selectedApplication.tenantId && (
                  <div className="sa-detail-item full">
                    <dt>{lang === "hi" ? "स्टोर आईडी" : "Linked Store ID"}</dt>
                    <dd>
                      <span>{selectedApplication.tenantId}</span>
                      <CopyIdButton
                        value={selectedApplication.tenantId}
                        copiedKey={copiedKey}
                        onCopy={(txt) => void copyToClipboard(txt)}
                        label="Store ID"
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
                  {confirmAction.kind === "approve" &&
                    (lang === "hi" ? "आवेदन स्वीकृत करें?" : "Approve store application?")}
                  {confirmAction.kind === "reject" &&
                    (lang === "hi" ? "आवेदन अस्वीकार करें?" : "Reject store application?")}
                  {confirmAction.kind === "suspend" &&
                    (lang === "hi" ? "स्टोर निलंबित करें?" : "Suspend store access?")}
                  {confirmAction.kind === "activate" &&
                    (lang === "hi" ? "स्टोर सक्रिय करें?" : "Activate store access?")}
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
                  (lang === "hi"
                    ? `क्या आप "${confirmAction.application.storeName}" (${confirmAction.application.ownerName}) को स्वीकृत करना चाहते हैं?`
                    : `Approve "${confirmAction.application.storeName}" owned by ${confirmAction.application.ownerName}?`)}
                {confirmAction.kind === "reject" &&
                  (lang === "hi"
                    ? `क्या आप "${confirmAction.application.storeName}" का आवेदन अस्वीकार करना चाहते हैं?`
                    : `Reject the registration application from "${confirmAction.application.storeName}"?`)}
                {confirmAction.kind === "suspend" &&
                  (lang === "hi"
                    ? `क्या आप "${confirmAction.store.name}" को निलंबित करना चाहते हैं?`
                    : `Suspend access for "${confirmAction.store.name}"?`)}
                {confirmAction.kind === "activate" &&
                  (lang === "hi"
                    ? `क्या आप "${confirmAction.store.name}" को पुनः सक्रिय करना चाहते हैं?`
                    : `Restore active access for "${confirmAction.store.name}"?`)}
              </p>
              <p className="sa-confirm-note">
                {confirmAction.kind === "approve" &&
                  (lang === "hi"
                    ? "यह नया स्टोर टेनेंट बनाएगा और मालिक का खाता सक्रिय करेगा।"
                    : "This atomically creates the store tenant, assigns owner access, and activates the user profile.")}
                {confirmAction.kind === "reject" &&
                  (lang === "hi"
                    ? "आवेदक का खाता अस्वीकृत के रूप में चिह्नित किया जाएगा।"
                    : "The applicant's pending account will be marked rejected.")}
                {confirmAction.kind === "suspend" &&
                  (lang === "hi"
                    ? "जब तक आप इसे पुनः सक्रिय नहीं करते, इस स्टोर के सभी सदस्य लॉग-इन नहीं कर पाएंगे।"
                    : "All members of this store will see the suspended screen until reactivated.")}
                {confirmAction.kind === "activate" &&
                  (lang === "hi"
                    ? "सक्रिय सदस्य तुरंत अपने स्टोर कार्यक्षेत्र में प्रवेश कर पाएंगे।"
                    : "Active members will regain access to their store workspace immediately.")}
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
                  ? lang === "hi"
                    ? "प्रोसेस हो रहा है…"
                    : "Processing…"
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
