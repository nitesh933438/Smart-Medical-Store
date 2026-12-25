import fs from "node:fs";
import path from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

const PROJECT_ID = "smart-medical-store-rules-test";
const TENANT_A = "tenant-a";
const TENANT_B = "tenant-b";
const NOW = 1_750_000_000_000;

let testEnv: RulesTestEnvironment;

const USERS = {
  ownerA: { uid: "owner-a", email: "owner.a@example.com", email_verified: true },
  managerA: { uid: "manager-a", email: "manager.a@example.com", email_verified: true },
  pharmacistA: { uid: "pharmacist-a", email: "pharma.a@example.com", email_verified: true },
  cashierA: { uid: "cashier-a", email: "cashier.a@example.com", email_verified: true },
  accountantA: { uid: "accountant-a", email: "acct.a@example.com", email_verified: true },
  staffA: { uid: "staff-a", email: "staff.a@example.com", email_verified: true },
  suspendedA: { uid: "suspended-a", email: "susp.a@example.com", email_verified: true },
  ownerB: { uid: "owner-b", email: "owner.b@example.com", email_verified: true },
  superAdmin: { uid: "super-admin", email: "admin@example.com", email_verified: true },
  unverified: { uid: "unverified-1", email: "invitee@example.com", email_verified: false },
  invitee: { uid: "invitee-1", email: "Invitee@Example.com", email_verified: true },
};

function dbFor(user: { uid: string; email: string; email_verified: boolean }) {
  return testEnv
    .authenticatedContext(user.uid, {
      email: user.email,
      email_verified: user.email_verified,
    })
    .firestore();
}

beforeAll(async () => {
  const rules = fs.readFileSync(
    path.resolve(process.cwd(), "firestore.rules"),
    "utf8",
  );
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const adminDb = ctx.firestore();

    await setDoc(doc(adminDb, "platformAdmins", USERS.superAdmin.uid), {
      status: "active",
    });

    await setDoc(doc(adminDb, "tenants", TENANT_A), {
      name: "Alpha Medical",
      status: "active",
      ownerId: USERS.ownerA.uid,
      createdAt: NOW,
    });

    await setDoc(doc(adminDb, "tenants", TENANT_B), {
      name: "Beta Medical",
      status: "active",
      ownerId: USERS.ownerB.uid,
      createdAt: NOW,
    });

    const memberships: Array<[string, string, string, string]> = [
      [TENANT_A, USERS.ownerA.uid, "owner", "active"],
      [TENANT_A, USERS.managerA.uid, "manager", "active"],
      [TENANT_A, USERS.pharmacistA.uid, "pharmacist", "active"],
      [TENANT_A, USERS.cashierA.uid, "cashier", "active"],
      [TENANT_A, USERS.accountantA.uid, "accountant", "active"],
      [TENANT_A, USERS.staffA.uid, "staff", "active"],
      [TENANT_A, USERS.suspendedA.uid, "cashier", "suspended"],
      [TENANT_B, USERS.ownerB.uid, "owner", "active"],
    ];

    for (const [tenantId, uid, role, status] of memberships) {
      await setDoc(doc(adminDb, "tenants", tenantId, "members", uid), {
        userId: uid,
        role,
        status,
        createdAt: NOW,
      });
    }

    await setDoc(doc(adminDb, "tenants", TENANT_A, "medicines", "med-1"), {
      id: "med-1",
      tenantId: TENANT_A,
      name: "Paracetamol",
      status: "active",
      createdAt: NOW,
      updatedAt: NOW,
    });

    await setDoc(doc(adminDb, "tenants", TENANT_B, "medicines", "med-b"), {
      id: "med-b",
      tenantId: TENANT_B,
      name: "Foreign Med",
      status: "active",
      createdAt: NOW,
      updatedAt: NOW,
    });

    await setDoc(doc(adminDb, "tenants", TENANT_A, "batches", "batch-1"), {
      id: "batch-1",
      tenantId: TENANT_A,
      medicineId: "med-1",
      batchNumber: "B-001",
      expiryMonth: 12,
      expiryYear: 2029,
      mrpPaise: 2000,
      purchasePaise: 1200,
      quantity: 10,
      createdAt: NOW,
      updatedAt: NOW,
    });

    await setDoc(doc(adminDb, "tenants", TENANT_A, "paymentLedger", "led-cust"), {
      id: "led-cust",
      tenantId: TENANT_A,
      partyType: "customer",
      partyId: "cust-1",
      partyName: "Rohan",
      entryType: "customer_receipt",
      amountPaise: 1000,
      allocatedPaise: 1000,
      advancePaise: 0,
      paymentMethod: "cash",
      notes: "",
      transactionDate: "2026-06-20",
      createdAt: NOW,
      createdBy: USERS.ownerA.uid,
    });

    await setDoc(doc(adminDb, "tenants", TENANT_A, "paymentLedger", "led-sup"), {
      id: "led-sup",
      tenantId: TENANT_A,
      partyType: "supplier",
      partyId: "sup-1",
      partyName: "Apex Pharma",
      entryType: "supplier_payment",
      amountPaise: 5000,
      allocatedPaise: 5000,
      advancePaise: 0,
      paymentMethod: "upi",
      notes: "",
      transactionDate: "2026-06-20",
      createdAt: NOW,
      createdBy: USERS.ownerA.uid,
    });

    await setDoc(doc(adminDb, "tenants", TENANT_A, "auditLogs", "audit-1"), {
      id: "audit-1",
      tenantId: TENANT_A,
      entity: "medicine",
      entityId: "med-1",
      action: "create",
      description: "Created medicine",
      performedBy: USERS.ownerA.uid,
      performedByName: "Owner A",
      createdAt: NOW,
    });

    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "staffInvitations", "inv-1"),
      {
        tenantId: TENANT_A,
        email: "invitee@example.com",
        role: "cashier",
        status: "pending",
        createdBy: USERS.ownerA.uid,
        createdAt: NOW,
      },
    );
  });
});

