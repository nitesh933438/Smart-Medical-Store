
import { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  RefreshCw,
  ShieldCheck,
  Upload,
  RotateCw,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import { canManagePage } from "./permissions";
import {
  createStoreBackup,
  parseStoreBackup,
  restoreStoreBackup,
} from "../database/local/backupService";

import { formatLocalDateKey } from "../utils/format";

import "./BackupRestorePage.css";

export default function BackupRestorePage() {
  const { access } = useStoreAccess();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [restoreCompleted, setRestoreCompleted] = useState(false);

  const canManage = canManagePage(access.role, "Backup & Restore");

  async function handleDownloadBackup() {
    if (!access.tenantId) {
      setError("Store information is missing.");
      return;
    }

    setLoading(true);
    setError("");
    setMessage("");

    try {
      const backup = await createStoreBackup(access.tenantId);

      const blob = new Blob(
        [JSON.stringify(backup, null, 2)],
        { type: "application/json" },
      );

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = url;
      link.download = `smart-medical-store-backup-${formatLocalDateKey()}.json`;

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      setMessage("Backup downloaded successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to create backup.",
      );
    } finally {
      setLoading(false);
    }
  }

  function handleFileSelection(file: File | undefined) {
    setError("");
    setMessage("");
    setRestoreCompleted(false);

    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (!file.name.toLowerCase().endsWith(".json")) {
      setError("Please select a JSON backup file.");
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
  }

  async function handleRestoreBackup() {
    if (!access.tenantId || !selectedFile) {
      setError("Please select a backup file first.");
      return;
    }

    const confirmed = window.confirm(
      "WARNING: Restore will replace the current local data of this store with the selected backup. Download a fresh backup first. Continue?",
    );

    if (!confirmed) return;

    setRestoring(true);
    setError("");
    setMessage("");

    try {
      const jsonText = await selectedFile.text();
      const backup = parseStoreBackup(jsonText, access.tenantId);

      await restoreStoreBackup(access.tenantId, backup);

      setMessage(
        "Backup restored successfully. Reload the application to view restored data.",
      );

      setRestoreCompleted(true);
      setSelectedFile(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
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

  return (
    <div className="backup-page">
      <div className="backup-heading">
        <div>
          <span className="backup-eyebrow">DATA MANAGEMENT</span>
          <h1>Backup & Restore</h1>
          <p>
            Protect your medical store records with secure local backups.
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
        <div className="backup-alert backup-error">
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
              Your local store records have been restored. Reload the
              application to refresh the current page and its data.
            </p>
          </section>

          <button
            type="button"
            onClick={handleReloadApplication}
          >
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
            Export your current store's local records into a downloadable
            JSON backup file.
          </p>

          <ul className="backup-list">
            <li>Medicines and inventory batches</li>
            <li>Sales and purchase records</li>
            <li>Customers and suppliers</li>
            <li>Expenses and activity logs</li>
            <li>Pending offline sync records</li>
          </ul>

          <button
            type="button"
            className="backup-primary-button"
            onClick={handleDownloadBackup}
            disabled={loading || restoring || !canManage}
          >
            {loading ? (
              <RefreshCw size={17} className="backup-spin" />
            ) : (
              <Download size={17} />
            )}

            {loading ? "Creating Backup..." : "Download Backup"}
          </button>
        </section>

        <section className="backup-card">
          <div className="backup-card-icon restore-icon">
            <Upload size={23} />
          </div>

          <h2>Restore Backup</h2>

          <p>
            Restore your store records from a previously downloaded JSON
            backup file.
          </p>

          <label className="backup-upload-area">
            <FileJson size={31} />

            <strong>
              {selectedFile ? selectedFile.name : "Choose backup file"}
            </strong>

            <span>
              {selectedFile
                ? `${(selectedFile.size / 1024).toFixed(1)} KB`
                : "Select a .json backup file"}
            </span>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(event) =>
                handleFileSelection(event.target.files?.[0])
              }
              disabled={!canManage || restoring}
            />
          </label>

          <button
            type="button"
            className="backup-restore-button"
            onClick={handleRestoreBackup}
            disabled={
              !selectedFile || restoring || !canManage || restoreCompleted
            }
          >
            {restoring ? (
              <RefreshCw size={17} className="backup-spin" />
            ) : (
              <Upload size={17} />
            )}

            {restoring ? "Restoring..." : "Restore Backup"}
          </button>
        </section>
      </div>

      <section className="backup-warning">
        <AlertTriangle size={21} />

        <div>
          <h3>Important information</h3>

          <p>
            Restore replaces existing local records for this store. Always
            download a fresh backup before restoring. Backups are local
            IndexedDB exports and do not include Firebase Cloud records or
            cloud store settings. Keep your downloaded backup file safe.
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
