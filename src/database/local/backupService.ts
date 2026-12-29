import "./returnsDatabase";

import {
  collection,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { firestore } from "../cloud/firebase";
import {
  isMandatoryPrescriptionSchedule,
  requiresExplicitScheduleClassification,
} from "../../app/permissions";
import { assertTenantAccess } from "./serviceAccess";
import { localDb } from "./db";
import {
  getPendingRestrictedRecoveries,
  getVolatileRestrictedRecoveries,
} from "./restrictedRecoveryStore";
import type { AuditLogRecord } from "../../types/domain";

export const BACKUP_FORMAT = "smart-medical-store-backup";
export const BACKUP_VERSION = 5;
export const BACKUP_DB_VERSION = 16;
export const MAX_BACKUP_JSON_BYTES = 50 * 1024 * 1024; // 50 MB safety cap

export const BACKUP_TABLES = [
  "medicines",
  "batches",
  "stockMovements",
  "purchases",
  "purchaseItems",
  "suppliers",
  "customers",
  "sales",
  "saleItems",
  "expenses",
  "auditLogs",
  "syncQueue",
  "salesReturns",
  "salesReturnItems",
  "purchaseReturns",
  "purchaseReturnItems",
  "paymentLedger",
  "paymentAllocations",
  "drugLicences",
  "prescriptions",
  "restrictedRegister",
  "gstNotes",
  "accounts",
  "journalEntries",
  "reconciliations",
  "bankStatementLines",
  "reconciliationHistory",
] as const;

const CLOUD_BACKUP_TABLES = BACKUP_TABLES.filter(
  (name): name is Exclude<BackupTableName, "syncQueue"> => name !== "syncQueue",
);

const PHASE_4_TABLES = new Set<string>([
  "accounts",
  "journalEntries",
  "reconciliations",
  "bankStatementLines",
  "reconciliationHistory",
]);

const COMPLIANCE_TABLES = new Set<string>([
  "drugLicences",
  "prescriptions",
  "restrictedRegister",
  "gstNotes",
]);

const FORBIDDEN_PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const SECRET_KEYS = new Set([
  "idtoken",
  "accesstoken",
  "refreshtoken",
  "password",
  "secret",
  "apikey",
  "privatekey",
  "secretkey",
  "clientsecret",
  "authtoken",
  "serviceaccountkey",
  "firebaseconfig",
]);

export type BackupTableName = (typeof BACKUP_TABLES)[number];

export interface BackupRecord {
  id: string;
  tenantId: string;
  [key: string]: unknown;
}

export interface CloudComplianceSnapshotData {
  prescriptionUsage: BackupRecord[];
  gstNoteNumbers: BackupRecord[];
}

export interface BackupManifest {
  format: string;
  schemaVersion: number;
  dbVersion: number;
  tenantId: string;
  exportedAt: string;
  source?: "local_indexeddb" | "cloud_firestore";
  recordCounts: Record<BackupTableName, number>;
  cloudComplianceCounts?: {
    prescriptionUsage: number;
    gstNoteNumbers: number;
  };
  totalRecords: number;
  sha256Checksum: string;
}

export interface StoreBackup {
  format: string;
  schemaVersion: number;
  dbVersion?: number;
  tenantId: string;
  exportedAt: string;
  source?: "local_indexeddb" | "cloud_firestore";
  manifest?: BackupManifest;
  data: Record<BackupTableName, BackupRecord[]>;
  cloudComplianceData?: CloudComplianceSnapshotData;
}

export interface BackupRestorePreview {
  backup: StoreBackup;
  sourceSchemaVersion: number;
  checksumStatus: "verified" | "missing_legacy" | "mismatch";
  manifest: BackupManifest;
  existingCounts: Record<BackupTableName, number>;
  incomingCounts: Record<BackupTableName, number>;
  pendingRecoveryCount: number;
  warnings: string[];
  requiresHistoryReplacementConfirmation: boolean;
  missingProtectedCounts: {
    restrictedRegister: number;
    gstNotes: number;
    auditLogs: number;
    journalEntries: number;
    reconciliationHistory: number;
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertNoPrototypePollution(value: unknown, depth = 0): void {
  if (depth > 32 || value === null || typeof value !== "object") {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoPrototypePollution(item, depth + 1);
    }
    return;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) {
      throw new Error(
        `Backup file contains forbidden key "${key}" and was rejected for security.`,
      );
    }
    assertNoPrototypePollution(
      (value as Record<string, unknown>)[key],
      depth + 1,
    );
  }
}

export function sanitizeBackupValue<T>(value: T, depth = 0): T {
  if (depth > 32 || value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeBackupValue(item, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) continue;
    if (SECRET_KEYS.has(key.toLowerCase())) continue;
    const rawVal = (value as Record<string, unknown>)[key];
    if (rawVal === undefined) continue;
    clean[key] = sanitizeBackupValue(rawVal, depth + 1);
  }
  return clean as T;
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "null" : canonicalStringify(item))).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`)
    .join(",")}}`;
}