describe("Firestore security rules", () => {
  it("denies unauthenticated access everywhere", async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonDb, "tenants", TENANT_A)));
    await assertFails(
      getDoc(doc(anonDb, "tenants", TENANT_A, "medicines", "med-1")),
    );
  });

  it("enforces strict cross-tenant isolation and blocks super_admin from store data", async () => {
    const ownerB = dbFor(USERS.ownerB);
    await assertFails(
      getDoc(doc(ownerB, "tenants", TENANT_A, "medicines", "med-1")),
    );
    await assertFails(
      setDoc(doc(ownerB, "tenants", TENANT_A, "medicines", "med-x"), {
        id: "med-x",
        tenantId: TENANT_A,
        name: "Injected",
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );

    const superAdmin = dbFor(USERS.superAdmin);
    await assertSucceeds(getDoc(doc(superAdmin, "tenants", TENANT_A)));
    await assertFails(
      getDoc(doc(superAdmin, "tenants", TENANT_A, "medicines", "med-1")),
    );
    await assertFails(
      getDoc(doc(superAdmin, "tenants", TENANT_A, "auditLogs", "audit-1")),
    );
  });

  it("lets suspended members read status metadata only and denies all business subcollections", async () => {
    const suspended = dbFor(USERS.suspendedA);
    await assertSucceeds(getDoc(doc(suspended, "tenants", TENANT_A)));
    await assertSucceeds(
      getDoc(doc(suspended, "tenants", TENANT_A, "members", USERS.suspendedA.uid)),
    );
    await assertFails(
      getDoc(doc(suspended, "tenants", TENANT_A, "medicines", "med-1")),
    );
    await assertFails(
      getDoc(doc(suspended, "tenants", TENANT_A, "batches", "batch-1")),
    );

    // Suspended tenant blocks even active owner from subcollections.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), "tenants", TENANT_A), {
        status: "suspended",
      });
    });
    const ownerA = dbFor(USERS.ownerA);
    await assertSucceeds(getDoc(doc(ownerA, "tenants", TENANT_A)));
    await assertFails(
      getDoc(doc(ownerA, "tenants", TENANT_A, "medicines", "med-1")),
    );
  });

  it("enforces role permissions on medicines, batches, and protected immutable fields", async () => {
    const pharmacist = dbFor(USERS.pharmacistA);
    const staff = dbFor(USERS.staffA);
    const owner = dbFor(USERS.ownerA);

    await assertSucceeds(
      getDoc(doc(staff, "tenants", TENANT_A, "medicines", "med-1")),
    );
    await assertFails(
      updateDoc(doc(staff, "tenants", TENANT_A, "medicines", "med-1"), {
        name: "Tampered",
        updatedAt: NOW + 1000,
      }),
    );

    // Pharmacist can update batch but cannot delete or change tenantId/medicineId.
    await assertSucceeds(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-1"), {
        quantity: 8,
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-1"), {
        tenantId: TENANT_B,
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      deleteDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-1")),
    );
    // Owner cannot delete non-empty batch.
    await assertFails(
      deleteDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-1")),
    );
  });

  it("scopes cashier paymentLedger to customer only and stockMovements to sale/return", async () => {
    const cashier = dbFor(USERS.cashierA);

    await assertSucceeds(
      getDoc(doc(cashier, "tenants", TENANT_A, "paymentLedger", "led-cust")),
    );
    await assertFails(
      getDoc(doc(cashier, "tenants", TENANT_A, "paymentLedger", "led-sup")),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "paymentLedger", "led-bad"), {
        id: "led-bad",
        tenantId: TENANT_A,
        partyType: "supplier",
        partyId: "sup-1",
        partyName: "Apex Pharma",
        entryType: "supplier_payment",
        amountPaise: 500,
        allocatedPaise: 500,
        advancePaise: 0,
        paymentMethod: "cash",
        notes: "",
        transactionDate: "2026-06-20",
        createdAt: NOW,
        createdBy: USERS.cashierA.uid,
      }),
    );

    // Stock movement: cashier can record negative sale, blocked from adjustment/positive sale.
    await assertSucceeds(
      setDoc(doc(cashier, "tenants", TENANT_A, "stockMovements", "sm-sale"), {
        id: "sm-sale",
        tenantId: TENANT_A,
        medicineId: "med-1",
        batchId: "batch-1",
        type: "sale",
        quantityChange: -2,
        operationId: "op-1",
        createdAt: NOW,
        createdBy: USERS.cashierA.uid,
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "stockMovements", "sm-adj"), {
        id: "sm-adj",
        tenantId: TENANT_A,
        medicineId: "med-1",
        batchId: "batch-1",
        type: "adjustment",
        quantityChange: 5,
        operationId: "op-2",
        createdAt: NOW,
        createdBy: USERS.cashierA.uid,
      }),
    );
    await assertFails(
      updateDoc(doc(cashier, "tenants", TENANT_A, "stockMovements", "sm-sale"), {
        quantityChange: 0,
      }),
    );
  });

  it("prevents forged audit logs and protects audit log immutability", async () => {
    const cashier = dbFor(USERS.cashierA);
    const owner = dbFor(USERS.ownerA);

    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "auditLogs", "audit-forge"), {
        id: "audit-forge",
        tenantId: TENANT_A,
        entity: "medicine",
        entityId: "med-1",
        action: "create",
        description: "Spoofed owner",
        performedBy: USERS.ownerA.uid,
        performedByName: "Owner A",
        createdAt: NOW,
      }),
    );

    await assertSucceeds(
      setDoc(doc(cashier, "tenants", TENANT_A, "auditLogs", "audit-ok"), {
        id: "audit-ok",
        tenantId: TENANT_A,
        entity: "sale",
        entityId: "sale-1",
        action: "create",
        description: "Created sale",
        performedBy: USERS.cashierA.uid,
        performedByName: "Cashier A",
        createdAt: NOW,
      }),
    );

    await assertFails(
      getDoc(doc(cashier, "tenants", TENANT_A, "auditLogs", "audit-1")),
    );
    await assertSucceeds(
      getDoc(doc(owner, "tenants", TENANT_A, "auditLogs", "audit-1")),
    );
    await assertFails(
      deleteDoc(doc(owner, "tenants", TENANT_A, "auditLogs", "audit-1")),
    );
  });

  it("blocks role self-escalation and requires verified email with lowercase matching for invitations", async () => {
    const manager = dbFor(USERS.managerA);
    await assertFails(
      updateDoc(doc(manager, "tenants", TENANT_A, "members", USERS.managerA.uid), {
        role: "owner",
      }),
    );

    // Unverified user cannot read or accept invitation.
    const unverified = dbFor(USERS.unverified);
    await assertFails(
      getDoc(doc(unverified, "tenants", TENANT_A, "staffInvitations", "inv-1")),
    );

    // Verified invitee with mixed-case auth token email CAN read and accept lowercase invite atomically.
    const invitee = dbFor(USERS.invitee);
    await assertSucceeds(
      getDoc(doc(invitee, "tenants", TENANT_A, "staffInvitations", "inv-1")),
    );

    const batch = writeBatch(invitee);
    batch.update(
      doc(invitee, "tenants", TENANT_A, "staffInvitations", "inv-1"),
      {
        status: "accepted",
        acceptedBy: USERS.invitee.uid,
        acceptedAt: NOW,
      },
    );
    batch.set(
      doc(invitee, "tenants", TENANT_A, "members", USERS.invitee.uid),
      {
        userId: USERS.invitee.uid,
        role: "cashier",
        status: "active",
        createdAt: NOW,
        invitationId: "inv-1",
      },
    );
    batch.set(doc(invitee, "users", USERS.invitee.uid), {
      uid: USERS.invitee.uid,
      name: "New Cashier",
      email: "invitee@example.com",
      tenantId: TENANT_A,
      role: "cashier",
      status: "active",
      createdAt: NOW,
      updatedAt: NOW,
    });
    await assertSucceeds(batch.commit());
  });
});
