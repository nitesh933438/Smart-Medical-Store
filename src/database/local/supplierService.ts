import "./returnsDatabase";

import { assertPermission, assertTenantAccess } from "./serviceAccess";
import { canDeleteStoreRecord } from "../../app/permissions";
import { localDb } from "./db";
import { deriveOpeningBalance } from "./accountingService";
import { postPaymentLedgerJournalInTx } from "./accountingEngine";
import { buildSyncOperation } from "./syncQueueService";

import type {
  AuditLogRecord,
  SupplierRecord,
  SyncOperation,
} from "../../types/domain";
import type { PaymentLedgerRecord } from "../../types/paymentLedgerTypes";

export interface CreateSupplierInput {
  tenantId: string;
  name: string;
  companyName?: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  openingBalancePaise?: number;
  notes?: string;
  createdBy: string;
}

export type UpdateSupplierInput = Partial<
  Omit<CreateSupplierInput, "tenantId" | "createdBy">
>;

function createId(): string {
  return crypto.randomUUID();
}

function getLocalDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function validateSupplier(
  input: CreateSupplierInput | UpdateSupplierInput,
): void {
  if ("tenantId" in input && input.tenantId !== undefined &&
      !input.tenantId.trim()) {
    throw new Error("Store information is missing.");
  }

  if ("name" in input && input.name !== undefined && !input.name.trim()) {
    throw new Error("Supplier name is required.");
  }

  if ("phone" in input && input.phone !== undefined && !input.phone.trim()) {
    throw new Error("Phone number is required.");
  }

  if (
    input.email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())
  ) {
    throw new Error("Enter a valid email address.");
  }

  if (
    "openingBalancePaise" in input &&
    input.openingBalancePaise !== undefined &&
    (!Number.isSafeInteger(input.openingBalancePaise) ||
      input.openingBalancePaise < 0)
  ) {
    throw new Error("Opening balance must be a valid non-negative amount.");
  }
}

function createSyncOperation(
  tenantId: string,
  entity: string,
  recordId: string,
  operation: SyncOperation["operation"],
  payload: unknown,
  now: number,
  actorId?: string,
): SyncOperation {
  return buildSyncOperation({
    tenantId,
    entity,
    recordId,
    operation,
    payload,
    createdAt: now,
    actorId,
  });
}

async function saveSupplierOpeningBalance(
  supplier: SupplierRecord,
  userId: string,
  now: number,
): Promise<void> {
  const ledgerTable = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const allocationsTable = localDb.paymentAllocations;
  const auditTable = localDb.table<AuditLogRecord>("auditLogs");
  const syncTable = localDb.table<SyncOperation>("syncQueue");
  const referenceId = `opening:supplier:${supplier.id}`;

  const [partyLedger, partyAllocations] = await Promise.all([
    ledgerTable
      .where("[tenantId+partyType+partyId]")
      .equals([supplier.tenantId, "supplier", supplier.id])
      .toArray(),
    allocationsTable
      .where("[tenantId+partyType+partyId]")
      .equals([supplier.tenantId, "supplier", supplier.id])
      .toArray(),
  ]);

  const existing = partyLedger.find(
    (record) =>
      record.entryType === "supplier_opening_balance" &&
      record.referenceId === referenceId,
  );

  const newBalance = supplier.openingBalancePaise ?? 0;
  const derived = deriveOpeningBalance(
    "supplier",
    supplier.id,
    partyLedger,
    partyAllocations,
    0,
  );
  const oldBalance = existing ? derived.netOpeningPaise : 0;

  if (
    !Number.isSafeInteger(newBalance) ||
    newBalance < 0 ||
    newBalance < derived.allocatedPaise
  ) {
    throw new Error(
      "Opening balance cannot be lower than the amount already adjusted through payments.",
    );
  }

  const delta = newBalance - oldBalance;
  if (delta === 0) return;

  // Never mutate an existing paymentLedger row: create the initial opening
  // balance once, and record any subsequent change as an immutable adjustment.
  const ledgerRecord: PaymentLedgerRecord = existing
    ? {
        id: createId(),
        tenantId: supplier.tenantId,
        partyType: "supplier",
        partyId: supplier.id,
        partyName: supplier.name,
        entryType: "supplier_opening_adjustment",
        amountPaise: Math.abs(delta),
        allocatedPaise: 0,
        advancePaise: 0,
        paymentMethod: "credit",
        referenceId: `opening_adj:${delta > 0 ? "inc" : "dec"}:${supplier.id}:${now}`,
        referenceNumber: "OPENING ADJ",
        notes: `Supplier opening balance adjustment (${delta > 0 ? "+" : "-"}${Math.abs(delta)} paise)`,
        transactionDate: getLocalDate(),
        createdAt: now,
        createdBy: userId,
      }
    : {
        id: createId(),
        tenantId: supplier.tenantId,
        partyType: "supplier",
        partyId: supplier.id,
        partyName: supplier.name,
        entryType: "supplier_opening_balance",
        amountPaise: newBalance,
        allocatedPaise: 0,
        advancePaise: 0,
        paymentMethod: "credit",
        referenceId,
        referenceNumber: "OPENING BALANCE",
        notes: "Supplier opening balance",
        transactionDate: getLocalDate(),
        createdAt: now,
        createdBy: userId,
      };

  await ledgerTable.add(ledgerRecord);
  await syncTable.add(
    createSyncOperation(
      supplier.tenantId,
      "paymentLedger",
      ledgerRecord.id,
      "create",
      ledgerRecord,
      now,
      userId,
    ),
  );

  const auditRecord: AuditLogRecord = {
    id: createId(),
    tenantId: supplier.tenantId,
    entity: "payment_ledger",
    entityId: ledgerRecord.id,
    action: "opening_balance",
    description: `Supplier opening balance ${existing ? "adjusted" : "set"} for ${supplier.name}. Previous: ${oldBalance} paise; new: ${newBalance} paise.`,
    performedBy: userId,
    performedByName: userId,
    createdAt: now,
    metadata: {
      partyType: "supplier",
      partyId: supplier.id,
      oldBalancePaise: oldBalance,
      newBalancePaise: newBalance,
      deltaPaise: delta,
      allocatedPaise: derived.allocatedPaise,
      referenceId: ledgerRecord.referenceId,
    },
  };

  await auditTable.add(auditRecord);
  await syncTable.add(
    createSyncOperation(
      supplier.tenantId,
      "auditLog",
      auditRecord.id,
      "create",
      auditRecord,
      now,
      userId,
    ),
  );
  await postPaymentLedgerJournalInTx({
    entry: ledgerRecord,
    actorId: userId,
    queueSync: true,
  });
}

