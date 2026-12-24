
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Building2,
  RefreshCw,
  ShieldCheck,
  Store,
  Users,
  AlertCircle,
  LogOut,
  CheckCircle2,
  XCircle,
  Clock,
} from "lucide-react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
} from "firebase/firestore";
import { signOut } from "firebase/auth";

import { firestore, auth } from "../database/cloud/firebase";
import {
  getStoreApplications,
  approveStoreApplication,
  rejectStoreApplication,
} from "../database/cloud/storeApplicationAdmin";
import { updateStoreStatus } from "../database/cloud/storeManagement";
import type { StoreApplication } from "../types/domain";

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

type StoreStatus = "active" | "suspended";

function formatDate(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) {
    return "Not available";
  }

  return new Date(timestamp).toLocaleDateString();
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

      if (ownerId) {
        try {
          const ownerSnapshot = await getDoc(
            doc(firestore!, "users", ownerId)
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
        } catch (error) {
          console.error("Unable to load owner profile:", error);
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
    })
  );

  return records.sort(
    (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)
  );
}

export default function SuperAdminDashboard() {
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [applications, setApplications] = useState<StoreApplication[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [processingId, setProcessingId] = useState("");

  const [selectedStore, setSelectedStore] = useState<StoreItem | null>(null);
  const [storeSearch, setStoreSearch] = useState("");
  const [storeStatusFilter, setStoreStatusFilter] = useState("all");

  // Manual refresh: fetch the latest platform records.
  const loadData = useCallback(async () => {
    if (!firestore) {
      setError("Firebase database is not configured.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const [storeRecords, applicationRecords] = await Promise.all([
        loadStoreRecords(),
        getStoreApplications(),
      ]);

      applicationRecords.sort(
        (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)
      );

      setStores(storeRecords);
      setApplications(applicationRecords);

      setSelectedStore((current) =>
        current
          ? storeRecords.find((store) => store.id === current.id) ?? null
          : null
      );
    } catch (err) {
      console.error("Unable to load platform data:", err);

      setError(
        "Platform data could not be loaded. Check your connection and Firestore permissions."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Live Firestore listeners.
  useEffect(() => {
    if (!firestore) {
      setError("Firebase database is not configured.");
      setLoading(false);
      return;
    }

    let storesReady = false;
    let applicationsReady = false;
    let isMounted = true;

    const updateInitialLoading = () => {
      if (isMounted && storesReady && applicationsReady) {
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
                typeof data.ownerId === "string"
                  ? data.ownerId
                  : undefined;

              let ownerName: string | undefined;
              let ownerEmail: string | undefined;
              let ownerPhone: string | undefined;

              if (ownerId) {
                try {
                  const ownerSnapshot = await getDoc(
                    doc(firestore!, "users", ownerId)
                  );

                  if (ownerSnapshot.exists()) {
                    const owner = ownerSnapshot.data();

                    ownerName =
                      typeof owner.name === "string"
                        ? owner.name
                        : undefined;

                    ownerEmail =
                      typeof owner.email === "string"
                        ? owner.email
                        : undefined;

                    ownerPhone =
                      typeof owner.phone === "string"
                        ? owner.phone
                        : undefined;
                  }
                } catch (ownerError) {
                  console.error(
                    "Unable to load owner profile:",
                    ownerError
                  );
                }
              }

              return {
                id: item.id,
                name:
                  typeof data.name === "string"
                    ? data.name
                    : "Unnamed store",
                status:
                  typeof data.status === "string"
                    ? data.status
                    : "unknown",
                ownerId,
                ownerName,
                ownerEmail,
                ownerPhone,
                createdAt:
                  typeof data.createdAt === "number"
                    ? data.createdAt
                    : undefined,
              };
            })
          );

          if (!isMounted) return;

          records.sort(
            (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)
          );

          setStores(records);

          setSelectedStore((current) =>
            current
              ? records.find((store) => store.id === current.id) ?? null
              : null
          );

          storesReady = true;
          updateInitialLoading();
        } catch (err) {
          console.error("Live store update failed:", err);

          if (isMounted) {
            setError("Unable to receive live store updates.");
            setLoading(false);
          }
        }
      },
      (err) => {
        console.error("Store listener failed:", err);

        if (isMounted) {
          setError(
            "Store data could not be loaded. Check Firestore permissions."
          );
          setLoading(false);
        }
      }
    );

    const unsubscribeApplications = onSnapshot(
      collection(firestore, "storeApplications"),
      (snapshot) => {
        const records = snapshot.docs.map(
          (item) =>
            ({
              ...item.data(),
              id: item.id,
            }) as StoreApplication
        );

        records.sort(
          (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)
        );

        if (!isMounted) return;

        setApplications(records);

        applicationsReady = true;
        updateInitialLoading();
      },
      (err) => {
        console.error("Application listener failed:", err);

        if (isMounted) {
          setError(
            "Application data could not be loaded. Check Firestore permissions."
          );
          setLoading(false);
        }
      }
    );

    return () => {
      isMounted = false;
      unsubscribeStores();
      unsubscribeApplications();
    };
  }, []);

  const handleApproval = async (
    application: StoreApplication,
    action: "approve" | "reject"
  ) => {
    if (processingId) return;

    if (
      action === "reject" &&
      !window.confirm(
        `Reject the application from ${application.storeName}?`
      )
    ) {
      return;
    }

    setProcessingId(application.id);
    setActionError("");

    try {
      if (action === "approve") {
        await approveStoreApplication(application);
      } else {
        await rejectStoreApplication(application);
      }

      // Live listeners will update the dashboard automatically.
      // Refresh also verifies the latest owner/store details.
      await loadData();
    } catch (err) {
      console.error("Application action failed:", err);

      setActionError(
        action === "approve"
          ? "Approval failed. Check Firestore permissions and application data."
          : "Rejection failed. Please try again."
      );
    } finally {
      setProcessingId("");
    }
  };

  const handleStoreStatus = async (
    store: StoreItem,
    status: StoreStatus
  ) => {
    if (processingId) return;

    const action = status === "suspended" ? "suspend" : "activate";

    if (
      !window.confirm(
        `Are you sure you want to ${action} ${store.name}?`
      )
    ) {
      return;
    }

    setProcessingId(store.id);
    setActionError("");

    try {
      await updateStoreStatus(store.id, status);

      setSelectedStore((current) =>
        current?.id === store.id
          ? { ...current, status }
          : current
      );

      await loadData();
    } catch (err) {
      console.error("Store status update failed:", err);

      setActionError(
        "Store status update failed. Check Firestore permissions."
      );
    } finally {
      setProcessingId("");
    }
  };

  const filteredStores = stores.filter((store) => {
    const search = storeSearch.trim().toLowerCase();

    const matchesSearch =
      !search ||
      store.name.toLowerCase().includes(search) ||
      store.id.toLowerCase().includes(search) ||
      (store.ownerId || "").toLowerCase().includes(search) ||
      (store.ownerName || "").toLowerCase().includes(search) ||
      (store.ownerEmail || "").toLowerCase().includes(search) ||
      (store.ownerPhone || "").toLowerCase().includes(search);

    const matchesStatus =
      storeStatusFilter === "all" ||
      store.status === storeStatusFilter;

    return matchesSearch && matchesStatus;
  });

  const pendingApplications = applications.filter(
    (application) => application.status === "pending"
  );

  const activeCount = stores.filter(
    (store) => store.status === "active"
  ).length;

  const suspendedCount = stores.filter(
    (store) => store.status === "suspended"
  ).length;

  return (
    <div className="sa-page">
      <aside className="sa-sidebar">
        <div className="sa-brand">
          <div className="sa-brand-icon">
            <ShieldCheck size={23} />
          </div>

          <div>
            <strong>Smart Medical</strong>
            <small>PLATFORM ADMIN</small>
          </div>
        </div>

        <div className="sa-nav-label">PLATFORM</div>

        <div className="sa-nav-item active">
          <Activity size={18} />
          Overview
        </div>

        <div className="sa-nav-item">
          <Building2 size={18} />
          Stores
        </div>

        <div className="sa-sidebar-bottom">
          <div className="sa-admin-profile">
            <div className="sa-admin-avatar">SA</div>

            <div>
              <strong>Super Admin</strong>
              <small>Platform administrator</small>
            </div>
          </div>

          <button
            className="sa-logout"
            onClick={() => {
              if (auth) void signOut(auth);
            }}
          >
            <LogOut size={17} />
            Sign out
          </button>
        </div>
      </aside>

      <main className="sa-main">
        <header className="sa-topbar">
          <div>
            <span>Platform</span>
            <b>/</b>
            Overview
          </div>

          <span className="sa-secure">
            <ShieldCheck size={15} />
            Secure admin session
          </span>
        </header>

        <div className="sa-content">
          <section className="sa-heading">
            <div>
              <span className="sa-eyebrow">
                PLATFORM CONTROL CENTER
              </span>

              <h1>Platform overview</h1>

              <p>
                Monitor and manage registered medical stores across the
                platform.
              </p>
            </div>

            <button
              className="sa-refresh"
              onClick={() => void loadData()}
              disabled={loading || Boolean(processingId)}
            >
              <RefreshCw
                size={16}
                className={loading ? "sa-spinning" : ""}
              />
              Refresh data
            </button>
          </section>

          <section className="sa-stats">
            <article className="sa-stat">
              <div className="sa-stat-icon blue">
                <Store size={20} />
              </div>

              <span>Total stores</span>
              <strong>{loading ? "—" : stores.length}</strong>
              <small>Registered store records</small>
            </article>

            <article className="sa-stat">
              <div className="sa-stat-icon green">
                <Activity size={20} />
              </div>

              <span>Active stores</span>
              <strong>{loading ? "—" : activeCount}</strong>
              <small>Stores marked active</small>
            </article>

            <article className="sa-stat">
              <div className="sa-stat-icon amber">
                <AlertCircle size={20} />
              </div>

              <span>Suspended stores</span>
              <strong>{loading ? "—" : suspendedCount}</strong>
              <small>Stores marked suspended</small>
            </article>

            <article className="sa-stat">
              <div className="sa-stat-icon purple">
                <Users size={20} />
              </div>

              <span>Pending applications</span>
              <strong>
                {loading ? "—" : pendingApplications.length}
              </strong>
              <small>Awaiting admin review</small>
            </article>
          </section>

          {error && (
            <div className="sa-error">
              <AlertCircle size={19} />
              <span>{error}</span>

              <button onClick={() => void loadData()}>
                Retry
              </button>
            </div>
          )}

          {actionError && (
            <div className="sa-error">
              <AlertCircle size={19} />
              <span>{actionError}</span>

              <button onClick={() => setActionError("")}>
                Dismiss
              </button>
            </div>
          )}

          <section className="sa-panel">
            <div className="sa-panel-heading">
              <div>
                <h2>Pending store applications</h2>
                <p>
                  Review store registration requests before granting access.
                </p>
              </div>

              <span className="sa-count">
                {loading
                  ? "Loading..."
                  : `${pendingApplications.length} pending`}
              </span>
            </div>

            {loading && (
              <div className="sa-empty">
                Loading applications...
              </div>
            )}

            {!loading && !error && pendingApplications.length === 0 && (
              <div className="sa-empty">
                <div className="sa-empty-icon">
                  <CheckCircle2 size={25} />
                </div>

                <strong>No pending applications</strong>

                <p>
                  New store registration requests will appear here.
                </p>
              </div>
            )}

            {!loading && !error && pendingApplications.length > 0 && (
              <div className="sa-table-wrap">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>Store details</th>
                      <th>Owner</th>
                      <th>Contact</th>
                      <th>Location</th>
                      <th>Submitted</th>
                      <th>Actions</th>
                    </tr>
                  </thead>

                  <tbody>
                    {pendingApplications.map((application) => (
                      <tr key={application.id}>
                        <td>
                          <strong>{application.storeName}</strong>
                          <br />
                          <small>{application.id}</small>
                        </td>

                        <td>
                          <strong>{application.ownerName}</strong>
                          <br />
                          <small>{application.ownerEmail}</small>
                        </td>

                        <td>{application.phone}</td>

                        <td>
                          {application.city}, {application.state}
                          <br />
                          <small>{application.postalCode}</small>
                        </td>

                        <td>{formatDate(application.createdAt)}</td>

                        <td>
                          <div className="sa-application-actions">
                            <button
                              className="sa-approve-btn"
                              disabled={Boolean(processingId)}
                              onClick={() =>
                                void handleApproval(
                                  application,
                                  "approve"
                                )
                              }
                            >
                              <CheckCircle2 size={15} />

                              {processingId === application.id
                                ? "Processing..."
                                : "Approve"}
                            </button>

                            <button
                              className="sa-reject-btn"
                              disabled={Boolean(processingId)}
                              onClick={() =>
                                void handleApproval(
                                  application,
                                  "reject"
                                )
                              }
                            >
                              <XCircle size={15} />
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="sa-panel">
            <div className="sa-panel-heading">
              <div>
                <h2>Registered stores</h2>
                <p>
                  Store records retrieved from your Firebase project.
                </p>
              </div>

              <span className="sa-count">
                {loading
                  ? "Loading..."
                  : `${filteredStores.length} of ${stores.length} stores`}
              </span>
            </div>

            <div className="sa-store-filters">
              <input
                type="search"
                aria-label="Search registered stores"
                placeholder="Search store, owner, email or ID..."
                value={storeSearch}
                onChange={(event) =>
                  setStoreSearch(event.target.value)
                }
              />

              <select
                aria-label="Filter stores by status"
                value={storeStatusFilter}
                onChange={(event) =>
                  setStoreStatusFilter(event.target.value)
                }
              >
                <option value="all">All stores</option>
                <option value="active">Active stores</option>
                <option value="suspended">Suspended stores</option>
              </select>
            </div>

            {!loading && !error && stores.length === 0 && (
              <div className="sa-empty">
                <div className="sa-empty-icon">
                  <Building2 size={25} />
                </div>

                <strong>No stores registered yet</strong>

                <p>Approved stores will appear here.</p>
              </div>
            )}

            {!loading && !error && stores.length > 0 && (
              <div className="sa-table-wrap">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>Store</th>
                      <th>Store ID</th>
                      <th>Owner ID</th>
                      <th>Status</th>
                      <th>Created</th>
                      <th>Actions</th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredStores.map((store) => (
                      <tr key={store.id}>
                        <td>
                          <strong>{store.name}</strong>
                        </td>

                        <td>
                          <code>{store.id}</code>
                        </td>

                        <td>
                          <code>
                            {store.ownerId || "Not available"}
                          </code>
                        </td>

                        <td>
                          <span className={`sa-status ${store.status}`}>
                            <i />
                            {store.status}
                          </span>
                        </td>

                        <td>{formatDate(store.createdAt)}</td>

                        <td>
                          <div className="sa-store-row-actions">
                            <button
                              className="sa-store-action details"
                              onClick={() => setSelectedStore(store)}
                            >
                              View Details
                            </button>

                            {store.status === "active" ? (
                              <button
                                className="sa-reject-btn"
                                disabled={Boolean(processingId)}
                                onClick={() =>
                                  void handleStoreStatus(
                                    store,
                                    "suspended"
                                  )
                                }
                              >
                                {processingId === store.id
                                  ? "Processing..."
                                  : "Suspend"}
                              </button>
                            ) : (
                              <button
                                className="sa-approve-btn"
                                disabled={Boolean(processingId)}
                                onClick={() =>
                                  void handleStoreStatus(
                                    store,
                                    "active"
                                  )
                                }
                              >
                                {processingId === store.id
                                  ? "Processing..."
                                  : "Activate"}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!loading &&
              !error &&
              stores.length > 0 &&
              filteredStores.length === 0 && (
                <div className="sa-empty">
                  <strong>No matching stores found</strong>
                  <p>
                    Try another search term or change the status filter.
                  </p>
                </div>
              )}
          </section>

          {selectedStore && (
            <section className="sa-panel sa-store-details">
              <div className="sa-panel-heading">
                <div>
                  <h2>Store Details</h2>
                  <p>Registered store information</p>
                </div>

                <button
                  className="sa-store-action details"
                  onClick={() => setSelectedStore(null)}
                >
                  Close
                </button>
              </div>

              <div className="sa-store-detail-grid">
                <div>
                  <span>Store Name</span>
                  <strong>{selectedStore.name}</strong>
                </div>

                <div>
                  <span>Store ID</span>
                  <strong>{selectedStore.id}</strong>
                </div>

                <div>
                  <span>Owner ID</span>
                  <strong>
                    {selectedStore.ownerId || "Not available"}
                  </strong>
                </div>

                <div>
                  <span>Owner Name</span>
                  <strong>
                    {selectedStore.ownerName || "Not available"}
                  </strong>
                </div>

                <div>
                  <span>Owner Email</span>
                  <strong>
                    {selectedStore.ownerEmail || "Not available"}
                  </strong>
                </div>

                <div>
                  <span>Owner Phone</span>
                  <strong>
                    {selectedStore.ownerPhone || "Not available"}
                  </strong>
                </div>

                <div>
                  <span>Account Status</span>
                  <strong>{selectedStore.status}</strong>
                </div>

                <div>
                  <span>Registration Date</span>
                  <strong>{formatDate(selectedStore.createdAt)}</strong>
                </div>
              </div>
            </section>
          )}

          <div className="sa-notice">
            <Clock size={19} />

            <div>
              <strong>Secure application review</strong>

              <p>
                Only an active platform administrator can approve or reject
                registration requests. Store access is granted after
                approval.
              </p>
            </div>
          </div>

          <footer className="sa-footer">
            © 2026 Smart Medical Store
            <span>Platform administration</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
