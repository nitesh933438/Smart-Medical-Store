import "./returnsDatabase";
import Dexie from "dexie";
import { assertPermission, assertTenantAccess } from "./serviceAccess";
import { canDeleteStoreRecord } from "../../app/permissions";
import { localDb } from "./db";
import { deriveOpeningBalance } from "./accountingService";
import { postPaymentLedgerJournalInTx } from "./accountingEngine";
import { buildSyncOperation } from "./syncQueueService";
import type {
  AuditLogRecord,
  CustomerRecord,
  SyncOperation,
} from "../../types/domain";
import type { PaymentLedgerRecord } from "../../types/paymentLedgerTypes";

export interface CreateCustomerInput {
  tenantId: string;
  name: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  openingBalancePaise?: number;
  notes?: string;
  createdBy: string;
}

export type UpdateCustomerInput = Partial<
  Omit<CreateCustomerInput, "tenantId" | "createdBy">
>;

function createId(): string {
  return crypto.randomUUID();
}

function getLocalDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function normalize(value?: string): string | undefined {
  return value?.trim() || undefined;
}

function validateCustomer(
  input: CreateCustomerInput | UpdateCustomerInput,
): void {
  if ("name" in input && input.name !== undefined && !input.name.trim()) {
    throw new Error("Customer name is required.");
  }

  if (
    "phone" in input &&
    input.phone !== undefined &&
    !/^[0-9]{10}$/.test(input.phone.trim())
  ) {
    throw new Error("Enter a valid 10-digit mobile number.");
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

async function saveCustomerOpeningBalance(
  customer: CustomerRecord,
  userId: string,
  now: number,
): Promise<void> {
  const ledgerTable = localDb.table<PaymentLedgerRecord>("paymentLedger");
  const allocationsTable = localDb.paymentAllocations;
  const auditTable = localDb.table<AuditLogRecord>("auditLogs");
  const syncTable = localDb.table<SyncOperation>("syncQueue");
  const referenceId = `opening:customer:${customer.id}`;

  const [partyLedger, partyAllocations] = await Promise.all([
    ledgerTable
      .where("[tenantId+partyType+partyId]")
      .equals([customer.tenantId, "customer", customer.id])
      .toArray(),
    allocationsTable
      .where("[tenantId+partyType+partyId]")
      .equals([customer.tenantId, "customer", customer.id])
      .toArray(),
  ]);

  const existing = partyLedger.find(
    (record) =>
      record.entryType === "customer_opening_balance" &&
      record.referenceId === referenceId,
  );

  const newBalance = customer.openingBalancePaise ?? 0;
  const derived = deriveOpeningBalance(
    "customer",
    customer.id,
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
        tenantId: customer.tenantId,
        partyType: "customer",
        partyId: customer.id,
        partyName: customer.name,
        entryType: "customer_opening_adjustment",
        amountPaise: Math.abs(delta),
        allocatedPaise: 0,
        advancePaise: 0,
        paymentMethod: "credit",
        referenceId: `opening_adj:${delta > 0 ? "inc" : "dec"}:${customer.id}:${now}`,
        referenceNumber: "OPENING ADJ",
        notes: `Customer opening balance adjustment (${delta > 0 ? "+" : "-"}${Math.abs(delta)} paise)`,
        transactionDate: getLocalDate(),
        createdAt: now,
        createdBy: userId,
      }
    : {
        id: createId(),
        tenantId: customer.tenantId,
        partyType: "customer",
        partyId: customer.id,
        partyName: customer.name,
        entryType: "customer_opening_balance",
        amountPaise: newBalance,
        allocatedPaise: 0,
        advancePaise: 0,
        paymentMethod: "credit",
        referenceId,
        referenceNumber: "OPENING BALANCE",
        notes: "Customer opening balance",
        transactionDate: getLocalDate(),
        createdAt: now,
        createdBy: userId,
      };

  await ledgerTable.add(ledgerRecord);
  await syncTable.add(
    createSyncOperation(
      customer.tenantId,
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
    tenantId: customer.tenantId,
    entity: "payment_ledger",
    entityId: ledgerRecord.id,
    action: "opening_balance",
    description: `Customer opening balance ${existing ? "adjusted" : "set"} for ${customer.name}. Previous: ${oldBalance} paise; new: ${newBalance} paise.`,
    performedBy: userId,
    performedByName: userId,
    createdAt: now,
    metadata: {
      partyType: "customer",
      partyId: customer.id,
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
      customer.tenantId,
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

export async function getCustomers(
  tenantId: string,
): Promise<CustomerRecord[]> {
  assertTenantAccess(tenantId, "Customers", "view");

  return localDb.customers
    .where("[tenantId+name]")
    .between([tenantId, Dexie.minKey], [tenantId, Dexie.maxKey])
    .toArray()
    .then((customers) =>
      customers.sort((a, b) => a.name.localeCompare(b.name)),
    );
}

export async function searchCustomers(
  tenantId: string,
  query: string,
): Promise<CustomerRecord[]> {
  const customers = await getCustomers(tenantId);
  const term = query.trim().toLowerCase();

  if (!term) return customers;

  return customers.filter(
    (customer) =>
      customer.name.toLowerCase().includes(term) ||
      customer.phone.includes(term) ||
      customer.email?.toLowerCase().includes(term) ||
      customer.city?.toLowerCase().includes(term),
  );
}

export async function addCustomer(
  input: CreateCustomerInput,
): Promise<CustomerRecord> {
  const access = assertTenantAccess(input.tenantId, "Customers", "manage");

  if (input.createdBy !== access.userId) {
    throw new Error("The active user does not match the customer creator.");
  }

  validateCustomer(input);

  const name = input.name.trim();
  const phone = input.phone.trim();
  const now = Date.now();

  return localDb.transaction(
    "rw",
    [
      localDb.customers,
      localDb.syncQueue,
      localDb.table("paymentLedger"),
      localDb.paymentAllocations,
      localDb.auditLogs,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const existing = await localDb.customers
        .where("[tenantId+phone]")
        .equals([input.tenantId, phone])
        .filter((customer) => customer.status === "active")
        .first();

      if (existing) {
        throw new Error("A customer with this mobile number already exists.");
      }

      const customer: CustomerRecord = {
        id: createId(),
        tenantId: input.tenantId,
        name,
        phone,
        alternatePhone: normalize(input.alternatePhone),
        email: normalize(input.email)?.toLowerCase(),
        address: normalize(input.address),
        city: normalize(input.city),
        state: normalize(input.state),
        postalCode: normalize(input.postalCode),
        openingBalancePaise: input.openingBalancePaise ?? 0,
        status: "active",
        notes: normalize(input.notes),
        createdAt: now,
        updatedAt: now,
        createdBy: input.createdBy,
      };

      await localDb.customers.add(customer);
      await localDb.syncQueue.add(
        createSyncOperation(
          input.tenantId,
          "customer",
          customer.id,
          "create",
          customer,
          now,
        ),
      );
      await saveCustomerOpeningBalance(customer, access.userId, now);

      return customer;
    },
  );
}

export async function updateCustomer(
  tenantId: string,
  customerId: string,
  changes: UpdateCustomerInput,
): Promise<CustomerRecord> {
  const access = assertTenantAccess(tenantId, "Customers", "manage");
  validateCustomer(changes);

  return localDb.transaction(
    "rw",
    [
      localDb.customers,
      localDb.syncQueue,
      localDb.table("paymentLedger"),
      localDb.paymentAllocations,
      localDb.auditLogs,
      localDb.accounts,
      localDb.journalEntries,
    ],
    async () => {
      const existing = await localDb.customers.get(customerId);

      if (!existing || existing.tenantId !== tenantId) {
        throw new Error("Customer not found.");
      }

      const phone = changes.phone?.trim() ?? existing.phone;
      const duplicate = await localDb.customers
        .where("[tenantId+phone]")
        .equals([tenantId, phone])
        .filter(
          (customer) =>
            customer.id !== customerId && customer.status === "active",
        )
        .first();

      if (duplicate) {
        throw new Error("Another customer already uses this mobile number.");
      }

      const now = Date.now();
      const updated: CustomerRecord = {
        ...existing,
        ...changes,
        name: changes.name?.trim() ?? existing.name,
        phone,
        alternatePhone:
          changes.alternatePhone !== undefined
            ? normalize(changes.alternatePhone)
            : existing.alternatePhone,
        email:
          changes.email !== undefined
            ? normalize(changes.email)?.toLowerCase()
            : existing.email,
        address:
          changes.address !== undefined
            ? normalize(changes.address)
            : existing.address,
        city:
          changes.city !== undefined ? normalize(changes.city) : existing.city,
        state:
          changes.state !== undefined
            ? normalize(changes.state)
            : existing.state,
        postalCode:
          changes.postalCode !== undefined
            ? normalize(changes.postalCode)
            : existing.postalCode,
        notes:
          changes.notes !== undefined
            ? normalize(changes.notes)
            : existing.notes,
        updatedAt: now,
      };

      await localDb.customers.put(updated);
      await localDb.syncQueue.add(
        createSyncOperation(
          tenantId,
          "customer",
          customerId,
          "update",
          updated,
          now,
        ),
      );
      await saveCustomerOpeningBalance(updated, access.userId, now);

      return updated;
    },
  );
}

export async function setCustomerStatus(
  tenantId: string,
  customerId: string,
  status: "active" | "inactive",
): Promise<CustomerRecord> {
  assertTenantAccess(tenantId, "Customers", "manage");

  return localDb.transaction(
    "rw",
    localDb.customers,
    localDb.syncQueue,
    async () => {
      const existing = await localDb.customers.get(customerId);

      if (!existing || existing.tenantId !== tenantId) {
        throw new Error("Customer not found.");
      }

      const updated: CustomerRecord = {
        ...existing,
        status,
        updatedAt: Date.now(),
      };

      await localDb.customers.put(updated);
      await localDb.syncQueue.add(
        createSyncOperation(
          tenantId,
          "customer",
          customerId,
          "update",
          updated,
          updated.updatedAt,
        ),
      );

      return updated;
    },
  );
}

export async function deleteCustomer(
  tenantId: string,
  customerId: string,
): Promise<void> {
  const access = assertTenantAccess(tenantId, "Customers", "manage");
  assertPermission(
    canDeleteStoreRecord(access.role),
    "Only the store owner or manager can delete customers.",
  );

  await localDb.transaction(
    "rw",
    localDb.customers,
    localDb.sales,
    localDb.table("paymentLedger"),
    localDb.syncQueue,
    async () => {
      const customer = await localDb.customers.get(customerId);

      if (!customer || customer.tenantId !== tenantId) {
        throw new Error("Customer not found.");
      }

      const hasSales = await localDb.sales
        .where("tenantId")
        .equals(tenantId)
        .filter((sale) => sale.customerId === customerId)
        .first();

      const ledgerEntries = await localDb
        .table<PaymentLedgerRecord>("paymentLedger")
        .where("[tenantId+partyType+partyId]")
        .equals([tenantId, "customer", customerId])
        .count();

      if (hasSales || ledgerEntries > 0 ||
          (customer.openingBalancePaise ?? 0) !== 0) {
        throw new Error(
          "This customer has financial history. Mark the customer inactive instead.",
        );
      }

      await localDb.customers.delete(customerId);
      await localDb.syncQueue.add(
        createSyncOperation(
          tenantId,
          "customer",
          customerId,
          "delete",
          { id: customerId, tenantId },
          Date.now(),
        ),
      );
    },
  );
}
