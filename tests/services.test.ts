import { beforeEach, describe, expect, it } from "vitest";
import "../src/database/local/returnsDatabase";
import { localDb } from "../src/database/local/db";
import {
  clearServiceAccess,
  setServiceAccess,
} from "../src/database/local/serviceAccess";
import { addMedicine } from "../src/database/local/medicineService";
import { addSupplier } from "../src/database/local/supplierService";
import { addCustomer } from "../src/database/local/customerService";
import { createPurchase } from "../src/database/local/purchaseService";
import { createSale } from "../src/database/local/salesService";
import {
  adjustBatchStock,
  getFefoBatches,
  getInventorySummary,
} from "../src/database/local/inventoryService";
import {
  getPartyLedger,
  getPaymentLedgerSummary,
  receiveCustomerPayment,
  recordSupplierPayment,
} from "../src/database/local/paymentLedgerService";

const TENANT_ID = "store-test-1";
const USER_ID = "user-owner-1";

async function clearAllTables() {
  await localDb.open();
  await Promise.all(localDb.tables.map((table) => table.clear()));
}

beforeEach(async () => {
  await clearAllTables();
  setServiceAccess({
    userId: USER_ID,
    tenantId: TENANT_ID,
    role: "owner",
  });
});

describe("Local pharmacy service baseline tests", () => {
  it("creates purchases with new and existing matching batches without SchemaError", async () => {
    const medicine = await addMedicine({
      tenantId: TENANT_ID,
      name: "Paracetamol 500mg",
      category: "Tablet",
      status: "active",
    });

    const supplier = await addSupplier({
      tenantId: TENANT_ID,
      name: "Bharat Pharma Distributors",
      phone: "9876543210",
      openingBalancePaise: 0,
      createdBy: USER_ID,
    });

    // First purchase creates a new batch.
    const first = await createPurchase({
      tenantId: TENANT_ID,
      supplierId: supplier.id,
      invoiceNumber: "PUR-001",
      purchaseDate: Date.now(),
      items: [
        {
          medicineId: medicine.id,
          batchNumber: "PCM-01",
          expiryMonth: 12,
          expiryYear: 2028,
          quantity: 10,
          purchasePricePaise: 1500,
          mrpPaise: 2500,
        },
      ],
      paidPaise: 5000,
      createdBy: USER_ID,
    });

    expect(first.totalPaise).toBe(15000);
    expect(first.paidPaise).toBe(5000);
    expect(first.duePaise).toBe(10000);

    // Second purchase with same medicine + batchNumber (case-insensitive) + expiry
    // merges into the existing batch via the v12 compound index when valuation matches.
    await expect(
      createPurchase({
        tenantId: TENANT_ID,
        supplierId: supplier.id,
        invoiceNumber: "PUR-CONFLICT",
        purchaseDate: Date.now(),
        items: [
          {
            medicineId: medicine.id,
            batchNumber: "pcm-01",
            expiryMonth: 12,
            expiryYear: 2028,
            quantity: 15,
            purchasePricePaise: 1600,
            mrpPaise: 2500,
          },
        ],
        paidPaise: 24000,
        createdBy: USER_ID,
      }),
    ).rejects.toThrow(/different purchase price or MRP/i);

    const second = await createPurchase({
      tenantId: TENANT_ID,
      supplierId: supplier.id,
      invoiceNumber: "PUR-002",
      purchaseDate: Date.now(),
      items: [
        {
          medicineId: medicine.id,
          batchNumber: "pcm-01",
          expiryMonth: 12,
          expiryYear: 2028,
          quantity: 15,
          purchasePricePaise: 1500,
          mrpPaise: 2500,
        },
      ],
      paidPaise: 22500,
      createdBy: USER_ID,
    });

    expect(second.totalPaise).toBe(22500);

    const batches = await localDb.batches
      .where("[tenantId+medicineId+expiryYear+expiryMonth]")
      .equals([TENANT_ID, medicine.id, 2028, 12])
      .toArray();

    expect(batches).toHaveLength(1);
    expect(batches[0].quantity).toBe(25);
    expect(batches[0].purchasePaise).toBe(1500);

    const movements = await localDb.stockMovements
      .where("tenantId")
      .equals(TENANT_ID)
      .toArray();
    expect(movements).toHaveLength(2);
  });

  it("allocates sales using FEFO batch order and rejects insufficient stock", async () => {
    const medicine = await addMedicine({
      tenantId: TENANT_ID,
      name: "Amoxicillin 250mg",
      category: "Capsule",
      status: "active",
    });

    const supplier = await addSupplier({
      tenantId: TENANT_ID,
      name: "MedSupply India",
      phone: "9811122233",
      openingBalancePaise: 0,
      createdBy: USER_ID,
    });

    // Purchase later expiry first, then earlier expiry.
    await createPurchase({
      tenantId: TENANT_ID,
      supplierId: supplier.id,
      invoiceNumber: "PUR-LATE",
      purchaseDate: Date.now(),
      items: [
        {
          medicineId: medicine.id,
          batchNumber: "AMX-LATE",
          expiryMonth: 6,
          expiryYear: 2030,
          quantity: 10,
          purchasePricePaise: 2000,
          mrpPaise: 3000,
        },
        {
          medicineId: medicine.id,
          batchNumber: "AMX-EARLY",
          expiryMonth: 12,
          expiryYear: 2028,
          quantity: 5,
          purchasePricePaise: 2000,
          mrpPaise: 3000,
        },
      ],
      paidPaise: 0,
      createdBy: USER_ID,
    });

    const fefoBefore = await getFefoBatches(TENANT_ID, medicine.id);
    expect(fefoBefore.map((b) => b.batchNumber)).toEqual([
      "AMX-EARLY",
      "AMX-LATE",
    ]);

    const sale = await createSale({
      tenantId: TENANT_ID,
      invoiceNumber: "SALE-001",
      saleDate: Date.now(),
      items: [
        {
          medicineId: medicine.id,
          quantity: 7,
          unitPricePaise: 2800,
        },
      ],
      paymentMethod: "upi",
      paidPaise: 19600,
      createdBy: USER_ID,
    });

    expect(sale.totalPaise).toBe(19600);
    expect(sale.duePaise).toBe(0);

    const batchesAfter = await localDb.batches
      .where("[tenantId+medicineId]")
      .equals([TENANT_ID, medicine.id])
      .toArray();

    const early = batchesAfter.find((b) => b.batchNumber === "AMX-EARLY");
    const late = batchesAfter.find((b) => b.batchNumber === "AMX-LATE");
    expect(early?.quantity).toBe(0);
    expect(late?.quantity).toBe(8);

    // Reject selling more than remaining 8 units.
    await expect(
      createSale({
        tenantId: TENANT_ID,
        invoiceNumber: "SALE-002",
        saleDate: Date.now(),
        items: [
          {
            medicineId: medicine.id,
            quantity: 9,
            unitPricePaise: 2800,
          },
        ],
        paymentMethod: "cash",
        paidPaise: 0,
        createdBy: USER_ID,
      }),
    ).rejects.toThrow(/insufficient/i);
  });

  it("tracks stock adjustments and inventory summary", async () => {
    const medicine = await addMedicine({
      tenantId: TENANT_ID,
      name: "Cetirizine 10mg",
      category: "Tablet",
      status: "active",
    });

    const supplier = await addSupplier({
      tenantId: TENANT_ID,
      name: "CareWell Pharma",
      phone: "9900112233",
      openingBalancePaise: 0,
      createdBy: USER_ID,
    });

    await createPurchase({
      tenantId: TENANT_ID,
      supplierId: supplier.id,
      invoiceNumber: "PUR-INV",
      purchaseDate: Date.now(),
      items: [
        {
          medicineId: medicine.id,
          batchNumber: "CTZ-1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 20,
          purchasePricePaise: 500,
          mrpPaise: 1000,
        },
      ],
      paidPaise: 10000,
      createdBy: USER_ID,
    });

    const [batch] = await getFefoBatches(TENANT_ID, medicine.id);
    await adjustBatchStock(
      TENANT_ID,
      batch.id,
      -3,
      "Damaged strip",
      USER_ID,
    );

    const summary = await getInventorySummary(TENANT_ID);
    expect(summary.totalUnits).toBe(17);
    expect(summary.stockValuePaise).toBe(17 * 500);
  });

  it("records customer receipts, supplier payments, and calculates ledger summary", async () => {
    const medicine = await addMedicine({
      tenantId: TENANT_ID,
      name: "Azithromycin 500mg",
      category: "Tablet",
      status: "active",
    });

    const supplier = await addSupplier({
      tenantId: TENANT_ID,
      name: "Apex Medicos",
      phone: "9123456789",
      openingBalancePaise: 5000,
      createdBy: USER_ID,
    });

    const customer = await addCustomer({
      tenantId: TENANT_ID,
      name: "Rohan Sharma",
      phone: "9898989898",
      openingBalancePaise: 2000,
      createdBy: USER_ID,
    });

    await createPurchase({
      tenantId: TENANT_ID,
      supplierId: supplier.id,
      invoiceNumber: "PUR-LEDGER-1",
      purchaseDate: Date.now(),
      items: [
        {
          medicineId: medicine.id,
          batchNumber: "AZM-1",
          expiryMonth: 12,
          expiryYear: 2029,
          quantity: 10,
          purchasePricePaise: 1000,
          mrpPaise: 2000,
        },
      ],
      paidPaise: 2000,
      createdBy: USER_ID,
    });

    await createSale({
      tenantId: TENANT_ID,
      invoiceNumber: "SALE-LEDGER-1",
      customerId: customer.id,
      customerName: customer.name,
      saleDate: Date.now(),
      items: [
        {
          medicineId: medicine.id,
          quantity: 3,
          unitPricePaise: 1800,
        },
      ],
      paymentMethod: "credit",
      paidPaise: 400,
      createdBy: USER_ID,
    });

    // Customer owes: 2000 opening + 5000 invoice due = 7000; pay 3000.
    await receiveCustomerPayment({
      tenantId: TENANT_ID,
      customerId: customer.id,
      amountPaise: 3000,
      paymentMethod: "upi",
      transactionDate: "2026-06-16",
      notes: "Part payment",
      createdBy: USER_ID,
    });

    // Supplier owed: 5000 opening + 8000 invoice due = 13000; pay 6000.
    await recordSupplierPayment({
      tenantId: TENANT_ID,
      supplierId: supplier.id,
      amountPaise: 6000,
      paymentMethod: "bank_transfer",
      transactionDate: "2026-06-16",
      notes: "NEFT settlement",
      createdBy: USER_ID,
    });

    const customerLedger = await getPartyLedger(TENANT_ID, "customer", customer.id);
    expect(customerLedger.length).toBeGreaterThanOrEqual(2);

    const summary = await getPaymentLedgerSummary(TENANT_ID);
    expect(summary.totalCustomerReceiptsPaise).toBe(3000);
    expect(summary.totalSupplierPaymentsPaise).toBe(6000);
    expect(summary.customerOutstandingPaise).toBe(4000);
    expect(summary.supplierPayablePaise).toBe(7000);

    clearServiceAccess();
  });
});
