import { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  Download,
  FileJson,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import { canManagePage } from "./permissions";
import {
  BACKUP_TABLES,
  createStoreBackup,
  exportCloudStoreBackup,
  restoreStoreBackupFromJson,
  validateAndPreviewStoreBackup,
  type BackupRestorePreview,
  type BackupTableName,
} from "../database/local/backupService";

import { formatLocalDateKey } from "../utils/format";

import "./BackupRestorePage.css";

const TABLE_LABELS: Record<BackupTableName, string> = {
  medicines: "Medicines",
  batches: "Batches",
  stockMovements: "Stock Movements",
  purchases: "Purchases",
  purchaseItems: "Purchase Items",
  suppliers: "Suppliers",
  customers: "Customers",
  sales: "Sales",
  saleItems: "Sale Items",
  expenses: "Expenses",
  auditLogs: "Audit Logs",
  syncQueue: "Offline Sync Queue",
  salesReturns: "Sales Returns",
  salesReturnItems: "Sales Return Items",
  purchaseReturns: "Purchase Returns",
  purchaseReturnItems: "Purchase Return Items",
  paymentLedger: "Payment Ledger",
  paymentAllocations: "Payment Allocations",
  drugLicences: "Drug Licences",
  prescriptions: "Prescriptions",
  restrictedRegister: "Restricted Register",
  gstNotes: "GST Credit/Debit Notes",
  accounts: "Chart of Accounts",
  journalEntries: "Journal Entries",
  reconciliations: "Bank Reconciliations",
  bankStatementLines: "Bank Statement Lines",
  reconciliationHistory: "Reconciliation History",
};

export default function BackupRestorePage() {
  const { access } = useStoreAccess();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loadingLocal, setLoadingLocal] = useState(false);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [validating, setValidating] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawJsonText, setRawJsonText] = useState("");
  const [preview, setPreview] = useState<BackupRestorePreview | null>(null);
  const [allowReplaceHistory, setAllowReplaceHistory] = useState(false);
  const [allowUnverifiedLegacyRestore, setAllowUnverifiedLegacyRestore] =
    useState(false);
  const [confirmRestoreChecked, setConfirmRestoreChecked] = useState(false);
  const [restoreCompleted, setRestoreCompleted] = useState(false);

  const canManage = canManagePage(access.role, "Backup & Restore");

  function triggerJsonDownload(payload: unknown, filenamePrefix: string) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `${filenamePrefix}-${formatLocalDateKey()}.json`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleDownloadBackup() {
    if (!access.tenantId) {
      setError("Store information is missing.");
      return;
    }

    setLoadingLocal(true);
    setError("");
    setMessage("");

    try {
      const backup = await createStoreBackup(access.tenantId);
      triggerJsonDownload(backup, "smart-medical-store-backup");
      setMessage(
        `Local backup v${backup.schemaVersion} downloaded (${backup.manifest?.totalRecords ?? 0} records, SHA-256 verified).`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to create backup.",
      );
    } finally {
      setLoadingLocal(false);
    }
  }

  async function handleDownloadCloudSnapshot() {
    if (!access.tenantId) {
      setError("Store information is missing.");
      return;
    }

    setLoadingCloud(true);
    setError("");
    setMessage("");

    try {
      const backup = await exportCloudStoreBackup(access.tenantId);
      triggerJsonDownload(backup, "smart-medical-cloud-snapshot");
      setMessage(
        `Cloud snapshot v${backup.schemaVersion} downloaded (${backup.manifest?.totalRecords ?? 0} records, SHA-256 verified).`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to export Cloud Firestore snapshot.",
      );
    } finally {
      setLoadingCloud(false);
    }
  }

  function resetSelectedBackup() {
    setSelectedFile(null);
    setRawJsonText("");
    setPreview(null);
    setAllowReplaceHistory(false);
    setAllowUnverifiedLegacyRestore(false);
    setConfirmRestoreChecked(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleFileSelection(file: File | undefined) {
    setError("");
    setMessage("");
    setRestoreCompleted(false);
    setPreview(null);
    setRawJsonText("");
    setAllowReplaceHistory(false);
    setAllowUnverifiedLegacyRestore(false);
    setConfirmRestoreChecked(false);

    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (!file.name.toLowerCase().endsWith(".json")) {
      setError("Please select a JSON backup file.");
      setSelectedFile(null);
      return;
    }

    if (!access.tenantId) {
      setError("Store information is missing.");
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
    setValidating(true);

    try {
      const jsonText = await file.text();
      const validationPreview = await validateAndPreviewStoreBackup(
        jsonText,
        access.tenantId,
      );
      setRawJsonText(jsonText);
      setPreview(validationPreview);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Backup validation failed. Select a valid store backup.",
      );
      setPreview(null);
      setRawJsonText("");
    } finally {
      setValidating(false);
    }
  }

  async function handleRestoreBackup() {
    if (!access.tenantId || !selectedFile || !rawJsonText || !preview) {
      setError("Please select and validate a backup file first.");
      return;
    }

    if (preview.checksumStatus === "mismatch") {
      setError(
        "Restore blocked: SHA-256 backup checksum verification failed.",
      );
      return;
    }

    if (
      preview.requiresHistoryReplacementConfirmation &&
      !allowReplaceHistory
    ) {
      setError(
        "Confirm history replacement explicitly before restoring a backup that omits newer immutable records.",
      );
      return;
    }

    if (
      preview.checksumStatus === "missing_legacy" &&
      !allowUnverifiedLegacyRestore
    ) {
      setError(
        "Confirm unverified legacy restore explicitly before restoring a schema v1–v4 backup without a SHA-256 checksum.",
      );
      return;
    }

    if (preview.pendingRecoveryCount > 0) {
      setError(
        "Reconcile pending cloud-committed restricted sales in New Sale before restoring a backup.",
      );
      return;
    }

    if (!confirmRestoreChecked) {
      setError("Please confirm that you want to replace local store records.");
      return;
    }

    setRestoring(true);
    setError("");
    setMessage("");

    try {
      const completed = await restoreStoreBackupFromJson(
        access.tenantId,
        rawJsonText,
        { allowReplaceHistory, allowUnverifiedLegacyRestore },
      );

      setMessage(
        `Backup restored cleanly (${completed.manifest.totalRecords} record(s), schema v${completed.sourceSchemaVersion}). Reload the application to refresh active workspaces.`,
      );

      setRestoreCompleted(true);
      resetSelectedBackup();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to restore backup.",
      );
    } finally {
      setRestoring(false);
    }
  }

  function handleReloadApplication() {
    window.location.reload();
  }

  const visiblePreviewTables = preview
    ? BACKUP_TABLES.filter(
        (table) =>
          (preview.incomingCounts[table] ?? 0) > 0 ||
          (preview.existingCounts[table] ?? 0) > 0,
      )
    : [];

  const restoreBlockedByChecksum = preview?.checksumStatus === "mismatch";
  const restoreBlockedByLegacy =
    preview?.checksumStatus === "missing_legacy" && !allowUnverifiedLegacyRestore;
  const restoreBlockedByPendingRecovery =
    (preview?.pendingRecoveryCount ?? 0) > 0;
  const restoreBlockedByHistory =
    Boolean(preview?.requiresHistoryReplacementConfirmation) &&
    !allowReplaceHistory;

  const canExecuteRestore =
    Boolean(preview) &&
    Boolean(rawJsonText) &&
    confirmRestoreChecked &&
    !restoreBlockedByChecksum &&
    !restoreBlockedByLegacy &&
    !restoreBlockedByPendingRecovery &&
    !restoreBlockedByHistory &&
    !validating &&
    !restoring &&
    canManage &&
    !restoreCompleted;

  return (
    <div className="backup-page">
      <div className="backup-heading">
        <div>
          <span className="backup-eyebrow">DATA MANAGEMENT</span>
          <h1>Backup & Restore</h1>
          <p>
            Export SHA-256 verified store backups, inspect restore diffs, and
            recover safely without losing immutable audit history.
          </p>
        </div>

        <div className="backup-heading-icon">
          <ShieldCheck size={27} />
        </div>
      </div>

      {message && (
        <div className="backup-alert backup-success">
          <CheckCircle2 size={19} />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="backup-alert backup-error" role="alert">
          <AlertTriangle size={19} />
          <span>{error}</span>
        </div>
      )}

      {restoreCompleted && (
        <section className="backup-reload-card">
          <div>
            <CheckCircle2 size={22} />
          </div>

          <section>
            <h3>Restore completed</h3>
            <p>
              Your local store records have been restored and verified. Reload
              the application to refresh every open module cleanly.
            </p>
          </section>

          <button type="button" onClick={handleReloadApplication}>
            <RotateCw size={17} />
            Reload Application
          </button>
        </section>
      )}

      <div className="backup-grid">
        <section className="backup-card">
          <div className="backup-card-icon download-icon">
            <Download size={23} />
          </div>

          <h2>Create Backup</h2>

          <p>
            Export all 27 local store tables (including Accounting Ledger,
            Reconciliations, GST Notes, and Compliance Registers) into a signed
            v5 JSON backup file.
          </p>

          <ul className="backup-list">
            <li>Medicines, batches & stock movements</li>
            <li>Sales, purchases, returns & payment allocations</li>
            <li>Chart of accounts, journal entries & bank reconciliations</li>
            <li>Prescriptions, restricted register & GST credit/debit notes</li>
            <li>SHA-256 integrity manifest & tamper checksum</li>
          </ul>

          <div className="backup-card-actions">
            <button
              type="button"
              className="backup-primary-button"
              onClick={() => void handleDownloadBackup()}
              disabled={
                loadingLocal || loadingCloud || restoring || !canManage
              }
            >
              {loadingLocal ? (
                <RefreshCw size={17} className="backup-spin" />
              ) : (
                <Download size={17} />
              )}

              {loadingLocal ? "Creating Backup..." : "Download Local Backup"}
            </button>

            <button
              type="button"
              className="backup-secondary-button"
              onClick={() => void handleDownloadCloudSnapshot()}
              disabled={
                loadingLocal || loadingCloud || restoring || !canManage
              }
            >
              {loadingCloud ? (
                <RefreshCw size={17} className="backup-spin" />
              ) : (
                <CloudDownload size={17} />
              )}

              {loadingCloud
                ? "Exporting Cloud..."
                : "Download Cloud Snapshot"}
            </button>
          </div>
        </section>

        <section className="backup-card">
          <div className="backup-card-icon restore-icon">
            <Upload size={23} />
          </div>

          <h2>Restore Backup</h2>

          <p>
            Validate structure, store ownership, prototype-safety, and SHA-256
            integrity before replacing local data.
          </p>

          <label className="backup-upload-area">
            <FileJson size={31} />

            <strong>
              {selectedFile ? selectedFile.name : "Choose backup file"}
            </strong>

            <span>
              {selectedFile
                ? `${(selectedFile.size / 1024).toFixed(1)} KB`
                : "Select a .json backup file (v1–v5 supported, up to 50 MB)"}
            </span>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(event) =>
                void handleFileSelection(event.target.files?.[0])
              }
              disabled={!canManage || restoring || validating}
            />
          </label>

          {validating && (
            <div className="backup-validating-note">
              <RefreshCw size={15} className="backup-spin" />
              <span>Validating backup checksum and schema...</span>
            </div>
          )}

          {preview && (
            <div className="backup-preview-box">
              <div className="backup-preview-header">
                <div>
                  <strong>Validation Preview</strong>
                  <span>
                    Schema v{preview.sourceSchemaVersion} ·{" "}
                    {preview.manifest.source === "cloud_firestore"
                      ? "Cloud Snapshot"
                      : "Local Backup"}{" "}
                    · {preview.manifest.totalRecords} total records
                  </span>
                </div>

                <span
                  className={`backup-checksum-badge ${preview.checksumStatus}`}
                >
                  {preview.checksumStatus === "verified"
                    ? "SHA-256 Verified"
                    : preview.checksumStatus === "missing_legacy"
                      ? "Legacy (No Checksum)"
                      : "Checksum Mismatch"}
                </span>
              </div>

              {preview.manifest.exportedAt && (
                <div className="backup-preview-meta">
                  Exported:{" "}
                  {new Date(preview.manifest.exportedAt).toLocaleString("en-IN")}
                  {preview.manifest.sha256Checksum && (
                    <>
                      {" · "}SHA-256:{" "}
                      <code>
                        {preview.manifest.sha256Checksum.slice(0, 12)}...
                      </code>
                    </>
                  )}
                </div>
              )}

              {preview.warnings.length > 0 && (
                <ul className="backup-preview-warnings">
                  {preview.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}

              {visiblePreviewTables.length > 0 && (
                <div className="backup-preview-table-wrap">
                  <table className="backup-preview-table">
                    <thead>
                      <tr>
                        <th>Table</th>
                        <th>Incoming</th>
                        <th>Current Local</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visiblePreviewTables.map((table) => (
                        <tr key={table}>
                          <td>{TABLE_LABELS[table]}</td>
                          <td>{preview.incomingCounts[table]}</td>
                          <td>{preview.existingCounts[table]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {preview.checksumStatus === "missing_legacy" && (
                <label className="backup-confirm-check warning">
                  <input
                    type="checkbox"
                    checked={allowUnverifiedLegacyRestore}
                    onChange={(event) =>
                      setAllowUnverifiedLegacyRestore(event.target.checked)
                    }
                    disabled={restoring || restoreBlockedByPendingRecovery}
                  />
                  <span>
                    I explicitly confirm restoring an unverified legacy schema v
                    {preview.sourceSchemaVersion} backup without a SHA-256
                    checksum.
                  </span>
                </label>
              )}

              {preview.requiresHistoryReplacementConfirmation && (
                <label className="backup-confirm-check warning">
                  <input
                    type="checkbox"
                    checked={allowReplaceHistory}
                    onChange={(event) =>
                      setAllowReplaceHistory(event.target.checked)
                    }
                    disabled={restoring || restoreBlockedByChecksum}
                  />
                  <span>
                    Explicitly allow replacing newer local immutable records
                    missing from this backup (
                    {[
                      preview.missingProtectedCounts.journalEntries > 0
                        ? `${preview.missingProtectedCounts.journalEntries} journal entries`
                        : "",
                      preview.missingProtectedCounts.auditLogs > 0
                        ? `${preview.missingProtectedCounts.auditLogs} audit logs`
                        : "",
                      preview.missingProtectedCounts.restrictedRegister > 0
                        ? `${preview.missingProtectedCounts.restrictedRegister} restricted register`
                        : "",
                      preview.missingProtectedCounts.gstNotes > 0
                        ? `${preview.missingProtectedCounts.gstNotes} GST notes`
                        : "",
                      preview.missingProtectedCounts.reconciliationHistory > 0
                        ? `${preview.missingProtectedCounts.reconciliationHistory} recon history`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    ).
                  </span>
                </label>
              )}

              {!restoreBlockedByChecksum && !restoreBlockedByPendingRecovery && (
                <label className="backup-confirm-check">
                  <input
                    type="checkbox"
                    checked={confirmRestoreChecked}
                    onChange={(event) =>
                      setConfirmRestoreChecked(event.target.checked)
                    }
                    disabled={restoring}
                  />
                  <span>
                    I understand local data for this store will be replaced
                    using an automatic rollback-protected transaction.
                  </span>
                </label>
              )}
            </div>
          )}

          <div className="backup-restore-actions">
            {selectedFile && !restoring && (
              <button
                type="button"
                className="backup-secondary-button"
                onClick={resetSelectedBackup}
              >
                Clear Selection
              </button>
            )}

            <button
              type="button"
              className="backup-restore-button"
              onClick={() => void handleRestoreBackup()}
              disabled={!canExecuteRestore}
            >
              {restoring ? (
                <RefreshCw size={17} className="backup-spin" />
              ) : (
                <Upload size={17} />
              )}

              {restoring ? "Restoring..." : "Restore Verified Backup"}
            </button>
          </div>
        </section>
      </div>

      <section className="backup-warning">
        <ShieldAlert size={21} />

        <div>
          <h3>Backup Retention & Safe Recovery Policy</h3>

          <p>
            Download a fresh backup before closing a financial year or clearing
            browser data. Local backups capture IndexedDB state on this
            device, while Cloud Snapshot exports Firestore tenant collections
            (requiring online access). Restores run inside an atomic rollback
            transaction and automatically strip sensitive credential keys.
          </p>
        </div>
      </section>

      {!canManage && (
        <p className="backup-permission-note">
          Only the store owner can create or restore backups.
        </p>
      )}
    </div>
  );
}