export async function computeBackupChecksum(payload: {
  format: string;
  schemaVersion: number;
  dbVersion: number;
  tenantId: string;
  exportedAt: string;
  recordCounts: Record<BackupTableName, number>;
  data: Record<BackupTableName, BackupRecord[]>;
  cloudComplianceData?: CloudComplianceSnapshotData;
}): Promise<string> {
  const canonical = canonicalStringify(payload);
  const bytes = new TextEncoder().encode(canonical);

  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  throw new Error("Web Crypto SHA-256 is unavailable to verify backup checksum.");
}

function buildRecordCounts(
  data: Record<BackupTableName, BackupRecord[]>,
): { counts: Record<BackupTableName, number>; total: number } {
  const counts = {} as Record<BackupTableName, number>;
  let total = 0;
  for (const table of BACKUP_TABLES) {
    const len = data[table].length;
    counts[table] = len;
    total += len;
  }
  return { counts, total };
}

function validateTableRecords(
  tableName: BackupTableName,
  value: unknown,
  tenantId: string,
): BackupRecord[] {
  if (!Array.isArray(value)) {
    throw new Error(`Backup file contains invalid data in table "${tableName}".`);
  }

  const seenIds = new Set<string>();
  const seenJournalOpIds = new Set<string>();

  return value.map((rawRecord) => {
    assertNoPrototypePollution(rawRecord);
    if (
      !isObject(rawRecord) ||
      typeof rawRecord.id !== "string" ||
      !rawRecord.id.trim() ||
      typeof rawRecord.tenantId !== "string" ||
      rawRecord.tenantId !== tenantId
    ) {
      throw new Error(
        `Backup contains invalid or mismatched store records in "${tableName}".`,
      );
    }

    if (seenIds.has(rawRecord.id)) {
      throw new Error(
        `Backup contains duplicate record id "${rawRecord.id}" in "${tableName}".`,
      );
    }
    seenIds.add(rawRecord.id);

    const clean = sanitizeBackupValue(rawRecord) as BackupRecord;

    if (tableName === "accounts") {
      if (
        typeof clean.code !== "string" ||
        !clean.code.trim() ||
        typeof clean.name !== "string" ||
        !clean.name.trim() ||
        !["asset", "liability", "equity", "income", "expense"].includes(
          String(clean.group),
        )
      ) {
        throw new Error(
          `Backup contains invalid chart of accounts record "${clean.id}".`,
        );
      }
    }

    if (tableName === "journalEntries") {
      const opId =
        typeof clean.operationId === "string" ? clean.operationId.trim() : "";
      if (!opId) {
        throw new Error(
          `Backup contains journal entry "${clean.id}" missing operationId.`,
        );
      }
      if (seenJournalOpIds.has(opId)) {
        throw new Error(
          `Backup contains duplicate journal operationId "${opId}".`,
        );
      }
      seenJournalOpIds.add(opId);

      if (
        !Array.isArray(clean.lines) ||
        clean.lines.length < 2 ||
        typeof clean.totalDebitPaise !== "number" ||
        !Number.isInteger(clean.totalDebitPaise) ||
        clean.totalDebitPaise < 0 ||
        typeof clean.totalCreditPaise !== "number" ||
        !Number.isInteger(clean.totalCreditPaise) ||
        clean.totalDebitPaise !== clean.totalCreditPaise ||
        !["draft", "posted", "reversed"].includes(String(clean.status))
      ) {
        throw new Error(
          `Backup contains invalid or unbalanced journal entry "${clean.id}".`,
        );
      }

      let linesDebit = 0;
      let linesCredit = 0;
      for (const line of clean.lines) {
        if (
          !isObject(line) ||
          typeof line.accountId !== "string" ||
          !line.accountId.trim() ||
          typeof line.debitPaise !== "number" ||
          !Number.isSafeInteger(line.debitPaise) ||
          line.debitPaise < 0 ||
          typeof line.creditPaise !== "number" ||
          !Number.isSafeInteger(line.creditPaise) ||
          line.creditPaise < 0 ||
          (line.debitPaise > 0) === (line.creditPaise > 0)
        ) {
          throw new Error(
            `Backup contains invalid journal line in entry "${clean.id}".`,
          );
        }
        linesDebit += line.debitPaise;
        linesCredit += line.creditPaise;
      }
      if (
        linesDebit !== clean.totalDebitPaise ||
        linesCredit !== clean.totalCreditPaise
      ) {
        throw new Error(
          `Backup journal entry "${clean.id}" totals do not match line sums.`,
        );
      }
    }

    return clean;
  });
}

