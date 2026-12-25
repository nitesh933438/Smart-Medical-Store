import fs from "node:fs";
import path from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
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
  secondOwnerA: { uid: "owner-a2", email: "owner.a2@example.com", email_verified: true },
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
  wrongInvitee: { uid: "wrong-invitee", email: "other@example.com", email_verified: true },
  applicant: { uid: "applicant-1", email: "Applicant@Example.com", email_verified: true },
  applicantReject: { uid: "applicant-2", email: "reject@example.com", email_verified: true },
  unverifiedApplicant: { uid: "applicant-3", email: "unver.app@example.com", email_verified: false },
};

const BUSINESS_COLLECTIONS: Array<[string, string]> = [
  ["medicines", "med-1"],
  ["batches", "batch-1"],
  ["sales", "sale-1"],
  ["saleItems", "si-1"],
  ["purchases", "pur-1"],
  ["purchaseItems", "pi-1"],
  ["salesReturns", "sr-1"],
  ["salesReturnItems", "sri-1"],
  ["purchaseReturns", "pr-1"],
  ["purchaseReturnItems", "pri-1"],
  ["customers", "cust-1"],
  ["suppliers", "sup-1"],
  ["expenses", "exp-1"],
  ["paymentLedger", "led-cust"],
  ["stockMovements", "sm-1"],
  ["auditLogs", "audit-1"],
];

function dbFor(user: { uid: string; email: string; email_verified: boolean }) {
  return testEnv
    .authenticatedContext(user.uid, {
      email: user.email,
      email_verified: user.email_verified,
    })
    .firestore();
}

function makeSaleDoc(
  id: string,
  tenantId: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    invoiceNumber: `INV-${id}`,
    customerId: "cust-1",
    customerName: "Rohan",
    saleDate: NOW,
    subtotalPaise: 2000,
    discountPaise: 200,
    taxPaise: 180,
    totalPaise: 1980,
    paidPaise: 1000,
    duePaise: 980,
    paymentMethod: "cash",
    status: "completed",
    createdAt: NOW,
    updatedAt: NOW,
    createdBy,
    ...overrides,
  };
}

function makeSaleItemDoc(
  id: string,
  tenantId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    saleId: "sale-1",
    medicineId: "med-1",
    batchId: "batch-1",
    medicineName: "Paracetamol",
    batchNumber: "B-001",
    expiryMonth: 12,
    expiryYear: 2029,
    quantity: 2,
    unitPricePaise: 1000,
    discountPaise: 100,
    taxPaise: 90,
    lineTotalPaise: 990,
    createdAt: NOW,
    ...overrides,
  };
}

function makePurchaseDoc(
  id: string,
  tenantId: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    invoiceNumber: `PUR-${id}`,
    supplierId: "sup-1",
    supplierName: "Apex Pharma",
    purchaseDate: NOW,
    subtotalPaise: 5000,
    discountPaise: 500,
    taxPaise: 450,
    totalPaise: 4950,
    paidPaise: 2000,
    duePaise: 2950,
    status: "completed",
    createdAt: NOW,
    updatedAt: NOW,
    createdBy,
    ...overrides,
  };
}

function makePurchaseItemDoc(
  id: string,
  tenantId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    purchaseId: "pur-1",
    medicineId: "med-1",
    batchId: "batch-1",
    medicineName: "Paracetamol",
    batchNumber: "B-001",
    expiryMonth: 12,
    expiryYear: 2029,
    quantity: 5,
    purchasePricePaise: 1000,
    mrpPaise: 2000,
    discountPaise: 0,
    taxPaise: 0,
    lineTotalPaise: 5000,
    createdAt: NOW,
    ...overrides,
  };
}

function makeSalesReturnDoc(
  id: string,
  tenantId: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    saleId: "sale-1",
    invoiceNumber: "INV-sale-1",
    customerId: "cust-1",
    customerName: "Rohan",
    returnDate: "2026-06-21",
    totalReturnPaise: 500,
    refundMethod: "cash",
    status: "completed",
    reason: "Damaged",
    notes: "",
    createdAt: NOW,
    createdBy,
    ...overrides,
  };
}

function makeSalesReturnItemDoc(
  id: string,
  tenantId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    returnId: "sr-1",
    saleId: "sale-1",
    saleItemId: "si-1",
    medicineId: "med-1",
    batchId: "batch-1",
    medicineName: "Paracetamol",
    batchNumber: "B-001",
    quantity: 1,
    unitPricePaise: 500,
    returnAmountPaise: 500,
    restockable: true,
    createdAt: NOW,
    ...overrides,
  };
}

function makePurchaseReturnDoc(
  id: string,
  tenantId: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    purchaseId: "pur-1",
    invoiceNumber: "PUR-pur-1",
    supplierId: "sup-1",
    supplierName: "Apex Pharma",
    returnDate: "2026-06-21",
    totalReturnPaise: 1000,
    status: "completed",
    reason: "Near expiry",
    notes: "",
    createdAt: NOW,
    createdBy,
    ...overrides,
  };
}

function makePurchaseReturnItemDoc(
  id: string,
  tenantId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    returnId: "pr-1",
    purchaseId: "pur-1",
    purchaseItemId: "pi-1",
    medicineId: "med-1",
    batchId: "batch-1",
    medicineName: "Paracetamol",
    batchNumber: "B-001",
    quantity: 1,
    purchasePricePaise: 1000,
    returnAmountPaise: 1000,
    createdAt: NOW,
    ...overrides,
  };
}

function makeLedgerDoc(
  id: string,
  tenantId: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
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
    createdBy,
    ...overrides,
  };
}

function makeExpenseDoc(
  id: string,
  tenantId: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    category: "electricity",
    title: "Monthly Bill",
    amountPaise: 250000,
    paymentMethod: "upi",
    expenseDate: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    createdBy,
    ...overrides,
  };
}

function makeCustomerDoc(
  id: string,
  tenantId: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    name: "Rohan",
    phone: "9876543210",
    openingBalancePaise: 0,
    status: "active",
    createdAt: NOW,
    updatedAt: NOW,
    createdBy,
    ...overrides,
  };
}

