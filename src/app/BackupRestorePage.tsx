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

import { useStoreAccess } from "./storeAccessContext";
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

import { formatIstDateKey } from "../utils/format";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { BACKUP_RESTORE_DICT } from "../utils/i18nFinanceAdmin";

import "./BackupRestorePage.css";

const TABLE_LABEL_KEYS: Record<BackupTableName, keyof typeof BACKUP_RESTORE_DICT> = {
  medicines: "tblMedicines",
  batches: "tblBatches",
  stockMovements: "tblStockMovements",
  purchases: "tblPurchases",
  purchaseItems: "tblPurchaseItems",
  suppliers: "tblSuppliers",
  customers: "tblCustomers",
  sales: "tblSales",
  saleItems: "tblSaleItems",
  expenses: "tblExpenses",
  auditLogs: "tblAuditLogs",
  syncQueue: "tblSyncQueue",
  salesReturns: "tblSalesReturns",
  salesReturnItems: "tblSalesReturnItems",
  purchaseReturns: "tblPurchaseReturns",
  purchaseReturnItems: "tblPurchaseReturnItems",
  paymentLedger: "tblPaymentLedger",
  paymentAllocations: "tblPaymentAllocations",
  drugLicences: "tblDrugLicences",
  prescriptions: "tblPrescriptions",
  restrictedRegister: "tblRestrictedRegister",
  gstNotes: "tblGstNotes",
  accounts: "tblAccounts",
  journalEntries: "tblJournalEntries",
  reconciliations: "tblReconciliations",
  bankStatementLines: "tblBankStatementLines",
  reconciliationHistory: "tblReconciliationHistory",
};