async function readAllTenantData(
  tenantId: string,
): Promise<Record<BackupTableName, BackupRecord[]>> {
  const entries = await Promise.all(
    BACKUP_TABLES.map(async (tableName) => {
      const rows = await localDb
        .table(tableName)
        .where("tenantId")
        .equals(tenantId)
        .toArray();
      return [
        tableName,
        rows.map((record) =>
          sanitizeBackupValue({ ...(record as Record<string, unknown>) }) as BackupRecord,
        ),
      ] as const;
    }),
  );

  return Object.fromEntries(entries) as Record<BackupTableName, BackupRecord[]>;
}

async function buildSignedBackup(
  tenantId: string,
  data: Record<BackupTableName, BackupRecord[]>,
  source: "local_indexeddb" | "cloud_firestore",
  cloudComplianceData?: CloudComplianceSnapshotData,
): Promise<StoreBackup> {
  const exportedAt = new Date().toISOString();
  const { counts, total } = buildRecordCounts(data);
  const checksumPayload: Parameters<typeof computeBackupChecksum>[0] = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_VERSION,
    dbVersion: BACKUP_DB_VERSION,
    tenantId,
    exportedAt,
    recordCounts: counts,
    data,
  };
  if (cloudComplianceData) {
    checksumPayload.cloudComplianceData = cloudComplianceData;
  }
  const sha256Checksum = await computeBackupChecksum(checksumPayload);

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_VERSION,
    dbVersion: BACKUP_DB_VERSION,
    tenantId,
    exportedAt,
    source,
    recordCounts: counts,
    ...(cloudComplianceData
      ? {
          cloudComplianceCounts: {
            prescriptionUsage: cloudComplianceData.prescriptionUsage.length,
            gstNoteNumbers: cloudComplianceData.gstNoteNumbers.length,
          },
        }
      : {}),
    totalRecords: total,
    sha256Checksum,
  };

  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_VERSION,
    dbVersion: BACKUP_DB_VERSION,
    tenantId,
    exportedAt,
    source,
    manifest,
    data,
    ...(cloudComplianceData ? { cloudComplianceData } : {}),
  };
}

export async function createStoreBackup(
  tenantId: string,
): Promise<StoreBackup> {
  const access = assertTenantAccess(tenantId, "Backup & Restore", "manage");

  if (!tenantId.trim()) {
    throw new Error("Store information is missing.");
  }

  // Record the export action before snapshotting auditLogs so the snapshot itself
  // stays consistent with local auditLogs without tripping missing-history checks.
  const auditEntry: AuditLogRecord = {
    id: crypto.randomUUID(),
    tenantId,
    entity: "backup",
    entityId: tenantId,
    action: "export",
    description: `Exported local store backup (schema v${BACKUP_VERSION}).`,
    performedBy: access.userId,
    performedByName: access.userId,
    createdAt: Date.now(),
    metadata: { schemaVersion: BACKUP_VERSION, dbVersion: BACKUP_DB_VERSION },
  };
  await localDb.auditLogs.add(auditEntry);

  const data = await readAllTenantData(tenantId);
  return buildSignedBackup(tenantId, data, "local_indexeddb");
}

export const CLOUD_EXPORT_PAGE_SIZE = 500;

export type CloudPaginatedReader = (
  cursor: unknown,
  pageLimit: number,
) => Promise<
  Array<{
    id: string;
    data: Record<string, unknown>;
    cursorToken: unknown;
  }>
>;

export async function fetchTenantCollectionPaginated(
  db: NonNullable<typeof firestore> | null,
  tenantId: string,
  collectionName: string,
  options?: {
    pageSize?: number;
    readPage?: CloudPaginatedReader;
  },
): Promise<BackupRecord[]> {
  const pageSize =
    options?.pageSize && Number.isInteger(options.pageSize) && options.pageSize > 0
      ? options.pageSize
      : CLOUD_EXPORT_PAGE_SIZE;
  const records: BackupRecord[] = [];
  let cursor: unknown = null;

  while (true) {
    let pageDocs: Array<{
      id: string;
      data: Record<string, unknown>;
      cursorToken: unknown;
    }>;

    if (options?.readPage) {
      pageDocs = await options.readPage(cursor, pageSize);
    } else {
      if (!db) {
        throw new Error("Cloud Firestore is not configured for cloud snapshot export.");
      }
      const colRef = collection(db, "tenants", tenantId, collectionName);
      const q = cursor
        ? query(
            colRef,
            orderBy(documentId()),
            startAfter(cursor as QueryDocumentSnapshot<DocumentData>),
            limit(pageSize),
          )
        : query(colRef, orderBy(documentId()), limit(pageSize));
      const snap = await getDocs(q);
      pageDocs = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data() as Record<string, unknown>,
        cursorToken: docSnap,
      }));
    }

    for (const docItem of pageDocs) {
      const raw = docItem.data;
      assertNoPrototypePollution(raw);
      const recordTenantId =
        typeof raw.tenantId === "string" && raw.tenantId.trim()
          ? raw.tenantId
          : tenantId;
      if (recordTenantId !== tenantId) {
        throw new Error(
          `Cloud snapshot aborted: cross-tenant document detected in "${collectionName}".`,
        );
      }
      const clean = sanitizeBackupValue({
        ...raw,
        id: typeof raw.id === "string" && raw.id.trim() ? raw.id : docItem.id,
        tenantId,
      }) as BackupRecord;
      records.push(clean);
    }

    if (pageDocs.length < pageSize) {
      break;
    }
    cursor = pageDocs[pageDocs.length - 1]?.cursorToken ?? null;
    if (!cursor) {
      break;
    }
  }

  return records;
}

