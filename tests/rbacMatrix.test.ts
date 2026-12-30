import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_STORE_ROLES, RBAC_MATRIX } from "../src/app/rbacMatrix";
import { canRoleSyncOperation } from "../src/database/cloud/syncEngine";
import {
  assertTenantAccess,
  clearServiceAccess,
  setServiceAccess,
} from "../src/database/local/serviceAccess";
import type { SyncOperation } from "../src/types/domain";

function makeOp(
  entity: string,
  operation: SyncOperation["operation"],
  payload: Record<string, unknown> = {},
): SyncOperation {
  return {
    id: `op-${entity}-${operation}`,
    operationId: `oid-${entity}-${operation}`,
    tenantId: "tenant-a",
    entity,
    recordId: "rec-1",
    operation,
    payload,
    attempts: 0,
    status: "pending",
    createdAt: 1000,
    updatedAt: 1000,
    schemaVersion: 1,
  };
}

describe("Machine-readable RBAC matrix & negative service-level authorization", () => {
  it("matches expected allow/deny results across all 7 roles for every sensitive action", () => {
    expect(RBAC_MATRIX.length).toBeGreaterThanOrEqual(20);
    for (const entry of RBAC_MATRIX) {
      for (const role of ALL_STORE_ROLES) {
        const expected = entry.allowedRoles.includes(role);
        expect(
          entry.check(role),
          `${entry.action} for role ${role} (${entry.guardName})`,
        ).toBe(expected);
      }
      expect(entry.check(null), `${entry.action} for null role`).toBe(false);
    }
  });

  it("rejects cross-tenant access and unauthenticated service calls", () => {
    clearServiceAccess();
    expect(() => assertTenantAccess("tenant-a", "Overview", "view")).toThrow();

    setServiceAccess({ userId: "u-1", tenantId: "tenant-a", role: "owner" });
    expect(() => assertTenantAccess("tenant-b", "Overview", "view")).toThrow();
    clearServiceAccess();
  });

  it("blocks unauthorized sync operations at the service access boundary", () => {
    expect(canRoleSyncOperation("staff", "sales", makeOp("sale", "create"))).toBe(false);
    expect(
      canRoleSyncOperation("cashier", "suppliers", makeOp("supplier", "create")),
    ).toBe(false);
    expect(
      canRoleSyncOperation("cashier", "drugLicences", makeOp("drugLicence", "create")),
    ).toBe(false);
    expect(
      canRoleSyncOperation("accountant", "sales", makeOp("sale", "create")),
    ).toBe(false);
    expect(
      canRoleSyncOperation(
        "cashier",
        "paymentLedger",
        makeOp("paymentLedger", "create", { partyType: "supplier" }),
      ),
    ).toBe(false);
    expect(
      canRoleSyncOperation(
        "cashier",
        "paymentLedger",
        makeOp("paymentLedger", "create", { partyType: "customer" }),
      ),
    ).toBe(true);
    expect(
      canRoleSyncOperation("super_admin", "medicines", makeOp("medicine", "update")),
    ).toBe(false);
    // DEF-03: pharmacist must be denied on financial ledger/allocation collections
    // to match rbacMatrix.ts, inboundSync.ts, and firestore.rules.
    for (const col of ["paymentLedger", "paymentAllocations"] as const) {
      for (const partyType of ["customer", "supplier"] as const) {
        expect(
          canRoleSyncOperation("pharmacist", col, makeOp(col, "create", { partyType })),
          `pharmacist denied on ${col} (${partyType})`,
        ).toBe(false);
        expect(
          canRoleSyncOperation("owner", col, makeOp(col, "create", { partyType })),
        ).toBe(true);
        expect(
          canRoleSyncOperation("manager", col, makeOp(col, "create", { partyType })),
        ).toBe(true);
        expect(
          canRoleSyncOperation("accountant", col, makeOp(col, "create", { partyType })),
        ).toBe(true);
      }
    }
  });

  it("declares Firestore composite indexes for cashier customer-scoped inbound queries", () => {
    const firebaseConfig = JSON.parse(
      readFileSync(resolve("firebase.json"), "utf8"),
    ) as { firestore?: { indexes?: string } };
    expect(firebaseConfig.firestore?.indexes).toBe("firestore.indexes.json");

    const indexesConfig = JSON.parse(
      readFileSync(resolve("firestore.indexes.json"), "utf8"),
    ) as {
      indexes: Array<{
        collectionGroup: string;
        queryScope: string;
        fields: Array<{ fieldPath: string; order: string }>;
      }>;
    };

    for (const collectionGroup of ["paymentLedger", "paymentAllocations"]) {
      const match = indexesConfig.indexes.find(
        (idx) => idx.collectionGroup === collectionGroup,
      );
      expect(match, `missing composite index for ${collectionGroup}`).toBeDefined();
      expect(match?.queryScope).toBe("COLLECTION");
      expect(match?.fields.map((f) => `${f.fieldPath}:${f.order}`)).toEqual([
        "partyType:ASCENDING",
        "createdAt:ASCENDING",
        "__name__:ASCENDING",
      ]);
    }
  });

  it("enforces approved dependency advisory exceptions with 2027-03-27 expiry", () => {
    const policy = JSON.parse(
      readFileSync(resolve("docs/DEPENDENCY-ADVISORY-POLICY.json"), "utf8"),
    ) as {
      productionAuditMustBeClean: boolean;
      approvedDevExceptions: Array<{
        id: number;
        package: string;
        severity: string;
        expiresAt: string;
      }>;
    };

    expect(policy.productionAuditMustBeClean).toBe(true);
    expect(policy.approvedDevExceptions).toHaveLength(4);
    expect(
      policy.approvedDevExceptions.map((e) => `${e.package}:${e.id}`).sort(),
    ).toEqual([
      "glob:1250742",
      "minimatch:1244623",
      "minimatch:1251034",
      "minimatch:1255162",
    ]);
    for (const exc of policy.approvedDevExceptions) {
      expect(exc.severity.toLowerCase()).toBe("moderate");
      expect(exc.expiresAt).toBe("2027-03-27");
    }
  });
});