export async function getSuppliers(
  tenantId: string,
): Promise<SupplierRecord[]> {
  assertTenantAccess(tenantId, "Suppliers", "view");

  return localDb.suppliers
    .where("tenantId")
    .equals(tenantId)
    .reverse()
    .sortBy("createdAt");
}

export async function searchSuppliers(
  tenantId: string,
  query: string,
): Promise<SupplierRecord[]> {
  const suppliers = await getSuppliers(tenantId);
  const normalized = query.trim().toLowerCase();

  if (!normalized) return suppliers;

  return suppliers.filter((supplier) =>
    [
      supplier.name,
      supplier.companyName,
      supplier.phone,
      supplier.email,
      supplier.gstin,
      supplier.city,
    ]
      .filter(Boolean)
      .some((value) => value!.toLowerCase().includes(normalized)),
  );
}

export async function addSupplier(
  input: CreateSupplierInput,
): Promise<SupplierRecord> {
  const access = assertTenantAccess(input.tenantId, "Suppliers", "manage");

  validateSupplier(input);

  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the supplier creator.");
  }

  const now = Date.now();

  return localDb.transaction(
    "rw",
    [
      localDb.suppliers,
      localDb.syncQueue,
      localDb.table("paymentLedger"),
      localDb.paymentAllocations,
      localDb.auditLogs,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const duplicate = await localDb.suppliers
        .where("tenantId")
        .equals(input.tenantId)
        .filter(
          (supplier) =>
            supplier.phone.trim() === input.phone.trim() &&
            supplier.status === "active",
        )
        .first();

      if (duplicate) {
        throw new Error("A supplier with this phone number already exists.");
      }

      const supplier: SupplierRecord = {
        id: createId(),
        tenantId: input.tenantId,
        name: input.name.trim(),
        companyName: input.companyName?.trim() || undefined,
        phone: input.phone.trim(),
        alternatePhone: input.alternatePhone?.trim() || undefined,
        email: input.email?.trim().toLowerCase() || undefined,
        gstin: input.gstin?.trim().toUpperCase() || undefined,
        address: input.address?.trim() || undefined,
        city: input.city?.trim() || undefined,
        state: input.state?.trim() || undefined,
        postalCode: input.postalCode?.trim() || undefined,
        openingBalancePaise: input.openingBalancePaise ?? 0,
        status: "active",
        notes: input.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
        createdBy: input.createdBy,
      };

      await localDb.suppliers.add(supplier);
      await localDb.syncQueue.add(
        createSyncOperation(
          input.tenantId,
          "supplier",
          supplier.id,
          "create",
          supplier,
          now,
        ),
      );

      await saveSupplierOpeningBalance(supplier, access.userId, now);

      return supplier;
    },
  );
}