export async function exportCloudStoreBackup(
  tenantId: string,
  options?: {
    db?: NonNullable<typeof firestore>;
    pageSize?: number;
    readCollectionPage?: (
      collectionName: string,
      cursor: unknown,
      pageLimit: number,
    ) => Promise<
      Array<{
        id: string;
        data: Record<string, unknown>;
        cursorToken: unknown;
      }>
    >;
  },
): Promise<StoreBackup> {
  const access = assertTenantAccess(tenantId, "Backup & Restore", "manage");
  if (!tenantId.trim()) {
    throw new Error("Store information is missing.");
  }
  const activeDb = options?.db ?? firestore;
  if (!activeDb && !options?.readCollectionPage) {
    throw new Error("Cloud Firestore is not configured for cloud snapshot export.");
  }

  const data = {} as Record<BackupTableName, BackupRecord[]>;
  data.syncQueue = [];

  for (const tableName of CLOUD_BACKUP_TABLES) {
    data[tableName] = await fetchTenantCollectionPaginated(
      activeDb,
      tenantId,
      tableName,
      {
        pageSize: options?.pageSize,
        readPage: options?.readCollectionPage
          ? (cursor, pageLimit) =>
              options.readCollectionPage!(tableName, cursor, pageLimit)
          : undefined,
      },
    );
  }

  const [prescriptionUsage, gstNoteNumbers] = await Promise.all([
    fetchTenantCollectionPaginated(activeDb, tenantId, "prescriptionUsage", {
      pageSize: options?.pageSize,
      readPage: options?.readCollectionPage
        ? (cursor, pageLimit) =>
            options.readCollectionPage!("prescriptionUsage", cursor, pageLimit)
        : undefined,
    }),
    fetchTenantCollectionPaginated(activeDb, tenantId, "gstNoteNumbers", {
      pageSize: options?.pageSize,
      readPage: options?.readCollectionPage
        ? (cursor, pageLimit) =>
            options.readCollectionPage!("gstNoteNumbers", cursor, pageLimit)
        : undefined,
    }),
  ]);

  await localDb.auditLogs.add({
    id: crypto.randomUUID(),
    tenantId,
    entity: "backup",
    entityId: tenantId,
    action: "export",
    description: `Exported Cloud Firestore snapshot backup (schema v${BACKUP_VERSION}).`,
    performedBy: access.userId,
    performedByName: access.userId,
    createdAt: Date.now(),
    metadata: {
      source: "cloud_firestore",
      schemaVersion: BACKUP_VERSION,
      prescriptionUsageCount: prescriptionUsage.length,
      gstNoteNumbersCount: gstNoteNumbers.length,
    },
  });

  return buildSignedBackup(tenantId, data, "cloud_firestore", {
    prescriptionUsage,
    gstNoteNumbers,
  });
}

