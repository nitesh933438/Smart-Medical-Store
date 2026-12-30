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
  deleteField,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  commitRestrictedSaleAtomically,
  ensureRestrictedSaleCloudPrerequisites,
} from "../src/database/cloud/restrictedDispensing";
import { createFirestoreSyncAdapter } from "../src/database/cloud/syncAdapter";
import { localDb } from "../src/database/local/db";
import { addMedicine } from "../src/database/local/medicineService";
import { addBatch } from "../src/database/local/inventoryService";
import { addPrescription } from "../src/database/local/prescriptionService";
import { clearServiceAccess, setServiceAccess } from "../src/database/local/serviceAccess";
import { buildGstNoteNumberKey } from "../src/utils/gst";

const PROJECT_ID =
  process.env.GCLOUD_PROJECT ||
  process.env.FIREBASE_PROJECT_ID ||
  "demo-smart-medical-store";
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
    lineTotalPaise: 1990,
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
    firestore: {
      host: "127.0.0.1",
      port: 8080,
      rules,
    },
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

    // Sales & saleItems (pharmacist can dispense for Schedule H1/X; accountant cannot)
    await assertSucceeds(getDoc(doc(pharmacist, "tenants", TENANT_A, "sales", "sale-1")));
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "sales", "sale-ph"),
        makeSaleDoc("sale-ph", TENANT_A, USERS.pharmacistA.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(accountant, "tenants", TENANT_A, "sales", "sale-acc-deny"),
        makeSaleDoc("sale-acc-deny", TENANT_A, USERS.accountantA.uid),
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
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "salesReturns", "sr-ph"),
        makeSalesReturnDoc("sr-ph", TENANT_A, USERS.pharmacistA.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(accountant, "tenants", TENANT_A, "salesReturns", "sr-acc-deny"),
        makeSalesReturnDoc("sr-acc-deny", TENANT_A, USERS.accountantA.uid),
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

    // Applicant may get own application; only active platformAdmins may list collections.
    await assertSucceeds(
      getDoc(doc(applicant, "storeApplications", USERS.applicant.uid)),
    );
    await assertSucceeds(getDocs(collection(superAdmin, "storeApplications")));
    await assertSucceeds(getDocs(collection(superAdmin, "tenants")));
    await assertFails(getDocs(collection(applicant, "storeApplications")));
    await assertFails(getDocs(collection(applicant, "tenants")));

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

  it("enforces immutable paymentAllocations, opening adjustments, and reversal RBAC", async () => {
    const owner = dbFor(USERS.ownerA);
    const cashier = dbFor(USERS.cashierA);
    const accountant = dbFor(USERS.accountantA);
    const otherOwner = dbFor(USERS.ownerB);

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "tenants", TENANT_A, "customers", "cust-alloc"), {
        id: "cust-alloc",
        tenantId: TENANT_A,
        name: "Alloc Customer",
        phone: "9999900001",
        openingBalancePaise: 1000,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
        createdBy: USERS.ownerA.uid,
      });
    });

    // Cashier can create a customer payment allocation with direction "apply"
    await assertSucceeds(
      setDoc(doc(cashier, "tenants", TENANT_A, "paymentAllocations", "pa-cashier-1"), {
        id: "pa-cashier-1",
        tenantId: TENANT_A,
        operationId: "op-pa-cashier-1",
        ledgerEntryId: "ledger-c1",
        partyType: "customer",
        partyId: "cust-alloc",
        targetType: "sale",
        targetId: "sale-1",
        amountPaise: 500,
        direction: "apply",
        createdAt: NOW,
        createdBy: USERS.cashierA.uid,
      }),
    );

    // Cashier CANNOT create a reversal allocation or reversal ledger entry
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "paymentAllocations", "pa-cashier-rev"), {
        id: "pa-cashier-rev",
        tenantId: TENANT_A,
        operationId: "op-pa-cashier-rev",
        ledgerEntryId: "ledger-rev",
        partyType: "customer",
        partyId: "cust-alloc",
        targetType: "sale",
        targetId: "sale-1",
        amountPaise: 500,
        direction: "reverse",
        createdAt: NOW,
        createdBy: USERS.cashierA.uid,
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "paymentLedger", "pl-cashier-rev"), {
        id: "pl-cashier-rev",
        tenantId: TENANT_A,
        partyType: "customer",
        partyId: "cust-alloc",
        partyName: "Alloc Customer",
        entryType: "customer_receipt_reversal",
        amountPaise: 500,
        allocatedPaise: 500,
        advancePaise: 0,
        paymentMethod: "cash",
        referenceId: "reversal:ledger-c1",
        notes: "Attempted reversal",
        transactionDate: "2026-12-22",
        createdAt: NOW,
        createdBy: USERS.cashierA.uid,
      }),
    );

    // Accountant/owner CAN create immutable reversal & opening adjustment entries
    await assertSucceeds(
      setDoc(doc(accountant, "tenants", TENANT_A, "paymentLedger", "pl-acct-adj"), {
        id: "pl-acct-adj",
        tenantId: TENANT_A,
        partyType: "customer",
        partyId: "cust-alloc",
        partyName: "Alloc Customer",
        entryType: "customer_opening_adjustment",
        amountPaise: 200,
        allocatedPaise: 0,
        advancePaise: 0,
        paymentMethod: "credit",
        referenceId: "opening_adj:inc:cust-alloc:1",
        notes: "Opening adjustment",
        transactionDate: "2026-12-22",
        createdAt: NOW,
        createdBy: USERS.accountantA.uid,
      }),
    );
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "paymentAllocations", "pa-owner-rev"), {
        id: "pa-owner-rev",
        tenantId: TENANT_A,
        operationId: "op-pa-owner-rev",
        ledgerEntryId: "ledger-rev",
        partyType: "customer",
        partyId: "cust-alloc",
        targetType: "sale",
        targetId: "sale-1",
        amountPaise: 500,
        direction: "reverse",
        createdAt: NOW,
        createdBy: USERS.ownerA.uid,
      }),
    );

    // Cross-tenant read denied; update & delete strictly denied even for owner
    await assertFails(
      getDoc(doc(otherOwner, "tenants", TENANT_A, "paymentAllocations", "pa-cashier-1")),
    );
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "paymentAllocations", "pa-cashier-1"), {
        amountPaise: 999,
      }),
    );
    await assertFails(
      deleteDoc(doc(owner, "tenants", TENANT_A, "paymentAllocations", "pa-cashier-1")),
    );
  });

  it("enforces Phase 3 compliance rules for drugLicences, prescriptions, restrictedRegister, gstNotes, and optional fields", async () => {
    const owner = dbFor(USERS.ownerA);
    const pharmacist = dbFor(USERS.pharmacistA);
    const cashier = dbFor(USERS.cashierA);
    const accountant = dbFor(USERS.accountantA);
    const staff = dbFor(USERS.staffA);
    const ownerB = dbFor(USERS.ownerB);

    // Optional Phase 3 fields on medicines & batches
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-p3"), {
        id: "med-p3",
        tenantId: TENANT_A,
        name: "Amoxyclav 625",
        schedule: "H1",
        hsnCode: "300490",
        gstRateBps: 500,
        gstInclusive: true,
        prescriptionRequired: true,
        barcodeType: "EAN-13",
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-p3-h"), {
        id: "med-p3-h",
        tenantId: TENANT_A,
        name: "Montelukast H",
        schedule: "H",
        hsnCode: "300490",
        gstRateBps: 500,
        gstInclusive: true,
        prescriptionRequired: true,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-p3-x"), {
        id: "med-p3-x",
        tenantId: TENANT_A,
        name: "Alprazolam X",
        schedule: "X",
        hsnCode: "300490",
        gstRateBps: 500,
        gstInclusive: true,
        prescriptionRequired: true,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-p3-bad"), {
        id: "med-p3-bad",
        tenantId: TENANT_A,
        name: "Bad GST Med",
        gstRateBps: 9000,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-1"), {
        status: "recalled",
        recallReason: "QA recall",
        recalledAt: NOW,
        recalledBy: USERS.pharmacistA.uid,
        updatedAt: NOW + 1000,
      }),
    );

    // Drug licences: owner creates/updates, pre-verified creation denied, credential change resets enforced, delete denied
    const licDoc = {
      id: "lic-1",
      tenantId: TENANT_A,
      licenceNumber: "BR-PAT-20-100",
      category: "form_20",
      licenceType: "retail",
      permittedActivities: ["retail_general", "retail_schedule_h", "retail_schedule_h1"],
      issuingAuthority: "State Drugs Control",
      state: "Bihar",
      issueDate: "2024-01-01",
      validUntil: "2029-12-31",
      retentionFeeDueDate: "2029-01-01",
      pharmacistName: "Dr. Anita",
      pharmacistRegNo: "BR-PC-100",
      pharmacistQualification: "B.Pharm",
      pharmacistUserId: USERS.pharmacistA.uid,
      pharmacistVerificationStatus: "unverified",
      status: "active",
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: USERS.ownerA.uid,
    };
    await assertSucceeds(setDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-1"), licDoc));
    await assertFails(
      setDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-preverified"), {
        ...licDoc,
        id: "lic-preverified",
        pharmacistVerificationStatus: "manually_verified",
      }),
    );
    // Cannot create active licence with expired validUntil
    await assertFails(
      setDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-expired-active"), {
        ...licDoc,
        id: "lic-expired-active",
        validUntil: "2022-01-01",
        status: "active",
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-1"), {
        pharmacistVerificationStatus: "manually_verified",
        pharmacistVerifiedBy: USERS.ownerA.uid,
        pharmacistVerifiedAt: NOW + 500,
        pharmacistVerificationNote: "Checked State Council certificate",
        updatedAt: NOW + 500,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    // Changing pharmacistRegNo, pharmacistQualification, or pharmacistUserId MUST reset verification
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-1"), {
        pharmacistRegNo: "BR-PC-999",
        updatedAt: NOW + 1000,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-1"), {
        pharmacistQualification: "M.Pharm",
        updatedAt: NOW + 1000,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-1"), {
        pharmacistUserId: USERS.managerA.uid,
        updatedAt: NOW + 1000,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-1"), {
        pharmacistRegNo: "BR-PC-999",
        pharmacistVerificationStatus: "unverified",
        updatedAt: NOW + 1500,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    // Re-verify lic-1 for dispensing tests below
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-1"), {
        pharmacistVerificationStatus: "manually_verified",
        pharmacistVerifiedBy: USERS.ownerA.uid,
        pharmacistVerifiedAt: NOW + 1600,
        updatedAt: NOW + 1600,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    // Create verified Form 20F for Schedule X and Form 21 (MUST NOT cover H/H1)
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-20f"), {
        ...licDoc,
        id: "lic-20f",
        licenceNumber: "BR-PAT-20F-100",
        category: "form_20F",
        licenceType: "restricted",
        permittedActivities: ["retail_schedule_x"],
        pharmacistRegNo: "BR-PC-999",
        pharmacistVerificationStatus: "unverified",
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-20f"), {
        pharmacistVerificationStatus: "manually_verified",
        pharmacistVerifiedBy: USERS.ownerA.uid,
        pharmacistVerifiedAt: NOW + 1600,
        updatedAt: NOW + 1600,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-21"), {
        ...licDoc,
        id: "lic-21",
        licenceNumber: "BR-PAT-21-100",
        category: "form_21",
        permittedActivities: ["retail_c_c1"],
        pharmacistRegNo: "BR-PC-999",
        pharmacistVerificationStatus: "unverified",
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-21"), {
        pharmacistVerificationStatus: "manually_verified",
        pharmacistVerifiedBy: USERS.ownerA.uid,
        pharmacistVerifiedAt: NOW + 1600,
        updatedAt: NOW + 1600,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    // Active non-recalled batch for med-p3, med-p3-h, med-p3-x (batch-1 was recalled above!)
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-h1-ok"), {
        id: "batch-h1-ok",
        tenantId: TENANT_A,
        medicineId: "med-p3",
        batchNumber: "BH1-OK",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 7000,
        quantity: 20,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-x-ok"), {
        id: "batch-x-ok",
        tenantId: TENANT_A,
        medicineId: "med-p3-x",
        batchNumber: "BX-OK",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 7000,
        quantity: 20,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    // Medicine with NO schedule field (must fail closed for restricted claim)
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "medicines", "med-nosched"), {
        id: "med-nosched",
        tenantId: TENANT_A,
        name: "Unscheduled Med",
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    // Pharmacist cannot downgrade schedule; owner can
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-p3-h"), {
        schedule: "OTC",
        prescriptionRequired: false,
        updatedAt: NOW + 1700,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "medicines", "med-p3-h"), {
        schedule: "H",
        prescriptionRequired: true,
        updatedAt: NOW + 1750,
      }),
    );
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-1"), {
        notes: "x".repeat(501),
        updatedAt: NOW + 2000,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    await assertSucceeds(getDoc(doc(pharmacist, "tenants", TENANT_A, "drugLicences", "lic-1")));
    await assertFails(setDoc(doc(pharmacist, "tenants", TENANT_A, "drugLicences", "lic-p"), {
      ...licDoc,
      id: "lic-p",
      createdBy: USERS.pharmacistA.uid,
    }));
    await assertFails(getDoc(doc(cashier, "tenants", TENANT_A, "drugLicences", "lic-1")));
    await assertFails(getDoc(doc(ownerB, "tenants", TENANT_A, "drugLicences", "lic-1")));
    await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-1")));

    // Prescriptions: pharmacist creates, strictly immutable, cashier reads, staff denied
    const rxDoc = {
      id: "rx-1",
      tenantId: TENANT_A,
      referenceNumber: "RX-2026-01",
      prescriptionDate: "2026-12-20",
      doctorName: "Dr. Verma",
      patientName: "Asha Devi",
      items: [{ medicineId: "med-p3", medicineName: "Amoxyclav 625", prescribedQuantity: 10 }],
      isDuplicateRetained: true,
      refillCount: 0,
      createdAt: NOW,
      createdBy: USERS.pharmacistA.uid,
    };
    await assertSucceeds(setDoc(doc(pharmacist, "tenants", TENANT_A, "prescriptions", "rx-1"), rxDoc));
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "prescriptions", "rx-nodup"), {
        ...rxDoc,
        id: "rx-nodup",
        isDuplicateRetained: false,
      }),
    );
    await assertSucceeds(getDoc(doc(cashier, "tenants", TENANT_A, "prescriptions", "rx-1")));
    await assertFails(getDoc(doc(staff, "tenants", TENANT_A, "prescriptions", "rx-1")));
    await assertFails(setDoc(doc(cashier, "tenants", TENANT_A, "prescriptions", "rx-c"), {
      ...rxDoc,
      id: "rx-c",
      createdBy: USERS.cashierA.uid,
    }));
    await assertFails(updateDoc(doc(owner, "tenants", TENANT_A, "prescriptions", "rx-1"), {
      patientName: "Tampered",
    }));
    await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, "prescriptions", "rx-1")));

    // Sales & saleItems schedule authorization cross-check
    const saleHeaderBase = {
      tenantId: TENANT_A,
      customerName: "Asha Devi",
      saleDate: NOW,
      subtotalPaise: 10500,
      discountPaise: 0,
      taxPaise: 500,
      totalPaise: 11000,
      paidPaise: 11000,
      duePaise: 0,
      paymentMethod: "cash",
      status: "completed",
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: USERS.pharmacistA.uid,
    };
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "sales", "sale-rx"), {
        ...saleHeaderBase,
        id: "sale-rx",
        invoiceNumber: "INV/2627/RX1",
        prescriptionId: "rx-1",
      }),
    );
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "sales", "sale-x-nodup"), {
        ...saleHeaderBase,
        id: "sale-x-nodup",
        invoiceNumber: "INV/2627/XND",
        prescriptionId: "rx-nodup",
      }),
    );
    await assertSucceeds(
      setDoc(doc(cashier, "tenants", TENANT_A, "sales", "sale-c-rx"), {
        ...saleHeaderBase,
        id: "sale-c-rx",
        invoiceNumber: "INV/2627/CRX",
        prescriptionId: "rx-1",
        createdBy: USERS.cashierA.uid,
      }),
    );

    const siBase = {
      tenantId: TENANT_A,
      batchId: "batch-h1-ok",
      medicineName: "Amoxyclav 625",
      batchNumber: "BH1-OK",
      expiryMonth: 12,
      expiryYear: 2029,
      quantity: 1,
      unitPricePaise: 10500,
      discountPaise: 0,
      taxPaise: 500,
      lineTotalPaise: 10500,
      drugLicenceId: "lic-1",
      restrictedRegisterId: "reg-h1",
      createdAt: NOW,
    };
    const regBase = {
      tenantId: TENANT_A,
      operationId: "op-reg-1",
      serialNumber: "H1/00001",
      saleId: "sale-rx",
      invoiceNumber: "INV/2627/RX1",
      saleDate: "2026-12-20",
      medicineId: "med-p3",
      medicineName: "Amoxyclav 625",
      batchId: "batch-h1-ok",
      batchNumber: "BH1-OK",
      expiryMonth: 12,
      expiryYear: 2029,
      quantitySupplied: 1,
      prescriptionId: "rx-1",
      doctorName: "Dr. Verma",
      patientName: "Asha Devi",
      retentionYears: 3,
      retentionUntilDate: "2029-12-20",
      drugLicenceId: "lic-1",
      dispensedByPharmacistRegNo: "BR-PC-999",
      createdAt: NOW,
    };
    // Cashier blocked from H/H1/X saleItems even if sale has prescriptionId or client lies as OTC
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "saleItems", "si-c-h"), {
        ...siBase,
        id: "si-c-h",
        saleId: "sale-c-rx",
        medicineId: "med-p3-h",
        schedule: "H",
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "saleItems", "si-c-h1"), {
        ...siBase,
        id: "si-c-h1",
        saleId: "sale-c-rx",
        medicineId: "med-p3",
        schedule: "H1",
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "saleItems", "si-c-lie"), {
        ...siBase,
        id: "si-c-lie",
        saleId: "sale-c-rx",
        medicineId: "med-p3",
        schedule: "OTC",
      }),
    );
    // Missing schedule on medicine must fail closed for restricted claim
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "saleItems", "si-p-nosched"), {
        ...siBase,
        id: "si-p-nosched",
        saleId: "sale-rx",
        medicineId: "med-nosched",
        schedule: "H1",
      }),
    );
    // Pharmacist blocked on H1 sale missing prescriptionId, recalled batch, bad lineTotalPaise, non-atomic missing register, form_21 alone
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "saleItems", "si-p-norx"), {
        ...siBase,
        id: "si-p-norx",
        saleId: "sale-1",
        medicineId: "med-p3",
        schedule: "H1",
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "saleItems", "si-p-recalled"), {
        ...siBase,
        id: "si-p-recalled",
        saleId: "sale-rx",
        medicineId: "med-p3",
        batchId: "batch-1",
        schedule: "H1",
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "saleItems", "si-p-xnodup"), {
        ...siBase,
        id: "si-p-xnodup",
        saleId: "sale-x-nodup",
        medicineId: "med-p3-x",
        batchId: "batch-x-ok",
        schedule: "X",
        drugLicenceId: "lic-20f",
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "saleItems", "si-p-nonatomic"), {
        ...siBase,
        id: "si-p-nonatomic",
        saleId: "sale-rx",
        medicineId: "med-p3",
        schedule: "H1",
        restrictedRegisterId: "reg-does-not-exist",
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "saleItems", "si-p-badtotal"), {
        ...siBase,
        id: "si-p-badtotal",
        saleId: "sale-rx",
        medicineId: "med-p3",
        schedule: "H1",
        lineTotalPaise: 999,
      }),
    );
    // Unbound owner cannot dispense using lic-1 (bound to pharmacistA)
    await assertFails(
      setDoc(doc(owner, "tenants", TENANT_A, "restrictedRegister", "reg-owner-unbound"), {
        ...regBase,
        id: "reg-owner-unbound",
        schedule: "H1",
        dispensedBy: USERS.ownerA.uid,
      }),
    );
    // form_21 alone cannot authorize Schedule H1 register entry
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "restrictedRegister", "reg-f21-deny"), {
        ...regBase,
        id: "reg-f21-deny",
        schedule: "H1",
        drugLicenceId: "lic-21",
        dispensedBy: USERS.pharmacistA.uid,
      }),
    );
    // Atomic writeBatch writing H1 saleItem + restrictedRegister together SUCCEEDS
    const h1Batch = writeBatch(pharmacist);
    h1Batch.set(doc(pharmacist, "tenants", TENANT_A, "restrictedRegister", "reg-h1"), {
      ...regBase,
      id: "reg-h1",
      schedule: "H1",
      dispensedBy: USERS.pharmacistA.uid,
    });
    h1Batch.set(doc(pharmacist, "tenants", TENANT_A, "saleItems", "si-p-h1ok"), {
      ...siBase,
      id: "si-p-h1ok",
      saleId: "sale-rx",
      medicineId: "med-p3",
      schedule: "H1",
    });
    await assertSucceeds(h1Batch.commit());

    // Atomic writeBatch writing Schedule X saleItem + restrictedRegister with Form 20F + duplicate copy SUCCEEDS
    const xBatch = writeBatch(pharmacist);
    xBatch.set(doc(pharmacist, "tenants", TENANT_A, "restrictedRegister", "reg-x-ok"), {
      ...regBase,
      id: "reg-x-ok",
      medicineId: "med-p3-x",
      batchId: "batch-x-ok",
      batchNumber: "BX-OK",
      schedule: "X",
      retentionYears: 2,
      retentionUntilDate: "2028-12-20",
      drugLicenceId: "lic-20f",
      dispensedBy: USERS.pharmacistA.uid,
    });
    xBatch.set(doc(pharmacist, "tenants", TENANT_A, "saleItems", "si-p-xok"), {
      ...siBase,
      id: "si-p-xok",
      saleId: "sale-rx",
      medicineId: "med-p3-x",
      batchId: "batch-x-ok",
      batchNumber: "BX-OK",
      schedule: "X",
      drugLicenceId: "lic-20f",
      restrictedRegisterId: "reg-x-ok",
    });
    await assertSucceeds(xBatch.commit());

    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "restrictedRegister", "reg-h1-badret"), {
        ...regBase,
        id: "reg-h1-badret",
        schedule: "H1",
        retentionYears: 2,
        dispensedBy: USERS.pharmacistA.uid,
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "restrictedRegister", "reg-h1-badsched"), {
        ...regBase,
        id: "reg-h1-badsched",
        schedule: "H",
        retentionYears: 2,
        dispensedBy: USERS.pharmacistA.uid,
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "restrictedRegister", "reg-x-nodup"), {
        ...regBase,
        id: "reg-x-nodup",
        medicineId: "med-p3-x",
        batchId: "batch-x-ok",
        schedule: "X",
        retentionYears: 2,
        retentionUntilDate: "2028-12-20",
        prescriptionId: "rx-nodup",
        drugLicenceId: "lic-20f",
        dispensedBy: USERS.pharmacistA.uid,
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "restrictedRegister", "reg-c-h1"), {
        ...regBase,
        id: "reg-c-h1",
        schedule: "H1",
        dispensedBy: USERS.cashierA.uid,
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "restrictedRegister", "reg-c-x"), {
        ...regBase,
        id: "reg-c-x",
        medicineId: "med-p3-x",
        batchId: "batch-x-ok",
        schedule: "X",
        retentionYears: 2,
        drugLicenceId: "lic-20f",
        dispensedBy: USERS.cashierA.uid,
      }),
    );
    // Intentional Phase 3 hardening: cashiers are strictly denied creating Schedule H register entries
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "restrictedRegister", "reg-c-h"), {
        ...regBase,
        id: "reg-c-h",
        medicineId: "med-p3-h",
        schedule: "H",
        retentionYears: 2,
        dispensedBy: USERS.cashierA.uid,
      }),
    );
    await assertFails(getDoc(doc(cashier, "tenants", TENANT_A, "restrictedRegister", "reg-h1")));
    await assertFails(updateDoc(doc(owner, "tenants", TENANT_A, "restrictedRegister", "reg-h1"), {
      quantitySupplied: 1,
    }));
    await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, "restrictedRegister", "reg-h1")));

    // prescriptionUsage monotonic atomic counter + simulated two-device race
    const usageRef = doc(pharmacist, "tenants", TENANT_A, "prescriptionUsage", "rx-1__med-p3");
    await assertSucceeds(
      setDoc(usageRef, {
        id: "rx-1__med-p3",
        tenantId: TENANT_A,
        prescriptionId: "rx-1",
        medicineId: "med-p3",
        maxAuthorizedQty: 2,
        dispensedQty: 1,
        lastSaleId: "sale-rx",
        updatedAt: NOW,
        updatedBy: USERS.pharmacistA.uid,
      }),
    );
    // Decrement denied
    await assertFails(
      updateDoc(usageRef, {
        dispensedQty: 0,
        lastSaleId: "sale-rx",
        updatedAt: NOW + 100,
        updatedBy: USERS.pharmacistA.uid,
      }),
    );
    // Over-cap denied
    await assertFails(
      updateDoc(usageRef, {
        dispensedQty: 3,
        lastSaleId: "sale-rx",
        updatedAt: NOW + 100,
        updatedBy: USERS.pharmacistA.uid,
      }),
    );
    // Two concurrent transactions trying to claim the last 1 unit: only one commits
    const ownerUsageRef = doc(owner, "tenants", TENANT_A, "prescriptionUsage", "rx-1__med-p3");
    const txResults = await Promise.allSettled([
      runTransaction(pharmacist, async (tx) => {
        const snap = await tx.get(usageRef);
        const curr = snap.data() as { dispensedQty: number; maxAuthorizedQty: number };
        if (curr.dispensedQty + 1 > curr.maxAuthorizedQty) throw new Error("cap exceeded");
        tx.update(usageRef, {
          dispensedQty: curr.dispensedQty + 1,
          lastSaleId: "sale-race-1",
          updatedAt: NOW + 200,
          updatedBy: USERS.pharmacistA.uid,
        });
      }),
      runTransaction(owner, async (tx) => {
        const snap = await tx.get(ownerUsageRef);
        const curr = snap.data() as { dispensedQty: number; maxAuthorizedQty: number };
        if (curr.dispensedQty + 1 > curr.maxAuthorizedQty) throw new Error("cap exceeded");
        tx.update(ownerUsageRef, {
          dispensedQty: curr.dispensedQty + 1,
          lastSaleId: "sale-race-2",
          updatedAt: NOW + 201,
          updatedBy: USERS.ownerA.uid,
        });
      }),
    ]);
    const txOk = txResults.filter((r) => r.status === "fulfilled").length;
    const txFail = txResults.filter((r) => r.status === "rejected").length;
    if (txOk !== 1 || txFail !== 1) {
      throw new Error(`Expected 1 succeeded and 1 rejected tx, got ok=${txOk} fail=${txFail}`);
    }
    await assertFails(deleteDoc(usageRef));

    // GST notes: aligned RBAC (owner/manager/pharmacist only — cashier & accountant denied), Rule 46(b), ref checks, gstNoteNumbers sentinel
    const cnDoc = {
      id: "cn-1",
      tenantId: TENANT_A,
      operationId: "op-cn-1",
      noteType: "credit_note",
      noteNumber: "CN/2526/00001",
      noteDate: "2025-06-20",
      financialYear: "2025-26",
      referenceType: "sale",
      referenceId: "sale-1",
      referenceInvoiceNumber: "INV-sale-1",
      partyType: "customer",
      partyId: "cust-1",
      partyName: "Rohan",
      supplyType: "intra_state",
      taxableValuePaise: 1000,
      cgstPaise: 25,
      sgstPaise: 25,
      igstPaise: 0,
      totalTaxPaise: 50,
      roundOffPaise: -50,
      totalPaise: 1000,
      reason: "Sales return",
      createdAt: NOW,
      createdBy: USERS.pharmacistA.uid,
    };
    await assertFails(setDoc(doc(cashier, "tenants", TENANT_A, "gstNotes", "cn-c-deny"), {
      ...cnDoc,
      id: "cn-c-deny",
      createdBy: USERS.cashierA.uid,
    }));
    await assertFails(setDoc(doc(accountant, "tenants", TENANT_A, "gstNotes", "cn-a-deny"), {
      ...cnDoc,
      id: "cn-a-deny",
      createdBy: USERS.accountantA.uid,
    }));
    // Atomic gstNotes + gstNoteNumbers sentinel tests
    const cnKey = buildGstNoteNumberKey("credit_note", "2025-26", cnDoc.noteNumber);
    const dnKey = buildGstNoteNumberKey("debit_note", "2025-26", "DN/2627/00001");
    // Missing reservation MUST be denied
    await assertFails(setDoc(doc(pharmacist, "tenants", TENANT_A, "gstNotes", "cn-1"), cnDoc));
    // Orphan reservation without gstNote MUST be denied
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "gstNoteNumbers", cnKey), {
        tenantId: TENANT_A,
        noteId: "cn-orphan",
        noteNumber: cnDoc.noteNumber.toUpperCase(),
        financialYear: "2025-26",
        noteType: "credit_note",
        createdAt: NOW,
        createdBy: USERS.pharmacistA.uid,
      }),
    );
    // Wrong key MUST be denied even inside batch
    const badKeyBatch = writeBatch(pharmacist);
    badKeyBatch.set(doc(pharmacist, "tenants", TENANT_A, "gstNotes", "cn-badkey"), {
      ...cnDoc,
      id: "cn-badkey",
    });
    badKeyBatch.set(doc(pharmacist, "tenants", TENANT_A, "gstNoteNumbers", "WRONG_KEY"), {
      tenantId: TENANT_A,
      noteId: "cn-badkey",
      noteNumber: cnDoc.noteNumber.toUpperCase(),
      financialYear: "2025-26",
      noteType: "credit_note",
      createdAt: NOW,
      createdBy: USERS.pharmacistA.uid,
    });
    await assertFails(badKeyBatch.commit());

    // Real adapter atomic transaction creates BOTH gstNote and gstNoteNumbers
    const pharmAdapter = createFirestoreSyncAdapter(pharmacist as unknown as import("firebase/firestore").Firestore);
    const cnRes = await pharmAdapter.commitGstNoteWithNumberReservation!(
      `tenants/${TENANT_A}/gstNotes/cn-1`,
      cnDoc,
      "hash-cn-1",
      {
        tenantId: TENANT_A,
        noteId: "cn-1",
        noteNumber: cnDoc.noteNumber,
        financialYear: cnDoc.financialYear,
        noteType: "credit_note",
        numberKey: cnKey,
        createdAt: NOW,
        createdBy: USERS.pharmacistA.uid,
      },
    );
    if (cnRes.status !== "created") {
      throw new Error(`Expected created, got ${cnRes.status}`);
    }

    // Owner atomic debit note batch SUCCEEDS
    const dnBatch = writeBatch(owner);
    dnBatch.set(doc(owner, "tenants", TENANT_A, "gstNotes", "dn-o-ok"), {
      ...cnDoc,
      id: "dn-o-ok",
      noteType: "debit_note",
      noteNumber: "DN/2627/00001",
      referenceType: "purchase",
      referenceId: "pur-1",
      referenceInvoiceNumber: "PUR-pur-1",
      partyType: "supplier",
      partyId: "sup-1",
      createdBy: USERS.ownerA.uid,
    });
    dnBatch.set(doc(owner, "tenants", TENANT_A, "gstNoteNumbers", dnKey), {
      tenantId: TENANT_A,
      noteId: "dn-o-ok",
      noteNumber: "DN/2627/00001",
      financialYear: "2025-26",
      noteType: "debit_note",
      createdAt: NOW,
      createdBy: USERS.ownerA.uid,
    });
    await assertSucceeds(dnBatch.commit());

    // Duplicate noteNumber (even lowercase & different noteId) MUST be denied by rules AND adapter
    const dupAdapterRes = await pharmAdapter.commitGstNoteWithNumberReservation!(
      `tenants/${TENANT_A}/gstNotes/cn-dup-2`,
      { ...cnDoc, id: "cn-dup-2", noteNumber: cnDoc.noteNumber.toLowerCase() },
      "hash-cn-dup-2",
      {
        tenantId: TENANT_A,
        noteId: "cn-dup-2",
        noteNumber: cnDoc.noteNumber.toLowerCase(),
        financialYear: cnDoc.financialYear,
        noteType: "credit_note",
        numberKey: cnKey,
        createdAt: NOW + 100,
        createdBy: USERS.pharmacistA.uid,
      },
    );
    if (dupAdapterRes.status !== "conflict") {
      throw new Error(`Expected conflict on duplicate GST note number, got ${dupAdapterRes.status}`);
    }
    const dupBatch = writeBatch(owner);
    dupBatch.set(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-dup-rules"), {
      ...cnDoc,
      id: "cn-dup-rules",
      noteNumber: cnDoc.noteNumber.toLowerCase(),
      createdBy: USERS.ownerA.uid,
    });
    dupBatch.set(doc(owner, "tenants", TENANT_A, "gstNoteNumbers", cnKey), {
      tenantId: TENANT_A,
      noteId: "cn-dup-rules",
      noteNumber: cnDoc.noteNumber.toUpperCase(),
      financialYear: "2025-26",
      noteType: "credit_note",
      createdAt: NOW + 100,
      createdBy: USERS.ownerA.uid,
    });
    await assertFails(dupBatch.commit());

    await assertFails(setDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-badsum"), {
      ...cnDoc,
      id: "cn-badsum",
      noteNumber: "CN/2526/00090",
      totalTaxPaise: 99,
      createdBy: USERS.ownerA.uid,
    }));
    await assertFails(setDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-zero"), {
      ...cnDoc,
      id: "cn-zero",
      noteNumber: "CN/2526/00091",
      taxableValuePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      totalTaxPaise: 0,
      roundOffPaise: 0,
      totalPaise: 0,
      createdBy: USERS.ownerA.uid,
    }));
    await assertFails(setDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-badnum"), {
      ...cnDoc,
      id: "cn-badnum",
      noteNumber: "CN#2627/01",
      createdBy: USERS.ownerA.uid,
    }));
    await assertFails(setDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-badigst"), {
      ...cnDoc,
      id: "cn-badigst",
      noteNumber: "CN/2526/00092",
      supplyType: "intra_state",
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 50,
      totalTaxPaise: 50,
      createdBy: USERS.ownerA.uid,
    }));
    await assertFails(setDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-badcgst"), {
      ...cnDoc,
      id: "cn-badcgst",
      noteNumber: "CN/2526/00093",
      supplyType: "inter_state",
      cgstPaise: 25,
      sgstPaise: 0,
      igstPaise: 25,
      totalTaxPaise: 50,
      createdBy: USERS.ownerA.uid,
    }));
    await assertFails(setDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-noref"), {
      ...cnDoc,
      id: "cn-noref",
      noteNumber: "CN/2526/00094",
      referenceId: "sale-missing",
      createdBy: USERS.ownerA.uid,
    }));
    await assertFails(setDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-badpairing"), {
      ...cnDoc,
      id: "cn-badpairing",
      noteType: "debit_note",
      noteNumber: "DN/2627/00002",
      referenceType: "sale",
      partyType: "customer",
      createdBy: USERS.ownerA.uid,
    }));
    await assertFails(setDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-sec34-late"), {
      ...cnDoc,
      id: "cn-sec34-late",
      noteNumber: "CN/2526/00095",
      noteDate: "2028-12-01",
      createdBy: USERS.ownerA.uid,
    }));
    await assertFails(updateDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-1"), {
      totalPaise: 0,
    }));
    await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, "gstNotes", "cn-1")));
    await assertFails(getDoc(doc(ownerB, "tenants", TENANT_A, "gstNotes", "cn-1")));
    await assertFails(deleteDoc(doc(pharmacist, "tenants", TENANT_A, "gstNoteNumbers", cnKey)));

    // sales cloudAuthStatus: pending_cloud_verification MUST be denied in Firestore
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "sales", "sale-pending-deny"), {
        ...saleHeaderBase,
        id: "sale-pending-deny",
        invoiceNumber: "INV/2526/PEND",
        cloudAuthStatus: "pending_cloud_verification",
      }),
    );

    // Full end-to-end commitRestrictedSaleAtomically: positive, idempotent retry, and failure rollback
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "prescriptions", "rx-atomic"), {
        ...rxDoc,
        id: "rx-atomic",
        referenceNumber: "RX-ATOMIC-1",
        prescriptionDate: "2025-06-01",
        validUntil: "2027-12-31",
        items: [{ medicineId: "med-p3", medicineName: "Amoxyclav 625", prescribedQuantity: 2 }],
        allowRefill: false,
      }),
    );

    const atomicBatchBefore = (await getDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-h1-ok"))).data() as {
      quantity: number;
    };
    const atomicInput = {
      tenantId: TENANT_A,
      actorUserId: USERS.pharmacistA.uid,
      prescriptionId: "rx-atomic",
      nowMs: NOW,
      sale: {
        id: "sale-atomic-1",
        tenantId: TENANT_A,
        invoiceNumber: "INV/2526/ATOM1",
        financialYear: "2025-26",
        customerName: "Asha Devi",
        prescriptionId: "rx-atomic",
        prescriptionReference: "RX-ATOMIC-1",
        saleDate: NOW,
        items: [],
        subtotalPaise: 10000,
        discountPaise: 0,
        taxPaise: 500,
        taxableValuePaise: 10000,
        cgstPaise: 250,
        sgstPaise: 250,
        igstPaise: 0,
        roundOffPaise: 0,
        totalPaise: 10500,
        paidPaise: 10500,
        duePaise: 0,
        paymentMethod: "cash" as const,
        status: "completed" as const,
        cloudAuthStatus: "cloud_verified" as const,
        createdAt: NOW,
        updatedAt: NOW,
        createdBy: USERS.pharmacistA.uid,
      },
      saleItems: [
        {
          id: "si-atomic-1",
          tenantId: TENANT_A,
          saleId: "sale-atomic-1",
          medicineId: "med-p3",
          batchId: "batch-h1-ok",
          medicineName: "Amoxyclav 625",
          batchNumber: "BH1-OK",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 1,
          unitPricePaise: 10500,
          discountPaise: 0,
          taxPaise: 500,
          taxableValuePaise: 10000,
          cgstPaise: 250,
          sgstPaise: 250,
          igstPaise: 0,
          lineTotalPaise: 10500,
          schedule: "H1" as const,
          drugLicenceId: "lic-1",
          restrictedRegisterId: "reg-atomic-1",
          createdAt: NOW,
        },
      ],
      restrictedRegisterEntries: [
        {
          id: "reg-atomic-1",
          tenantId: TENANT_A,
          operationId: "op-reg-atomic-1",
          schedule: "H1" as const,
          serialNumber: "H1-ATOMIC-1",
          saleId: "sale-atomic-1",
          invoiceNumber: "INV/2526/ATOM1",
          saleDate: "2025-06-15",
          medicineId: "med-p3",
          medicineName: "Amoxyclav 625",
          batchId: "batch-h1-ok",
          batchNumber: "BH1-OK",
          expiryMonth: 12,
          expiryYear: 2029,
          quantitySupplied: 1,
          prescriptionId: "rx-atomic",
          prescriptionReference: "RX-ATOMIC-1",
          doctorName: "Dr. Verma",
          patientName: "Asha Devi",
          dispensedBy: USERS.pharmacistA.uid,
          dispensedByName: "pharmacist",
          dispensedByPharmacistRegNo: "BR-PC-999",
          drugLicenceId: "lic-1",
          retentionYears: 3 as const,
          retentionUntilDate: "2028-06-15",
          createdAt: NOW,
        },
      ],
      stockMovements: [
        {
          id: "mov-atomic-1",
          tenantId: TENANT_A,
          medicineId: "med-p3",
          batchId: "batch-h1-ok",
          type: "sale" as const,
          quantityChange: -1,
          referenceId: "sale-atomic-1",
          operationId: "op-mov-atomic-1",
          note: "Sale invoice INV/2526/ATOM1",
          createdAt: NOW,
          createdBy: USERS.pharmacistA.uid,
        },
      ],
      updatedBatches: [
        {
          id: "batch-h1-ok",
          tenantId: TENANT_A,
          medicineId: "med-p3",
          batchNumber: "BH1-OK",
          expiryMonth: 12,
          expiryYear: 2029,
          mrpPaise: 10500,
          purchasePaise: 5000,
          quantity: atomicBatchBefore.quantity - 1,
          status: "active" as const,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      auditLogs: [
        {
          id: "audit-atomic-1",
          tenantId: TENANT_A,
          entity: "restricted_register" as const,
          entityId: "reg-atomic-1",
          action: "dispense" as const,
          description: "Atomic Schedule H1 dispense",
          performedBy: USERS.pharmacistA.uid,
          performedByName: "pharmacist",
          createdAt: NOW,
        },
        {
          id: "audit-atomic-sale-1",
          tenantId: TENANT_A,
          entity: "sale" as const,
          entityId: "sale-atomic-1",
          action: "create" as const,
          description: "Authorized prescription sale invoice INV/2526/ATOM1",
          performedBy: USERS.pharmacistA.uid,
          performedByName: "pharmacist",
          createdAt: NOW,
          metadata: {
            invoiceNumber: "INV/2526/ATOM1",
            saleId: "sale-atomic-1",
            itemCount: 1,
            prescriptionRequired: true,
            hasRestrictedRegister: true,
            schedulesPresent: ["H1"],
            totalPaise: 10500,
          },
        },
      ],
    };

    const commit1 = await commitRestrictedSaleAtomically(
      pharmacist as unknown as import("firebase/firestore").Firestore,
      atomicInput,
    );
    if (commit1.status !== "committed") {
      throw new Error(`Expected committed, got ${commit1.status}`);
    }
    const batchAfter1 = (await getDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-h1-ok"))).data() as {
      quantity: number;
    };
    if (batchAfter1.quantity !== atomicBatchBefore.quantity - 1) {
      throw new Error(`Expected batch qty ${atomicBatchBefore.quantity - 1}, got ${batchAfter1.quantity}`);
    }
    const usageAfter1 = (await getDoc(doc(pharmacist, "tenants", TENANT_A, "prescriptionUsage", "rx-atomic__med-p3"))).data() as {
      dispensedQty: number;
    };
    if (usageAfter1.dispensedQty !== 1) {
      throw new Error(`Expected usage dispensedQty 1, got ${usageAfter1.dispensedQty}`);
    }

    // Idempotent retry returns already_committed without decrementing stock again
    const commitRetry = await commitRestrictedSaleAtomically(
      pharmacist as unknown as import("firebase/firestore").Firestore,
      atomicInput,
    );
    if (commitRetry.status !== "already_committed") {
      throw new Error(`Expected already_committed, got ${commitRetry.status}`);
    }
    const batchAfterRetry = (await getDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-h1-ok"))).data() as {
      quantity: number;
    };
    if (batchAfterRetry.quantity !== atomicBatchBefore.quantity - 1) {
      throw new Error("Retry must not decrement batch stock again.");
    }

    // Failure rollback: second sale exceeding remaining Rx qty (allowRefill: false, 1 already dispensed) MUST reject & leave zero writes
    let overCapFailed = false;
    try {
      await commitRestrictedSaleAtomically(
        pharmacist as unknown as import("firebase/firestore").Firestore,
        {
          ...atomicInput,
          sale: { ...atomicInput.sale, id: "sale-atomic-fail", invoiceNumber: "INV/2526/ATOM2" },
          saleItems: [{ ...atomicInput.saleItems[0], id: "si-atomic-fail", saleId: "sale-atomic-fail", restrictedRegisterId: "reg-atomic-fail", quantity: 2 }],
          restrictedRegisterEntries: [{ ...atomicInput.restrictedRegisterEntries[0], id: "reg-atomic-fail", saleId: "sale-atomic-fail", quantitySupplied: 2 }],
          stockMovements: [{ ...atomicInput.stockMovements[0], id: "mov-atomic-fail", referenceId: "sale-atomic-fail", quantityChange: -2 }],
          auditLogs: [
            { ...atomicInput.auditLogs[0], id: "audit-atomic-fail", entityId: "reg-atomic-fail" },
            { ...atomicInput.auditLogs[1], id: "audit-atomic-sale-fail", entityId: "sale-atomic-fail" },
          ],
        },
      );
    } catch {
      overCapFailed = true;
    }
    if (!overCapFailed) {
      throw new Error("Expected over-cap restricted commit to fail.");
    }
    if ((await getDoc(doc(pharmacist, "tenants", TENANT_A, "sales", "sale-atomic-fail"))).exists()) {
      throw new Error("Failed atomic restricted commit must NOT persist sale doc.");
    }
    if ((await getDoc(doc(pharmacist, "tenants", TENANT_A, "restrictedRegister", "reg-atomic-fail"))).exists()) {
      throw new Error("Failed atomic restricted commit must NOT persist register doc.");
    }
    const batchAfterFail = (await getDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-h1-ok"))).data() as {
      quantity: number;
    };
    if (batchAfterFail.quantity !== atomicBatchBefore.quantity - 1) {
      throw new Error("Failed atomic restricted commit must NOT decrement batch stock.");
    }
  });

  it("enforces Phase 3 final pilot blockers: cashier OTC batch decrement, cashier prescriptionRequired block, Schedule G audit log, and cloud prerequisite sync", async () => {
    const owner = dbFor(USERS.ownerA);
    const pharmacist = dbFor(USERS.pharmacistA);
    const cashier = dbFor(USERS.cashierA);

    // Seed Schedule G (prescriptionRequired: true), Schedule C1 (prescriptionRequired: true),
    // Schedule H1, verified Form 20 drug licence, batches, and prescription.
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "medicines", "med-g-rx"), {
        id: "med-g-rx",
        tenantId: TENANT_A,
        name: "Metformin 500 SR",
        schedule: "G",
        prescriptionRequired: true,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "medicines", "med-c1-rx"), {
        id: "med-c1-rx",
        tenantId: TENANT_A,
        name: "Insulin C1",
        schedule: "C1",
        prescriptionRequired: true,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "medicines", "med-h1-p"), {
        id: "med-h1-p",
        tenantId: TENANT_A,
        name: "Cefixime 200",
        schedule: "H1",
        prescriptionRequired: true,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );

    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-g-ok"), {
        id: "batch-g-ok",
        tenantId: TENANT_A,
        medicineId: "med-g-rx",
        batchNumber: "BG-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 5250,
        purchasePaise: 3000,
        quantity: 12,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-h1-p"), {
        id: "batch-h1-p",
        tenantId: TENANT_A,
        medicineId: "med-h1-p",
        batchNumber: "BH1-P",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 6000,
        quantity: 10,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-otc-recalled"), {
        id: "batch-otc-recalled",
        tenantId: TENANT_A,
        medicineId: "med-1",
        batchNumber: "B-REC",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 2000,
        purchasePaise: 1000,
        quantity: 10,
        status: "recalled",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-otc-expired"), {
        id: "batch-otc-expired",
        tenantId: TENANT_A,
        medicineId: "med-1",
        batchNumber: "B-EXP",
        expiryMonth: 1,
        expiryYear: 2020,
        mrpPaise: 2000,
        purchasePaise: 1000,
        quantity: 10,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );

    // 1. Cashier direct batch mutations MUST be rejected (no client-SDK batch decrements without atomic companion sale)
    await assertFails(
      updateDoc(doc(cashier, "tenants", TENANT_A, "batches", "batch-1"), {
        quantity: 8,
        updatedAt: NOW + 1000,
      }),
    );
    const cashierAdapter = createFirestoreSyncAdapter(
      cashier as unknown as import("firebase/firestore").Firestore,
    );
    const batchSnap1 = (await getDoc(doc(cashier, "tenants", TENANT_A, "batches", "batch-1"))).data()!;
    let cashierBatchSyncDenied = false;
    try {
      await cashierAdapter.updateDocumentSafe(
        `tenants/${TENANT_A}/batches/batch-1`,
        {
          ...batchSnap1,
          quantity: 7,
          updatedAt: NOW + 2000,
        },
        "hash-batch-1-otc-dec",
        NOW + 2000,
      );
    } catch {
      cashierBatchSyncDenied = true;
    }
    if (!cashierBatchSyncDenied) {
      throw new Error("Expected cashier direct batch update via syncAdapter to fail with permission-denied.");
    }
    // Stock increase, field mutation, recalled/expired, and restricted batches are also denied for cashier
    await assertFails(
      updateDoc(doc(cashier, "tenants", TENANT_A, "batches", "batch-1"), {
        quantity: 12,
        updatedAt: NOW + 3000,
      }),
    );
    await assertFails(
      updateDoc(doc(cashier, "tenants", TENANT_A, "batches", "batch-1"), {
        quantity: 8,
        mrpPaise: 9999,
        updatedAt: NOW + 3000,
      }),
    );
    await assertFails(
      updateDoc(doc(cashier, "tenants", TENANT_A, "batches", "batch-otc-recalled"), {
        quantity: 8,
        updatedAt: NOW + 3000,
      }),
    );
    await assertFails(
      updateDoc(doc(cashier, "tenants", TENANT_A, "batches", "batch-otc-expired"), {
        quantity: 8,
        updatedAt: NOW + 3000,
      }),
    );
    await assertFails(
      updateDoc(doc(cashier, "tenants", TENANT_A, "batches", "batch-g-ok"), {
        quantity: 10,
        updatedAt: NOW + 3000,
      }),
    );
    await assertFails(
      updateDoc(doc(cashier, "tenants", TENANT_A, "batches", "batch-h1-p"), {
        quantity: 9,
        updatedAt: NOW + 3000,
      }),
    );
    // Pharmacist / owner / manager batch sync updates continue to succeed
    await assertSucceeds(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-1"), {
        quantity: 8,
        updatedAt: NOW + 3500,
      }),
    );

    // 1b. Schedule G/C/C1 fail-closed classification rules
    // Pharmacist cannot omit prescriptionRequired or set false on G/C/C1
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-g-omit"), {
        id: "med-g-omit",
        tenantId: TENANT_A,
        name: "Schedule G Omitted Rx",
        schedule: "G",
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-c-false"), {
        id: "med-c-false",
        tenantId: TENANT_A,
        name: "Schedule C Pharmacist NonRx",
        schedule: "C",
        prescriptionRequired: false,
        classificationDecisionReason: "Pharmacist attempt",
        classificationReviewedBy: USERS.pharmacistA.uid,
        classificationReviewedAt: NOW,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    // Owner cannot mark G non-Rx without classificationDecisionReason + classificationReviewedBy
    await assertFails(
      setDoc(doc(owner, "tenants", TENANT_A, "medicines", "med-g-noreason"), {
        id: "med-g-noreason",
        tenantId: TENANT_A,
        name: "Schedule G Missing Reason",
        schedule: "G",
        prescriptionRequired: false,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    // Owner CAN create approved non-Rx Schedule G with review metadata; pharmacist can later edit genericName preserving review metadata
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "medicines", "med-g-approved-otc"), {
        id: "med-g-approved-otc",
        tenantId: TENANT_A,
        name: "Schedule G Approved NonRx",
        schedule: "G",
        prescriptionRequired: false,
        classificationDecisionReason: "Formulation exempted from Rx",
        classificationReviewedBy: USERS.ownerA.uid,
        classificationReviewedAt: NOW,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-g-approved-otc"), {
        genericName: "Updated Generic",
        updatedAt: NOW + 500,
      }),
    );
    // Pharmacist CANNOT downgrade G -> OTC
    await assertFails(
      updateDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-g-rx"), {
        schedule: "OTC",
        prescriptionRequired: false,
        updatedAt: NOW + 500,
      }),
    );

    // 2. Cashier blocked from ALL prescriptionRequired saleItems (G, C1, unclassified G) and prescriptionUsage writes,
    //    while owner-approved non-Rx G (prescriptionRequired: false) remains sellable
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "prescriptions", "rx-g-1"), {
        id: "rx-g-1",
        tenantId: TENANT_A,
        referenceNumber: "RX-G-2026",
        prescriptionDate: "2026-12-01",
        validUntil: "2028-12-31",
        doctorName: "Dr. Secret",
        patientName: "Hidden Patient",
        items: [
          { medicineId: "med-g-rx", medicineName: "Metformin 500 SR", prescribedQuantity: 3 },
          { medicineId: "med-c1-rx", medicineName: "Insulin C1", prescribedQuantity: 2 },
        ],
        isDuplicateRetained: false,
        refillCount: 0,
        createdAt: NOW,
        createdBy: USERS.pharmacistA.uid,
      }),
    );
    await assertSucceeds(
      setDoc(doc(cashier, "tenants", TENANT_A, "sales", "sale-c-g-rx"), {
        ...makeSaleDoc("sale-c-g-rx", TENANT_A, USERS.cashierA.uid),
        prescriptionId: "rx-g-1",
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "saleItems", "si-c-g-rx"), {
        ...makeSaleItemDoc("si-c-g-rx", TENANT_A, {
          saleId: "sale-c-g-rx",
          medicineId: "med-g-rx",
          batchId: "batch-g-ok",
          schedule: "G",
          quantity: 1,
          unitPricePaise: 5250,
          discountPaise: 0,
          taxPaise: 250,
          lineTotalPaise: 5250,
        }),
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "batches", "batch-g-nonrx"), {
        id: "batch-g-nonrx",
        tenantId: TENANT_A,
        medicineId: "med-g-approved-otc",
        batchNumber: "BG-NRX",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 2100,
        purchasePaise: 1000,
        quantity: 5,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "batches", "batch-g-nonrx"), {
        id: "batch-g-nonrx",
        tenantId: TENANT_A,
        medicineId: "med-g-approved-otc",
        batchNumber: "BG-NRX",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 2100,
        purchasePaise: 1000,
        quantity: 5,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    // Legacy Schedule G doc lacking `prescriptionRequired` field MUST fail closed for cashier saleItem
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, "tenants", TENANT_A, "medicines", "med-g-legacy"), {
        id: "med-g-legacy",
        tenantId: TENANT_A,
        name: "Legacy Unclassified Schedule G",
        schedule: "G",
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      });
      await setDoc(doc(adminDb, "tenants", TENANT_A, "batches", "batch-g-legacy"), {
        id: "batch-g-legacy",
        tenantId: TENANT_A,
        medicineId: "med-g-legacy",
        batchNumber: "BG-LEG",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 2100,
        purchasePaise: 1000,
        quantity: 5,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      });
    });
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "saleItems", "si-c-g-legacy"), {
        ...makeSaleItemDoc("si-c-g-legacy", TENANT_A, {
          saleId: "sale-c-g-rx",
          medicineId: "med-g-legacy",
          batchId: "batch-g-legacy",
          schedule: "G",
          quantity: 1,
          unitPricePaise: 2100,
          discountPaise: 0,
          taxPaise: 100,
          lineTotalPaise: 2100,
        }),
      }),
    );
    await assertSucceeds(
      setDoc(doc(cashier, "tenants", TENANT_A, "saleItems", "si-c-g-nonrx"), {
        ...makeSaleItemDoc("si-c-g-nonrx", TENANT_A, {
          saleId: "sale-c-g-rx",
          medicineId: "med-g-approved-otc",
          batchId: "batch-g-nonrx",
          schedule: "G",
          quantity: 1,
          unitPricePaise: 2100,
          discountPaise: 0,
          taxPaise: 100,
          lineTotalPaise: 2100,
        }),
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "saleItems", "si-c-c1-rx"), {
        ...makeSaleItemDoc("si-c-c1-rx", TENANT_A, {
          saleId: "sale-c-g-rx",
          medicineId: "med-c1-rx",
          batchId: "batch-g-ok",
          schedule: "C1",
          quantity: 1,
          unitPricePaise: 5250,
          discountPaise: 0,
          taxPaise: 250,
          lineTotalPaise: 5250,
        }),
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "prescriptionUsage", "rx-g-1__med-g-rx"), {
        id: "rx-g-1__med-g-rx",
        tenantId: TENANT_A,
        prescriptionId: "rx-g-1",
        medicineId: "med-g-rx",
        maxAuthorizedQty: 3,
        dispensedQty: 1,
        lastSaleId: "sale-c-g-rx",
        updatedAt: NOW,
        updatedBy: USERS.cashierA.uid,
      }),
    );

    // 3. Schedule G atomic commit creates immutable sale/create audit log & rolls back on failure
    const schGSaleInput = {
      tenantId: TENANT_A,
      actorUserId: USERS.pharmacistA.uid,
      prescriptionId: "rx-g-1",
      nowMs: NOW,
      sale: {
        id: "sale-g-atom-1",
        tenantId: TENANT_A,
        invoiceNumber: "INV/2526/G1",
        financialYear: "2025-26",
        customerName: "Walk-in",
        prescriptionId: "rx-g-1",
        prescriptionReference: "RX-G-2026",
        saleDate: Date.parse("2026-12-25"),
        items: [],
        subtotalPaise: 10000,
        discountPaise: 0,
        taxPaise: 500,
        taxableValuePaise: 10000,
        cgstPaise: 250,
        sgstPaise: 250,
        igstPaise: 0,
        roundOffPaise: 0,
        totalPaise: 10500,
        paidPaise: 10500,
        duePaise: 0,
        paymentMethod: "cash" as const,
        status: "completed" as const,
        cloudAuthStatus: "cloud_verified" as const,
        createdAt: NOW,
        updatedAt: NOW,
        createdBy: USERS.pharmacistA.uid,
      },
      saleItems: [
        {
          id: "si-g-atom-1",
          tenantId: TENANT_A,
          saleId: "sale-g-atom-1",
          medicineId: "med-g-rx",
          batchId: "batch-g-ok",
          medicineName: "Metformin 500 SR",
          batchNumber: "BG-1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 2,
          unitPricePaise: 5250,
          discountPaise: 0,
          taxPaise: 500,
          taxableValuePaise: 10000,
          cgstPaise: 250,
          sgstPaise: 250,
          igstPaise: 0,
          lineTotalPaise: 10500,
          schedule: "G" as const,
          createdAt: NOW,
        },
      ],
      restrictedRegisterEntries: [],
      stockMovements: [
        {
          id: "mov-g-atom-1",
          tenantId: TENANT_A,
          medicineId: "med-g-rx",
          batchId: "batch-g-ok",
          type: "sale" as const,
          quantityChange: -2,
          referenceId: "sale-g-atom-1",
          operationId: "op-mov-g-atom-1",
          note: "Sale invoice INV/2526/G1",
          createdAt: NOW,
          createdBy: USERS.pharmacistA.uid,
        },
      ],
      updatedBatches: [
        {
          id: "batch-g-ok",
          tenantId: TENANT_A,
          medicineId: "med-g-rx",
          batchNumber: "BG-1",
          expiryMonth: 12,
          expiryYear: 2029,
          mrpPaise: 5250,
          purchasePaise: 3000,
          quantity: 10,
          status: "active" as const,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      auditLogs: [
        {
          id: "audit-g-sale-1",
          tenantId: TENANT_A,
          entity: "sale" as const,
          entityId: "sale-g-atom-1",
          action: "create" as const,
          description: "Authorized prescription sale invoice INV/2526/G1",
          performedBy: USERS.pharmacistA.uid,
          performedByName: "pharmacist",
          createdAt: NOW,
          metadata: {
            invoiceNumber: "INV/2526/G1",
            saleId: "sale-g-atom-1",
            itemCount: 1,
            prescriptionRequired: true,
            hasRestrictedRegister: false,
            schedulesPresent: ["G"],
            totalPaise: 10500,
          },
        },
      ],
    };

    // Omitting sale/create audit log MUST reject before committing anything
    let omittedAuditFailed = false;
    try {
      await commitRestrictedSaleAtomically(
        pharmacist as unknown as import("firebase/firestore").Firestore,
        { ...schGSaleInput, auditLogs: [] },
      );
    } catch {
      omittedAuditFailed = true;
    }
    if (!omittedAuditFailed) {
      throw new Error("Expected commitRestrictedSaleAtomically without sale/create auditLog to reject.");
    }

    const schGRes = await commitRestrictedSaleAtomically(
      pharmacist as unknown as import("firebase/firestore").Firestore,
      schGSaleInput,
    );
    if (schGRes.status !== "committed") {
      throw new Error(`Expected Schedule G sale committed, got ${schGRes.status}`);
    }
    const gAuditSnap = await getDoc(doc(owner, "tenants", TENANT_A, "auditLogs", "audit-g-sale-1"));
    if (!gAuditSnap.exists()) {
      throw new Error("Expected Schedule G atomic sale/create audit log in Firestore.");
    }
    const gAuditText = JSON.stringify(gAuditSnap.data());
    if (gAuditText.includes("Hidden Patient") || gAuditText.includes("Dr. Secret") || gAuditText.includes("RX-G-2026")) {
      throw new Error("Schedule G sale audit log must NOT include patient/doctor/prescription details.");
    }

    // Over-cap Schedule G failure rollback leaves zero auditLogs, sales, or stock mutations
    let schGFailBlocked = false;
    try {
      await commitRestrictedSaleAtomically(
        pharmacist as unknown as import("firebase/firestore").Firestore,
        {
          ...schGSaleInput,
          sale: { ...schGSaleInput.sale, id: "sale-g-atom-fail", invoiceNumber: "INV/2526/G2" },
          saleItems: [{ ...schGSaleInput.saleItems[0], id: "si-g-atom-fail", saleId: "sale-g-atom-fail", quantity: 2 }],
          stockMovements: [{ ...schGSaleInput.stockMovements[0], id: "mov-g-atom-fail", referenceId: "sale-g-atom-fail", quantityChange: -2 }],
          auditLogs: [{ ...schGSaleInput.auditLogs[0], id: "audit-g-sale-fail", entityId: "sale-g-atom-fail" }],
        },
      );
    } catch {
      schGFailBlocked = true;
    }
    if (!schGFailBlocked) {
      throw new Error("Expected over-cap Schedule G sale to roll back.");
    }
    if ((await getDoc(doc(owner, "tenants", TENANT_A, "auditLogs", "audit-g-sale-fail"))).exists()) {
      throw new Error("Rolled-back Schedule G sale must NOT leave an audit log in Firestore.");
    }

    // 4. Real Firestore Emulator prerequisite readiness & immediate sync flush (including role-scoped sync leaving drugLicence pending)
    await localDb.open();
    await Promise.all(localDb.tables.map((t) => t.clear()));
    setServiceAccess({ userId: USERS.pharmacistA.uid, tenantId: TENANT_A, role: "pharmacist" });
    try {
      await assertSucceeds(
        setDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-pre-1"), {
          id: "lic-pre-1",
          tenantId: TENANT_A,
          licenceNumber: "BR-PRE-20",
          category: "form_20",
          licenceType: "retail",
          issuingAuthority: "SDC",
          state: "Bihar",
          issueDate: "2024-01-01",
          validUntil: "2029-12-31",
          status: "active",
          pharmacistName: "Pharma A",
          pharmacistRegNo: "BR-PC-PRE",
          pharmacistQualification: "B.Pharm",
          pharmacistUserId: USERS.pharmacistA.uid,
          pharmacistVerificationStatus: "unverified",
          createdAt: NOW,
          updatedAt: NOW,
          createdBy: USERS.ownerA.uid,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-pre-1"), {
          pharmacistVerificationStatus: "manually_verified",
          pharmacistVerifiedBy: USERS.ownerA.uid,
          pharmacistVerifiedAt: NOW + 100,
          updatedAt: NOW + 100,
          updatedBy: USERS.ownerA.uid,
        }),
      );

      const medLocal = await addMedicine({
        tenantId: TENANT_A,
        name: "Queued Pre Med",
        schedule: "H1",
        prescriptionRequired: true,
        gstRateBps: 500,
        gstInclusive: true,
      });
      const batchLocal = await addBatch(
        {
          tenantId: TENANT_A,
          medicineId: medLocal.id,
          batchNumber: "PRE-B1",
          expiryMonth: 12,
          expiryYear: 2029,
          mrpPaise: 10500,
          purchasePaise: 6000,
          quantity: 10,
        },
        USERS.pharmacistA.uid,
      );
      const rxLocal = await addPrescription({
        tenantId: TENANT_A,
        referenceNumber: "RX-PRE-1",
        prescriptionDate: "2026-12-01",
        validUntil: "2028-12-31",
        doctorName: "Dr. Pre",
        patientName: "Pre Patient",
        items: [{ medicineId: medLocal.id, medicineName: medLocal.name, prescribedQuantity: 2 }],
        createdBy: USERS.pharmacistA.uid,
      });

      // None of medLocal/batchLocal/rxLocal exist in Firestore yet — prerequisite check must flush sync immediately!
      if ((await getDoc(doc(pharmacist, "tenants", TENANT_A, "prescriptions", rxLocal.id))).exists()) {
        throw new Error("Expected queued local prescription to not yet be in Firestore before sync flush.");
      }

      const prereqResult = await ensureRestrictedSaleCloudPrerequisites(
        pharmacist as unknown as import("firebase/firestore").Firestore,
        {
          tenantId: TENANT_A,
          prescriptionId: rxLocal.id,
          prescriptionReference: rxLocal.referenceNumber,
          medicines: [{ id: medLocal.id, label: medLocal.name, updatedAt: medLocal.updatedAt }],
          batches: [{ id: batchLocal.id, label: batchLocal.batchNumber, updatedAt: batchLocal.updatedAt }],
          drugLicences: [{ id: "lic-pre-1", label: "BR-PRE-20", updatedAt: NOW + 100 }],
        },
        { skipSessionCheckInSync: true, actorRole: "pharmacist" },
      );
      if (!prereqResult.syncedNow || prereqResult.status !== "ready") {
        throw new Error("Expected ensureRestrictedSaleCloudPrerequisites to sync immediately and report ready.");
      }
      if (
        !(await getDoc(doc(pharmacist, "tenants", TENANT_A, "prescriptions", rxLocal.id))).exists() ||
        !(await getDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", medLocal.id))).exists() ||
        !(await getDoc(doc(pharmacist, "tenants", TENANT_A, "batches", batchLocal.id))).exists()
      ) {
        throw new Error("Expected prerequisite records to be synced to Firestore Emulator.");
      }

      // Missing/unverified prerequisite MUST fail closed
      let missingFailed = false;
      try {
        await ensureRestrictedSaleCloudPrerequisites(
          pharmacist as unknown as import("firebase/firestore").Firestore,
          {
            tenantId: TENANT_A,
            prescriptionId: "rx-does-not-exist",
            medicines: [],
            batches: [],
            drugLicences: [],
          },
          { skipSessionCheckInSync: true, actorRole: "pharmacist" },
        );
      } catch {
        missingFailed = true;
      }
      if (!missingFailed) {
        throw new Error("Expected missing cloud prerequisite to fail closed.");
      }
    } finally {
      clearServiceAccess();
      await Promise.all(localDb.tables.map((t) => t.clear()));
    }
  });

  it("enforces Phase 4 accounts, balanced/immutable journalEntries, atomic reversals, reconciliation locks, owner-only reopens, and append-only reconciliationHistory", async () => {
    const owner = dbFor(USERS.ownerA);
    const accountant = dbFor(USERS.accountantA);
    const manager = dbFor(USERS.managerA);
    const cashier = dbFor(USERS.cashierA);
    const pharmacist = dbFor(USERS.pharmacistA);
    const ownerB = dbFor(USERS.ownerB);

    // 1. Chart of Accounts (accounts)
    const sysCash = {
      id: `${TENANT_A}__acc_1010`,
      tenantId: TENANT_A,
      code: "1010",
      name: "Cash in Hand",
      group: "asset",
      normalBalance: "debit",
      subType: "cash",
      openingBalancePaise: 0,
      isSystem: true,
      isActive: true,
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: USERS.accountantA.uid,
    };
    const customBank = {
      id: "acc-hdfc-1",
      tenantId: TENANT_A,
      code: "1025",
      name: "HDFC Current",
      group: "asset",
      normalBalance: "debit",
      subType: "bank",
      openingBalancePaise: 0,
      isSystem: false,
      isActive: true,
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: USERS.accountantA.uid,
    };

    await assertSucceeds(setDoc(doc(accountant, "tenants", TENANT_A, "accounts", sysCash.id), sysCash));
    await assertSucceeds(setDoc(doc(accountant, "tenants", TENANT_A, "accounts", customBank.id), customBank));
    // Cashier cannot create accounts or read accounts
    await assertFails(setDoc(doc(cashier, "tenants", TENANT_A, "accounts", "acc-bad-cashier"), {
      ...customBank,
      id: "acc-bad-cashier",
      createdBy: USERS.cashierA.uid,
    }));
    await assertFails(getDoc(doc(cashier, "tenants", TENANT_A, "accounts", customBank.id)));
    // Pharmacist can read accounts but cannot create
    await assertSucceeds(getDoc(doc(pharmacist, "tenants", TENANT_A, "accounts", customBank.id)));
    await assertFails(setDoc(doc(pharmacist, "tenants", TENANT_A, "accounts", "acc-bad-pharm"), {
      ...customBank,
      id: "acc-bad-pharm",
      createdBy: USERS.pharmacistA.uid,
    }));
    // System account cannot be deactivated; custom account can be deactivated; deletes denied
    await assertFails(
      updateDoc(doc(accountant, "tenants", TENANT_A, "accounts", sysCash.id), {
        isActive: false,
        updatedAt: NOW + 10,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(accountant, "tenants", TENANT_A, "accounts", customBank.id), {
        isActive: false,
        updatedAt: NOW + 10,
      }),
    );
    await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, "accounts", customBank.id)));
    // Cross-tenant read denied
    await assertFails(getDoc(doc(ownerB, "tenants", TENANT_A, "accounts", customBank.id)));

    // 2. Journal Entries (balanced 2+ lines, draft lifecycle, posted immutability, atomic reversal)
    const draftJe = {
      id: "je-draft-1",
      tenantId: TENANT_A,
      operationId: "op-je-draft-1",
      entryNumber: "JV/2627/00001",
      entryDate: "2026-06-15",
      financialYear: "2026-27",
      sourceType: "manual",
      narration: "Petty cash top-up",
      lines: [
        { accountId: sysCash.id, accountCode: "1010", accountName: "Cash in Hand", accountGroup: "asset", debitPaise: 5000, creditPaise: 0 },
        { accountId: customBank.id, accountCode: "1025", accountName: "HDFC Current", accountGroup: "asset", debitPaise: 0, creditPaise: 5000 },
      ],
      totalDebitPaise: 5000,
      totalCreditPaise: 5000,
      status: "draft",
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: USERS.accountantA.uid,
    };

    // Unbalanced or 1-line journal denied
    await assertFails(
      setDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", "je-unbal"), {
        ...draftJe,
        id: "je-unbal",
        totalCreditPaise: 4999,
      }),
    );
    await assertFails(
      setDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", "je-oneline"), {
        ...draftJe,
        id: "je-oneline",
        lines: [draftJe.lines[0]],
      }),
    );
    // Cashier denied
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "journalEntries", "je-cashier"), {
        ...draftJe,
        id: "je-cashier",
        createdBy: USERS.cashierA.uid,
      }),
    );

    // Draft create -> edit -> delete works
    await assertSucceeds(setDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", "je-draft-del"), { ...draftJe, id: "je-draft-del" }));
    await assertSucceeds(updateDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", "je-draft-del"), { narration: "Edited draft", updatedAt: NOW + 5 }));
    await assertSucceeds(deleteDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", "je-draft-del")));

    // Draft create -> post -> immutable -> atomic reversal
    await assertSucceeds(setDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", draftJe.id), draftJe));
    await assertSucceeds(
      updateDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", draftJe.id), {
        status: "posted",
        postedAt: NOW + 10,
        postedBy: USERS.accountantA.uid,
        updatedAt: NOW + 10,
      }),
    );

    // Posted journal CANNOT be edited or deleted directly
    await assertFails(
      updateDoc(doc(owner, "tenants", TENANT_A, "journalEntries", draftJe.id), {
        narration: "Illegal edit",
        updatedAt: NOW + 20,
      }),
    );
    await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, "journalEntries", draftJe.id)));

    // Reversal without atomic compensating posted reversal doc MUST fail
    await assertFails(
      updateDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", draftJe.id), {
        status: "reversed",
        reversalEntryId: "je-rev-missing",
        reversalReason: "Fake reversal",
        reversedAt: NOW + 30,
        reversedBy: USERS.accountantA.uid,
        updatedAt: NOW + 30,
      }),
    );

    // Atomic batch reversal creating compensating entry & updating original succeeds
    const revBatch = writeBatch(accountant);
    revBatch.set(doc(accountant, "tenants", TENANT_A, "journalEntries", "je-rev-1"), {
      id: "je-rev-1",
      tenantId: TENANT_A,
      operationId: "op-je-rev-1",
      entryNumber: "REV/2627/00001",
      entryDate: "2026-06-16",
      financialYear: "2026-27",
      sourceType: "reversal",
      sourceId: draftJe.id,
      reversedEntryId: draftJe.id,
      narration: "Reversal of JV/2627/00001",
      lines: [
        { accountId: customBank.id, accountCode: "1025", accountName: "HDFC Current", accountGroup: "asset", debitPaise: 5000, creditPaise: 0 },
        { accountId: sysCash.id, accountCode: "1010", accountName: "Cash in Hand", accountGroup: "asset", debitPaise: 0, creditPaise: 5000 },
      ],
      totalDebitPaise: 5000,
      totalCreditPaise: 5000,
      status: "posted",
      postedAt: NOW + 40,
      postedBy: USERS.accountantA.uid,
      createdAt: NOW + 40,
      updatedAt: NOW + 40,
      createdBy: USERS.accountantA.uid,
    });
    revBatch.update(doc(accountant, "tenants", TENANT_A, "journalEntries", draftJe.id), {
      status: "reversed",
      reversalEntryId: "je-rev-1",
      reversalReason: "Duplicate entry",
      reversedAt: NOW + 40,
      reversedBy: USERS.accountantA.uid,
      updatedAt: NOW + 40,
    });
    await assertSucceeds(revBatch.commit());

    // 3. Reconciliations, Bank Statement Lines & Append-Only History
    const reconDoc = {
      id: "recon-1",
      tenantId: TENANT_A,
      operationId: "op-recon-1",
      accountId: customBank.id,
      accountName: "1025 HDFC Current",
      bookType: "bank",
      periodStart: "2026-06-01",
      periodEnd: "2026-06-30",
      statementOpeningBalancePaise: 100000,
      statementClosingBalancePaise: 150000,
      bookOpeningBalancePaise: 100000,
      bookClosingBalancePaise: 150000,
      clearedBalancePaise: 100000,
      unreconciledDifferencePaise: 50000,
      matchedCount: 0,
      unmatchedCount: 1,
      status: "open",
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: USERS.accountantA.uid,
    };
    const stmtLineDoc = {
      id: "stmt-line-1",
      tenantId: TENANT_A,
      reconciliationId: "recon-1",
      accountId: customBank.id,
      lineDate: "2026-06-15",
      description: "UPI Settlement",
      referenceNumber: "UTR-99",
      debitPaise: 0,
      creditPaise: 50000,
      signedAmountPaise: 50000,
      fingerprint: "stmt:2026-06-15:0:50000:abc123",
      matchStatus: "unmatched",
      matchedJournalEntryIds: [],
      matchedAmountPaise: 0,
      importedAt: NOW,
      importedBy: USERS.accountantA.uid,
      updatedAt: NOW,
    };

    const initReconBatch = writeBatch(accountant);
    initReconBatch.set(doc(accountant, "tenants", TENANT_A, "reconciliations", reconDoc.id), reconDoc);
    initReconBatch.set(doc(accountant, "tenants", TENANT_A, "bankStatementLines", stmtLineDoc.id), stmtLineDoc);
    initReconBatch.set(doc(accountant, "tenants", TENANT_A, "reconciliationHistory", "rh-create-1"), {
      id: "rh-create-1",
      tenantId: TENANT_A,
      reconciliationId: reconDoc.id,
      action: "create",
      reason: "Opened June reconciliation",
      performedBy: USERS.accountantA.uid,
      performedByName: "accountant",
      createdAt: NOW,
    });
    await assertSucceeds(initReconBatch.commit());

    // Open reconciliation permits matching statement line
    await assertSucceeds(
      updateDoc(doc(accountant, "tenants", TENANT_A, "bankStatementLines", stmtLineDoc.id), {
        matchStatus: "matched",
        matchedJournalEntryIds: [draftJe.id],
        matchedAmountPaise: 50000,
        updatedAt: NOW + 50,
      }),
    );

    // Accountant closes reconciliation
    await assertSucceeds(
      updateDoc(doc(accountant, "tenants", TENANT_A, "reconciliations", reconDoc.id), {
        status: "closed",
        closedAt: NOW + 60,
        closedBy: USERS.accountantA.uid,
        matchedCount: 1,
        unmatchedCount: 0,
        clearedBalancePaise: 150000,
        unreconciledDifferencePaise: 0,
        updatedAt: NOW + 60,
      }),
    );

    // Closed reconciliation blocks statement line mutations
    await assertFails(
      updateDoc(doc(accountant, "tenants", TENANT_A, "bankStatementLines", stmtLineDoc.id), {
        matchStatus: "unmatched",
        matchedJournalEntryIds: [],
        matchedAmountPaise: 0,
        updatedAt: NOW + 70,
      }),
    );

    // Accountant CANNOT reopen reconciliation or log reopen history; Manager CAN reopen
    await assertFails(
      updateDoc(doc(accountant, "tenants", TENANT_A, "reconciliations", reconDoc.id), {
        status: "open",
        reopenedAt: NOW + 80,
        reopenedBy: USERS.accountantA.uid,
        reopenReason: "Self reopen",
        updatedAt: NOW + 80,
      }),
    );
    await assertFails(
      setDoc(doc(accountant, "tenants", TENANT_A, "reconciliationHistory", "rh-reopen-acct"), {
        id: "rh-reopen-acct",
        tenantId: TENANT_A,
        reconciliationId: reconDoc.id,
        action: "reopen",
        reason: "Accountant reopen attempt",
        performedBy: USERS.accountantA.uid,
        performedByName: "accountant",
        createdAt: NOW + 80,
      }),
    );

    await assertSucceeds(
      updateDoc(doc(manager, "tenants", TENANT_A, "reconciliations", reconDoc.id), {
        status: "open",
        reopenedAt: NOW + 90,
        reopenedBy: USERS.managerA.uid,
        reopenReason: "Missed bank charge",
        updatedAt: NOW + 90,
      }),
    );
    await assertSucceeds(
      setDoc(doc(manager, "tenants", TENANT_A, "reconciliationHistory", "rh-reopen-mgr"), {
        id: "rh-reopen-mgr",
        tenantId: TENANT_A,
        reconciliationId: reconDoc.id,
        action: "reopen",
        reason: "Missed bank charge",
        performedBy: USERS.managerA.uid,
        performedByName: "manager",
        createdAt: NOW + 90,
      }),
    );

    // reconciliationHistory & reconciliations & bankStatementLines cannot be deleted; history is strictly append-only
    await assertFails(updateDoc(doc(owner, "tenants", TENANT_A, "reconciliationHistory", "rh-create-1"), { reason: "Tamper" }));
    await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, "reconciliationHistory", "rh-create-1")));
    await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, "reconciliations", reconDoc.id)));
    await assertFails(deleteDoc(doc(owner, "tenants", TENANT_A, "bankStatementLines", stmtLineDoc.id)));

    // 4. Phase 4 auditLogs entities & actions accepted cleanly and stay immutable
    await assertSucceeds(
      setDoc(doc(accountant, "tenants", TENANT_A, "auditLogs", "audit-p4-1"), {
        id: "audit-p4-1",
        tenantId: TENANT_A,
        entity: "journal_entry",
        entityId: draftJe.id,
        action: "post",
        description: "Posted manual voucher JV/2627/00001",
        performedBy: USERS.accountantA.uid,
        performedByName: "accountant",
        createdAt: NOW + 100,
      }),
    );
    await assertFails(updateDoc(doc(owner, "tenants", TENANT_A, "auditLogs", "audit-p4-1"), { description: "Tamper" }));
  });

  it("enforces Phase 4 remediation rules: pharmacist atomic sale-linked journalEntries, orphan reversal block, owner/manager member auditLog sync, and purchases paymentMethod", async () => {
    const owner = dbFor(USERS.ownerA);
    const manager = dbFor(USERS.managerA);
    const accountant = dbFor(USERS.accountantA);
    const pharmacist = dbFor(USERS.pharmacistA);
    const cashier = dbFor(USERS.cashierA);

    // 1. Setup prerequisites for pharmacist atomic restricted sale + journalEntry
    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-p4-rem"), {
        id: "lic-p4-rem",
        tenantId: TENANT_A,
        licenceNumber: "BR-20-P4R",
        category: "form_20",
        licenceType: "retail",
        issuingAuthority: "SDC",
        state: "Bihar",
        issueDate: "2024-01-01",
        validUntil: "2029-12-31",
        status: "active",
        pharmacistName: "Pharmacist Alpha",
        pharmacistRegNo: "BR-PC-P4R",
        pharmacistQualification: "B.Pharm",
        pharmacistUserId: USERS.pharmacistA.uid,
        pharmacistVerificationStatus: "unverified",
        createdAt: NOW,
        updatedAt: NOW,
        createdBy: USERS.ownerA.uid,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", TENANT_A, "drugLicences", "lic-p4-rem"), {
        pharmacistVerificationStatus: "manually_verified",
        pharmacistVerifiedBy: USERS.ownerA.uid,
        pharmacistVerifiedAt: NOW + 1,
        updatedAt: NOW + 1,
        updatedBy: USERS.ownerA.uid,
      }),
    );
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "medicines", "med-p4-h1"), {
        id: "med-p4-h1",
        tenantId: TENANT_A,
        name: "Restricted H1 + Journal",
        schedule: "H1",
        prescriptionRequired: true,
        gstRateBps: 500,
        gstInclusive: true,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "batches", "batch-p4-h1"), {
        id: "batch-p4-h1",
        tenantId: TENANT_A,
        medicineId: "med-p4-h1",
        batchNumber: "BP4-1",
        expiryMonth: 12,
        expiryYear: 2029,
        mrpPaise: 10500,
        purchasePaise: 6000,
        quantity: 10,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      }),
    );
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "prescriptions", "rx-p4-h1"), {
        id: "rx-p4-h1",
        tenantId: TENANT_A,
        referenceNumber: "RX-P4-H1",
        prescriptionDate: "2026-06-15",
        validUntil: "2028-12-31",
        doctorName: "Dr. Rules",
        patientName: "Patient Rules",
        items: [{ medicineId: "med-p4-h1", medicineName: "Restricted H1 + Journal", prescribedQuantity: 5 }],
        refillCount: 0,
        createdAt: NOW,
        createdBy: USERS.pharmacistA.uid,
      }),
    );

    const atomicRes = await commitRestrictedSaleAtomically(
      pharmacist as unknown as import("firebase/firestore").Firestore,
      {
        tenantId: TENANT_A,
        actorUserId: USERS.pharmacistA.uid,
        prescriptionId: "rx-p4-h1",
        nowMs: NOW,
        sale: {
          id: "sale-p4-je-1",
          tenantId: TENANT_A,
          invoiceNumber: "INV/2627/P4JE1",
          financialYear: "2026-27",
          customerName: "Walk-in",
          prescriptionId: "rx-p4-h1",
          prescriptionReference: "RX-P4-H1",
          saleDate: Date.parse("2026-06-15"),
          items: [],
          subtotalPaise: 10000,
          discountPaise: 0,
          taxPaise: 500,
          taxableValuePaise: 10000,
          cgstPaise: 250,
          sgstPaise: 250,
          igstPaise: 0,
          roundOffPaise: 0,
          totalPaise: 10500,
          paidPaise: 10500,
          duePaise: 0,
          paymentMethod: "cash",
          status: "completed",
          cloudAuthStatus: "cloud_verified",
          createdAt: NOW,
          updatedAt: NOW,
          createdBy: USERS.pharmacistA.uid,
        },
        saleItems: [
          {
            id: "si-p4-je-1",
            tenantId: TENANT_A,
            saleId: "sale-p4-je-1",
            medicineId: "med-p4-h1",
            batchId: "batch-p4-h1",
            medicineName: "Restricted H1 + Journal",
            batchNumber: "BP4-1",
            expiryMonth: 12,
            expiryYear: 2029,
            quantity: 1,
            unitPricePaise: 10500,
            discountPaise: 0,
            taxPaise: 500,
            taxableValuePaise: 10000,
            cgstPaise: 250,
            sgstPaise: 250,
            igstPaise: 0,
            lineTotalPaise: 10500,
            schedule: "H1",
            drugLicenceId: "lic-p4-rem",
            restrictedRegisterId: "reg-p4-je-1",
            createdAt: NOW,
          },
        ],
        restrictedRegisterEntries: [
          {
            id: "reg-p4-je-1",
            tenantId: TENANT_A,
            operationId: "op-reg-p4-je-1",
            schedule: "H1",
            serialNumber: "H1-0001",
            saleId: "sale-p4-je-1",
            invoiceNumber: "INV/2627/P4JE1",
            saleDate: "2026-06-15",
            medicineId: "med-p4-h1",
            medicineName: "Restricted H1 + Journal",
            batchId: "batch-p4-h1",
            batchNumber: "BP4-1",
            expiryMonth: 12,
            expiryYear: 2029,
            quantitySupplied: 1,
            prescriptionId: "rx-p4-h1",
            prescriptionReference: "RX-P4-H1",
            doctorName: "Dr. Rules",
            patientName: "Patient Rules",
            dispensedBy: USERS.pharmacistA.uid,
            dispensedByName: "pharmacist",
            dispensedByPharmacistRegNo: "BR-PC-P4R",
            drugLicenceId: "lic-p4-rem",
            retentionYears: 3,
            retentionUntilDate: "2029-06-15",
            createdAt: NOW,
          },
        ],
        stockMovements: [
          {
            id: "mov-p4-je-1",
            tenantId: TENANT_A,
            medicineId: "med-p4-h1",
            batchId: "batch-p4-h1",
            type: "sale",
            quantityChange: -1,
            referenceId: "sale-p4-je-1",
            operationId: "op-mov-p4-je-1",
            note: "Sale INV/2627/P4JE1",
            createdAt: NOW,
            createdBy: USERS.pharmacistA.uid,
          },
        ],
        updatedBatches: [
          {
            id: "batch-p4-h1",
            tenantId: TENANT_A,
            medicineId: "med-p4-h1",
            batchNumber: "BP4-1",
            expiryMonth: 12,
            expiryYear: 2029,
            mrpPaise: 10500,
            purchasePaise: 6000,
            quantity: 9,
            status: "active",
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
        auditLogs: [
          {
            id: "audit-p4-je-1",
            tenantId: TENANT_A,
            entity: "sale",
            entityId: "sale-p4-je-1",
            action: "create",
            description: "Authorized H1 sale",
            performedBy: USERS.pharmacistA.uid,
            performedByName: "pharmacist",
            createdAt: NOW,
            metadata: { invoiceNumber: "INV/2627/P4JE1", saleId: "sale-p4-je-1" },
          },
        ],
        journalEntry: {
          id: "je-p4-sale-1",
          tenantId: TENANT_A,
          operationId: "je:sale:sale-p4-je-1",
          entryNumber: "SL/2627/00001",
          entryDate: "2026-06-15",
          financialYear: "2026-27",
          sourceType: "sale",
          sourceId: "sale-p4-je-1",
          referenceNumber: "INV/2627/P4JE1",
          narration: "Sale INV/2627/P4JE1",
          lines: [
            { id: "jl-p4-1", accountId: `${TENANT_A}__acc_1010`, accountCode: "1010", accountName: "Cash in Hand", accountGroup: "asset", debitPaise: 10500, creditPaise: 0 },
            { id: "jl-p4-2", accountId: `${TENANT_A}__acc_4010`, accountCode: "4010", accountName: "Sales Revenue", accountGroup: "income", debitPaise: 0, creditPaise: 10000 },
            { id: "jl-p4-3", accountId: `${TENANT_A}__acc_2110`, accountCode: "2110", accountName: "Output CGST", accountGroup: "liability", debitPaise: 0, creditPaise: 250 },
            { id: "jl-p4-4", accountId: `${TENANT_A}__acc_2120`, accountCode: "2120", accountName: "Output SGST", accountGroup: "liability", debitPaise: 0, creditPaise: 250 },
          ],
          totalDebitPaise: 10500,
          totalCreditPaise: 10500,
          status: "posted",
          postedAt: NOW,
          postedBy: USERS.pharmacistA.uid,
          createdAt: NOW,
          updatedAt: NOW,
          createdBy: USERS.pharmacistA.uid,
        },
      },
    );
    expect(atomicRes.status).toBe("committed");

    // Standalone pharmacist journal creation WITHOUT matching sale MUST fail
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "journalEntries", "je-pharm-orphan"), {
        id: "je-pharm-orphan",
        tenantId: TENANT_A,
        operationId: "je:sale:nonexistent-sale",
        entryNumber: "SL/2627/99999",
        entryDate: "2026-06-15",
        financialYear: "2026-27",
        sourceType: "sale",
        sourceId: "nonexistent-sale",
        narration: "Orphan pharmacist journal",
        lines: [
          { id: "jl-orphan-1", accountId: `${TENANT_A}__acc_1010`, accountCode: "1010", accountName: "Cash in Hand", accountGroup: "asset", debitPaise: 100, creditPaise: 0 },
          { id: "jl-orphan-2", accountId: `${TENANT_A}__acc_4010`, accountCode: "4010", accountName: "Sales Revenue", accountGroup: "income", debitPaise: 0, creditPaise: 100 },
        ],
        totalDebitPaise: 100,
        totalCreditPaise: 100,
        status: "posted",
        postedAt: NOW,
        postedBy: USERS.pharmacistA.uid,
        createdAt: NOW,
        updatedAt: NOW,
        createdBy: USERS.pharmacistA.uid,
      }),
    );

    // 2. Orphan reversal doc creation without symmetric original status=reversed update MUST fail
    const postedJe = {
      id: "je-orig-sym",
      tenantId: TENANT_A,
      operationId: "op-orig-sym",
      entryNumber: "JV/2627/00077",
      entryDate: "2026-06-15",
      financialYear: "2026-27",
      sourceType: "manual",
      narration: "Symmetry test entry",
      lines: [
        { id: "jl-sym-1", accountId: `${TENANT_A}__acc_1010`, accountCode: "1010", accountName: "Cash in Hand", accountGroup: "asset", debitPaise: 5000, creditPaise: 0 },
        { id: "jl-sym-2", accountId: `${TENANT_A}__acc_3010`, accountCode: "3010", accountName: "Capital", accountGroup: "equity", debitPaise: 0, creditPaise: 5000 },
      ],
      totalDebitPaise: 5000,
      totalCreditPaise: 5000,
      status: "posted",
      postedAt: NOW,
      postedBy: USERS.accountantA.uid,
      createdAt: NOW,
      updatedAt: NOW,
      createdBy: USERS.accountantA.uid,
    };
    await assertSucceeds(setDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", postedJe.id), postedJe));

    await assertFails(
      setDoc(doc(accountant, "tenants", TENANT_A, "journalEntries", "je-orphan-rev"), {
        ...postedJe,
        id: "je-orphan-rev",
        operationId: "op-orphan-rev",
        entryNumber: "REV/2627/00077",
        sourceType: "reversal",
        sourceId: postedJe.id,
        reversedEntryId: postedJe.id,
        narration: "Orphan reversal",
      }),
    );

    // Atomic batch reversal succeeds when both sides match
    const symBatch = writeBatch(accountant);
    symBatch.set(doc(accountant, "tenants", TENANT_A, "journalEntries", "je-sym-rev"), {
      id: "je-sym-rev",
      tenantId: TENANT_A,
      operationId: "op-sym-rev",
      entryNumber: "REV/2627/00078",
      entryDate: "2026-06-15",
      financialYear: "2026-27",
      sourceType: "reversal",
      sourceId: postedJe.id,
      reversedEntryId: postedJe.id,
      narration: "Symmetric atomic reversal",
      lines: [
        { id: "jl-srev-1", accountId: `${TENANT_A}__acc_3010`, accountCode: "3010", accountName: "Capital", accountGroup: "equity", debitPaise: 5000, creditPaise: 0 },
        { id: "jl-srev-2", accountId: `${TENANT_A}__acc_1010`, accountCode: "1010", accountName: "Cash in Hand", accountGroup: "asset", debitPaise: 0, creditPaise: 5000 },
      ],
      totalDebitPaise: 5000,
      totalCreditPaise: 5000,
      status: "posted",
      postedAt: NOW + 10,
      postedBy: USERS.accountantA.uid,
      createdAt: NOW + 10,
      updatedAt: NOW + 10,
      createdBy: USERS.accountantA.uid,
    });
    symBatch.update(doc(accountant, "tenants", TENANT_A, "journalEntries", postedJe.id), {
      status: "reversed",
      reversalEntryId: "je-sym-rev",
      reversalReason: "Testing symmetric rule",
      reversedAt: NOW + 10,
      reversedBy: USERS.accountantA.uid,
      updatedAt: NOW + 10,
    });
    await assertSucceeds(symBatch.commit());

    // 3. Owner/manager offline auditLog sync for active member succeeds; non-member or cashier spoofing fails
    await assertSucceeds(
      setDoc(doc(manager, "tenants", TENANT_A, "auditLogs", "audit-sync-member"), {
        id: "audit-sync-member",
        tenantId: TENANT_A,
        entity: "sale",
        entityId: "sale-1",
        action: "create",
        description: "Synced cashier offline sale",
        performedBy: USERS.cashierA.uid,
        performedByName: "Cashier",
        createdAt: NOW,
      }),
    );
    await assertFails(
      setDoc(doc(owner, "tenants", TENANT_A, "auditLogs", "audit-sync-nonmember"), {
        id: "audit-sync-nonmember",
        tenantId: TENANT_A,
        entity: "sale",
        entityId: "sale-1",
        action: "create",
        description: "Non-member spoof",
        performedBy: "uid-not-a-member",
        performedByName: "Fake",
        createdAt: NOW,
      }),
    );
    await assertFails(
      setDoc(doc(cashier, "tenants", TENANT_A, "auditLogs", "audit-cashier-spoof"), {
        id: "audit-cashier-spoof",
        tenantId: TENANT_A,
        entity: "sale",
        entityId: "sale-1",
        action: "create",
        description: "Cashier spoof",
        performedBy: USERS.ownerA.uid,
        performedByName: "Owner",
        createdAt: NOW,
      }),
    );

    // 4. Purchases optional paymentMethod valid vs invalid
    await assertSucceeds(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-upi-valid"), {
        ...makePurchaseDoc("pur-upi-valid", TENANT_A, USERS.pharmacistA.uid),
        paymentMethod: "upi",
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-pm-invalid"), {
        ...makePurchaseDoc("pur-pm-invalid", TENANT_A, USERS.pharmacistA.uid),
        paymentMethod: "crypto",
      }),
    );
  });

  it("DEF-01: enforces optional validated GSTIN on settings/general create and update", async () => {
    const owner = dbFor(USERS.ownerA);
    const manager = dbFor(USERS.managerA);
    const tenantNew = "tenant-gstin-test";

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, "tenants", tenantNew), {
        id: tenantNew,
        name: "GSTIN Test Store",
        ownerId: USERS.ownerA.uid,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      });
      await setDoc(doc(adminDb, "tenants", tenantNew, "members", USERS.ownerA.uid), {
        userId: USERS.ownerA.uid,
        tenantId: tenantNew,
        role: "owner",
        status: "active",
        createdAt: NOW,
      });
      await setDoc(doc(adminDb, "tenants", tenantNew, "members", USERS.managerA.uid), {
        userId: USERS.managerA.uid,
        tenantId: tenantNew,
        role: "manager",
        status: "active",
        createdAt: NOW,
      });
    });

    const baseSettings = {
      storeName: "GSTIN Test Store",
      ownerName: "Owner A",
      phone: "9876543210",
      email: "owner.a@example.com",
      address: "Main Road",
      city: "Patna",
      state: "Bihar",
      postalCode: "800001",
      theme: "system",
      updatedAt: serverTimestamp(),
      updatedBy: USERS.ownerA.uid,
    };

    // Create with invalid GSTIN rejected
    await assertFails(
      setDoc(doc(owner, "tenants", tenantNew, "settings", "general"), {
        ...baseSettings,
        gstin: "BAD-GSTIN",
      }),
    );

    // Create with unexpected extra field rejected
    await assertFails(
      setDoc(doc(owner, "tenants", tenantNew, "settings", "general"), {
        ...baseSettings,
        extraUnapprovedField: "nope",
      }),
    );

    // Create with omitted GSTIN succeeds
    await assertSucceeds(
      setDoc(doc(owner, "tenants", tenantNew, "settings", "general"), baseSettings),
    );

    // Update with valid GSTIN succeeds for owner, fails for manager
    await assertFails(
      updateDoc(doc(manager, "tenants", tenantNew, "settings", "general"), {
        gstin: "27ABCDE1234F1Z5",
        updatedAt: serverTimestamp(),
        updatedBy: USERS.managerA.uid,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", tenantNew, "settings", "general"), {
        gstin: "27ABCDE1234F1Z5",
        updatedAt: serverTimestamp(),
        updatedBy: USERS.ownerA.uid,
      }),
    );

    // Update with invalid GSTIN rejected
    await assertFails(
      updateDoc(doc(owner, "tenants", tenantNew, "settings", "general"), {
        gstin: "12345",
        updatedAt: serverTimestamp(),
        updatedBy: USERS.ownerA.uid,
      }),
    );

    // Update clearing GSTIN via empty string and deleteField() both succeed
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", tenantNew, "settings", "general"), {
        gstin: "",
        updatedAt: serverTimestamp(),
        updatedBy: USERS.ownerA.uid,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", tenantNew, "settings", "general"), {
        gstin: "10ABCDE1234F1Z2",
        updatedAt: serverTimestamp(),
        updatedBy: USERS.ownerA.uid,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(owner, "tenants", tenantNew, "settings", "general"), {
        gstin: deleteField(),
        updatedAt: serverTimestamp(),
        updatedBy: USERS.ownerA.uid,
      }),
    );

    // Create with explicit empty string GSTIN succeeds on a separate tenant
    const tenantEmpty = "tenant-gstin-empty";
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, "tenants", tenantEmpty), {
        id: tenantEmpty,
        name: "Empty GSTIN Store",
        ownerId: USERS.ownerA.uid,
        status: "active",
        createdAt: NOW,
        updatedAt: NOW,
      });
      await setDoc(doc(adminDb, "tenants", tenantEmpty, "members", USERS.ownerA.uid), {
        userId: USERS.ownerA.uid,
        tenantId: tenantEmpty,
        role: "owner",
        status: "active",
        createdAt: NOW,
      });
    });
    await assertSucceeds(
      setDoc(doc(owner, "tenants", tenantEmpty, "settings", "general"), {
        ...baseSettings,
        gstin: "",
      }),
    );
  });

  it("DEF-04: validates bounded CGST Sec. 170 rounded cash sale settlement and rejects manipulation or non-cash overpayment", async () => {
    const cashier = dbFor(USERS.cashierA);

    // Exact total cash sale succeeds
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-exact"),
        makeSaleDoc("sale-sec170-exact", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: 50,
          paidPaise: 1050,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );

    // Permitted rounded-up cash sale (1050 -> 1100, roundOffPaise = 50) succeeds
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-up-50"),
        makeSaleDoc("sale-sec170-up-50", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: 50,
          paidPaise: 1100,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );

    // Boundary rounded-up cash sale (1099 -> 1100, roundOffPaise = 1) succeeds
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-up-1"),
        makeSaleDoc("sale-sec170-up-1", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1099,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1099,
          roundOffPaise: 1,
          paidPaise: 1100,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );

    // Excessive cash overpayment (1101 > 1100) rejected
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-excess"),
        makeSaleDoc("sale-sec170-excess", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: 50,
          paidPaise: 1101,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );

    // Manipulated roundOffPaise (100 instead of 50) rejected
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-inflated"),
        makeSaleDoc("sale-sec170-inflated", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: 100,
          paidPaise: 1150,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );

    // Overpayment combined with non-zero duePaise rejected
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-due-nonzero"),
        makeSaleDoc("sale-sec170-due-nonzero", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: 50,
          paidPaise: 1100,
          duePaise: 10,
          paymentMethod: "cash",
        }),
      ),
    );

    // Remainder < 50 cannot round up
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-under50"),
        makeSaleDoc("sale-sec170-under50", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1049,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1049,
          roundOffPaise: 51,
          paidPaise: 1100,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );

    // Non-cash (UPI) rounded-up overpayment rejected; exact UPI succeeds
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-upi-over"),
        makeSaleDoc("sale-sec170-upi-over", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: 50,
          paidPaise: 1100,
          duePaise: 0,
          paymentMethod: "upi",
        }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-upi-exact"),
        makeSaleDoc("sale-sec170-upi-exact", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: 50,
          paidPaise: 1050,
          duePaise: 0,
          paymentMethod: "upi",
        }),
      ),
    );

    // Negative cash round-off settlement (1040 -> 1000 paid cash, due 0) succeeds
    await assertSucceeds(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-down-40"),
        makeSaleDoc("sale-sec170-down-40", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1040,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1040,
          roundOffPaise: -40,
          paidPaise: 1000,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );

    // Zero-paid negative round-off on sub-rupee invoice (40 -> paid 0, due 0) rejected
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-subrupee-zero"),
        makeSaleDoc("sale-sec170-subrupee-zero", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 40,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 40,
          roundOffPaise: -40,
          paidPaise: 0,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );

    // Non-cash (UPI) negative round-off (1040 -> 1000, due 0) rejected
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-down-upi-bad"),
        makeSaleDoc("sale-sec170-down-upi-bad", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1040,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1040,
          roundOffPaise: -40,
          paidPaise: 1000,
          duePaise: 0,
          paymentMethod: "upi",
        }),
      ),
    );

    // Remainder >= 50 cannot round down (1050 with -50 -> 1000)
    await assertFails(
      setDoc(
        doc(cashier, "tenants", TENANT_A, "sales", "sale-sec170-over50-down"),
        makeSaleDoc("sale-sec170-over50-down", TENANT_A, USERS.cashierA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: -50,
          paidPaise: 1000,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );

    // Purchase Sec. 170 positive & negative cash round-off settlements succeed; UPI & manipulated rejected
    const pharmacist = dbFor(USERS.pharmacistA);
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-sec170-up-50"),
        makePurchaseDoc("pur-sec170-up-50", TENANT_A, USERS.pharmacistA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: 50,
          paidPaise: 1100,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-sec170-down-40"),
        makePurchaseDoc("pur-sec170-down-40", TENANT_A, USERS.pharmacistA.uid, {
          subtotalPaise: 1040,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1040,
          roundOffPaise: -40,
          paidPaise: 1000,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-sec170-upi-over"),
        makePurchaseDoc("pur-sec170-upi-over", TENANT_A, USERS.pharmacistA.uid, {
          subtotalPaise: 1050,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1050,
          roundOffPaise: 50,
          paidPaise: 1100,
          duePaise: 0,
          paymentMethod: "upi",
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "purchases", "pur-sec170-bad-round"),
        makePurchaseDoc("pur-sec170-bad-round", TENANT_A, USERS.pharmacistA.uid, {
          subtotalPaise: 1040,
          discountPaise: 0,
          taxPaise: 0,
          totalPaise: 1040,
          roundOffPaise: -80,
          paidPaise: 960,
          duePaise: 0,
          paymentMethod: "cash",
        }),
      ),
    );
  });

  it("DEF-03: denies pharmacist read and create on paymentLedger and paymentAllocations while preserving owner, manager, and accountant access", async () => {
    const owner = dbFor(USERS.ownerA);
    const manager = dbFor(USERS.managerA);
    const pharmacist = dbFor(USERS.pharmacistA);
    const accountant = dbFor(USERS.accountantA);

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, "tenants", TENANT_A, "paymentAllocations", "pa-seed-cust"), {
        id: "pa-seed-cust",
        tenantId: TENANT_A,
        operationId: "op-pa-seed-cust",
        ledgerEntryId: "led-cust",
        partyType: "customer",
        partyId: "cust-1",
        targetType: "sale",
        targetId: "sale-1",
        amountPaise: 400,
        direction: "apply",
        createdAt: NOW,
        createdBy: USERS.ownerA.uid,
      });
      await setDoc(doc(adminDb, "tenants", TENANT_A, "paymentAllocations", "pa-seed-sup"), {
        id: "pa-seed-sup",
        tenantId: TENANT_A,
        operationId: "op-pa-seed-sup",
        ledgerEntryId: "led-sup",
        partyType: "supplier",
        partyId: "sup-1",
        targetType: "purchase",
        targetId: "pur-1",
        amountPaise: 500,
        direction: "apply",
        createdAt: NOW,
        createdBy: USERS.accountantA.uid,
      });
    });

    // Pharmacist: paymentLedger read denied (single doc & collection list)
    await assertFails(getDoc(doc(pharmacist, "tenants", TENANT_A, "paymentLedger", "led-cust")));
    await assertFails(getDoc(doc(pharmacist, "tenants", TENANT_A, "paymentLedger", "led-sup")));
    await assertFails(getDocs(collection(pharmacist, "tenants", TENANT_A, "paymentLedger")));

    // Pharmacist: paymentLedger create denied (both customer & supplier)
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "paymentLedger", "led-ph-cust"),
        makeLedgerDoc("led-ph-cust", TENANT_A, USERS.pharmacistA.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "paymentLedger", "led-ph-sup"),
        makeLedgerDoc("led-ph-sup", TENANT_A, USERS.pharmacistA.uid, {
          partyType: "supplier",
          partyId: "sup-1",
          partyName: "Apex Pharma",
          entryType: "supplier_payment",
        }),
      ),
    );

    // Pharmacist: paymentAllocations read denied (single doc & collection list)
    await assertFails(
      getDoc(doc(pharmacist, "tenants", TENANT_A, "paymentAllocations", "pa-seed-cust")),
    );
    await assertFails(
      getDoc(doc(pharmacist, "tenants", TENANT_A, "paymentAllocations", "pa-seed-sup")),
    );
    await assertFails(getDocs(collection(pharmacist, "tenants", TENANT_A, "paymentAllocations")));

    // Pharmacist: paymentAllocations create denied (both customer & supplier)
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "paymentAllocations", "pa-ph-cust"), {
        id: "pa-ph-cust",
        tenantId: TENANT_A,
        operationId: "op-pa-ph-cust",
        ledgerEntryId: "led-cust",
        partyType: "customer",
        partyId: "cust-1",
        targetType: "sale",
        targetId: "sale-1",
        amountPaise: 250,
        direction: "apply",
        createdAt: NOW,
        createdBy: USERS.pharmacistA.uid,
      }),
    );
    await assertFails(
      setDoc(doc(pharmacist, "tenants", TENANT_A, "paymentAllocations", "pa-ph-sup"), {
        id: "pa-ph-sup",
        tenantId: TENANT_A,
        operationId: "op-pa-ph-sup",
        ledgerEntryId: "led-sup",
        partyType: "supplier",
        partyId: "sup-1",
        targetType: "purchase",
        targetId: "pur-1",
        amountPaise: 250,
        direction: "apply",
        createdAt: NOW,
        createdBy: USERS.pharmacistA.uid,
      }),
    );

    // Owner, manager, and accountant retain full read & create access
    await assertSucceeds(getDoc(doc(owner, "tenants", TENANT_A, "paymentLedger", "led-sup")));
    await assertSucceeds(getDoc(doc(manager, "tenants", TENANT_A, "paymentLedger", "led-cust")));
    await assertSucceeds(getDoc(doc(accountant, "tenants", TENANT_A, "paymentLedger", "led-cust")));
    await assertSucceeds(
      getDoc(doc(owner, "tenants", TENANT_A, "paymentAllocations", "pa-seed-sup")),
    );
    await assertSucceeds(
      getDoc(doc(manager, "tenants", TENANT_A, "paymentAllocations", "pa-seed-cust")),
    );
    await assertSucceeds(
      getDoc(doc(accountant, "tenants", TENANT_A, "paymentAllocations", "pa-seed-sup")),
    );

    await assertSucceeds(
      setDoc(
        doc(owner, "tenants", TENANT_A, "paymentLedger", "led-own-cust"),
        makeLedgerDoc("led-own-cust", TENANT_A, USERS.ownerA.uid),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(manager, "tenants", TENANT_A, "paymentLedger", "led-mgr-sup"),
        makeLedgerDoc("led-mgr-sup", TENANT_A, USERS.managerA.uid, {
          partyType: "supplier",
          partyId: "sup-1",
          partyName: "Apex Pharma",
          entryType: "supplier_payment",
        }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(accountant, "tenants", TENANT_A, "paymentLedger", "led-acct-cust"),
        makeLedgerDoc("led-acct-cust", TENANT_A, USERS.accountantA.uid),
      ),
    );

    await assertSucceeds(
      setDoc(doc(owner, "tenants", TENANT_A, "paymentAllocations", "pa-own-sup"), {
        id: "pa-own-sup",
        tenantId: TENANT_A,
        operationId: "op-pa-own-sup",
        ledgerEntryId: "led-sup",
        partyType: "supplier",
        partyId: "sup-1",
        targetType: "purchase",
        targetId: "pur-1",
        amountPaise: 300,
        direction: "apply",
        createdAt: NOW,
        createdBy: USERS.ownerA.uid,
      }),
    );
    await assertSucceeds(
      setDoc(doc(manager, "tenants", TENANT_A, "paymentAllocations", "pa-mgr-cust"), {
        id: "pa-mgr-cust",
        tenantId: TENANT_A,
        operationId: "op-pa-mgr-cust",
        ledgerEntryId: "led-cust",
        partyType: "customer",
        partyId: "cust-1",
        targetType: "sale",
        targetId: "sale-1",
        amountPaise: 300,
        direction: "apply",
        createdAt: NOW,
        createdBy: USERS.managerA.uid,
      }),
    );
    await assertSucceeds(
      setDoc(doc(accountant, "tenants", TENANT_A, "paymentAllocations", "pa-acct-sup"), {
        id: "pa-acct-sup",
        tenantId: TENANT_A,
        operationId: "op-pa-acct-sup",
        ledgerEntryId: "led-sup",
        partyType: "supplier",
        partyId: "sup-1",
        targetType: "purchase",
        targetId: "pur-1",
        amountPaise: 300,
        direction: "apply",
        createdAt: NOW,
        createdBy: USERS.accountantA.uid,
      }),
    );
  });

  it("OBS-04: denies staff auditLogs create/read and blocks pharmacist/accountant performedBy spoofing", async () => {
    const staff = dbFor(USERS.staffA);
    const pharmacist = dbFor(USERS.pharmacistA);
    const accountant = dbFor(USERS.accountantA);

    await assertFails(getDoc(doc(staff, "tenants", TENANT_A, "auditLogs", "audit-1")));
    await assertFails(
      setDoc(
        doc(staff, "tenants", TENANT_A, "auditLogs", "audit-staff-create"),
        makeAuditLogDoc("audit-staff-create", TENANT_A, USERS.staffA.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(pharmacist, "tenants", TENANT_A, "auditLogs", "audit-pharm-spoof"),
        makeAuditLogDoc("audit-pharm-spoof", TENANT_A, USERS.ownerA.uid),
      ),
    );
    await assertFails(
      setDoc(
        doc(accountant, "tenants", TENANT_A, "auditLogs", "audit-acct-spoof"),
        makeAuditLogDoc("audit-acct-spoof", TENANT_A, USERS.managerA.uid),
      ),
    );
  });

  it("HIGH-01: computes GST Section 34 financial year and noteDate end-of-day in IST across April 1 and November 30 boundaries", async () => {
    const owner = dbFor(USERS.ownerA);

    const apr1IstSaleTs = Date.UTC(2026, 2, 31, 20, 30, 0); // 2026-04-01 02:00 IST -> FY 2026-27 (deadline 2027-11-30)
    const mar31IstSaleTs = Date.UTC(2026, 2, 31, 18, 0, 0); // 2026-03-31 23:30 IST -> FY 2025-26 (deadline 2026-11-30)

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(
        doc(adminDb, "tenants", TENANT_A, "sales", "sale-hi01-apr1"),
        makeSaleDoc("sale-hi01-apr1", TENANT_A, USERS.ownerA.uid, {
          saleDate: apr1IstSaleTs,
          financialYear: "2026-27",
          totalPaise: 2000,
          taxPaise: 180,
          paidPaise: 2000,
          duePaise: 0,
        }),
      );
      await setDoc(
        doc(adminDb, "tenants", TENANT_A, "sales", "sale-hi01-mar31"),
        makeSaleDoc("sale-hi01-mar31", TENANT_A, USERS.ownerA.uid, {
          saleDate: mar31IstSaleTs,
          financialYear: "2025-26",
          totalPaise: 2000,
          taxPaise: 180,
          paidPaise: 2000,
          duePaise: 0,
        }),
      );
    });

    const commitNoteBatch = (
      id: string,
      noteNumber: string,
      noteDate: string,
      financialYear: string,
      referenceId: string,
      referenceInvoiceNumber: string,
    ) => {
      const key = buildGstNoteNumberKey("credit_note", financialYear, noteNumber);
      const batch = writeBatch(owner);
      batch.set(doc(owner, "tenants", TENANT_A, "gstNotes", id), {
        id,
        tenantId: TENANT_A,
        operationId: `op-${id}`,
        noteType: "credit_note",
        noteNumber,
        noteDate,
        financialYear,
        referenceType: "sale",
        referenceId,
        referenceInvoiceNumber,
        partyType: "customer",
        partyId: "cust-1",
        partyName: "Rohan",
        supplyType: "intra_state",
        taxableValuePaise: 1000,
        cgstPaise: 45,
        sgstPaise: 45,
        igstPaise: 0,
        totalTaxPaise: 90,
        roundOffPaise: 0,
        totalPaise: 1090,
        reason: "IST Section 34 test",
        createdAt: NOW,
        createdBy: USERS.ownerA.uid,
      });
      batch.set(doc(owner, "tenants", TENANT_A, "gstNoteNumbers", key), {
        tenantId: TENANT_A,
        noteId: id,
        noteNumber: noteNumber.toUpperCase(),
        financialYear,
        noteType: "credit_note",
        createdAt: NOW,
        createdBy: USERS.ownerA.uid,
      });
      return batch.commit();
    };

    // Backdated 2026-03-31 note against 2026-04-01 02:00 IST invoice MUST be denied
    await assertFails(
      commitNoteBatch("cn-hi01-backdate", "CN/2627/90001", "2026-03-31", "2026-27", "sale-hi01-apr1", "INV-sale-hi01-apr1"),
    );
    // Same IST day (2026-04-01) and Nov 30 of following FY (2027-11-30) succeed
    await assertSucceeds(
      commitNoteBatch("cn-hi01-apr1-ok", "CN/2627/90002", "2026-04-01", "2026-27", "sale-hi01-apr1", "INV-sale-hi01-apr1"),
    );
    await assertSucceeds(
      commitNoteBatch("cn-hi01-apr1-nov30", "CN/2627/90003", "2027-11-30", "2026-27", "sale-hi01-apr1", "INV-sale-hi01-apr1"),
    );
    // 2027-12-01 exceeds Section 34 deadline for FY 2026-27
    await assertFails(
      commitNoteBatch("cn-hi01-apr1-dec1", "CN/2627/90004", "2027-12-01", "2026-27", "sale-hi01-apr1", "INV-sale-hi01-apr1"),
    );

    // 2026-03-31 23:30 IST belongs to FY 2025-26 -> allowed on 2026-11-30, denied on 2026-12-01
    await assertSucceeds(
      commitNoteBatch("cn-hi01-mar31-nov30", "CN/2526/90005", "2026-11-30", "2025-26", "sale-hi01-mar31", "INV-sale-hi01-mar31"),
    );
    await assertFails(
      commitNoteBatch("cn-hi01-mar31-dec1", "CN/2526/90006", "2026-12-01", "2025-26", "sale-hi01-mar31", "INV-sale-hi01-mar31"),
    );
  });
});