function makeSupplierDoc(
  id: string,
  tenantId: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    name: "Apex Pharma",
    phone: "9123456789",
    openingBalancePaise: 0,
    status: "active",
    createdAt: NOW,
    updatedAt: NOW,
    createdBy,
    ...overrides,
  };
}

function makeStockMovementDoc(
  id: string,
  tenantId: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    medicineId: "med-1",
    batchId: "batch-1",
    type: "sale",
    quantityChange: -2,
    operationId: `op-${id}`,
    createdAt: NOW,
    createdBy,
    ...overrides,
  };
}

function makeAuditLogDoc(
  id: string,
  tenantId: string,
  performedBy: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    tenantId,
    entity: "sale",
    entityId: "sale-1",
    action: "create",
    description: "Created sale",
    performedBy,
    performedByName: "Actor",
    createdAt: NOW,
    ...overrides,
  };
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
      [TENANT_A, USERS.secondOwnerA.uid, "owner", "active"],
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

    await setDoc(doc(adminDb, "tenants", TENANT_A, "settings", "general"), {
      storeName: "Alpha Medical",
      ownerName: "Owner A",
      phone: "9876543210",
      email: "owner.a@example.com",
      address: "Main Road",
      city: "Patna",
      state: "Bihar",
      postalCode: "800001",
      theme: "system",
      updatedAt: Timestamp.fromMillis(NOW),
      updatedBy: USERS.ownerA.uid,
    });

    await setDoc(doc(adminDb, "tenants", TENANT_A, "medicines", "med-1"), {
      id: "med-1",
      tenantId: TENANT_A,
      name: "Paracetamol",
      status: "active",
      createdAt: NOW,
      updatedAt: NOW,
    });

    await setDoc(doc(adminDb, "tenants", TENANT_A, "medicines", "med-empty"), {
      id: "med-empty",
      tenantId: TENANT_A,
      name: "Empty Med",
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

    await setDoc(doc(adminDb, "tenants", TENANT_A, "batches", "batch-empty"), {
      id: "batch-empty",
      tenantId: TENANT_A,
      medicineId: "med-empty",
      batchNumber: "B-000",
      expiryMonth: 12,
      expiryYear: 2029,
      mrpPaise: 2000,
      purchasePaise: 1200,
      quantity: 0,
      createdAt: NOW,
      updatedAt: NOW,
    });

    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "customers", "cust-1"),
      makeCustomerDoc("cust-1", TENANT_A, USERS.ownerA.uid),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "suppliers", "sup-1"),
      makeSupplierDoc("sup-1", TENANT_A, USERS.ownerA.uid),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "expenses", "exp-1"),
      makeExpenseDoc("exp-1", TENANT_A, USERS.ownerA.uid),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "sales", "sale-1"),
      makeSaleDoc("sale-1", TENANT_A, USERS.cashierA.uid),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "saleItems", "si-1"),
      makeSaleItemDoc("si-1", TENANT_A),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "purchases", "pur-1"),
      makePurchaseDoc("pur-1", TENANT_A, USERS.pharmacistA.uid),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "purchaseItems", "pi-1"),
      makePurchaseItemDoc("pi-1", TENANT_A),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "salesReturns", "sr-1"),
      makeSalesReturnDoc("sr-1", TENANT_A, USERS.cashierA.uid),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "salesReturnItems", "sri-1"),
      makeSalesReturnItemDoc("sri-1", TENANT_A),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "purchaseReturns", "pr-1"),
      makePurchaseReturnDoc("pr-1", TENANT_A, USERS.pharmacistA.uid),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "purchaseReturnItems", "pri-1"),
      makePurchaseReturnItemDoc("pri-1", TENANT_A),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "paymentLedger", "led-cust"),
      makeLedgerDoc("led-cust", TENANT_A, USERS.ownerA.uid),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "paymentLedger", "led-sup"),
      makeLedgerDoc("led-sup", TENANT_A, USERS.ownerA.uid, {
        partyType: "supplier",
        partyId: "sup-1",
        partyName: "Apex Pharma",
        entryType: "supplier_payment",
        amountPaise: 5000,
        allocatedPaise: 5000,
        advancePaise: 0,
        paymentMethod: "upi",
      }),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "stockMovements", "sm-1"),
      makeStockMovementDoc("sm-1", TENANT_A, USERS.pharmacistA.uid),
    );
    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "auditLogs", "audit-1"),
      makeAuditLogDoc("audit-1", TENANT_A, USERS.ownerA.uid, {
        entity: "medicine",
        entityId: "med-1",
        description: "Created medicine",
        performedByName: "Owner A",
      }),
    );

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

    await setDoc(
      doc(adminDb, "tenants", TENANT_A, "staffInvitations", "inv-accepted"),
      {
        tenantId: TENANT_A,
        email: "invitee@example.com",
        role: "cashier",
        status: "accepted",
        acceptedBy: "someone-else",
        acceptedAt: NOW,
        createdBy: USERS.ownerA.uid,
        createdAt: NOW,
      },
    );

    // Seed one pending application for rejection workflow test.
    await setDoc(doc(adminDb, "users", USERS.applicantReject.uid), {
      uid: USERS.applicantReject.uid,
      name: "Reject Applicant",
      email: "reject@example.com",
      phone: "9999999999",
      status: "pending",
      applicationId: USERS.applicantReject.uid,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await setDoc(doc(adminDb, "storeApplications", USERS.applicantReject.uid), {
      storeName: "Reject Pharmacy",
      ownerName: "Reject Applicant",
      ownerEmail: "reject@example.com",
      phone: "9999999999",
      address: "10 Lane",
      city: "Delhi",
      state: "Delhi",
      postalCode: "110001",
      userId: USERS.applicantReject.uid,
      status: "pending",
      createdAt: NOW,
      updatedAt: NOW,
      submittedAt: Timestamp.fromMillis(NOW),
    });
  });
});

