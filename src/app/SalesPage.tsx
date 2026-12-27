
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAccessibleDialog } from "./useAccessibleDialog";
import {
  Plus,
  Search,
  ShoppingCart,
  Receipt,
  IndianRupee,
  X,
  Eye,
  Trash2,
  Printer,
  AlertTriangle,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
import {
  canDispenseMedicine,
  canManagePage,
  isMedicinePrescriptionRequired,
} from "./permissions";
import { getMedicines } from "../database/local/medicineService";
import { getCustomers } from "../database/local/customerService";
import { getBatches } from "../database/local/inventoryService";
import {
  getPrescriptionDispensingUsage,
  getPrescriptions,
  type PrescriptionMedicineUsage,
} from "../database/local/prescriptionService";
import {
  computeEffectiveLicenceStatus,
  getDrugLicences,
} from "../database/local/drugLicenceService";
import {
  isBatchExpired,
  isBatchRecalled,
} from "../database/local/complianceService";
import {
  getStoreSettings,
  type StoreSettings,
} from "../database/cloud/storeSettings";
import {
  getPendingRecoveryTerminalState,
  RESTRICTED_RECOVERY_EVENT,
  type PendingRestrictedRecoveryRecord,
  type RestrictedRecoveryLockSummary,
  type VolatileRestrictedRecoveryRecord,
} from "../database/local/restrictedRecoveryStore";
import {
  createRestrictedSaleOnline,
  createSale,
  createStableSaleIds,
  getSales,
  reconcileCommittedRestrictedSaleBundle,
  RestrictedSaleError,
  type StableSaleIds,
} from "../database/local/salesService";
import { addAuditLog } from "../database/local/auditService";
import {
  calculateLineGst,
  calculateSection170RoundOff,
  COMMON_GST_RATE_BPS,
  formatGstRatePercent,
  parseRupeesToPaise,
} from "../utils/gst";
import GstInvoiceModal from "./GstInvoiceModal";
import type {
  BatchRecord,
  CustomerRecord,
  MedicineRecord,
  PaymentMethod,
  SaleRecord,
} from "../types/domain";
import type {
  DrugLicenceRecord,
  GstSupplyType,
  PrescriptionRecord,
} from "../types/complianceTypes";

import { formatLocalDateKey } from "../utils/format";

import "./PurchasesPage.css";

interface DraftSaleItem {
  medicineId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  tax: string; // blank = auto-calculate GST from medicine/selected rate
  gstRateBps: string;
  gstInclusive: boolean;
  hsnCode: string;
}

const emptyItem: DraftSaleItem = {
  medicineId: "",
  quantity: "1",
  unitPrice: "",
  discount: "0",
  tax: "",
  gstRateBps: "",
  gstInclusive: true,
  hsnCode: "",
};

function toPaise(value: string): number {
  const parsed = parseRupeesToPaise(value);
  if (parsed === null) {
    throw new Error("Enter a valid non-negative rupee amount (up to 2 decimals).");
  }
  return parsed;
}

function formatMoney(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("en-IN");
}

function getCloudStatusBadge(sale: SaleRecord): {
  label: string;
  className: string;
} {
  if (sale.cloudAuthStatus === "cloud_verified") {
    return { label: "Cloud Verified", className: "purchase-paid" };
  }
  if (sale.cloudAuthStatus === "pending_cloud_verification") {
    return { label: "Pending Verification", className: "purchase-due" };
  }
  return { label: "Local OTC", className: "" };
}

export default function SalesPage() {
  const { access } = useStoreAccess();

  const tenantId = access.tenantId;
  const userId = access.userId;
  const canManage = canManagePage(access.role, "New Sale");

  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [medicines, setMedicines] = useState<MedicineRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [rxUsage, setRxUsage] = useState<PrescriptionMedicineUsage[]>([]);
  const [licences, setLicences] = useState<DrugLicenceRecord[]>([]);
  const [storeSettings, setStoreSettings] = useState<StoreSettings | null>(null);
  const [loadWarning, setLoadWarning] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [selectedSale, setSelectedSale] = useState<SaleRecord | null>(null);
  const [printSale, setPrintSale] = useState<SaleRecord | null>(null);
  const [notice, setNotice] = useState("");

  const [customerId, setCustomerId] = useState("");
  const [customerGstin, setCustomerGstin] = useState("");
  const [supplyType, setSupplyType] = useState<GstSupplyType>("intra_state");
  const [prescriptionId, setPrescriptionId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [saleDate, setSaleDate] = useState(() => formatLocalDateKey());
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("cash");
  const [paidAmount, setPaidAmount] = useState("0");
  const [notes, setNotes] = useState("");
  const [draftItems, setDraftItems] = useState<DraftSaleItem[]>([
    { ...emptyItem },
  ]);
  const [error, setError] = useState("");
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [saleFlowStatus, setSaleFlowStatus] = useState<
    "idle" | "authorizing" | "rejected" | "cloud_committed_local_pending" | "cloud_verified"
  >("idle");
  const [retryStableIds, setRetryStableIds] = useState<StableSaleIds | null>(null);
  const [pendingRecoveries, setPendingRecoveries] = useState<
    Array<PendingRestrictedRecoveryRecord | VolatileRestrictedRecoveryRecord>
  >([]);
  const [otherUserLocks, setOtherUserLocks] = useState<
    RestrictedRecoveryLockSummary[]
  >([]);
  const [recoveryDbError, setRecoveryDbError] = useState("");
  const [recoveringSaleId, setRecoveringSaleId] = useState<string | null>(null);

  const activeRecovery = pendingRecoveries[0] ?? null;
  const saleFormDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: showForm,
    disabled: saving || Boolean(activeRecovery),
    onClose: () => {
      if (!saving && !activeRecovery) {
        setShowForm(false);
      }
    },
  });
  const saleDetailDialogRef = useAccessibleDialog<HTMLDivElement>({
    open: Boolean(selectedSale),
    onClose: () => setSelectedSale(null),
  });
  const isVolatileActiveRecovery = Boolean(
    activeRecovery && "recoveryError" in activeRecovery,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!activeRecovery) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [activeRecovery]);

  const activeCustomers = useMemo(
    () => customers.filter((customer) => customer.status === "active"),
    [customers],
  );

  const activeMedicines = useMemo(
    () => medicines.filter((medicine) => medicine.status !== "inactive"),
    [medicines],
  );

  const medicineMap = useMemo(
    () => new Map(medicines.map((m) => [m.id, m])),
    [medicines],
  );

  const restrictedItemsSelected = useMemo(() => {
    return draftItems
      .map((item) => medicineMap.get(item.medicineId))
      .filter(
        (m): m is MedicineRecord =>
          Boolean(m && isMedicinePrescriptionRequired(m)),
      );
  }, [draftItems, medicineMap]);

  const requiresCloudAuth = restrictedItemsSelected.length > 0;

  const unauthorizedRestrictedItems = useMemo(() => {
    return restrictedItemsSelected.filter(
      (m) => !canDispenseMedicine(access.role, m),
    );
  }, [restrictedItemsSelected, access.role]);

  const batchStockByMedicine = useMemo(() => {
    const map = new Map<
      string,
      { sellableQty: number; blockedCount: number; earliestExpiry: string | null }
    >();
    const now = Date.now();
    for (const batch of batches) {
      const entry = map.get(batch.medicineId) ?? {
        sellableQty: 0,
        blockedCount: 0,
        earliestExpiry: null,
      };
      if (isBatchExpired(batch, now) || isBatchRecalled(batch)) {
        if (batch.quantity > 0) entry.blockedCount += 1;
      } else if (batch.quantity > 0) {
        entry.sellableQty += batch.quantity;
        const label = `${String(batch.expiryMonth).padStart(2, "0")}/${batch.expiryYear}`;
        if (!entry.earliestExpiry) {
          entry.earliestExpiry = label;
        }
      }
      map.set(batch.medicineId, entry);
    }
    return map;
  }, [batches]);

  const selectedPrescription = useMemo(
    () => prescriptions.find((rx) => rx.id === prescriptionId) ?? null,
    [prescriptions, prescriptionId],
  );

  const rxUsageMap = useMemo(
    () => new Map(rxUsage.map((row) => [row.medicineId, row])),
    [rxUsage],
  );

  const prescriptionWarnings = useMemo(() => {
    if (!selectedPrescription) return [];
    const warnings: string[] = [];
    if (saleDate && selectedPrescription.prescriptionDate && saleDate < selectedPrescription.prescriptionDate) {
      warnings.push(
        `Sale date (${saleDate}) is before prescription date (${selectedPrescription.prescriptionDate}).`,
      );
    }
    if (saleDate && selectedPrescription.validUntil && saleDate > selectedPrescription.validUntil) {
      warnings.push(
        `Prescription expired on ${selectedPrescription.validUntil}.`,
      );
    }
    if (
      selectedPrescription.customerId &&
      customerId &&
      customerId !== selectedPrescription.customerId
    ) {
      warnings.push("Selected customer does not match the customer bound to this prescription.");
    }
    return warnings;
  }, [selectedPrescription, saleDate, customerId]);

  const loadData = useCallback(async () => {
    if (!tenantId) {
      setSales([]);
      setMedicines([]);
      setCustomers([]);
      setBatches([]);
      setPrescriptions([]);
      setLicences([]);
      setStoreSettings(null);
      setLoadWarning("");
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setLoadWarning("");

      const [saleData, medicineData, customerData, batchData] = await Promise.all([
        getSales(tenantId),
        getMedicines(tenantId),
        getCustomers(tenantId),
        getBatches(tenantId),
      ]);

      const warnings: string[] = [];
      let rxData: PrescriptionRecord[] = [];
      let licData: DrugLicenceRecord[] = [];
      let settingsData: StoreSettings | null = null;

      const [rxRes, licRes, settingsRes] = await Promise.allSettled([
        getPrescriptions(tenantId),
        getDrugLicences(tenantId),
        getStoreSettings(tenantId),
      ]);

      if (rxRes.status === "fulfilled") {
        rxData = rxRes.value;
      } else {
        warnings.push("Could not load prescriptions. Restricted dispensing may be blocked.");
      }

      if (licRes.status === "fulfilled") {
        licData = licRes.value;
      } else {
        warnings.push("Could not load drug licences. Restricted dispensing may be blocked.");
      }

      if (settingsRes.status === "fulfilled") {
        settingsData = settingsRes.value;
      } else {
        warnings.push("Store settings unavailable offline; GST invoice header may omit GSTIN/address.");
      }

      setSales(saleData);
      setMedicines(medicineData);
      setCustomers(customerData);
      setBatches(batchData);
      setPrescriptions(rxData);
      setLicences(licData);
      setStoreSettings(settingsData);
      setLoadWarning(warnings.join(" "));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load sales.",
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  const loadPendingRecoveries = useCallback(async () => {
    if (!tenantId || !userId) {
      setPendingRecoveries([]);
      setOtherUserLocks([]);
      setRecoveryDbError("");
      return;
    }
    try {
      const state = await getPendingRecoveryTerminalState(
        tenantId,
        userId,
        access.role,
      );
      const recoverable = canManage
        ? [...state.recoverableVolatile, ...state.recoverableDurable]
        : [];
      setPendingRecoveries(recoverable);
      setOtherUserLocks(
        state.summaries.filter((s) => !s.canCurrentUserRecover),
      );
      setRecoveryDbError(state.recoveryDbError ?? "");
      if (recoverable.length > 0) {
        setSaleFlowStatus("cloud_committed_local_pending");
        setRetryStableIds(recoverable[0].stableIds);
      }
    } catch (err) {
      setRecoveryDbError(
        err instanceof Error
          ? err.message
          : "Unable to read local recovery store.",
      );
    }
  }, [tenantId, userId, canManage, access.role]);

  useEffect(() => {
    void loadData();
    void loadPendingRecoveries();
  }, [loadData, loadPendingRecoveries]);

  useEffect(() => {
    const handleRecoveryChanged = () => {
      void loadPendingRecoveries();
    };
    window.addEventListener(RESTRICTED_RECOVERY_EVENT, handleRecoveryChanged);
    return () => {
      window.removeEventListener(RESTRICTED_RECOVERY_EVENT, handleRecoveryChanged);
    };
  }, [loadPendingRecoveries]);

  useEffect(() => {
    if (!tenantId || !prescriptionId) {
      setRxUsage([]);
      return;
    }
    let cancelled = false;
    getPrescriptionDispensingUsage(tenantId, prescriptionId)
      .then((rows) => {
        if (!cancelled) setRxUsage(rows);
      })
      .catch(() => {
        if (!cancelled) {
          setRxUsage([]);
          setLoadWarning((prev) =>
            prev.includes("prescription usage")
              ? prev
              : [prev, "Could not load remaining prescription usage."].filter(Boolean).join(" "),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, prescriptionId]);

  const filteredSales = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return sales;

    return sales.filter(
      (sale) =>
        sale.invoiceNumber.toLowerCase().includes(query) ||
        sale.customerName.toLowerCase().includes(query) ||
        (sale.customerPhone ?? "").includes(query),
    );
  }, [sales, search]);

  const completedSales = sales.filter(
    (sale) => sale.status === "completed",
  );

  const totalSalesValue = completedSales.reduce(
    (sum, sale) => sum + sale.totalPaise,
    0,
  );

  const totalDue = completedSales.reduce(
    (sum, sale) => sum + sale.duePaise,
    0,
  );

  const estimatedTotals = useMemo(() => {
    let taxablePaise = 0;
    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    let totalTaxPaise = 0;
    let exactTotalPaise = 0;

    for (const item of draftItems) {
      const quantity = Number(item.quantity);
      const pricePaise = parseRupeesToPaise(item.unitPrice || "0");
      const discountPaise = parseRupeesToPaise(item.discount || "0");
      if (
        !Number.isSafeInteger(quantity) ||
        quantity <= 0 ||
        pricePaise === null ||
        discountPaise === null ||
        discountPaise > quantity * pricePaise
      ) {
        continue;
      }

      const med = medicineMap.get(item.medicineId);
      const rateBps =
        item.gstRateBps !== ""
          ? Number(item.gstRateBps)
          : med?.gstRateBps;
      const manualTax = item.tax.trim() !== "" ? parseRupeesToPaise(item.tax) : null;

      if (rateBps !== undefined && manualTax === null) {
        try {
          const calc = calculateLineGst({
            quantity,
            unitPricePaise: pricePaise,
            discountPaise,
            gstRateBps: rateBps,
            inclusive: item.gstInclusive,
            supplyType,
          });
          taxablePaise += calc.taxableValuePaise;
          cgstPaise += calc.cgstPaise;
          sgstPaise += calc.sgstPaise;
          igstPaise += calc.igstPaise;
          totalTaxPaise += calc.totalTaxPaise;
          exactTotalPaise += calc.lineTotalPaise;
          continue;
        } catch {
          // ignore incomplete line during typing
        }
      }

      const base = Math.max(0, quantity * pricePaise - discountPaise);
      const tx = manualTax ?? 0;
      const cg = supplyType === "inter_state" ? 0 : Math.floor(tx / 2);
      taxablePaise += base;
      cgstPaise += cg;
      sgstPaise += supplyType === "inter_state" ? 0 : tx - cg;
      igstPaise += supplyType === "inter_state" ? tx : 0;
      totalTaxPaise += tx;
      exactTotalPaise += base + tx;
    }

    const { roundOffPaise, roundedTotalPaise } =
      calculateSection170RoundOff(exactTotalPaise);

    return {
      taxablePaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      totalTaxPaise,
      exactTotalPaise,
      roundOffPaise,
      roundedTotalPaise,
    };
  }, [draftItems, medicineMap, supplyType]);

  const updateItem = <K extends keyof DraftSaleItem>(
    index: number,
    field: K,
    value: DraftSaleItem[K],
  ) => {
    setDraftItems((current) =>
      current.map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        const next: DraftSaleItem = { ...item, [field]: value };
        if (field === "medicineId") {
          const med = medicineMap.get(String(value));
          next.gstRateBps =
            med?.gstRateBps !== undefined ? String(med.gstRateBps) : "";
          next.gstInclusive = med?.gstInclusive ?? true;
          next.hsnCode = med?.hsnCode ?? "";
          next.tax = "";
        }
        return next;
      }),
    );
  };

  const addItem = () => {
    setDraftItems((current) => [...current, { ...emptyItem }]);
  };

  const removeItem = (index: number) => {
    setDraftItems((current) =>
      current.length <= 1
        ? current
        : current.filter((_, itemIndex) => itemIndex !== index),
    );
  };

  const resetForm = (force = false) => {
    if (!force && activeRecovery) {
      setError(
        `Complete local recovery for cloud-committed invoice ${activeRecovery.invoiceNumber} before clearing or starting a new sale.`,
      );
      return;
    }
    setCustomerId("");
    setCustomerGstin("");
    setSupplyType("intra_state");
    setPrescriptionId("");
    setInvoiceNumber("");
    setSaleDate(formatLocalDateKey());
    setPaymentMethod("cash");
    setPaidAmount("0");
    setNotes("");
    setDraftItems([{ ...emptyItem }]);
    setError("");
    setSaleFlowStatus("idle");
    setRetryStableIds(null);
  };

  const handleRecoverLocalSale = async (
    recovery: PendingRestrictedRecoveryRecord | VolatileRestrictedRecoveryRecord,
  ) => {
    if (!tenantId || !userId) {
      setError("Store access is not available.");
      return;
    }
    try {
      setSaving(true);
      setRecoveringSaleId(recovery.id);
      setError("");
      const result = await reconcileCommittedRestrictedSaleBundle(
        tenantId,
        recovery.bundle,
      );
      const state = await getPendingRecoveryTerminalState(
        tenantId,
        userId,
        access.role,
      );
      const remaining = canManage
        ? [...state.recoverableVolatile, ...state.recoverableDurable]
        : [];
      setPendingRecoveries(remaining);
      setOtherUserLocks(
        state.summaries.filter((s) => !s.canCurrentUserRecover),
      );
      setRecoveryDbError(state.recoveryDbError ?? "");
      if (remaining.length === 0) {
        setRetryStableIds(null);
        setSaleFlowStatus("cloud_verified");
        setShowForm(false);
        resetForm(true);
      } else {
        setSaleFlowStatus("cloud_committed_local_pending");
        setRetryStableIds(remaining[0].stableIds);
      }
      setNotice(
        result.alreadySavedLocally
          ? `Cloud-authorized sale ${result.sale.invoiceNumber} was already verified locally; pending recovery cleared.`
          : `Cloud-authorized sale ${result.sale.invoiceNumber} recovered and saved locally (status: Cloud Verified).`,
      );
      await loadData();
    } catch (err) {
      setSaleFlowStatus("cloud_committed_local_pending");
      await loadPendingRecoveries();
      setError(
        err instanceof Error
          ? `CLOUD COMMITTED — LOCAL RECOVERY REQUIRED (${recovery.invoiceNumber}): ${err.message}`
          : "Local save failed again. Do not re-bill; retry saving locally.",
      );
    } finally {
      setRecoveringSaleId(null);
      setSaving(false);
    }
  };

  const submitSale = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!tenantId || !userId) {
      setError("Store access is not available.");
      return;
    }

    // Durable recovery path: Firestore already committed atomically; finish/verify local Dexie save.
    if (activeRecovery) {
      await handleRecoverLocalSale(activeRecovery);
      return;
    }

    const selectedCustomer = activeCustomers.find(
      (customer) => customer.id === customerId,
    );

    if (customerId && !selectedCustomer) {
      setError("Please select an active customer.");
      return;
    }

    if (requiresCloudAuth && !isOnline) {
      setSaleFlowStatus("rejected");
      setError(
        "Offline mode: Schedule H/H1/X and prescription-required sales cannot be completed offline in this pilot. Reconnect online and retry.",
      );
      return;
    }

    try {
      setSaving(true);
      setError("");
      setNotice("");
      setSaleFlowStatus(requiresCloudAuth ? "authorizing" : "idle");

      const items = draftItems.map((item) => {
        if (!item.medicineId) {
          throw new Error("Please select a medicine for every item.");
        }

        const quantity = Number(item.quantity);

        if (!Number.isSafeInteger(quantity) || quantity < 1) {
          throw new Error("Quantity must be a positive whole number.");
        }

        if (item.unitPrice.trim() === "") {
          throw new Error("Enter the selling price for every medicine.");
        }

        const hasManualTax = item.tax.trim() !== "";
        const gstRateBps =
          item.gstRateBps === "" ? undefined : Number(item.gstRateBps);

        return {
          medicineId: item.medicineId,
          quantity,
          unitPricePaise: toPaise(item.unitPrice),
          discountPaise: toPaise(item.discount || "0"),
          taxPaise: hasManualTax ? toPaise(item.tax) : undefined,
          manualTaxOverride: hasManualTax || undefined,
          gstRateBps,
          gstInclusive: item.gstInclusive,
          hsnCode: item.hsnCode.trim() || undefined,
        };
      });

      const salePayload = {
        tenantId,
        invoiceNumber: invoiceNumber.trim(),
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name ?? "Walk-in Customer",
        customerPhone: selectedCustomer?.phone,
        customerGstin: customerGstin.trim() || undefined,
        supplyType,
        prescriptionId: prescriptionId.trim() || undefined,
        saleDate: new Date(`${saleDate}T12:00:00`).getTime(),
        items,
        paymentMethod,
        paidPaise: toPaise(paidAmount || "0"),
        notes,
        createdBy: userId,
      };

      let createdSale: SaleRecord;
      let noticePrefix = "Sale completed and activity recorded (Local OTC — queued for sync).";

      if (requiresCloudAuth) {
        const stableIds = retryStableIds ?? createStableSaleIds();
        setRetryStableIds(stableIds);
        const onlineResult = await createRestrictedSaleOnline(salePayload, {
          isOnline,
          stableIds,
        });
        createdSale = onlineResult.sale;
        setSaleFlowStatus("cloud_verified");
        setRetryStableIds(null);
        await loadPendingRecoveries();
        noticePrefix =
          onlineResult.commitStatus === "already_committed"
            ? `Restricted sale ${createdSale.invoiceNumber} confirmed in cloud (idempotent retry) — Cloud Verified.`
            : `Restricted sale ${createdSale.invoiceNumber} atomically committed — Cloud Verified.`;
      } else {
        createdSale = await createSale(salePayload);
        try {
          await addAuditLog({
            tenantId,
            entity: "sale",
            entityId: createdSale.id,
            action: "create",
            description: `Created OTC sale invoice: ${createdSale.invoiceNumber}`,
            performedBy: userId,
            performedByName: userId,
            metadata: {
              invoiceNumber: createdSale.invoiceNumber,
              customerId: createdSale.customerId,
              customerName: createdSale.customerName,
              totalPaise: createdSale.totalPaise,
              paidPaise: createdSale.paidPaise,
              duePaise: createdSale.duePaise,
              paymentMethod: createdSale.paymentMethod,
              itemCount: createdSale.items.length,
              saleDate: createdSale.saleDate,
            },
          });
        } catch {
          noticePrefix =
            "OTC sale completed, but audit logging failed. Please review later.";
        }
      }

      setNotice(noticePrefix);
      setShowForm(false);
      resetForm(true);
      await loadData();
    } catch (err) {
      if (err instanceof RestrictedSaleError) {
        if (err.stableIds) setRetryStableIds(err.stableIds);
        if (err.cloudCommitted) {
          await loadPendingRecoveries();
          setSaleFlowStatus("cloud_committed_local_pending");
        } else {
          setSaleFlowStatus("rejected");
        }
      } else {
        setSaleFlowStatus(requiresCloudAuth ? "rejected" : "idle");
      }
      setError(
        err instanceof Error ? err.message : "Sale could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="purchases-page">
      <div className="purchases-heading">
        <div>
          <span className="purchases-eyebrow">SALES MANAGEMENT</span>
          <h1>Sales & Billing</h1>
          <p>Create customer sales and manage your sales invoices.</p>
        </div>

        {canManage && (
          <button
            className="purchase-primary-btn"
            disabled={Boolean(activeRecovery)}
            title={
              activeRecovery
                ? `Complete local recovery for ${activeRecovery.invoiceNumber} first`
                : undefined
            }
            onClick={() => {
              if (activeRecovery) return;
              resetForm();
              setNotice("");
              setShowForm(true);
            }}
          >
            <Plus size={18} />
            New Sale
          </button>
        )}
      </div>

      <p
        className={isOnline ? "purchase-notice" : "purchase-error"}
        role="status"
      >
        {isOnline
          ? "Online (Controlled Single-Device Pilot): Schedule H/H1/X and prescription-required sales commit atomically to cloud. OTC sales also work offline."
          : "Offline: Ordinary OTC sales remain available offline. Schedule H/H1/X and prescription-required dispensing is blocked until connectivity returns."}
      </p>

      {recoveryDbError && (
        <div className="purchase-error" role="alert">
          <AlertTriangle size={16} style={{ marginRight: 8, verticalAlign: "text-bottom" }} />
          Recovery database warning: {recoveryDbError}
        </div>
      )}

      {pendingRecoveries.length > 0 && (
        <div
          className="purchase-error"
          role="alert"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>
                {isVolatileActiveRecovery
                  ? `CLOUD COMMITTED — LOCAL RECOVERY REQUIRED (${pendingRecoveries.length})`
                  : `Pending Local Recovery (${pendingRecoveries.length}): Cloud-committed restricted sale requires local save`}
              </strong>
              <p style={{ margin: "4px 0 0" }}>
                Invoice <strong>{pendingRecoveries[0].invoiceNumber}</strong> is already committed in Firestore
                {pendingRecoveries[0].userId !== userId
                  ? " (supervisor reconciliation will preserve original dispenser attribution)"
                  : ""}
                {pendingRecoveries[0].recoveryAttempts > 0
                  ? ` (retry attempts: ${pendingRecoveries[0].recoveryAttempts})`
                  : ""}
                . Do not create a duplicate invoice.
                {"recoveryError" in pendingRecoveries[0]
                  ? ` Recovery DB error: ${pendingRecoveries[0].recoveryError}${pendingRecoveries[0].localError ? ` · Local save error: ${pendingRecoveries[0].localError}` : ""}`
                  : pendingRecoveries[0].lastError
                    ? ` Last error: ${pendingRecoveries[0].lastError}`
                    : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="purchase-primary-btn"
            disabled={saving}
            onClick={() => void handleRecoverLocalSale(pendingRecoveries[0])}
          >
            {recoveringSaleId === pendingRecoveries[0].id
              ? "Recovering Local Save..."
              : "Retry Local Save"}
          </button>
        </div>
      )}

      {otherUserLocks.length > 0 && (
        <div className="purchase-error" role="alert">
          <AlertTriangle size={16} style={{ marginRight: 8, verticalAlign: "text-bottom" }} />
          <strong>
            Terminal Local Recovery Lock ({otherUserLocks.length}):
          </strong>{" "}
          Cloud-committed invoice{" "}
          <strong>{otherUserLocks.map((l) => l.invoiceNumber).join(", ")}</strong>{" "}
          committed in Firestore by another store user still awaits local persistence.
          Sign in as the original pharmacist or a store owner/manager to finish reconciliation (patient/Rx details hidden).
        </div>
      )}

      {loadWarning && (
        <p className="purchase-error" role="status">
          {loadWarning}
        </p>
      )}

      {notice && (
        <p className="purchase-notice">
          {notice}
          <button onClick={() => setNotice("")} aria-label="Dismiss notice">
            <X size={15} />
          </button>
        </p>
      )}

      <div className="purchase-stats">
        <article>
          <span><ShoppingCart size={19} /> Total Sales</span>
          <strong>{completedSales.length}</strong>
          <small>Completed invoices</small>
        </article>

        <article>
          <span><IndianRupee size={19} /> Sales Value</span>
          <strong>{formatMoney(totalSalesValue)}</strong>
          <small>Total completed sale value</small>
        </article>

        <article>
          <span><Receipt size={19} /> Outstanding Due</span>
          <strong>{formatMoney(totalDue)}</strong>
          <small>Pending customer payments</small>
        </article>
      </div>

      <div className="purchase-list-card">
        <div className="purchase-list-heading">
          <div>
            <h2>Sales History</h2>
            <p>All customer sale invoices for this store.</p>
          </div>

          <div className="purchase-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search invoice or customer..."
            />
          </div>
        </div>

        {loading ? (
          <div className="purchase-empty">Loading sales...</div>
        ) : filteredSales.length === 0 ? (
          <div className="purchase-empty">
            <ShoppingCart size={32} />
            <strong>No sales found</strong>
            <span>Create your first customer sale invoice.</span>
          </div>
        ) : (
          <div className="purchase-table-wrap">
            <table className="purchase-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Due</th>
                  <th>Cloud Status</th>
                  <th>Payment</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {filteredSales.map((sale) => {
                  const cloudBadge = getCloudStatusBadge(sale);
                  return (
                  <tr key={sale.id}>
                    <td><strong>{sale.invoiceNumber}</strong></td>
                    <td>{sale.customerName}</td>
                    <td>{formatDate(sale.saleDate)}</td>
                    <td>{sale.items.length}</td>
                    <td>{formatMoney(sale.totalPaise)}</td>
                    <td>
                      <span
                        className={
                          sale.duePaise > 0
                            ? "purchase-due"
                            : "purchase-paid"
                        }
                      >
                        {formatMoney(sale.duePaise)}
                      </span>
                    </td>
                    <td>
                      <span className={cloudBadge.className}>
                        {cloudBadge.label}
                      </span>
                    </td>
                    <td>{sale.paymentMethod.replace("_", " ")}</td>
                    <td>
                      <button
                        className="purchase-icon-btn"
                        title="View sale"
                        onClick={() => setSelectedSale(sale)}
                      >
                        <Eye size={17} />
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showForm && (
        <div className="purchase-modal-backdrop">
          <div
            ref={saleFormDialogRef}
            className="purchase-modal purchase-form-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sale-form-modal-title"
          >
            <div className="purchase-modal-heading">
              <div>
                <h2 id="sale-form-modal-title">New Sale Invoice</h2>
                <p>Add medicines and customer payment details.</p>
              </div>

              <button
                className="purchase-icon-btn"
                type="button"
                aria-label="Close new sale invoice modal"
                onClick={() => {
                  if (!activeRecovery) setShowForm(false);
                }}
                disabled={saving || Boolean(activeRecovery)}
                title={
                  activeRecovery
                    ? "Complete local recovery before closing this modal"
                    : "Close"
                }
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={submitSale}>
              <div className="purchase-form-grid">
                <label>
                  Customer
                  <select
                    value={customerId}
                    onChange={(event) => setCustomerId(event.target.value)}
                  >
                    <option value="">Walk-in Customer</option>
                    {activeCustomers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name} — {customer.phone}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Invoice Number *
                  <input
                    required
                    value={invoiceNumber}
                    onChange={(event) =>
                      setInvoiceNumber(event.target.value)
                    }
                    placeholder="e.g. SALE-1001"
                  />
                </label>

                <label>
                  Sale Date *
                  <input
                    required
                    type="date"
                    value={saleDate}
                    onChange={(event) => setSaleDate(event.target.value)}
                  />
                </label>

                <label>
                  Payment Method *
                  <select
                    required
                    value={paymentMethod}
                    onChange={(event) =>
                      setPaymentMethod(event.target.value as PaymentMethod)
                    }
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="credit">Credit</option>
                    <option value="other">Other</option>
                  </select>
                </label>

                <label>
                  Supply Type
                  <select
                    value={supplyType}
                    onChange={(event) =>
                      setSupplyType(event.target.value as GstSupplyType)
                    }
                  >
                    <option value="intra_state">Intra-State (CGST + SGST)</option>
                    <option value="inter_state">Inter-State (IGST)</option>
                  </select>
                </label>

                <label>
                  Customer GSTIN (optional)
                  <input
                    value={customerGstin}
                    onChange={(event) =>
                      setCustomerGstin(event.target.value.toUpperCase())
                    }
                    placeholder="15-char GSTIN for B2B"
                    maxLength={15}
                  />
                </label>

                <label>
                  Prescription Reference
                  <select
                    value={prescriptionId}
                    onChange={(event) => setPrescriptionId(event.target.value)}
                  >
                    <option value="">None (OTC only)</option>
                    {prescriptions.map((rx) => (
                      <option key={rx.id} value={rx.id}>
                        {rx.referenceNumber} — {rx.patientName} (Dr. {rx.doctorName})
                        {rx.isDuplicateRetained ? " [Dup Copy Retained]" : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Paid Amount (₹) *
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={paidAmount}
                    onChange={(event) =>
                      setPaidAmount(event.target.value)
                    }
                  />
                </label>
              </div>

              {unauthorizedRestrictedItems.length > 0 && (
                <p className="purchase-error" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <AlertTriangle size={16} />
                  <span>
                    Unauthorized role ({access.role}): only an owner, manager, or pharmacist may dispense{" "}
                    {unauthorizedRestrictedItems
                      .map((m) => {
                        const tags = [
                          m.schedule ? `Sch. ${m.schedule}` : "",
                          m.prescriptionRequired ? "Prescription Required" : "",
                        ].filter(Boolean);
                        return `${m.name}${tags.length > 0 ? ` (${tags.join(", ")})` : ""}`;
                      })
                      .join(", ")}
                    .
                  </span>
                </p>
              )}

              {prescriptionWarnings.length > 0 && (
                <p className="purchase-error" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <AlertTriangle size={16} />
                  <span>{prescriptionWarnings.join(" ")}</span>
                </p>
              )}

              {restrictedItemsSelected.length > 0 && (
                <p className="purchase-error" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <AlertTriangle size={16} />
                  <span>
                    Prescription &amp; verified drug licence required for:{" "}
                    {restrictedItemsSelected
                      .map((m) => `${m.name}${m.schedule ? ` (Sch. ${m.schedule})` : ""}`)
                      .join(", ")}
                    . Expired or recalled batches are automatically blocked via FEFO.
                  </span>
                </p>
              )}

              <div className="purchase-items-heading">
                <h3>Sale Items</h3>
                <button
                  type="button"
                  className="purchase-secondary-btn"
                  onClick={addItem}
                >
                  <Plus size={16} /> Add Item
                </button>
              </div>

              {draftItems.map((item, index) => (
                <div className="purchase-draft-item" key={index}>
                  <div className="purchase-draft-title">
                    <strong>Item {index + 1}</strong>

                    {draftItems.length > 1 && (
                      <button
                        type="button"
                        className="purchase-remove-btn"
                        onClick={() => removeItem(index)}
                      >
                        <Trash2 size={15} /> Remove
                      </button>
                    )}
                  </div>

                  <div className="purchase-form-grid">
                    <label className="purchase-wide-field">
                      Medicine *
                      <select
                        required
                        value={item.medicineId}
                        onChange={(event) =>
                          updateItem(index, "medicineId", event.target.value)
                        }
                      >
                        <option value="">Select medicine</option>
                        {activeMedicines.map((medicine) => (
                          <option key={medicine.id} value={medicine.id}>
                            {medicine.name}
                            {medicine.strength ? ` - ${medicine.strength}` : ""}
                            {medicine.schedule && medicine.schedule !== "OTC"
                              ? ` [Sch. ${medicine.schedule}]`
                              : ""}
                            {medicine.gstRateBps !== undefined
                              ? ` (${formatGstRatePercent(medicine.gstRateBps)})`
                              : ""}
                          </option>
                        ))}
                      </select>
                      {item.medicineId && (() => {
                        const stockInfo = batchStockByMedicine.get(item.medicineId);
                        const usageInfo = selectedPrescription
                          ? rxUsageMap.get(item.medicineId)
                          : undefined;
                        return (
                          <small style={{ display: "block", marginTop: 4, color: stockInfo && stockInfo.sellableQty > 0 ? "#0f766e" : "#b91c1c" }}>
                            FEFO sellable: {stockInfo?.sellableQty ?? 0}
                            {stockInfo?.earliestExpiry ? ` (earliest exp ${stockInfo.earliestExpiry})` : ""}
                            {stockInfo && stockInfo.blockedCount > 0
                              ? ` · ${stockInfo.blockedCount} expired/recalled/quarantined batch(es) blocked`
                              : ""}
                            {usageInfo
                              ? ` · Rx remaining: ${usageInfo.remainingAuthorizedQty}/${usageInfo.maxAuthorizedTotalQty}`
                              : selectedPrescription
                                ? " · Not on selected prescription"
                                : ""}
                          </small>
                        );
                      })()}
                    </label>

                    <label>
                      Quantity *
                      <input
                        required
                        type="number"
                        min="1"
                        step="1"
                        value={item.quantity}
                        onChange={(event) =>
                          updateItem(index, "quantity", event.target.value)
                        }
                      />
                    </label>

                    <label>
                      Selling Price / MRP (₹) *
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.unitPrice}
                        onChange={(event) =>
                          updateItem(index, "unitPrice", event.target.value)
                        }
                      />
                    </label>

                    <label>
                      GST Rate
                      <select
                        value={item.gstRateBps}
                        onChange={(event) =>
                          updateItem(index, "gstRateBps", event.target.value)
                        }
                      >
                        <option value="">Manual / None</option>
                        {COMMON_GST_RATE_BPS.map((slab) => (
                          <option key={slab.bps} value={String(slab.bps)}>
                            {slab.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Price Basis
                      <select
                        value={item.gstInclusive ? "incl" : "excl"}
                        onChange={(event) =>
                          updateItem(index, "gstInclusive", event.target.value === "incl")
                        }
                      >
                        <option value="incl">GST-Inclusive (MRP)</option>
                        <option value="excl">GST-Exclusive</option>
                      </select>
                    </label>

                    <label>
                      HSN Code
                      <input
                        value={item.hsnCode}
                        onChange={(event) =>
                          updateItem(index, "hsnCode", event.target.value)
                        }
                        placeholder="e.g. 3004"
                        maxLength={8}
                      />
                    </label>

                    <label>
                      Discount (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.discount}
                        onChange={(event) =>
                          updateItem(index, "discount", event.target.value)
                        }
                      />
                    </label>

                    <label>
                      Tax Override (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.tax}
                        onChange={(event) =>
                          updateItem(index, "tax", event.target.value)
                        }
                        placeholder="Auto from GST %"
                      />
                    </label>
                  </div>
                </div>
              ))}

              <div className="purchase-detail-total">
                <p>
                  Taxable Value
                  <strong>{formatMoney(estimatedTotals.taxablePaise)}</strong>
                </p>
                {supplyType === "intra_state" ? (
                  <>
                    <p>
                      CGST
                      <strong>{formatMoney(estimatedTotals.cgstPaise)}</strong>
                    </p>
                    <p>
                      SGST
                      <strong>{formatMoney(estimatedTotals.sgstPaise)}</strong>
                    </p>
                  </>
                ) : (
                  <p>
                    IGST
                    <strong>{formatMoney(estimatedTotals.igstPaise)}</strong>
                  </p>
                )}
                <p>
                  Estimated Total (Exact)
                  <strong>{formatMoney(estimatedTotals.exactTotalPaise)}</strong>
                </p>
                <p>
                  Round Off (Sec. 170)
                  <strong>{formatMoney(estimatedTotals.roundOffPaise)}</strong>
                </p>
                <p>
                  Rounded Payable
                  <strong>{formatMoney(estimatedTotals.roundedTotalPaise)}</strong>
                </p>
              </div>

              <label className="purchase-notes-field">
                Notes
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional sale notes"
                />
              </label>

              {requiresCloudAuth && !isOnline && !activeRecovery && (
                <p className="purchase-error" role="status">
                  Offline: Schedule H/H1/X and prescription-required sales cannot be completed offline in this pilot. Reconnect to the internet to authorize atomically.
                </p>
              )}

              {saleFlowStatus === "authorizing" && (
                <p className="purchase-notice" role="status">
                  Syncing cloud prerequisites (prescription, verified licence, medicine, batch) and authorizing atomically...
                </p>
              )}

              {saleFlowStatus === "rejected" && (
                <p className="purchase-error" role="status">
                  Status: Rejected / Not Completed — your draft and retry ID are preserved. Fix the issue or reconnect and click Retry.
                </p>
              )}

              {(activeRecovery || saleFlowStatus === "cloud_committed_local_pending") && (
                <p className="purchase-error" role="status">
                  Status: Cloud Committed — Local Save Pending
                  {activeRecovery ? ` (${activeRecovery.invoiceNumber})` : ""}. Do not create a new invoice; click Retry Local Save to finish.
                </p>
              )}

              {error && <p className="purchase-error">{error}</p>}

              <div className="purchase-form-actions">
                <button
                  type="button"
                  className="purchase-secondary-btn"
                  onClick={() => {
                    if (!activeRecovery) setShowForm(false);
                  }}
                  disabled={saving || Boolean(activeRecovery)}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="purchase-primary-btn"
                  disabled={
                    saving ||
                    (!activeRecovery &&
                      (activeMedicines.length === 0 ||
                        unauthorizedRestrictedItems.length > 0 ||
                        (requiresCloudAuth && !isOnline)))
                  }
                >
                  {saving
                    ? activeRecovery
                      ? "Recovering Local Save..."
                      : requiresCloudAuth
                        ? "Syncing Prerequisites & Authorizing..."
                        : "Saving..."
                    : activeRecovery
                      ? "Retry Local Save"
                      : saleFlowStatus === "rejected" && requiresCloudAuth
                        ? "Retry Cloud Authorization"
                        : requiresCloudAuth && !isOnline
                          ? "Online Required (Rx/Restricted)"
                          : requiresCloudAuth
                            ? "Authorize & Complete Sale"
                            : "Complete Sale"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedSale && (
        <div className="purchase-modal-backdrop">
          <div
            ref={saleDetailDialogRef}
            className="purchase-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sale-detail-modal-title"
          >
            <div className="purchase-modal-heading">
              <div>
                <h2 id="sale-detail-modal-title">Sale Details</h2>
                <p>Invoice: {selectedSale.invoiceNumber}</p>
              </div>

              <button
                className="purchase-icon-btn"
                type="button"
                aria-label="Close sale details"
                onClick={() => setSelectedSale(null)}
              >
                <X size={19} />
              </button>
            </div>

            <div className="purchase-detail-meta">
              <p><strong>Customer:</strong> {selectedSale.customerName}</p>
              {selectedSale.customerPhone && (
                <p><strong>Phone:</strong> {selectedSale.customerPhone}</p>
              )}
              <p><strong>Date:</strong> {formatDate(selectedSale.saleDate)}</p>
              <p><strong>Status:</strong> {selectedSale.status}</p>
              <p>
                <strong>Cloud Verification:</strong>{" "}
                {getCloudStatusBadge(selectedSale).label}
              </p>
              <p>
                <strong>Payment:</strong>{" "}
                {selectedSale.paymentMethod.replace("_", " ")}
              </p>
            </div>

            <div className="purchase-detail-items">
              {selectedSale.items.map((item) => (
                <article key={item.id}>
                  <div>
                    <strong>{item.medicineName}</strong>
                    <small>
                      Batch {item.batchNumber} · Expiry{" "}
                      {item.expiryMonth}/{item.expiryYear}
                    </small>
                    <small>
                      {item.quantity} × {formatMoney(item.unitPricePaise)}
                    </small>
                  </div>
                  <strong>{formatMoney(item.lineTotalPaise)}</strong>
                </article>
              ))}
            </div>

            <div className="purchase-detail-total">
              <p>
                Subtotal
                <strong>{formatMoney(selectedSale.subtotalPaise)}</strong>
              </p>
              <p>
                Discount
                <strong>{formatMoney(selectedSale.discountPaise)}</strong>
              </p>
              <p>
                Tax
                <strong>{formatMoney(selectedSale.taxPaise)}</strong>
              </p>
              <p>
                Total (Exact)
                <strong>{formatMoney(selectedSale.totalPaise)}</strong>
              </p>
              {selectedSale.roundOffPaise !== undefined && (
                <p>
                  Round Off (Sec. 170)
                  <strong>{formatMoney(selectedSale.roundOffPaise)}</strong>
                </p>
              )}
              <p>
                Paid
                <strong>{formatMoney(selectedSale.paidPaise)}</strong>
              </p>
              <p>
                Due
                <strong>{formatMoney(selectedSale.duePaise)}</strong>
              </p>
            </div>

            <div className="purchase-form-actions">
              <button
                type="button"
                className="purchase-primary-btn"
                onClick={() => setPrintSale(selectedSale)}
              >
                <Printer size={16} /> GST Invoice / Print
              </button>
            </div>
          </div>
        </div>
      )}

      {printSale && (
        <GstInvoiceModal
          document={{ kind: "sale", record: printSale }}
          store={{
            storeName: storeSettings?.storeName || access.tenantName || "Smart Medical Store",
            gstin: storeSettings?.gstin || undefined,
            address: storeSettings?.address || undefined,
            phone: storeSettings?.phone || undefined,
            state: storeSettings?.state || undefined,
            drugLicenceNumbers: licences
              .filter((l) => {
                const eff = computeEffectiveLicenceStatus(l);
                return eff === "active" || eff === "expiring_soon";
              })
              .map((l) => l.licenceNumber),
          }}
          onClose={() => setPrintSale(null)}
        />
      )}
    </section>
  );
}