export async function updateSupplier(
  tenantId: string,
  supplierId: string,
  changes: UpdateSupplierInput,
): Promise<SupplierRecord> {
  const access = assertTenantAccess(tenantId, "Suppliers", "manage");

  if (!tenantId || !supplierId) {
    throw new Error("Supplier information is missing.");
  }

  validateSupplier(changes);

  return localDb.transaction(
    "rw",
    [
      localDb.suppliers,
      localDb.syncQueue,
      localDb.table("paymentLedger"),
      localDb.paymentAllocations,
      localDb.auditLogs,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const existing = await localDb.suppliers.get(supplierId);

      if (!existing || existing.tenantId !== tenantId) {
        throw new Error("Supplier not found.");
      }

      const phone = changes.phone?.trim() ?? existing.phone;

      if (!phone) {
        throw new Error("Phone number cannot be empty.");
      }

      const duplicate = await localDb.suppliers
        .where("tenantId")
        .equals(tenantId)
        .filter(
          (supplier) =>
            supplier.id !== supplierId &&
            supplier.phone.trim() === phone &&
            supplier.status === "active",
        )
        .first();

      if (duplicate) {
        throw new Error("Another supplier already uses this phone number.");
      }

      const now = Date.now();
      const updated: SupplierRecord = {
        ...existing,
        ...changes,
        name: changes.name?.trim() ?? existing.name,
        phone,
        companyName:
          changes.companyName === undefined
            ? existing.companyName
            : changes.companyName.trim() || undefined,
        alternatePhone:
          changes.alternatePhone === undefined
            ? existing.alternatePhone
            : changes.alternatePhone.trim() || undefined,
        email:
          changes.email === undefined
            ? existing.email
            : changes.email.trim().toLowerCase() || undefined,
        gstin:
          changes.gstin === undefined
            ? existing.gstin
            : changes.gstin.trim().toUpperCase() || undefined,
        address:
          changes.address === undefined
            ? existing.address
            : changes.address.trim() || undefined,
        city:
          changes.city === undefined
            ? existing.city
            : changes.city.trim() || undefined,
        state:
          changes.state === undefined
            ? existing.state
            : changes.state.trim() || undefined,
        postalCode:
          changes.postalCode === undefined
            ? existing.postalCode
            : changes.postalCode.trim() || undefined,
        notes:
          changes.notes === undefined
            ? existing.notes
            : changes.notes.trim() || undefined,
        updatedAt: now,
      };

      await localDb.suppliers.put(updated);
      await localDb.syncQueue.add(
        createSyncOperation(
          tenantId,
          "supplier",
          supplierId,
          "update",
          updated,
          now,
        ),
      );

      // Keep opening-balance ledger name and amount in sync.
      await saveSupplierOpeningBalance(updated, access.userId, now);

      return updated;
    },
  );
}

export async function setSupplierStatus(
  tenantId: string,
  supplierId: string,
  status: "active" | "inactive",
): Promise<void> {
  assertTenantAccess(tenantId, "Suppliers", "manage");

  if (!tenantId || !supplierId) {
    throw new Error("Supplier information is missing.");
  }

  await localDb.transaction(
    "rw",
    localDb.suppliers,
    localDb.syncQueue,
    async () => {
      const supplier = await localDb.suppliers.get(supplierId);

      if (!supplier || supplier.tenantId !== tenantId) {
        throw new Error("Supplier not found.");
      }

      const now = Date.now();
      const updated: SupplierRecord = {
        ...supplier,
        status,
        updatedAt: now,
      };

      await localDb.suppliers.put(updated);
      await localDb.syncQueue.add(
        createSyncOperation(
          tenantId,
          "supplier",
          supplierId,
          "update",
          updated,
          now,
        ),
      );
    },
  );
}

export async function deleteSupplier(
  tenantId: string,
  supplierId: string,
): Promise<void> {
  const access = assertTenantAccess(tenantId, "Suppliers", "manage");
  assertPermission(
    canDeleteStoreRecord(access.role),
    "Only the store owner or manager can delete suppliers.",
  );

  if (!tenantId || !supplierId) {
    throw new Error("Supplier information is missing.");
  }

  await localDb.transaction(
    "rw",
    localDb.suppliers,
    localDb.purchases,
    localDb.table("paymentLedger"),
    localDb.syncQueue,
    async () => {
      const supplier = await localDb.suppliers.get(supplierId);

      if (!supplier || supplier.tenantId !== tenantId) {
        throw new Error("Supplier not found.");
      }

      const hasPurchases = await localDb.purchases
        .where("tenantId")
        .equals(tenantId)
        .filter((purchase) => purchase.supplierId === supplierId)
        .first();

      const ledgerEntries = await localDb
        .table<PaymentLedgerRecord>("paymentLedger")
        .where("[tenantId+partyType+partyId]")
        .equals([tenantId, "supplier", supplierId])
        .count();

      if (
        hasPurchases ||
        ledgerEntries > 0 ||
        (supplier.openingBalancePaise ?? 0) !== 0
      ) {
        throw new Error(
          "This supplier has purchase or financial history. Mark it inactive instead.",
        );
      }

      await localDb.suppliers.delete(supplierId);
      await localDb.syncQueue.add(
        createSyncOperation(
          tenantId,
          "supplier",
          supplierId,
          "delete",
          { id: supplierId, tenantId },
          Date.now(),
        ),
      );
    },
  );
}