export function parseStoreBackup(
  jsonText: string,
  currentTenantId: string,
): StoreBackup {
  if (!currentTenantId.trim()) {
    throw new Error("Store information is missing.");
  }
  if (typeof jsonText !== "string" || !jsonText.trim()) {
    throw new Error("Backup file is empty.");
  }
  if (new TextEncoder().encode(jsonText).byteLength > MAX_BACKUP_JSON_BYTES) {
    throw new Error("Backup file exceeds the maximum allowed size of 50 MB.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid backup file. Please select a valid JSON file.");
  }

  assertNoPrototypePollution(parsed);

  if (!isObject(parsed)) {
    throw new Error("Invalid backup file structure.");
  }

  if (parsed.format !== BACKUP_FORMAT) {
    throw new Error("This file is not a Smart Medical Store backup.");
  }

  const rawSchemaVersion = parsed.schemaVersion;
  if (
    rawSchemaVersion !== 1 &&
    rawSchemaVersion !== 2 &&
    rawSchemaVersion !== 3 &&
    rawSchemaVersion !== 4 &&
    rawSchemaVersion !== BACKUP_VERSION
  ) {
    throw new Error("Backup version is not supported.");
  }

  const isSupportedDbVersion = (value: unknown): value is number =>
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= BACKUP_DB_VERSION;

  if (parsed.dbVersion !== undefined && !isSupportedDbVersion(parsed.dbVersion)) {
    throw new Error("Backup database version is not supported.");
  }

  if (parsed.tenantId !== currentTenantId) {
    throw new Error(
      "This backup belongs to another store. Restore is not allowed.",
    );
  }

  if (isObject(parsed.manifest)) {
    if (parsed.manifest.tenantId !== currentTenantId) {
      throw new Error(
        "Backup manifest store ID does not match the active store. Restore is not allowed.",
      );
    }
    if (
      typeof parsed.manifest.schemaVersion === "number" &&
      parsed.manifest.schemaVersion !== rawSchemaVersion
    ) {
      throw new Error(
        "Backup manifest schema version does not match header schema version.",
      );
    }
    if (
      parsed.manifest.dbVersion !== undefined &&
      !isSupportedDbVersion(parsed.manifest.dbVersion)
    ) {
      throw new Error("Backup database version is not supported.");
    }
    if (
      typeof parsed.dbVersion === "number" &&
      typeof parsed.manifest.dbVersion === "number" &&
      parsed.manifest.dbVersion !== parsed.dbVersion
    ) {
      throw new Error(
        "Backup manifest database version does not match header database version.",
      );
    }
  }

  if (!isObject(parsed.data)) {
    throw new Error("Backup data is missing.");
  }

  const data = {} as Record<BackupTableName, BackupRecord[]>;

  for (const tableName of BACKUP_TABLES) {
    const rawRecords = parsed.data[tableName];
    const allowMissing =
      rawRecords === undefined &&
      (rawSchemaVersion === 1 ||
        (rawSchemaVersion === 2 &&
          (tableName === "paymentAllocations" ||
            COMPLIANCE_TABLES.has(tableName) ||
            PHASE_4_TABLES.has(tableName))) ||
        (rawSchemaVersion === 3 &&
          (COMPLIANCE_TABLES.has(tableName) || PHASE_4_TABLES.has(tableName))) ||
        (rawSchemaVersion === 4 && PHASE_4_TABLES.has(tableName)));
    data[tableName] = allowMissing
      ? []
      : validateTableRecords(tableName, rawRecords, currentTenantId);
  }

  let cloudComplianceData: CloudComplianceSnapshotData | undefined;
  if (parsed.cloudComplianceData !== undefined) {
    if (!isObject(parsed.cloudComplianceData)) {
      throw new Error("Backup cloudComplianceData must be an object.");
    }
    const validateCloudRecords = (label: string, arr: unknown): BackupRecord[] => {
      if (!Array.isArray(arr)) {
        throw new Error(`Invalid cloudComplianceData "${label}" table.`);
      }
      return arr.map((rec) => {
        assertNoPrototypePollution(rec);
        if (!isObject(rec) || rec.tenantId !== currentTenantId) {
          throw new Error(`Cloud snapshot "${label}" contains invalid or cross-tenant record.`);
        }
        return sanitizeBackupValue(rec) as BackupRecord;
      });
    };
    cloudComplianceData = {
      prescriptionUsage: validateCloudRecords(
        "prescriptionUsage",
        parsed.cloudComplianceData.prescriptionUsage ?? [],
      ),
      gstNoteNumbers: validateCloudRecords(
        "gstNoteNumbers",
        parsed.cloudComplianceData.gstNoteNumbers ?? [],
      ),
    };
  }

  const rawManifest = isObject(parsed.manifest)
    ? (sanitizeBackupValue(parsed.manifest) as unknown as Partial<BackupManifest>)
    : undefined;

  const { counts, total } = buildRecordCounts(data);
  const exportedAt =
    typeof parsed.exportedAt === "string" ? parsed.exportedAt : "";

  const normalizedManifest: BackupManifest = {
    format: BACKUP_FORMAT,
    schemaVersion: rawSchemaVersion,
    dbVersion:
      typeof parsed.dbVersion === "number"
        ? parsed.dbVersion
        : typeof rawManifest?.dbVersion === "number"
          ? rawManifest.dbVersion
          : BACKUP_DB_VERSION,
    tenantId: currentTenantId,
    exportedAt,
    source:
      parsed.source === "cloud_firestore" || rawManifest?.source === "cloud_firestore"
        ? "cloud_firestore"
        : "local_indexeddb",
    recordCounts: counts,
    ...(cloudComplianceData
      ? {
          cloudComplianceCounts: {
            prescriptionUsage: cloudComplianceData.prescriptionUsage.length,
            gstNoteNumbers: cloudComplianceData.gstNoteNumbers.length,
          },
        }
      : {}),
    totalRecords: total,
    sha256Checksum:
      typeof rawManifest?.sha256Checksum === "string"
        ? rawManifest.sha256Checksum
        : "",
  };

  return {
    format: BACKUP_FORMAT,
    schemaVersion: rawSchemaVersion,
    dbVersion: normalizedManifest.dbVersion,
    tenantId: currentTenantId,
    exportedAt,
    source: normalizedManifest.source,
    manifest: normalizedManifest,
    data,
    ...(cloudComplianceData ? { cloudComplianceData } : {}),
  };
}

