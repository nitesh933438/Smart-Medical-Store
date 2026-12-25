
import {
  Boxes,
  Building2,
  ChartNoAxesCombined,
  DatabaseBackup,
  ChevronDown,
  CircleHelp,
  History,
  LayoutDashboard,
  Menu,
  Moon,
  PackagePlus,
  Pill,
  ReceiptText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sun,
  Users,
  Wifi,
  WifiOff,
  RotateCcw,
  BookOpen,
} from "lucide-react";

import { useEffect, useState } from "react";

import AuthGate from "./AuthGate";
import { useStoreAccess } from "./AccessGate";
import SuperAdminDashboard from "./SuperAdminDashboard";

import { firebaseConfigured } from "../database/cloud/firebase";
import { getStoreSettings } from "../database/cloud/storeSettings";

import MedicinesPage from "./MedicinesPage";
import InventoryPage from "./InventoryPage";
import SalesPage from "./SalesPage";
import PurchasesPage from "./PurchasesPage";
import SuppliersPage from "./SuppliersPage";
import CustomersPage from "./CustomersPage";
import ReportsPage from "./ReportsPage";
import ExpensesPage from "./ExpensesPage";
import AuditLogsPage from "./AuditLogsPage";
import StaffPage from "./StaffPage";
import SettingsPage from "./SettingsPage";
import BackupRestorePage from "./BackupRestorePage";
import DashboardOverview from "./DashboardOverview";

import SalesReturnsPage from "./SalesReturnsPage";
import PurchaseReturnsPage from "./PurchaseReturnsPage";
import PaymentLedgerPage from "./PaymentLedgerPage";

import "./ExpensesPage.css";
import "./AuditLogsPage.css";
import "./StaffPage.css";
import "./SettingsPage.css";
import "./BackupRestorePage.css";
import "./ReturnsLedgerPage.css";

import {
  canAccessPage,
  canManagePage,
  type StorePage,
} from "./permissions";

type ThemePreference = "light" | "dark" | "system";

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
  { label: "Staff & Permissions", icon: ShieldCheck },
  { label: "Audit Logs", icon: History },
  { label: "Backup & Restore", icon: DatabaseBackup },
  { label: "Settings", icon: Settings },
];

const roleLabels: Record<string, string> = {
  owner: "Store Owner",
  manager: "Store Manager",
  pharmacist: "Pharmacist",
  cashier: "Cashier",
  accountant: "Accountant",
  staff: "Staff Member",
};

function readSavedTheme(): ThemePreference {
  try {
    const saved = localStorage.getItem("sms-auth-theme");

    if (
      saved === "light" ||
      saved === "dark" ||
      saved === "system"
    ) {
      return saved;
    }
  } catch {
    // Use system preference when local storage is unavailable.
  }

  return "system";
}

