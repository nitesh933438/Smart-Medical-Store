
import { assertTenantAccess } from "./serviceAccess";

import { localDb } from "./db";
import { buildSyncOperation } from "./syncQueueService";

import type {
  AuditAction,
  AuditEntity,
  AuditLogRecord,
} from "../../types/domain";

export interface CreateAuditLogInput {
  tenantId: string;
  entity: AuditEntity;
  entityId: string;
  action: AuditAction;
  description: string;
  performedBy: string;
  performedByName: string;
  metadata?: Record<string, unknown>;
}

function createId(): string {
  return crypto.randomUUID();
}

function validateInput(input: CreateAuditLogInput): void {
  if (!input.tenantId.trim()) {
    throw new Error("Store information is required.");
  }

  if (!input.entityId.trim()) {
    throw new Error("Record information is required.");
  }

  if (!input.description.trim()) {
    throw new Error("Audit description is required.");
  }

  if (!input.performedBy.trim()) {
    throw new Error("User information is required.");
  }

  if (!input.performedByName.trim()) {
    throw new Error("User name is required.");
  }
}

export async function addAuditLog(
  input: CreateAuditLogInput
): Promise<AuditLogRecord> {
  const access = assertTenantAccess(
    input.tenantId,
    "Overview",
    "view",
  );

  if (input.performedBy !== access.userId) {
    throw new Error("Audit actor does not match the active user.");
  }

  validateInput(input);

  const now = Date.now();

  const record: AuditLogRecord = {
    id: createId(),
    tenantId: input.tenantId,
    entity: input.entity,
    entityId: input.entityId,
    action: input.action,
    description: input.description.trim(),
    performedBy: access.userId,
    performedByName: input.performedByName.trim(),
    createdAt: now,
    metadata: input.metadata,
  };

  const syncOperation = buildSyncOperation({
    tenantId: input.tenantId,
    entity: "auditLog",
    recordId: record.id,
    operation: "create",
    payload: record,
    actorId: access.userId,
    createdAt: now,
  });

  await localDb.transaction(
    "rw",
    localDb.auditLogs,
    localDb.syncQueue,
    async () => {
      await localDb.auditLogs.add(record);
      await localDb.syncQueue.add(syncOperation);
    }
  );

  return record;
}

export async function getAuditLogs(
  tenantId: string,
  limit = 100
): Promise<AuditLogRecord[]> {
  assertTenantAccess(tenantId, "Audit Logs", "view");

  if (!tenantId.trim()) return [];

  const safeLimit = Number.isSafeInteger(limit)
    ? Math.min(Math.max(limit, 1), 500)
    : 100;

  return localDb.auditLogs
    .where("[tenantId+createdAt]")
    .between(
      [tenantId, 0],
      [tenantId, Number.MAX_SAFE_INTEGER]
    )
    .reverse()
    .limit(safeLimit)
    .toArray();
}

export async function getAuditLogsByEntity(
  tenantId: string,
  entity: AuditEntity,
  entityId: string
): Promise<AuditLogRecord[]> {
  assertTenantAccess(tenantId, "Audit Logs", "view");

  if (!tenantId.trim() || !entityId.trim()) return [];

  return localDb.auditLogs
    .where("[tenantId+entity+createdAt]")
    .between(
      [tenantId, entity, 0],
      [tenantId, entity, Number.MAX_SAFE_INTEGER]
    )
    .reverse()
    .filter((record) => record.entityId === entityId)
    .toArray();
}