export async function validateAndPreviewStoreBackup(
  jsonText: string,
  currentTenantId: string,
): Promise<BackupRestorePreview> {
  assertTenantAccess(currentTenantId, "Backup & Restore", "manage");

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid backup file. Please select a valid JSON file.");
  }

  const backup = parseStoreBackup(jsonText, currentTenantId);
  const rawObj = isObject(parsedRaw) ? parsedRaw : {};
  const sourceSchemaVersion =
    typeof rawObj.schemaVersion === "number" ? rawObj.schemaVersion : BACKUP_VERSION;

  const providedChecksum =
    backup.manifest?.sha256Checksum?.trim().toLowerCase() ?? "";

  let checksumStatus: "verified" | "missing_legacy" | "mismatch";
  if (providedChecksum) {
    const checksumInput: Parameters<typeof computeBackupChecksum>[0] = {
      format: BACKUP_FORMAT,
      schemaVersion: sourceSchemaVersion,
      dbVersion:
        typeof rawObj.dbVersion === "number"
          ? rawObj.dbVersion
          : backup.manifest?.dbVersion ?? BACKUP_DB_VERSION,
      tenantId: currentTenantId,
      exportedAt: backup.exportedAt,
      recordCounts:
        isObject(rawObj.manifest) && isObject(rawObj.manifest.recordCounts)
          ? (rawObj.manifest.recordCounts as Record<BackupTableName, number>)
          : backup.manifest!.recordCounts,
      data: backup.data,
    };
    if (backup.cloudComplianceData) {
      checksumInput.cloudComplianceData = backup.cloudComplianceData;
    }
    const computed = await computeBackupChecksum(checksumInput);
    checksumStatus = computed === providedChecksum ? "verified" : "mismatch";
  } else if (sourceSchemaVersion >= BACKUP_VERSION) {
    checksumStatus = "mismatch";
  } else {
    checksumStatus = "missing_legacy";
  }

  const existingCounts = {} as Record<BackupTableName, number>;
  await Promise.all(
    BACKUP_TABLES.map(async (tableName) => {
      existingCounts[tableName] = await localDb
        .table(tableName)
        .where("tenantId")
        .equals(currentTenantId)
        .count();
    }),
  );

  const countMissing = async (tableName: BackupTableName): Promise<number> => {
    const existingRows = (await localDb
      .table(tableName)
      .where("tenantId")
      .equals(currentTenantId)
      .toArray()) as Array<{ id: string }>;
    const incomingIds = new Set(backup.data[tableName].map((r) => r.id));
    return existingRows.filter((r) => !incomingIds.has(r.id)).length;
  };

  const [
    missingRestricted,
    missingGst,
    missingAudit,
    missingJournals,
    missingReconHistory,
    durableRecoveries,
  ] = await Promise.all([
    countMissing("restrictedRegister"),
    countMissing("gstNotes"),
    countMissing("auditLogs"),
    countMissing("journalEntries"),
    countMissing("reconciliationHistory"),
    getPendingRestrictedRecoveries(currentTenantId).catch(() => []),
  ]);

  const volatileRecoveries = getVolatileRestrictedRecoveries(currentTenantId);
  const pendingRecoveryCount =
    durableRecoveries.length + volatileRecoveries.length;

  const missingProtectedCounts = {
    restrictedRegister: missingRestricted,
    gstNotes: missingGst,
    auditLogs: missingAudit,
    journalEntries: missingJournals,
    reconciliationHistory: missingReconHistory,
  };

  const requiresHistoryReplacementConfirmation =
    missingRestricted > 0 ||
    missingGst > 0 ||
    missingAudit > 0 ||
    missingJournals > 0 ||
    missingReconHistory > 0;

  const warnings: string[] = [];
  if (checksumStatus === "mismatch") {
    warnings.push(
      providedChecksum
        ? "SHA-256 checksum verification FAILED. The backup file appears modified or corrupted and cannot be restored."
        : `Schema v${sourceSchemaVersion} backup is missing a SHA-256 manifest checksum and cannot be restored.`,
    );
  } else if (checksumStatus === "missing_legacy") {
    warnings.push(
      `Legacy backup (schema v${sourceSchemaVersion}) does not contain a SHA-256 manifest checksum. Explicit confirmation is required to restore unverified legacy backups.`,
    );
  }
  if (pendingRecoveryCount > 0) {
    warnings.push(
      `${pendingRecoveryCount} cloud-committed restricted sale recovery record(s) are still pending local save on this device. Reconcile them in New Sale before restoring a backup.`,
    );
  }
  if (backup.data.syncQueue.length > 0) {
    warnings.push(
      `${backup.data.syncQueue.length} offline sync queue item(s) inside this backup will NOT be re-enqueued on restore to prevent stale cloud replay.`,
    );
  }
  if (sourceSchemaVersion < BACKUP_VERSION) {
    warnings.push(
      `Older backup schema v${sourceSchemaVersion} will be upgraded safely to v${BACKUP_VERSION}. Missing Phase 4 accounting tables initialize empty.`,
    );
  }
  if (requiresHistoryReplacementConfirmation) {
    warnings.push(
      "This backup omits newer immutable compliance, ledger, or audit records currently stored locally. Replacing history requires explicit confirmation.",
    );
  }

  return {
    backup,
    sourceSchemaVersion,
    checksumStatus,
    manifest: backup.manifest!,
    existingCounts,
    incomingCounts: backup.manifest!.recordCounts,
    pendingRecoveryCount,
    warnings,
    requiresHistoryReplacementConfirmation,
    missingProtectedCounts,
  };
}

