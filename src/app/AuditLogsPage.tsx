
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";

import { useStoreAccess } from "./storeAccessContext";
import { canAccessPage } from "./permissions";
import { getAuditLogs } from "../database/local/auditService";
import type { AuditLogRecord } from "../types/domain";
import { AUDIT_LOGS_DICT } from "../utils/i18nCore";
import { formatIstDateKey } from "../utils/format";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import "./AuditLogsPage.css";

export default function AuditLogsPage() {
  const { access } = useStoreAccess();
  const { lang, tx } = useModuleT(AUDIT_LOGS_DICT);

  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [entityFilter, setEntityFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const canView = canAccessPage(access.role, "Audit Logs");

  const loadLogs = useCallback(async () => {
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
        logAndLocalizeError("AuditLogsPage.load", err, lang, tx("errLoad"))
      );
    } finally {
      setLoading(false);
    }
  }, [access.tenantId, canView, lang, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadLogs();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadLogs]);

  const actionOptions = useMemo(
    () => Array.from(new Set(logs.map((l) => l.action))).sort(),
    [logs],
  );
  const entityOptions = useMemo(
    () => Array.from(new Set(logs.map((l) => l.entity))).sort(),
    [logs],
  );

  const hasActiveFilters = Boolean(
    search.trim() || actionFilter !== "all" || entityFilter !== "all" || fromDate || toDate,
  );

  function clearFilters() {
    setSearch("");
    setActionFilter("all");
    setEntityFilter("all");
    setFromDate("");
    setToDate("");
  }

  const filteredLogs = useMemo(() => {
    const term = search.trim().toLowerCase();

    return logs.filter((log) => {
      if (actionFilter !== "all" && log.action !== actionFilter) return false;
      if (entityFilter !== "all" && log.entity !== entityFilter) return false;
      if (fromDate || toDate) {
        const key = formatIstDateKey(new Date(log.createdAt));
        if (fromDate && key < fromDate) return false;
        if (toDate && key > toDate) return false;
      }
      if (!term) return true;

      return [
        log.description,
        log.entity,
        log.action,
        log.performedByName,
        log.performedBy,
        log.entityId,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [logs, search, actionFilter, entityFilter, fromDate, toDate]);

  if (!canView) {
    return (
      <section className="audit-page">
        <div className="audit-empty">
          <ShieldCheck size={34} />
          <h2>{tx("accessRestricted")}</h2>
          <p>{tx("accessRestrictedDesc")}</p>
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
            {tx("eyebrow")}
          </div>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        <button
          type="button"
          className="audit-refresh"
          onClick={() => void loadLogs()}
          disabled={loading}
        >
          <RefreshCw size={16} />
          {tx("refresh")}
        </button>
      </div>

      <div className="audit-summary">
        <div className="audit-summary-icon">
          <Activity size={21} />
        </div>
        <div>
          <span>{tx("totalActivities")}</span>
          <strong>{logs.length}</strong>
        </div>
      </div>

      <div className="audit-toolbar">
        <div className="audit-search">
          <Search size={17} />
          <input
            aria-label={tx("searchPlaceholder")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={tx("searchPlaceholder")}
          />
        </div>

        <span className="audit-result-count">
          {tx("filteredCount", {
            shown: filteredLogs.length,
            total: logs.length,
          })}
        </span>
      </div>

      <div className="sms-filter-bar">
        <select
          aria-label={tx("filterAllActions")}
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
        >
          <option value="all">{tx("filterAllActions")}</option>
          {actionOptions.map((action) => (
            <option key={action} value={action}>
              {action.replaceAll("_", " ")}
            </option>
          ))}
        </select>

        <select
          aria-label={tx("filterAllEntities")}
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
        >
          <option value="all">{tx("filterAllEntities")}</option>
          {entityOptions.map((entity) => (
            <option key={entity} value={entity}>
              {entity.replaceAll("_", " ")}
            </option>
          ))}
        </select>

        <input
          type="date"
          aria-label={tx("filterFromDate")}
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
        />
        <input
          type="date"
          aria-label={tx("filterToDate")}
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
        />

        {hasActiveFilters && (
          <button
            type="button"
            className="sms-filter-clear"
            onClick={clearFilters}
          >
            {tx("clearFilters")}
          </button>
        )}
      </div>

      {error && (
        <div className="audit-error" role="alert">
          <AlertCircle size={18} />
          {error}
        </div>
      )}

      {loading ? (
        <div className="audit-empty">
          <RefreshCw className="audit-loading-icon" size={25} />
          <p>{tx("loading")}</p>
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="audit-empty">
          <Activity size={32} />
          <h3>{tx("emptyTitle")}</h3>
          <p>
            {hasActiveFilters
              ? tx("emptySearch")
              : tx("emptyDefault")}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              className="sms-filter-clear"
              onClick={clearFilters}
            >
              {tx("clearFilters")}
            </button>
          )}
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
                    {new Date(log.createdAt).toLocaleString(
                      lang === "hi" ? "hi-IN" : "en-IN",
                      {
                        dateStyle: "medium",
                        timeStyle: "short",
                      },
                    )}
                  </span>
                </div>

                {log.metadata && (
                  <details className="audit-details">
                    <summary>{tx("viewDetails")}</summary>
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