export default function BackupRestorePage() {
  const { lang, tx } = useModuleT(BACKUP_RESTORE_DICT);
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
    link.download = `${filenamePrefix}-${formatIstDateKey()}.json`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleDownloadBackup() {
    if (!access.tenantId) {
      setError(tx("errStoreMissing"));
      return;
    }

    setLoadingLocal(true);
    setError("");
    setMessage("");

    try {
      const backup = await createStoreBackup(access.tenantId);
      triggerJsonDownload(backup, "smart-medical-store-backup");
      setMessage(
        tx("msgLocalDownloaded", {
          version: backup.schemaVersion,
          count: backup.manifest?.totalRecords ?? 0,
        }),
      );
    } catch (err) {
      setError(
        logAndLocalizeError("BackupRestorePage.create", err, lang, tx("errCreateBackup")),
      );
    } finally {
      setLoadingLocal(false);
    }
  }

  async function handleDownloadCloudSnapshot() {
    if (!access.tenantId) {
      setError(tx("errStoreMissing"));
      return;
    }

    setLoadingCloud(true);
    setError("");
    setMessage("");

    try {
      const backup = await exportCloudStoreBackup(access.tenantId);
      triggerJsonDownload(backup, "smart-medical-cloud-snapshot");
      setMessage(
        tx("msgCloudDownloaded", {
          version: backup.schemaVersion,
          count: backup.manifest?.totalRecords ?? 0,
        }),
      );
    } catch (err) {
      setError(
        logAndLocalizeError("BackupRestorePage.exportCloud", err, lang, tx("errExportCloud")),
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
      setError(tx("errSelectJson"));
      setSelectedFile(null);
      return;
    }

    if (!access.tenantId) {
      setError(tx("errStoreMissing"));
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
        logAndLocalizeError("BackupRestorePage.validate", err, lang, tx("errValidate")),
      );
      setPreview(null);
      setRawJsonText("");
    } finally {
      setValidating(false);
    }
  }

  async function handleRestoreBackup() {
    if (!access.tenantId || !selectedFile || !rawJsonText || !preview) {
      setError(tx("errSelectFirst"));
      return;
    }

    if (preview.checksumStatus === "mismatch") {
      setError(tx("errChecksumBlocked"));
      return;
    }

    if (
      preview.requiresHistoryReplacementConfirmation &&
      !allowReplaceHistory
    ) {
      setError(tx("errConfirmHistory"));
      return;
    }

    if (
      preview.checksumStatus === "missing_legacy" &&
      !allowUnverifiedLegacyRestore
    ) {
      setError(tx("errConfirmLegacy"));
      return;
    }

    if (preview.pendingRecoveryCount > 0) {
      setError(tx("errPendingRecovery"));
      return;
    }

    if (!confirmRestoreChecked) {
      setError(tx("errConfirmReplace"));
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
        tx("msgRestored", {
          count: completed.manifest.totalRecords,
          version: completed.sourceSchemaVersion,
        }),
      );

      setRestoreCompleted(true);
      resetSelectedBackup();
    } catch (err) {
      setError(
        logAndLocalizeError("BackupRestorePage.restore", err, lang, tx("errRestore")),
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
          <span className="backup-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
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
            <h3>{tx("restoreCompletedTitle")}</h3>
            <p>{tx("restoreCompletedDesc")}</p>
          </section>

          <button type="button" onClick={handleReloadApplication}>
            <RotateCw size={17} />
            {tx("reloadApp")}
          </button>
        </section>
      )}

      <div className="backup-grid">
        <section className="backup-card">
          <div className="backup-card-icon download-icon">
            <Download size={23} />
          </div>

          <h2>{tx("createTitle")}</h2>

          <p>{tx("createDesc")}</p>

          <ul className="backup-list">
            <li>{tx("bullet1")}</li>
            <li>{tx("bullet2")}</li>
            <li>{tx("bullet3")}</li>
            <li>{tx("bullet4")}</li>
            <li>{tx("bullet5")}</li>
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

              {loadingLocal ? tx("creatingBackup") : tx("downloadLocal")}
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
                ? tx("exportingCloud")
                : tx("downloadCloud")}
            </button>
          </div>
        </section>

        <section className="backup-card">
          <div className="backup-card-icon restore-icon">
            <Upload size={23} />
          </div>

          <h2>{tx("restoreTitle")}</h2>

          <p>{tx("restoreDesc")}</p>

          <label className="backup-upload-area">
            <FileJson size={31} />

            <strong>
              {selectedFile ? selectedFile.name : tx("chooseFile")}
            </strong>

            <span>
              {selectedFile
                ? `${(selectedFile.size / 1024).toFixed(1)} KB`
                : tx("fileHint")}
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
              <span>{tx("validating")}</span>
            </div>
          )}

          {preview && (
            <div className="backup-preview-box">
              <div className="backup-preview-header">
                <div>
                  <strong>{tx("previewTitle")}</strong>
                  <span>
                    {tx("previewMeta", {
                      version: preview.sourceSchemaVersion,
                      source:
                        preview.manifest.source === "cloud_firestore"
                          ? tx("previewCloud")
                          : tx("previewLocal"),
                      count: preview.manifest.totalRecords,
                    })}
                  </span>
                </div>

                <span
                  className={`backup-checksum-badge ${preview.checksumStatus}`}
                >
                  {preview.checksumStatus === "verified"
                    ? tx("badgeVerified")
                    : preview.checksumStatus === "missing_legacy"
                      ? tx("badgeLegacy")
                      : tx("badgeMismatch")}
                </span>
              </div>

              {preview.manifest.exportedAt && (
                <div className="backup-preview-meta">
                  {tx("exportedPrefix")}{" "}
                  {new Date(preview.manifest.exportedAt).toLocaleString(
                    lang === "hi" ? "hi-IN" : "en-IN",
                  )}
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
                        <th>{tx("colTable")}</th>
                        <th>{tx("colIncoming")}</th>
                        <th>{tx("colCurrentLocal")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visiblePreviewTables.map((table) => (
                        <tr key={table}>
                          <td>{tx(TABLE_LABEL_KEYS[table])}</td>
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
                    {tx("confirmLegacy", { version: preview.sourceSchemaVersion })}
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
                    {tx("confirmHistory", {
                      details: [
                        preview.missingProtectedCounts.journalEntries > 0
                          ? tx("missJournalEntries", {
                              count: preview.missingProtectedCounts.journalEntries,
                            })
                          : "",
                        preview.missingProtectedCounts.auditLogs > 0
                          ? tx("missAuditLogs", {
                              count: preview.missingProtectedCounts.auditLogs,
                            })
                          : "",
                        preview.missingProtectedCounts.restrictedRegister > 0
                          ? tx("missRestricted", {
                              count: preview.missingProtectedCounts.restrictedRegister,
                            })
                          : "",
                        preview.missingProtectedCounts.gstNotes > 0
                          ? tx("missGstNotes", {
                              count: preview.missingProtectedCounts.gstNotes,
                            })
                          : "",
                        preview.missingProtectedCounts.reconciliationHistory > 0
                          ? tx("missReconHistory", {
                              count: preview.missingProtectedCounts.reconciliationHistory,
                            })
                          : "",
                      ]
                        .filter(Boolean)
                        .join(", "),
                    })}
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
                  <span>{tx("confirmReplace")}</span>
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
                {tx("clearSelection")}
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

              {restoring ? tx("restoring") : tx("restoreVerified")}
            </button>
          </div>
        </section>
      </div>

      <section className="backup-warning">
        <ShieldAlert size={21} />

        <div>
          <h3>{tx("policyTitle")}</h3>

          <p>{tx("policyBody")}</p>
        </div>
      </section>

      {!canManage && (
        <p className="backup-permission-note">{tx("ownerOnlyNote")}</p>
      )}
    </div>
  );
}