function Dashboard() {
  const { access } = useStoreAccess();

  const [themePreference, setThemePreference] =
    useState<ThemePreference>(readSavedTheme);

  const [systemDark, setSystemDark] = useState(() => {
    try {
      return (
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
      );
    } catch {
      return false;
    }
  });

  const dark =
    themePreference === "dark" ||
    (themePreference === "system" && systemDark);

  const [menuOpen, setMenuOpen] = useState(false);
  const [activePage, setActivePage] =
    useState<StorePage>("Overview");

  const [online, setOnline] = useState(
    typeof navigator !== "undefined"
      ? navigator.onLine
      : true
  );

  const visibleNav = nav.filter((item) =>
    canAccessPage(access.role, item.label)
  );

  useEffect(() => {
    if (!canAccessPage(access.role, activePage)) {
      setActivePage("Overview");
    }
  }, [access.role, activePage]);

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

  // Operating system theme changes
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const media = window.matchMedia(
      "(prefers-color-scheme: dark)"
    );

    const updateTheme = () => {
      setSystemDark(media.matches);
    };

    updateTheme();
    media.addEventListener("change", updateTheme);

    return () => {
      media.removeEventListener("change", updateTheme);
    };
  }, []);

  // Theme changes from SettingsPage
  useEffect(() => {
    const handleThemeChange = (event: Event) => {
      const customEvent =
        event as CustomEvent<ThemePreference>;

      const nextTheme = customEvent.detail;

      if (
        nextTheme !== "light" &&
        nextTheme !== "dark" &&
        nextTheme !== "system"
      ) {
        return;
      }

      setThemePreference(nextTheme);

      try {
        localStorage.setItem("sms-auth-theme", nextTheme);
      } catch {
        // Theme remains active for this session.
      }
    };

    window.addEventListener(
      "sms-theme-change",
      handleThemeChange
    );

    return () => {
      window.removeEventListener(
        "sms-theme-change",
        handleThemeChange
      );
    };
  }, []);

  // Load saved store theme from Firestore
  useEffect(() => {
    if (!access.tenantId) return;

    let cancelled = false;

    async function loadTheme() {
      try {
        const settings = await getStoreSettings(
          access.tenantId!
        );

        if (!settings || cancelled) return;

        setThemePreference(settings.theme);

        try {
          localStorage.setItem(
            "sms-auth-theme",
            settings.theme
          );
        } catch {
          // Cloud preference is still applied.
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

  const today = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  const hour = new Date().getHours();

  const greeting =
    hour < 12
      ? "Good morning"
      : hour < 17
        ? "Good afternoon"
        : "Good evening";

  const storeName =
    access.tenantName || "My Medical Store";

  const role = access.role
    ? roleLabels[access.role] || "Store Member"
    : "Store Member";

  const activeNav = nav.find(
    (item) => item.label === activePage
  );

  const ActiveIcon =
    activeNav?.icon || LayoutDashboard;

  function openPage(page: StorePage) {
    if (!canAccessPage(access.role, page)) {
      setMenuOpen(false);
      return;
    }

    setActivePage(page);
    setMenuOpen(false);
  }

  function toggleTheme() {
    const nextTheme: ThemePreference =
      dark ? "light" : "dark";

    setThemePreference(nextTheme);

    try {
      localStorage.setItem(
        "sms-auth-theme",
        nextTheme
      );
    } catch {
      // Current session preference is updated.
    }

    window.dispatchEvent(
      new CustomEvent("sms-theme-change", {
        detail: nextTheme,
      })
    );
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
                  Welcome to {storeName}. Manage your
                  pharmacy workspace here.
                </p>
              </div>
            </section>

            <DashboardOverview
              tenantId={access.tenantId ?? ""}
            />

            <section className="section-grid">
              <article className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Quick actions</h2>
                    <p>
                      Open a store management module
                    </p>
                  </div>
                </div>

                <div className="quick-grid">
                  {canManagePage(access.role, "New Sale") && (
                    <button
                      type="button"
                      onClick={() => openPage("New Sale")}
                    >
                      <span className="quick-icon teal">
                        <ShoppingCart />
                      </span>
                      <b>Create a sale</b>
                      <small>Open sales workspace</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Medicines") && (
                    <button
                      type="button"
                      onClick={() => openPage("Medicines")}
                    >
                      <span className="quick-icon blue">
                        <PackagePlus />
                      </span>
                      <b>Add medicine</b>
                      <small>Open medicine catalog</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Purchases") && (
                    <button
                      type="button"
                      onClick={() => openPage("Purchases")}
                    >
                      <span className="quick-icon purple">
                        <Boxes />
                      </span>
                      <b>Record purchase</b>
                      <small>Open purchase workspace</small>
                    </button>
                  )}

                  {canManagePage(access.role, "Customers") && (
                    <button
                      type="button"
                      onClick={() => openPage("Customers")}
                    >
                      <span className="quick-icon amber">
                        <Users />
                      </span>
                      <b>Add customer</b>
                      <small>Open customer records</small>
                    </button>
                  )}
                </div>
              </article>

              <article className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Store health</h2>
                    <p>
                      Application connection status
                    </p>
                  </div>

                  <span className="status-pill">
                    <i /> Active
                  </span>
                </div>

                <div className="health-row">
                  <span>Application</span>
                  <b className="good">Running</b>
                </div>

                <div className="health-row">
                  <span>Network connection</span>
                  <b>
                    {online ? "Connected" : "Offline"}
                  </b>
                </div>

                <div className="health-row">
                  <span>Firebase configuration</span>
                  <b
                    className={
                      firebaseConfigured
                        ? "good"
                        : "pending"
                    }
                  >
                    {firebaseConfigured
                      ? "Configured"
                      : "Not configured"}
                  </b>
                </div>

                <div className="health-row">
                  <span>Store access</span>
                  <b className="good">Verified</b>
                </div>

                <div className="health-foot">
                  <ShieldCheck size={17} />
                  Store access is verified through the
                  access control layer.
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
        return <SalesReturnsPage />;

      case "Purchase Returns":
        return <PurchaseReturnsPage />;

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

      case "Staff & Permissions":
        return <StaffPage />;

      case "Audit Logs":
        return <AuditLogsPage />;

      case "Backup & Restore":
        return <BackupRestorePage />;

      case "Settings":
        return <SettingsPage />;

      default:
        return (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>{activePage}</h2>
                <p>{storeName}</p>
              </div>

              <span className="muted-tag">
                WORKSPACE
              </span>
            </div>

            <div className="empty-state">
              <div>
                <ActiveIcon size={25} />
              </div>

              <b>{activePage} workspace</b>

              <p>
                This module is not available yet.
              </p>
            </div>
          </section>
        );
    }
  }

  return (
    <div className={dark ? "app dark" : "app"}>
      <aside
        className={`sidebar ${menuOpen ? "open" : ""}`}
      >
        <div className="brand">
          <div className="brand-mark">
            <Pill size={21} />
          </div>

          <div>
            <b>Smart Medical</b>
            <small>STORE MANAGEMENT</small>
          </div>
        </div>

        <div className="store-switch">
          <div className="store-avatar">SM</div>

          <div className="store-name">
            <b>{storeName}</b>
            <small>{role}</small>
          </div>

          <ChevronDown size={16} />
        </div>

        <div className="nav-caption">
          WORKSPACE
        </div>

        <nav>
          {visibleNav.map(
            ({ label, icon: Icon }) => (
              <button
                key={label}
                type="button"
                className={`nav-link ${
                  activePage === label ? "active" : ""
                }`}
                onClick={() => openPage(label)}
              >
                <Icon size={18} />
                <span>{label}</span>
              </button>
            )
          )}
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <CircleHelp size={18} />

            <div>
              <b>Need help?</b>
              <small>Support & guidance</small>
            </div>
          </div>

          <div className="user-row">
            <div className="user-avatar">
              {role.charAt(0)}
            </div>

            <div>
              <b>{role}</b>
              <small>Verified workspace</small>
            </div>

            <Settings size={17} />
          </div>
        </div>
      </aside>

      {menuOpen && (
        <button
          type="button"
          aria-label="Close menu"
          className="scrim"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <main className="main">
        <header className="topbar">
          <button
            type="button"
            aria-label="Toggle menu"
            className="icon-btn mobile-menu"
            onClick={() =>
              setMenuOpen((value) => !value)
            }
          >
            <Menu />
          </button>

          <div className="crumb">
            Workspace <span>/</span> {activePage}
          </div>

          <div className="top-actions">
            <div
              className={`connection ${
                online ? "online" : "offline"
              }`}
            >
              {online ? (
                <Wifi size={15} />
              ) : (
                <WifiOff size={15} />
              )}

              <span>
                {online ? "Online" : "Offline"}
              </span>
            </div>

            <button
              type="button"
              className="icon-btn"
              aria-label="Toggle theme"
              title={`Current theme: ${themePreference}. Click to switch.`}
              onClick={toggleTheme}
            >
              {dark ? (
                <Sun size={18} />
              ) : (
                <Moon size={18} />
              )}
            </button>

            <div className="top-avatar">
              {role.charAt(0)}
            </div>
          </div>
        </header>

        <div className="content">
          {!canAccessPage(access.role, activePage) ? (
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <h2>Access Restricted</h2>
                  <p>
                    You do not have permission to open
                    this module.
                  </p>
                </div>
              </div>

              <div className="empty-state">
                <div>
                  <ShieldCheck size={25} />
                </div>

                <b>Permission required</b>

                <p>
                  Contact your store owner or
                  administrator if you need access
                  to this module.
                </p>
              </div>
            </section>
          ) : (
            renderActivePage()
          )}

          <footer>
            © {new Date().getFullYear()} Smart Medical Store
            <span>
              Built for independent pharmacies
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
}

function AuthenticatedRouter() {
  const { access } = useStoreAccess();

  if (access.isSuperAdmin) {
    return <SuperAdminDashboard />;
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