function sanitizeMedicinesForRestore(
  medicines: BackupRecord[],
): { sanitized: BackupRecord[]; enforcedCount: number } {
  let enforcedCount = 0;
  const sanitized = medicines.map((med) => {
    const schedule = typeof med.schedule === "string" ? med.schedule : undefined;
    if (isMandatoryPrescriptionSchedule(schedule)) {
      if (med.prescriptionRequired === false) {
        throw new Error(
          `Restore blocked: Schedule ${schedule} medicine "${String(med.name ?? med.id)}" cannot be marked non-prescription.`,
        );
      }
      if (med.prescriptionRequired !== true) {
        enforcedCount += 1;
      }
      return { ...med, prescriptionRequired: true };
    }
    if (requiresExplicitScheduleClassification(schedule)) {
      const hasAuthorizedReview =
        med.prescriptionRequired === false &&
        typeof med.classificationReviewedBy === "string" &&
        med.classificationReviewedBy.trim().length > 0 &&
        typeof med.classificationDecisionReason === "string" &&
        med.classificationDecisionReason.trim().length > 0;
      if (hasAuthorizedReview) {
        return med;
      }
      if (med.prescriptionRequired !== true) {
        enforcedCount += 1;
      }
      return {
        ...med,
        prescriptionRequired: true,
      };
    }
    return med;
  });
  return { sanitized, enforcedCount };
}

