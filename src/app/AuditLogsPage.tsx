
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import { getAuditLogs } from "../database/local/auditService";
import type { AuditLogRecord } from "../types/domain";
import "./AuditLogsPage.css";

export default function AuditLogsPage() {
  const { access } = useStoreAccess();

  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const canView =
    access.role === "owner" ||
    access.role === "manager" ||
    access.isSuperAdmin;

  async function loadLogs() {
    if (!access.tenantId || !canView) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const result = await getAuditLogs(access.tenantId, 500);
      setLogs(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Audit logs could not be loaded."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLogs();
  }, [access.tenantId, canView]);

  const filteredLogs = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return logs;

    return logs.filter((log) =>
      [
        log.description,
        log.entity,
        log.action,
        log.performedByName,
        log.performedBy,
        log.entityId,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term)
    );
  }, [logs, search]);

  if (!canView) {
    return (
      <section className="audit-page">
        <div className="audit-empty">
          <ShieldCheck size={34} />
          <h2>Access restricted</h2>
          <p>Only the store owner and manager can view audit logs.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="audit-page">
      <div className="audit-header">
        <div>
          <div className="audit-eyebrow">
            <ShieldCheck size={15} />
            SECURITY & ACTIVITY
          </div>
          <h1>Audit Logs</h1>
          <p>Track important activities performed in your store.</p>
        </div>

        <button
          type="button"
          className="audit-refresh"
          onClick={() => void loadLogs()}
          disabled={loading}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      <div className="audit-summary">
        <div className="audit-summary-icon">
          <Activity size={21} />
        </div>
        <div>
          <span>Total recorded activities</span>
          <strong>{logs.length}</strong>
        </div>
      </div>

      <div className="audit-toolbar">
        <div className="audit-search">
          <Search size={17} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search activity, user, action..."
          />
        </div>

        <span className="audit-result-count">
          {filteredLogs.length} records
        </span>
      </div>

      {error && (
        <div className="audit-error">
          <AlertCircle size={18} />
          {error}
        </div>
      )}

      {loading ? (
        <div className="audit-empty">
          <RefreshCw className="audit-loading-icon" size={25} />
          <p>Loading audit logs...</p>
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="audit-empty">
          <Activity size={32} />
          <h3>No activity found</h3>
          <p>
            {search
              ? "Try another search term."
              : "Recorded store activities will appear here."}
          </p>
        </div>
      ) : (
        <div className="audit-list">
          {filteredLogs.map((log) => (
            <article className="audit-item" key={log.id}>
              <div className={`audit-action-icon action-${log.action}`}>
                <Activity size={17} />
              </div>

              <div className="audit-item-content">
                <div className="audit-item-top">
                  <strong>{log.description}</strong>
                  <span className={`audit-action-badge action-${log.action}`}>
                    {log.action.replaceAll("_", " ")}
                  </span>
                </div>

                <div className="audit-item-meta">
                  <span>{log.performedByName}</span>
                  <span>{log.entity}</span>
                  <span>
                    {new Date(log.createdAt).toLocaleString("en-IN", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </span>
                </div>

                {log.metadata && (
                  <details className="audit-details">
                    <summary>View details</summary>
                    <pre>
                      {JSON.stringify(log.metadata, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