describe("Firestore security rules", () => {
  it("denies unauthenticated get, list, create, update, and delete across collections", async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();

    await assertFails(getDoc(doc(anonDb, "tenants", TENANT_A)));
    await assertFails(getDocs(collection(anonDb, "tenants")));
    await assertFails(getDoc(doc(anonDb, "users", USERS.ownerA.uid)));
    await assertFails(getDoc(doc(anonDb, "platformAdmins", USERS.superAdmin.uid)));
    await assertFails(getDoc(doc(anonDb, "storeApplications", USERS.applicantReject.uid)));
    await assertFails(getDoc(doc(anonDb, "tenants", TENANT_A, "settings", "general")));
    await assertFails(getDocs(collection(anonDb, "tenants", TENANT_A, "members")));
    await assertFails(getDocs(collection(anonDb, "tenants", TENANT_A, "staffInvitations")));

    for (const [colName, docId] of BUSINESS_COLLECTIONS) {
      await assertFails(getDoc(doc(anonDb, "tenants", TENANT_A, colName, docId)));
      await assertFails(getDocs(collection(anonDb, "tenants", TENANT_A, colName)));
    }

    await assertFails(
      setDoc(doc(anonDb, "tenants", TENANT_A, "medicines", "med-anon"), {
        id: "med-anon",
        tenantId: TENANT_A,
        name: "Anon Med",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertFails(
      updateDoc(doc(anonDb, "tenants", TENANT_A, "medicines", "med-1"), {
        name: "Anon Edit",
        updatedAt: NOW + 1,
      }),
    );
    await assertFails(
      deleteDoc(doc(anonDb, "tenants", TENANT_A, "medicines", "med-1")),
    );
  });

  it("enforces strict cross-tenant isolation across all collections and blocks super_admin from store data", async () => {
    const ownerB = dbFor(USERS.ownerB);
    const superAdmin = dbFor(USERS.superAdmin);

    await assertFails(getDoc(doc(ownerB, "tenants", TENANT_A)));
    await assertFails(getDocs(collection(ownerB, "tenants")));
    await assertFails(getDoc(doc(ownerB, "tenants", TENANT_A, "settings", "general")));
    await assertFails(getDocs(collection(ownerB, "tenants", TENANT_A, "members")));
    await assertFails(getDocs(collection(ownerB, "tenants", TENANT_A, "staffInvitations")));

    for (const [colName, docId] of BUSINESS_COLLECTIONS) {
      await assertFails(getDoc(doc(ownerB, "tenants", TENANT_A, colName, docId)));
      await assertFails(getDocs(collection(ownerB, "tenants", TENANT_A, colName)));
    }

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
    await assertFails(
      updateDoc(doc(ownerB, "tenants", TENANT_A, "customers", "cust-1"), {
        name: "Cross-tenant Edit",
        updatedAt: NOW + 1,
      }),
    );
    await assertFails(
      deleteDoc(doc(ownerB, "tenants", TENANT_A, "medicines", "med-1")),
    );
    await assertFails(
      setDoc(
        doc(ownerB, "tenants", TENANT_A, "sales", "sale-cross"),
        makeSaleDoc("sale-cross", TENANT_A, USERS.ownerB.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(ownerB, "tenants", TENANT_A, "paymentLedger", "led-cross"),
        makeLedgerDoc("led-cross", TENANT_A, USERS.ownerB.uid),
      ),
    );

    // super_admin can inspect tenant metadata & list, NOT business subcollections.
    await assertSucceeds(getDoc(doc(superAdmin, "tenants", TENANT_A)));
    await assertSucceeds(getDocs(collection(superAdmin, "tenants")));
    for (const [colName, docId] of BUSINESS_COLLECTIONS) {
      await assertFails(getDoc(doc(superAdmin, "tenants", TENANT_A, colName, docId)));
    }
    await assertFails(
      setDoc(doc(superAdmin, "tenants", TENANT_A, "expenses", "exp-sa"), {
        ...makeExpenseDoc("exp-sa", TENANT_A, USERS.superAdmin.uid),
      }),
    );
  });

  it("denies suspended members and suspended tenants all business reads and writes", async () => {
    const suspended = dbFor(USERS.suspendedA);

    await assertSucceeds(getDoc(doc(suspended, "tenants", TENANT_A)));
    await assertSucceeds(
      getDoc(doc(suspended, "tenants", TENANT_A, "members", USERS.suspendedA.uid)),
    );
    for (const [colName, docId] of BUSINESS_COLLECTIONS) {
      await assertFails(getDoc(doc(suspended, "tenants", TENANT_A, colName, docId)));
    }
    await assertFails(
      setDoc(
        doc(suspended, "tenants", TENANT_A, "sales", "sale-susp"),
        makeSaleDoc("sale-susp", TENANT_A, USERS.suspendedA.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(suspended, "tenants", TENANT_A, "auditLogs", "audit-susp"),
        makeAuditLogDoc("audit-susp", TENANT_A, USERS.suspendedA.uid),
      ),
    );

    // Suspend the entire tenant and verify even active owner cannot access/write data.
    const superAdmin = dbFor(USERS.superAdmin);
    await assertSucceeds(
      updateDoc(doc(superAdmin, "tenants", TENANT_A), {
        status: "suspended",
        updatedAt: NOW + 1000,
      }),
    );

    const ownerA = dbFor(USERS.ownerA);
    await assertSucceeds(getDoc(doc(ownerA, "tenants", TENANT_A)));
    for (const [colName, docId] of BUSINESS_COLLECTIONS) {
      await assertFails(getDoc(doc(ownerA, "tenants", TENANT_A, colName, docId)));
    }
    await assertFails(
      setDoc(
        doc(ownerA, "tenants", TENANT_A, "expenses", "exp-susp"),
        makeExpenseDoc("exp-susp", TENANT_A, USERS.ownerA.uid),
      ),
    );
    await assertFails(
      updateDoc(doc(ownerA, "tenants", TENANT_A, "settings", "general"), {
        storeName: "Blocked Edit",
        updatedAt: serverTimestamp(),
        updatedBy: USERS.ownerA.uid,
      }),
    );
  });

  it("enforces role matrix across medicines, batches, parties, expenses, and settings", async () => {
    const owner = dbFor(USERS.ownerA);
    const manager = dbFor(USERS.managerA);
    const pharmacist = dbFor(USERS.pharmacistA);
    const cashier = dbFor(USERS.cashierA);
    const accountant = dbFor(USERS.accountantA);
    const staff = dbFor(USERS.staffA);

    // Medicines & batches
    await assertSucceeds(getDoc(doc(staff, "tenants", TENANT_A, "medicines", "med-1")));
    await assertFails(
      updateDoc(doc(staff, "tenants", TENANT_A, "medicines", "med-1"), {
        name: "Tampered",
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "medicines", "med-c"), {
        id: "med-c",
        tenantId: TENANT_A,
        name: "Cashier Med",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-1"), {
        quantity: 8,
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      deleteDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-1")),
    );
    await assertFails(
      deleteDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-1")),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-badprice"), {
        id: "batch-badprice",
        tenantId: TENANT_A,
        medicineId: "med-1",
        batchNumber: "B-BAD",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 1000,
        purchasePaise: 1500,
        quantity: 5,
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );

    // Customers & suppliers
    await assertSucceeds(getDoc(doc(pharmacist, "tenants", TENANT_A, "customers", "cust-1")));
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "customers", "cust-p"),
        makeCustomerDoc("cust-p", TENANT_A, USERS.pharmacistA.uid),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "customers", "cust-c"),
        makeCustomerDoc("cust-c", TENANT_A, USERS.cashierA.uid),
      ),
    );
    await assertFails(deleteDoc(doc(cashier, "tenants", TENANT_A, "customers", "cust-1")));

    await assertFails(getDoc(doc(cashier, "tenants", TENANT_A, "suppliers", "sup-1")));
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "suppliers", "sup-p"),
        makeSupplierDoc("sup-p", TENANT_A, USERS.pharmacistA.uid),
      ),
    );
    await assertFails(deleteDoc(doc(pharmacist, "tenants", TENANT_A, "suppliers", "sup-1")));
    await assertSucceeds(getDoc(doc(accountant, "tenants", TENANT_A, "suppliers", "sup-1")));
    await assertFails(
      setDoc(
        doc(accountant, "tenants", TENANT_A, "suppliers", "sup-a"),
        makeSupplierDoc("sup-a", TENANT_A, USERS.accountantA.uid),
      ),
    );

    // Expenses: accountant can read & create, NOT update/delete; manager can update/delete; pharmacist denied.
    await assertFails(getDoc(doc(pharmacist, "tenants", TENANT_A, "expenses", "exp-1")));
    await assertFails(getDoc(doc(cashier, "tenants", TENANT_A, "expenses", "exp-1")));
    await assertSucceeds(getDoc(doc(accountant, "tenants", TENANT_A, "expenses", "exp-1")));
    await assertSucceeds(
      setDoc(
        doc(accountant, "tenants", TENANT_A, "expenses", "exp-acc"),
        makeExpenseDoc("exp-acc", TENANT_A, USERS.accountantA.uid),
      ),
    );
    await assertFails(
      updateDoc(doc(accountant, "tenants", TENANT_A, "expenses", "exp-acc"), {
        title: "Altered by Accountant",
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(deleteDoc(doc(accountant, "tenants", TENANT_A, "expenses", "exp-acc")));
    await assertSucceeds(
      updateDoc(doc(manager, "tenants", TENANT_A, "expenses", "exp-acc"), {
        title: "Approved by Manager",
        updatedAt: NOW + 2000,
      }),
    );

    // Settings: active member can read, ONLY owner can update.
    await assertSucceeds(getDoc(doc(manager, "tenants", TENANT_A, "settings", "general")));
    await assertFails(
      updateDoc(doc(manager, "tenants", TENANT_A, "settings", "general"), {
        theme: "dark",
        updatedAt: serverTimestamp(),
        updatedBy: USERS.managerA.uid,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "settings", "general"), {
        theme: "dark",
        updatedAt: serverTimestamp(),
        updatedBy: USERS.ownerA.uid,
      }),
    );

    // Staff cannot read financial/party collections.
    await assertFails(getDoc(doc(staff, "tenants", TENANT_A, "sales", "sale-1")));
    await assertFails(getDoc(doc(staff, "tenants", TENANT_A, "purchases", "pur-1")));
    await assertFails(getDoc(doc(staff, "tenants", TENANT_A, "expenses", "exp-1")));
    await assertFails(getDoc(doc(staff, "tenants", TENANT_A, "paymentLedger", "led-cust")));
    await assertFails(getDoc(doc(staff, "tenants", TENANT_A, "stockMovements", "sm-1")));
    await assertFails(getDoc(doc(staff, "tenants", TENANT_A, "auditLogs", "audit-1")));
  });

  it("enforces role matrix across sales, purchases, returns, ledger, stockMovements, and auditLogs", async () => {
    const pharmacist = dbFor(USERS.pharmacistA);
    const cashier = dbFor(USERS.cashierA);
    const accountant = dbFor(USERS.accountantA);
    const manager = dbFor(USERS.managerA);
    const owner = dbFor(USERS.ownerA);

    // Sales & saleItems
    await assertSucceeds(getDoc(doc(pharmacist, "tenants", TENANT_A, "sales", "sale-1")));
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "sales", "sale-ph"),
        makeSaleDoc("sale-ph", TENANT_A, USERS.pharmacistA.uid),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-c"),
        makeSaleDoc("sale-c", TENANT_A, USERS.cashierA.uid),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "saleItems", "si-c"),
        makeSaleItemDoc("si-c", TENANT_A, { saleId: "sale-c" }),
      ),
    );

    // Purchases & purchaseItems
    await assertFails(getDoc(doc(cashier, "tenants", TENANT_A, "purchases", "pur-1")));
    await assertFails(
      setDoc(
        doc(accountant, "tenants", TENANT_A, "purchases", "pur-a"),
        makePurchaseDoc("pur-a", TENANT_A, USERS.accountantA.uid),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-p"),
        makePurchaseDoc("pur-p", TENANT_A, USERS.pharmacistA.uid),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchaseItems", "pi-p"),
        makePurchaseItemDoc("pi-p", TENANT_A, { purchaseId: "pur-p" }),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchaseItems", "pi-badmrp"),
        makePurchaseItemDoc("pi-badmrp", TENANT_A, {
          purchaseId: "pur-p",
          purchasePricePaise: 2500,
          mrpPaise: 2000,
        }),
      ),
    );

    // Sales returns & items
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "salesReturns", "sr-c"),
        makeSalesReturnDoc("sr-c", TENANT_A, USERS.cashierA.uid),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "salesReturnItems", "sri-c"),
        makeSalesReturnItemDoc("sri-c", TENANT_A, { returnId: "sr-c" }),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "salesReturns", "sr-ph"),
        makeSalesReturnDoc("sr-ph", TENANT_A, USERS.pharmacistA.uid),
      ),
    );

    // Purchase returns & items
    await assertFails(getDoc(doc(cashier, "tenants", TENANT_A, "purchaseReturns", "pr-1")));
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchaseReturns", "pr-p"),
        makePurchaseReturnDoc("pr-p", TENANT_A, USERS.pharmacistA.uid),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchaseReturnItems", "pri-p"),
        makePurchaseReturnItemDoc("pri-p", TENANT_A, { returnId: "pr-p" }),
      ),
    );

    // Payment ledger
    await assertSucceeds(getDoc(doc(cashier, "tenants", TENANT_A, "paymentLedger", "led-cust")));
    await assertFails(getDoc(doc(cashier, "tenants", TENANT_A, "paymentLedger", "led-sup")));
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "paymentLedger", "led-c-sup"),
        makeLedgerDoc("led-c-sup", TENANT_A, USERS.cashierA.uid, {
          partyType: "supplier",
          partyId: "sup-1",
          partyName: "Apex Pharma",
          entryType: "supplier_payment",
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "paymentLedger", "led-c-open"),
        makeLedgerDoc("led-c-open", TENANT_A, USERS.cashierA.uid, {
          entryType: "customer_opening_balance",
          allocatedPaise: 0,
          advancePaise: 0,
        }),
      ),
    );
    await assertSucceeds(getDoc(doc(accountant, "tenants", TENANT_A, "paymentLedger", "led-sup")));
    await assertSucceeds(
      setDoc(
        doc(accountant, "tenants", TENANT_A, "paymentLedger", "led-a-sup"),
        makeLedgerDoc("led-a-sup", TENANT_A, USERS.accountantA.uid, {
          partyType: "supplier",
          partyId: "sup-1",
          partyName: "Apex Pharma",
          entryType: "supplier_payment",
        }),
      ),
    );
    await assertFails(getDoc(doc(pharmacist, "tenants", TENANT_A, "paymentLedger", "led-cust")));

    // Stock movements
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "stockMovements", "sm-c-sale"),
        makeStockMovementDoc("sm-c-sale", TENANT_A, USERS.cashierA.uid, {
          type: "sale",
          quantityChange: -2,
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "stockMovements", "sm-c-pos"),
        makeStockMovementDoc("sm-c-pos", TENANT_A, USERS.cashierA.uid, {
          type: "sale",
          quantityChange: 2,
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "stockMovements", "sm-c-adj"),
        makeStockMovementDoc("sm-c-adj", TENANT_A, USERS.cashierA.uid, {
          type: "adjustment",
          quantityChange: 5,
        }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "stockMovements", "sm-p-adj"),
        makeStockMovementDoc("sm-p-adj", TENANT_A, USERS.pharmacistA.uid, {
          type: "adjustment",
          quantityChange: 5,
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(accountant, "tenants", TENANT_A, "stockMovements", "sm-a-adj"),
        makeStockMovementDoc("sm-a-adj", TENANT_A, USERS.accountantA.uid, {
          type: "adjustment",
          quantityChange: 1,
        }),
      ),
    );

    // Audit logs
    await assertFails(getDoc(doc(cashier, "tenants", TENANT_A, "auditLogs", "audit-1")));
    await assertSucceeds(getDoc(doc(manager, "tenants", TENANT_A, "auditLogs", "audit-1")));
    await assertSucceeds(getDoc(doc(owner, "tenants", TENANT_A, "auditLogs", "audit-1")));
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "auditLogs", "audit-c-ok"),
        makeAuditLogDoc("audit-c-ok", TENANT_A, USERS.cashierA.uid),
      ),
    );
  });

  it("enforces strict immutability on financial records, returns, ledger, stock movements, and audit logs", async () => {
    const owner = dbFor(USERS.ownerA);
    const immutableCollections: Array<[string, string]> = [
      ["sales", "sale-1"],
      ["saleItems", "si-1"],
      ["purchases", "pur-1"],
      ["purchaseItems", "pi-1"],
      ["salesReturns", "sr-1"],
      ["salesReturnItems", "sri-1"],
      ["purchaseReturns", "pr-1"],
      ["purchaseReturnItems", "pri-1"],
      ["paymentLedger", "led-cust"],
      ["stockMovements", "sm-1"],
      ["auditLogs", "audit-1"],
    ];

    for (const [colName, docId] of immutableCollections) {
      await assertFails(
        updateDoc(doc(owner, "tenants", TENANT_A, colName, docId), {
          updatedAt: NOW + 5000,
        }),
      );
      await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, colName, docId)));
    }
  });

  it("protects ownership, actor, and immutable identity fields from spoofing and modification", async () => {
    const pharmacist = dbFor(USERS.pharmacistA);
    const cashier = dbFor(USERS.cashierA);
    const owner = dbFor(USERS.ownerA);

    // Medicines immutable fields
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-1"), {
        tenantId: TENANT_B,
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-1"), {
        createdAt: NOW + 1000,
        updatedAt: NOW + 1000,
      }),
    );

    // Batches immutable fields
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-1"), {
        tenantId: TENANT_B,
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-1"), {
        medicineId: "med-empty",
        updatedAt: NOW + 1000,
      }),
    );

    // Spoofed createdBy / performedBy on create
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-spoof"),
        makeSaleDoc("sale-spoof", TENANT_A, USERS.ownerA.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-spoof"),
        makePurchaseDoc("pur-spoof", TENANT_A, USERS.ownerA.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "paymentLedger", "led-spoof"),
        makeLedgerDoc("led-spoof", TENANT_A, USERS.ownerA.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "auditLogs", "audit-spoof"),
        makeAuditLogDoc("audit-spoof", TENANT_A, USERS.ownerA.uid),
      ),
    );

    // Immutable createdBy on mutable party/expense records
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "customers", "cust-1"), {
        createdBy: USERS.cashierA.uid,
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "suppliers", "sup-1"), {
        createdBy: USERS.pharmacistA.uid,
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "expenses", "exp-1"), {
        createdBy: USERS.accountantA.uid,
        updatedAt: NOW + 1000,
      }),
    );

    // ownerId on tenant cannot be changed even by platform admin
    const superAdmin = dbFor(USERS.superAdmin);
    await assertFails(
      updateDoc(doc(superAdmin, "tenants", TENANT_A), {
        ownerId: USERS.ownerB.uid,
        updatedAt: NOW + 1000,
      }),
    );

    // platformAdmins is strictly read-only for self
    await assertSucceeds(getDoc(doc(superAdmin, "platformAdmins", USERS.superAdmin.uid)));
    await assertFails(getDoc(doc(owner, "platformAdmins", USERS.superAdmin.uid)));
    await assertFails(
      setDoc(doc(owner, "platformAdmins", USERS.ownerA.uid), { status: "active" }),
    );
    await assertFails(
      updateDoc(doc(superAdmin, "platformAdmins", USERS.superAdmin.uid), {
        status: "suspended",
      }),
    );
    await assertFails(deleteDoc(doc(superAdmin, "platformAdmins", USERS.superAdmin.uid)));
  });

  it("validates medicines update optional fields, referential integrity, and arithmetic invariants", async () => {
    const pharmacist = dbFor(USERS.pharmacistA);
    const cashier = dbFor(USERS.cashierA);
    const owner = dbFor(USERS.ownerA);

    // medicines update optional string max length
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-1"), {
        genericName: "g".repeat(201),
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-1"), {
        manufacturer: "m".repeat(201),
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-1"), {
        sku: "s".repeat(101),
        updatedAt: NOW + 1000,
      }),
    );
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-1"), {
        barcode: "b".repeat(101),
        updatedAt: NOW + 1000,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-1"), {
        genericName: "Acetaminophen",
        sku: "PARA-500",
        updatedAt: NOW + 1000,
      }),
    );

    // Referential integrity checks (dangling/cross-tenant parent IDs denied)
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-orphan"), {
        id: "batch-orphan",
        tenantId: TENANT_A,
        medicineId: "med-b",
        batchNumber: "B-ORPHAN",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 2000,
        purchasePaise: 1200,
        quantity: 5,
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "stockMovements", "sm-mismatch"),
        makeStockMovementDoc("sm-mismatch", TENANT_A, USERS.pharmacistA.uid, {
          medicineId: "med-empty",
          batchId: "batch-1",
          type: "adjustment",
          quantityChange: 1,
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-badcust"),
        makeSaleDoc("sale-badcust", TENANT_A, USERS.cashierA.uid, {
          customerId: "missing-cust",
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "saleItems", "si-orphan"),
        makeSaleItemDoc("si-orphan", TENANT_A, { saleId: "missing-sale" }),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-badsup"),
        makePurchaseDoc("pur-badsup", TENANT_A, USERS.pharmacistA.uid, {
          supplierId: "missing-sup",
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchaseItems", "pi-orphan"),
        makePurchaseItemDoc("pi-orphan", TENANT_A, { purchaseId: "missing-pur" }),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "salesReturns", "sr-orphan"),
        makeSalesReturnDoc("sr-orphan", TENANT_A, USERS.cashierA.uid, {
          saleId: "missing-sale",
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "salesReturnItems", "sri-orphan"),
        makeSalesReturnItemDoc("sri-orphan", TENANT_A, { returnId: "missing-sr" }),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchaseReturns", "pr-orphan"),
        makePurchaseReturnDoc("pr-orphan", TENANT_A, USERS.pharmacistA.uid, {
          purchaseId: "missing-pur",
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchaseReturnItems", "pri-orphan"),
        makePurchaseReturnItemDoc("pri-orphan", TENANT_A, { returnId: "missing-pr" }),
      ),
    );
    await assertFails(
      setDoc(
        doc(owner, "tenants", TENANT_A, "paymentLedger", "led-orphan"),
        makeLedgerDoc("led-orphan", TENANT_A, USERS.ownerA.uid, {
          partyId: "missing-cust",
        }),
      ),
    );

    // Walk-in sale without customerId still succeeds.
    const walkInSale = makeSaleDoc("sale-walkin", TENANT_A, USERS.cashierA.uid);
    delete (walkInSale as Record<string, unknown>).customerId;
    await assertSucceeds(
      setDoc(doc(cashier, "tenants", TENANT_A, "sales", "sale-walkin"), walkInSale),
    );

    // Arithmetic invariants on sales, purchases, and paymentLedger
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-badtotal"),
        makeSaleDoc("sale-badtotal", TENANT_A, USERS.cashierA.uid, {
          totalPaise: 2500,
          paidPaise: 2500,
          duePaise: 0,
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-baddisc"),
        makeSaleDoc("sale-baddisc", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1000,
          discountPaise: 1200,
          taxPaise: 200,
          totalPaise: 0,
          paidPaise: 0,
          duePaise: 0,
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-badpaid"),
        makeSaleDoc("sale-badpaid", TENANT_A, USERS.cashierA.uid, {
          paidPaise: 1000,
          duePaise: 500,
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-badtotal"),
        makePurchaseDoc("pur-badtotal", TENANT_A, USERS.pharmacistA.uid, {
          totalPaise: 6000,
          paidPaise: 6000,
          duePaise: 0,
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(owner, "tenants", TENANT_A, "paymentLedger", "led-badreceipt"),
        makeLedgerDoc("led-badreceipt", TENANT_A, USERS.ownerA.uid, {
          entryType: "customer_receipt",
          amountPaise: 1000,
          allocatedPaise: 400,
          advancePaise: 400,
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(owner, "tenants", TENANT_A, "paymentLedger", "led-overalloc"),
        makeLedgerDoc("led-overalloc", TENANT_A, USERS.ownerA.uid, {
          entryType: "sales_return_refund",
          amountPaise: 1000,
          allocatedPaise: 600,
          advancePaise: 600,
        }),
      ),
    );
    // Compatible zero-allocation entries still succeed
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "paymentLedger", "led-refund-ok"),
        makeLedgerDoc("led-refund-ok", TENANT_A, USERS.cashierA.uid, {
          entryType: "sales_return_refund",
          amountPaise: 500,
          allocatedPaise: 0,
          advancePaise: 0,
        }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(owner, "tenants", TENANT_A, "paymentLedger", "led-open-ok"),
        makeLedgerDoc("led-open-ok", TENANT_A, USERS.ownerA.uid, {
          entryType: "customer_opening_balance",
          amountPaise: 500,
          allocatedPaise: 0,
          advancePaise: 0,
        }),
      ),
    );
  });

  it("supports positive owner and super_admin workflows including registration, approval, rejection, and deletion", async () => {
    const owner = dbFor(USERS.ownerA);
    const superAdmin = dbFor(USERS.superAdmin);

    // Owner creates and cancels a lowercase staff invitation, updates non-owner member, deletes empty records.
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "staffInvitations", "inv-new"), {
        tenantId: TENANT_A,
        email: "newstaff@example.com",
        role: "pharmacist",
        status: "pending",
        createdBy: USERS.ownerA.uid,
        createdAt: NOW,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "staffInvitations", "inv-new"), {
        status: "cancelled",
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "members", USERS.staffA.uid), {
        role: "cashier",
        status: "suspended",
      }),
    );
    await assertSucceeds(deleteDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-empty")));
    await assertSucceeds(deleteDoc(doc(owner, "tenants", TENANT_A, "medicines", "med-empty")));
    await assertSucceeds(deleteDoc(doc(owner, "tenants", TENANT_A, "customers", "cust-1")));
    await assertSucceeds(deleteDoc(doc(owner, "tenants", TENANT_A, "suppliers", "sup-1")));
    await assertSucceeds(deleteDoc(doc(owner, "tenants", TENANT_A, "expenses", "exp-1")));

    // Unverified applicant cannot submit store registration.
    const unverifiedApp = dbFor(USERS.unverifiedApplicant);
    const badBatch = writeBatch(unverifiedApp);
    badBatch.set(doc(unverifiedApp, "users", USERS.unverifiedApplicant.uid), {
      uid: USERS.unverifiedApplicant.uid,
      name: "Unverified Owner",
      email: "unver.app@example.com",
      phone: "9876543210",
      status: "pending",
      applicationId: USERS.unverifiedApplicant.uid,
      createdAt: NOW,
      updatedAt: NOW,
    });
    badBatch.set(doc(unverifiedApp, "storeApplications", USERS.unverifiedApplicant.uid), {
      storeName: "Blocked Pharmacy",
      ownerName: "Unverified Owner",
      ownerEmail: "unver.app@example.com",
      phone: "9876543210",
      address: "1 Road",
      city: "City",
      state: "State",
      postalCode: "110001",
      userId: USERS.unverifiedApplicant.uid,
      status: "pending",
      createdAt: NOW,
      updatedAt: NOW,
      submittedAt: serverTimestamp(),
    });
    await assertFails(badBatch.commit());

    // Verified applicant with mixed-case email submits store registration atomically.
    const applicant = dbFor(USERS.applicant);
    const regBatch = writeBatch(applicant);
    regBatch.set(doc(applicant, "users", USERS.applicant.uid), {
      uid: USERS.applicant.uid,
      name: "New Owner",
      email: "applicant@example.com",
      phone: "9876543210",
      status: "pending",
      applicationId: USERS.applicant.uid,
      createdAt: NOW,
      updatedAt: NOW,
    });
    regBatch.set(doc(applicant, "storeApplications", USERS.applicant.uid), {
      storeName: "Sunrise Pharmacy",
      ownerName: "New Owner",
      ownerEmail: "applicant@example.com",
      phone: "9876543210",
      address: "42 MG Road",
      city: "Pune",
      state: "MH",
      postalCode: "411001",
      userId: USERS.applicant.uid,
      status: "pending",
      createdAt: NOW,
      updatedAt: NOW,
      submittedAt: serverTimestamp(),
    });
    await assertSucceeds(regBatch.commit());

    // super_admin approves application atomically.
    const newTenantId = "tenant-new";
    const approveBatch = writeBatch(superAdmin);
    approveBatch.set(doc(superAdmin, "tenants", newTenantId), {
      name: "Sunrise Pharmacy",
      status: "active",
      ownerId: USERS.applicant.uid,
      createdAt: NOW,
    });
    approveBatch.set(
      doc(superAdmin, "tenants", newTenantId, "members", USERS.applicant.uid),
      {
        userId: USERS.applicant.uid,
        role: "owner",
        status: "active",
        createdAt: NOW,
      },
    );
    approveBatch.update(doc(superAdmin, "storeApplications", USERS.applicant.uid), {
      status: "approved",
      tenantId: newTenantId,
      updatedAt: NOW,
    });
    approveBatch.update(doc(superAdmin, "users", USERS.applicant.uid), {
      tenantId: newTenantId,
      role: "owner",
      status: "active",
      updatedAt: NOW,
    });
    await assertSucceeds(approveBatch.commit());

    // super_admin rejects another pending application atomically.
    const rejectBatch = writeBatch(superAdmin);
    rejectBatch.update(doc(superAdmin, "storeApplications", USERS.applicantReject.uid), {
      status: "rejected",
      updatedAt: NOW,
    });
    rejectBatch.update(doc(superAdmin, "users", USERS.applicantReject.uid), {
      status: "rejected",
      updatedAt: NOW,
    });
    await assertSucceeds(rejectBatch.commit());

    // Cannot delete tenant or storeApplication.
    await assertFails(deleteDoc(doc(superAdmin, "tenants", newTenantId)));
    await assertFails(
      deleteDoc(doc(superAdmin, "storeApplications", USERS.applicantReject.uid)),
    );
  });

  it("handles invitation edge cases and blocks self or owner role escalation", async () => {
    const manager = dbFor(USERS.managerA);
    const owner = dbFor(USERS.ownerA);
    const unverified = dbFor(USERS.unverified);
    const wrongInvitee = dbFor(USERS.wrongInvitee);
    const invitee = dbFor(USERS.invitee);

    // Self-escalation & owner modification blocked
    await assertFails(
      updateDoc(doc(manager, "tenants", TENANT_A, "members", USERS.managerA.uid), {
        role: "owner",
      }),
    );
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "members", USERS.ownerA.uid), {
        status: "suspended",
      }),
    );
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "members", USERS.secondOwnerA.uid), {
        role: "manager",
      }),
    );

    // Unverified email, mismatched email, and double acceptance denied
    await assertFails(
      getDoc(doc(unverified, "tenants", TENANT_A, "staffInvitations", "inv-1")),
    );
    await assertFails(
      getDoc(doc(wrongInvitee, "tenants", TENANT_A, "staffInvitations", "inv-1")),
    );
    await assertFails(
      getDoc(doc(invitee, "tenants", TENANT_A, "staffInvitations", "inv-accepted")),
    );

    const doubleBatch = writeBatch(invitee);
    doubleBatch.update(
      doc(invitee, "tenants", TENANT_A, "staffInvitations", "inv-accepted"),
      {
        status: "accepted",
        acceptedBy: USERS.invitee.uid,
        acceptedAt: NOW,
      },
    );
    doubleBatch.set(
      doc(invitee, "tenants", TENANT_A, "members", USERS.invitee.uid),
      {
        userId: USERS.invitee.uid,
        role: "cashier",
        status: "active",
        createdAt: NOW,
        invitationId: "inv-accepted",
      },
    );
    doubleBatch.set(doc(invitee, "users", USERS.invitee.uid), {
      uid: USERS.invitee.uid,
      name: "Dup Cashier",
      email: "invitee@example.com",
      tenantId: TENANT_A,
      role: "cashier",
      status: "active",
      createdAt: NOW,
      updatedAt: NOW,
    });
    await assertFails(doubleBatch.commit());

    // Role escalation during invite acceptance (inv-1 is cashier, try claiming manager) denied
    const escBatch = writeBatch(invitee);
    escBatch.update(doc(invitee, "tenants", TENANT_A, "staffInvitations", "inv-1"), {
      status: "accepted",
      acceptedBy: USERS.invitee.uid,
      acceptedAt: NOW,
    });
    escBatch.set(doc(invitee, "tenants", TENANT_A, "members", USERS.invitee.uid), {
      userId: USERS.invitee.uid,
      role: "manager",
      status: "active",
      createdAt: NOW,
      invitationId: "inv-1",
    });
    escBatch.set(doc(invitee, "users", USERS.invitee.uid), {
      uid: USERS.invitee.uid,
      name: "Esc Cashier",
      email: "invitee@example.com",
      tenantId: TENANT_A,
      role: "manager",
      status: "active",
      createdAt: NOW,
      updatedAt: NOW,
    });
    await assertFails(escBatch.commit());

    // Verified invitee with mixed-case email can accept lowercase pending invite atomically
    await assertSucceeds(
      getDoc(doc(invitee, "tenants", TENANT_A, "staffInvitations", "inv-1")),
    );
    const okBatch = writeBatch(invitee);
    okBatch.update(doc(invitee, "tenants", TENANT_A, "staffInvitations", "inv-1"), {
      status: "accepted",
      acceptedBy: USERS.invitee.uid,
      acceptedAt: NOW,
    });
    okBatch.set(doc(invitee, "tenants", TENANT_A, "members", USERS.invitee.uid), {
      userId: USERS.invitee.uid,
      role: "cashier",
      status: "active",
      createdAt: NOW,
      invitationId: "inv-1",
    });
    okBatch.set(doc(invitee, "users", USERS.invitee.uid), {
      uid: USERS.invitee.uid,
      name: "New Cashier",
      email: "invitee@example.com",
      tenantId: TENANT_A,
      role: "cashier",
      status: "active",
      createdAt: NOW,
      updatedAt: NOW,
    });
    await assertSucceeds(okBatch.commit());
  });

  it("denies all unknown top-level collections and unknown tenant subcollections", async () => {
    const owner = dbFor(USERS.ownerA);
    const superAdmin = dbFor(USERS.superAdmin);
    const anonDb = testEnv.unauthenticatedContext().firestore();

    await assertFails(getDoc(doc(owner, "unknownRoot", "doc-1")));
    await assertFails(setDoc(doc(owner, "unknownRoot", "doc-1"), { a: 1 }));
    await assertFails(getDoc(doc(superAdmin, "unknownRoot", "doc-1")));
    await assertFails(getDoc(doc(anonDb, "unknownRoot", "doc-1")));

    await assertFails(getDoc(doc(owner, "tenants", TENANT_A, "unknownSub", "doc-1")));
    await assertFails(
      setDoc(doc(owner, "tenants", TENANT_A, "unknownSub", "doc-1"), { a: 1 }),
    );
    await assertFails(
      getDoc(doc(superAdmin, "tenants", TENANT_A, "unknownSub", "doc-1")),
    );
  });
});