export async function restoreStoreBackup(
  tenantId: string,
  backup: StoreBackup,
  options?: {
    allowReplaceHistory?: boolean;
    allowUnverifiedLegacyRestore?: boolean;
  },
): Promise<void> {
  const access = assertTenantAccess(tenantId, "Backup & Restore", "manage");

  if (!tenantId.trim()) {
    throw new Error("Store information is missing.");
  }

  const rawJson = JSON.stringify(backup);
  const preview = await validateAndPreviewStoreBackup(rawJson, tenantId);
  const validated = preview.backup;

  if (preview.checksumStatus === "mismatch") {
    throw new Error(
      "Restore blocked: SHA-256 backup checksum mismatch. File may be missing its checksum, tampered, or corrupted.",
    );
  }
  if (
    preview.checksumStatus === "missing_legacy" &&
    !options?.allowUnverifiedLegacyRestore
  ) {
    throw new Error(
      `Restore blocked: legacy schema v${preview.sourceSchemaVersion} backup does not contain a SHA-256 checksum. Explicitly enable unverified legacy restore confirmation to continue.`,
    );
  }
  if (preview.pendingRecoveryCount > 0) {
    throw new Error(
      `Restore blocked: ${preview.pendingRecoveryCount} cloud-committed restricted sale(s) await local recovery on this device. Reconcile them in New Sale before restoring a backup.`,
    );
  }

  // Pre-restore rollback snapshot taken in memory before touching IndexedDB.
  const preRestoreSnapshot = await readAllTenantData(tenantId);

  const txTables = BACKUP_TABLES.map((name) => localDb.table(name));

  try {
    await localDb.transaction("rw", txTables, async () => {
      if (!options?.allowReplaceHistory) {
        const protectedChecks: Array<{
          label: string;
          tableName: BackupTableName;
        }> = [
          { label: "restricted medicines register", tableName: "restrictedRegister" },
          { label: "GST credit/debit notes", tableName: "gstNotes" },
          { label: "audit logs", tableName: "auditLogs" },
          { label: "posted journal entries", tableName: "journalEntries" },
          { label: "reconciliation history", tableName: "reconciliationHistory" },
        ];

        for (const check of protectedChecks) {
          const existingRows = (await localDb
            .table(check.tableName)
            .where("tenantId")
            .equals(tenantId)
            .toArray()) as Array<{ id: string }>;
          const incomingIds = new Set(
            validated.data[check.tableName].map((r) => r.id),
          );
          const missing = existingRows
            .map((r) => r.id)
            .filter((id) => !incomingIds.has(id));
          if (missing.length > 0) {
            throw new Error(
              `Restore blocked: backup would erase ${missing.length} existing immutable ${check.label} record(s). Export a fresh backup first or confirm history replacement explicitly.`,
            );
          }
        }
      }

      const data = validated.data;
      const { sanitized: sanitizedMedicines, enforcedCount: enforcedMedicineCount } =
        sanitizeMedicinesForRestore(data.medicines);
      const skippedSyncQueueCount = data.syncQueue.length;

      // Remove only the current store's existing records.
      await Promise.all(
        BACKUP_TABLES.map((tableName) =>
          localDb.table(tableName).where("tenantId").equals(tenantId).delete(),
        ),
      );

      for (const tableName of BACKUP_TABLES) {
        // Do NOT re-enqueue historical syncQueue operations on restore; stale replay
        // can overwrite or fail against immutable cloud collections.
        if (tableName === "syncQueue") continue;
        const rows =
          tableName === "medicines" ? sanitizedMedicines : data[tableName];
        if (rows.length > 0) {
          await localDb.table(tableName).bulkAdd(rows as never[]);
        }
      }

      if (enforcedMedicineCount > 0) {
        await localDb.auditLogs.add({
          id: crypto.randomUUID(),
          tenantId,
          entity: "medicine",
          entityId: tenantId,
          action: "update",
          description: `Enforced fail-closed prescriptionRequired=true on ${enforcedMedicineCount} Schedule G/C/C1/H/H1/X medicine record(s) during backup restore.`,
          performedBy: access.userId,
          performedByName: access.userId,
          createdAt: Date.now(),
          metadata: { enforcedMedicineCount },
        });
      }

      await localDb.auditLogs.add({
        id: crypto.randomUUID(),
        tenantId,
        entity: "backup",
        entityId: tenantId,
        action: "restore",
        description: `Restored store backup (${validated.manifest?.totalRecords ?? 0} record(s), source schema v${validated.manifest?.schemaVersion ?? BACKUP_VERSION}).`,
        performedBy: access.userId,
        performedByName: access.userId,
        createdAt: Date.now(),
        metadata: {
          sourceSchemaVersion: validated.manifest?.schemaVersion ?? BACKUP_VERSION,
          totalRecords: validated.manifest?.totalRecords ?? 0,
          allowReplaceHistory: Boolean(options?.allowReplaceHistory),
          allowUnverifiedLegacyRestore: Boolean(options?.allowUnverifiedLegacyRestore),
          skippedSyncQueueCount,
        },
      });

      // Verify post-restore counts before committing the Dexie transaction.
      for (const tableName of BACKUP_TABLES) {
        const expected =
          tableName === "syncQueue" ? 0 : data[tableName].length;
        const actual = await localDb
          .table(tableName)
          .where("tenantId")
          .equals(tenantId)
          .count();
        if (tableName === "syncQueue" && actual !== 0) {
          throw new Error(
            `Restore integrity check failed on "syncQueue" (expected 0 stale ops, found ${actual}). Rolling back.`,
          );
        }
        if (actual < expected) {
          throw new Error(
            `Restore integrity check failed on "${tableName}" (expected ${expected}, found ${actual}). Rolling back.`,
          );
        }
      }
    });
  } catch (err) {
    // Dexie rolls back aborted rw transactions automatically; confirm pre-restore snapshot
    // remains intact in case an unexpected partial state existed outside the tx.
    const checkCount = await localDb.medicines
      .where("tenantId")
      .equals(tenantId)
      .count();
    if (checkCount === 0 && preRestoreSnapshot.medicines.length > 0) {
      await localDb.transaction("rw", txTables, async () => {
        await Promise.all(
          BACKUP_TABLES.map((tableName) =>
            localDb.table(tableName).where("tenantId").equals(tenantId).delete(),
          ),
        );
        for (const tableName of BACKUP_TABLES) {
          if (preRestoreSnapshot[tableName].length > 0) {
            await localDb
              .table(tableName)
              .bulkAdd(preRestoreSnapshot[tableName] as never[]);
          }
        }
      });
    }
    throw err;
  }
}

export async function restoreStoreBackupFromJson(
  tenantId: string,
  jsonText: string,
  options?: {
    allowReplaceHistory?: boolean;
    allowUnverifiedLegacyRestore?: boolean;
  },
): Promise<BackupRestorePreview> {
  assertTenantAccess(tenantId, "Backup & Restore", "manage");
  const preview = await validateAndPreviewStoreBackup(jsonText, tenantId);
  if (preview.checksumStatus === "mismatch") {
    throw new Error(
      "Restore blocked: SHA-256 backup checksum mismatch. File may be tampered or corrupted.",
    );
  }
  await restoreStoreBackup(tenantId, preview.backup, {
    allowReplaceHistory: options?.allowReplaceHistory,
    allowUnverifiedLegacyRestore: options?.allowUnverifiedLegacyRestore,
  });
  return preview;
}
