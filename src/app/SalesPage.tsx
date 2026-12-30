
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

import { useStoreAccess } from "./storeAccessContext";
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

import {
  formatIstDateKey,
  suggestUniqueInvoiceNumber,
  tryIstDateKeyToNoonMs,
} from "../utils/format";
import { buildStoreHeaderInfo, readStoreBranding } from "../utils/storeBranding";
import { useModuleT } from "../utils/useAppLang";
import { localizeError, logAndLocalizeError } from "../utils/errorLocalization";
import { SALES_DICT } from "../utils/i18nOps";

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

function toPaise(value: string, errMsg: string): number {
  const parsed = parseRupeesToPaise(value);
  if (parsed === null) {
    throw new Error(errMsg);
  }
  return parsed;
}

function formatMoney(paise: number, lang: "en" | "hi" = "en"): string {
  return (paise / 100).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
}

function formatDate(timestamp: number, lang: "en" | "hi" = "en"): string {
  return new Date(timestamp).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", {
    timeZone: "Asia/Kolkata",
  });
}

function getCloudStatusBadge(
  sale: SaleRecord,
  tx: (key: keyof typeof SALES_DICT) => string,
): {
  label: string;
  className: string;
} {
  if (sale.cloudAuthStatus === "cloud_verified") {
    return { label: tx("badgeCloudVerified"), className: "purchase-paid" };
  }
  if (sale.cloudAuthStatus === "pending_cloud_verification") {
    return { label: tx("badgePendingVerification"), className: "purchase-due" };
  }
  return { label: tx("badgeLocalOtc"), className: "" };
}

export default function SalesPage() {
  const { lang, tx } = useModuleT(SALES_DICT);
  const paymentMethodLabel = (method: PaymentMethod): string => {
    switch (method) {
      case "cash":
        return tx("payCash");
      case "upi":
        return tx("payUpi");
      case "card":
        return tx("payCard");
      case "bank_transfer":
        return tx("payBankTransfer");
      case "credit":
        return tx("payCredit");
      default:
        return tx("payOther");
    }
  };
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
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    "all" | "paid" | "partial" | "due"
  >("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [selectedSale, setSelectedSale] = useState<SaleRecord | null>(null);
  const [printSale, setPrintSale] = useState<SaleRecord | null>(null);
  const [notice, setNotice] = useState("");

  const [customerId, setCustomerId] = useState("");
  const [customerGstin, setCustomerGstin] = useState("");
  const [supplyType, setSupplyType] = useState<GstSupplyType>("intra_state");
  const [prescriptionId, setPrescriptionId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [saleDate, setSaleDate] = useState(() => formatIstDateKey());
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("cash");
  const [paidAmount, setPaidAmount] = useState("0");
  const [notes, setNotes] = useState("");
  const [draftItems, setDraftItems] = useState<DraftSaleItem[]>([
    { ...emptyItem },
  ]);
  const [quickScanQuery, setQuickScanQuery] = useState("");
  const [quickScanNotice, setQuickScanNotice] = useState("");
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
        tx("warnSaleBeforeRx", {
          saleDate,
          rxDate: selectedPrescription.prescriptionDate,
        }),
      );
    }
    if (saleDate && selectedPrescription.validUntil && saleDate > selectedPrescription.validUntil) {
      warnings.push(
        tx("warnRxExpired", { date: selectedPrescription.validUntil }),
      );
    }
    if (
      selectedPrescription.customerId &&
      customerId &&
      customerId !== selectedPrescription.customerId
    ) {
      warnings.push(tx("warnCustomerMismatch"));
    }
    return warnings;
  }, [selectedPrescription, saleDate, customerId, tx]);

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
        warnings.push(tx("warnLoadRx"));
      }

      if (licRes.status === "fulfilled") {
        licData = licRes.value;
      } else {
        warnings.push(tx("warnLoadLicences"));
      }

      if (settingsRes.status === "fulfilled") {
        settingsData = settingsRes.value;
      } else {
        warnings.push(tx("warnLoadSettings"));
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
        logAndLocalizeError("SalesPage.loadSales", err, lang, tx("errLoadSales")),
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, lang, tx]);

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
      setRecoveryDbError(
        state.recoveryDbError
          ? localizeError(state.recoveryDbError, lang, tx("errReadRecovery"))
          : "",
      );
      if (recoverable.length > 0) {
        setSaleFlowStatus("cloud_committed_local_pending");
        setRetryStableIds(recoverable[0].stableIds);
      }
    } catch (err) {
      setRecoveryDbError(
        logAndLocalizeError("SalesPage.loadRecoveries", err, lang, tx("errReadRecovery")),
      );
    }
  }, [tenantId, userId, canManage, access.role, lang, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadData();
        void loadPendingRecoveries();
      }
    });
    return () => {
      cancelled = true;
    };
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
          const msg = tx("warnLoadRxUsage");
          setLoadWarning((prev) =>
            prev.includes(msg)
              ? prev
              : [prev, msg].filter(Boolean).join(" "),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, prescriptionId, tx]);

  const hasActiveFilters = Boolean(
    search.trim() || paymentStatusFilter !== "all" || fromDate || toDate,
  );

  function clearFilters() {
    setSearch("");
    setPaymentStatusFilter("all");
    setFromDate("");
    setToDate("");
  }

  const filteredSales = useMemo(() => {
    const query = search.trim().toLowerCase();

    return sales.filter((sale) => {
      if (paymentStatusFilter !== "all") {
        if (paymentStatusFilter === "paid" && sale.duePaise > 0) return false;
        if (
          paymentStatusFilter === "partial" &&
          !(sale.paidPaise > 0 && sale.duePaise > 0)
        ) {
          return false;
        }
        if (paymentStatusFilter === "due" && sale.duePaise <= 0) return false;
      }
      if (fromDate || toDate) {
        const key = formatIstDateKey(new Date(sale.saleDate));
        if (fromDate && key < fromDate) return false;
        if (toDate && key > toDate) return false;
      }
      if (!query) return true;

      return (
        sale.invoiceNumber.toLowerCase().includes(query) ||
        sale.customerName.toLowerCase().includes(query) ||
        (sale.customerPhone ?? "").includes(query)
      );
    });
  }, [sales, search, paymentStatusFilter, fromDate, toDate]);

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
          const medId = String(value);
          const med = medicineMap.get(medId);
          const fefoBatch = batches
            .filter(
              (b) =>
                b.medicineId === medId &&
                b.quantity > 0 &&
                !isBatchExpired(b) &&
                !isBatchRecalled(b) &&
                b.status !== "quarantined",
            )
            .sort(
              (a, b) =>
                a.expiryYear - b.expiryYear || a.expiryMonth - b.expiryMonth,
            )[0];
          next.gstRateBps =
            med?.gstRateBps !== undefined ? String(med.gstRateBps) : "";
          next.gstInclusive = med?.gstInclusive ?? true;
          next.hsnCode = med?.hsnCode ?? "";
          next.unitPrice =
            fefoBatch && fefoBatch.mrpPaise > 0
              ? (fefoBatch.mrpPaise / 100).toFixed(2)
              : "";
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

  const handleQuickScanAdd = () => {
    const q = quickScanQuery.trim().toLowerCase();
    if (!q) return;

    const batchBarcodeHit = batches.find(
      (b) => b.batchBarcode && b.batchBarcode.trim().toLowerCase() === q,
    );
    const match =
      (batchBarcodeHit
        ? activeMedicines.find((m) => m.id === batchBarcodeHit.medicineId)
        : undefined) ||
      activeMedicines.find(
        (m) =>
          (m.barcode && m.barcode.trim().toLowerCase() === q) ||
          (m.sku && m.sku.trim().toLowerCase() === q),
      ) ||
      activeMedicines.find((m) =>
        `${m.name} ${m.genericName ?? ""} ${m.strength ?? ""}`
          .toLowerCase()
          .includes(q),
      );

    if (!match) {
      setQuickScanNotice(tx("quickScanNoMatch"));
      return;
    }

    const fefoBatch = batches
      .filter(
        (b) =>
          b.medicineId === match.id &&
          b.quantity > 0 &&
          !isBatchExpired(b) &&
          !isBatchRecalled(b) &&
          b.status !== "quarantined",
      )
      .sort(
        (a, b) =>
          a.expiryYear - b.expiryYear || a.expiryMonth - b.expiryMonth,
      )[0];

    setDraftItems((current) => {
      const existingIdx = current.findIndex(
        (row) => row.medicineId === match.id,
      );
      if (existingIdx >= 0) {
        return current.map((row, i) =>
          i === existingIdx
            ? {
                ...row,
                quantity: String(
                  Math.max(1, Number(row.quantity || "0") + 1),
                ),
              }
            : row,
        );
      }

      const newItem: DraftSaleItem = {
        medicineId: match.id,
        quantity: "1",
        unitPrice:
          fefoBatch && fefoBatch.mrpPaise > 0
            ? (fefoBatch.mrpPaise / 100).toFixed(2)
            : "",
        discount: "0",
        tax: "",
        gstRateBps:
          match.gstRateBps !== undefined ? String(match.gstRateBps) : "",
        gstInclusive: match.gstInclusive ?? true,
        hsnCode: match.hsnCode ?? "",
      };
      const emptyIdx = current.findIndex((row) => !row.medicineId);
      if (emptyIdx >= 0) {
        return current.map((row, i) => (i === emptyIdx ? newItem : row));
      }
      return [...current, newItem];
    });

    setQuickScanQuery("");
    setQuickScanNotice("");
  };

  const resetForm = (force = false) => {
    if (!force && activeRecovery) {
      setError(
        tx("errCompleteRecoveryFirst", { invoice: activeRecovery.invoiceNumber }),
      );
      return;
    }
    const todayKey = formatIstDateKey();
    setCustomerId("");
    setCustomerGstin("");
    setSupplyType("intra_state");
    setPrescriptionId("");
    setInvoiceNumber(
      suggestUniqueInvoiceNumber(
        sales.map((s) => s.invoiceNumber),
        todayKey,
      ),
    );
    setSaleDate(todayKey);
    setPaymentMethod("cash");
    setPaidAmount("0");
    setNotes("");
    setDraftItems([{ ...emptyItem }]);
    setQuickScanQuery("");
    setQuickScanNotice("");
    setError("");
    setSaleFlowStatus("idle");
    setRetryStableIds(null);
  };

  const handleRecoverLocalSale = async (
    recovery: PendingRestrictedRecoveryRecord | VolatileRestrictedRecoveryRecord,
  ) => {
    if (!tenantId || !userId) {
      setError(tx("errNoAccess"));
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
      setRecoveryDbError(
        state.recoveryDbError
          ? localizeError(state.recoveryDbError, lang, tx("errReadRecovery"))
          : "",
      );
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
          ? tx("noticeRecoveryCleared", { invoice: result.sale.invoiceNumber })
          : tx("noticeRecoverySaved", { invoice: result.sale.invoiceNumber }),
      );
      await loadData();
    } catch (err) {
      setSaleFlowStatus("cloud_committed_local_pending");
      await loadPendingRecoveries();
      setError(
        tx("errCloudCommittedRecoveryPrefix", {
          invoice: recovery.invoiceNumber,
          message: logAndLocalizeError(
            "SalesPage.retryRecovery",
            err,
            lang,
            tx("errLocalSaveFailedAgain"),
          ),
        }),
      );
    } finally {
      setRecoveringSaleId(null);
      setSaving(false);
    }
  };

  const submitSale = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!tenantId || !userId) {
      setError(tx("errNoAccess"));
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
      setError(tx("errSelectCustomer"));
      return;
    }

    if (requiresCloudAuth && !isOnline) {
      setSaleFlowStatus("rejected");
      setError(tx("errOfflineRestricted"));
      return;
    }

    try {
      setSaving(true);
      setError("");
      setNotice("");
      setSaleFlowStatus(requiresCloudAuth ? "authorizing" : "idle");

      const errAmt = tx("errAmount");
      const items = draftItems.map((item) => {
        if (!item.medicineId) {
          throw new Error(tx("errSelectMedicineEach"));
        }

        const quantity = Number(item.quantity);

        if (!Number.isSafeInteger(quantity) || quantity < 1) {
          throw new Error(tx("errPositiveQty"));
        }

        if (item.unitPrice.trim() === "") {
          throw new Error(tx("errEnterPriceEach"));
        }

        const hasManualTax = item.tax.trim() !== "";
        const gstRateBps =
          item.gstRateBps === "" ? undefined : Number(item.gstRateBps);

        return {
          medicineId: item.medicineId,
          quantity,
          unitPricePaise: toPaise(item.unitPrice, errAmt),
          discountPaise: toPaise(item.discount || "0", errAmt),
          taxPaise: hasManualTax ? toPaise(item.tax, errAmt) : undefined,
          manualTaxOverride: hasManualTax || undefined,
          gstRateBps,
          gstInclusive: item.gstInclusive,
          hsnCode: item.hsnCode.trim() || undefined,
        };
      });

      const todayIstKey = formatIstDateKey();
      const parsedSaleDateMs = tryIstDateKeyToNoonMs(saleDate);
      if (parsedSaleDateMs === null) {
        throw new Error(tx("errInvalidSaleDate"));
      }
      if (saleDate > todayIstKey) {
        throw new Error(tx("errFutureSaleDate"));
      }

      const salePayload = {
        tenantId,
        invoiceNumber: invoiceNumber.trim(),
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name ?? tx("walkInCustomer"),
        customerPhone: selectedCustomer?.phone,
        customerGstin: customerGstin.trim() || undefined,
        supplyType,
        prescriptionId: prescriptionId.trim() || undefined,
        saleDate: parsedSaleDateMs,
        items,
        paymentMethod,
        paidPaise: toPaise(paidAmount || "0", errAmt),
        notes,
        createdBy: userId,
      };

      let createdSale: SaleRecord;
      let noticePrefix = tx("noticeOtcSaved");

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
            ? tx("noticeRestrictedRetry", { invoice: createdSale.invoiceNumber })
            : tx("noticeRestrictedCommitted", { invoice: createdSale.invoiceNumber });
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
          noticePrefix = tx("noticeOtcNoAudit");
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
        logAndLocalizeError("SalesPage.saveSale", err, lang, tx("errSaveSale")),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="purchases-page">
      <div className="purchases-heading">
        <div>
          <span className="purchases-eyebrow">{tx("eyebrow")}</span>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        {canManage && (
          <button
            type="button"
            className="purchase-primary-btn"
            disabled={Boolean(activeRecovery)}
            title={
              activeRecovery
                ? tx("completeRecoveryFirst", { invoice: activeRecovery.invoiceNumber })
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
            {tx("newSale")}
          </button>
        )}
      </div>

      <p
        className={isOnline ? "purchase-notice" : "purchase-error"}
        role="status"
      >
        {isOnline
          ? tx("modeOnlineBanner")
          : tx("modeOfflineBanner")}
      </p>

      {recoveryDbError && (
        <div className="purchase-error" role="alert">
          <AlertTriangle size={16} style={{ marginRight: 8, verticalAlign: "text-bottom" }} />
          {tx("recoveryDbWarning", { error: recoveryDbError })}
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
                  ? tx("volatileRecoveryTitle", { count: pendingRecoveries.length })
                  : tx("durableRecoveryTitle", { count: pendingRecoveries.length })}
              </strong>
              <p style={{ margin: "4px 0 0" }}>
                {tx("recoveryInvoicePrefix")} <strong>{pendingRecoveries[0].invoiceNumber}</strong>{" "}
                {tx("recoveryInvoiceBody")}
                {pendingRecoveries[0].userId !== userId
                  ? tx("recoverySupervisorNote")
                  : ""}
                {pendingRecoveries[0].recoveryAttempts > 0
                  ? tx("recoveryAttemptsNote", { count: pendingRecoveries[0].recoveryAttempts })
                  : ""}
                {tx("recoveryDoNotDuplicate")}
                {"recoveryError" in pendingRecoveries[0]
                  ? ` ${tx("recoveryDbErrPrefix")} ${pendingRecoveries[0].recoveryError}${pendingRecoveries[0].localError ? ` · ${tx("localSaveErrPrefix")} ${pendingRecoveries[0].localError}` : ""}`
                  : pendingRecoveries[0].lastError
                    ? ` ${tx("lastErrPrefix")} ${pendingRecoveries[0].lastError}`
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
              ? tx("recoveringBtn")
              : tx("retryLocalSave")}
          </button>
        </div>
      )}

      {otherUserLocks.length > 0 && (
        <div className="purchase-error" role="alert">
          <AlertTriangle size={16} style={{ marginRight: 8, verticalAlign: "text-bottom" }} />
          <strong>
            {tx("otherUserLockTitle", { count: otherUserLocks.length })}
          </strong>{" "}
          {tx("otherUserLockBody1")}{" "}
          <strong>{otherUserLocks.map((l) => l.invoiceNumber).join(", ")}</strong>{" "}
          {tx("otherUserLockBody2")}
        </div>
      )}

      {loadWarning && (
        <p className="purchase-error" role="status">
          {loadWarning}
        </p>
      )}

      {notice && (
        <p className="purchase-notice" role="status">
          {notice}
          <button type="button" onClick={() => setNotice("")} aria-label={tx("dismissNotice")}>
            <X size={15} />
          </button>
        </p>
      )}

      <div className="purchase-stats">
        <article>
          <span><ShoppingCart size={19} /> {tx("totalSales")}</span>
          <strong>{completedSales.length}</strong>
          <small>{tx("completedInvoices")}</small>
        </article>

        <article>
          <span><IndianRupee size={19} /> {tx("salesValue")}</span>
          <strong>{formatMoney(totalSalesValue, lang)}</strong>
          <small>{tx("totalCompletedValue")}</small>
        </article>

        <article>
          <span><Receipt size={19} /> {tx("outstandingDue")}</span>
          <strong>{formatMoney(totalDue, lang)}</strong>
          <small>{tx("pendingCustomerPayments")}</small>
        </article>
      </div>

      <div className="purchase-list-card">
        <div className="purchase-list-heading">
          <div>
            <h2>{tx("historyTitle")}</h2>
            <p>{tx("historySub")}</p>
          </div>

          <div className="purchase-search">
            <Search size={17} />
            <input
              aria-label={tx("searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tx("searchPlaceholder")}
            />
          </div>
        </div>

        <div className="sms-filter-bar" style={{ paddingLeft: 18, paddingRight: 18 }}>
          <select
            aria-label={tx("filterAllPayments")}
            value={paymentStatusFilter}
            onChange={(e) =>
              setPaymentStatusFilter(
                e.target.value as "all" | "paid" | "partial" | "due",
              )
            }
          >
            <option value="all">{tx("filterAllPayments")}</option>
            <option value="paid">{tx("filterPaid")}</option>
            <option value="partial">{tx("filterPartial")}</option>
            <option value="due">{tx("filterDue")}</option>
          </select>

          <input
            type="date"
            aria-label={tx("filterFromDate")}
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <input
            type="date"
            aria-label={tx("filterToDate")}
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />

          {hasActiveFilters && (
            <button
              type="button"
              className="sms-filter-clear"
              onClick={clearFilters}
            >
              {tx("clearFilters")}
            </button>
          )}

          <span className="sms-filter-meta">
            {tx("filteredCount", {
              shown: filteredSales.length,
              total: sales.length,
            })}
          </span>
        </div>

        {loading ? (
          <div className="purchase-empty">{tx("loading")}</div>
        ) : filteredSales.length === 0 ? (
          <div className="purchase-empty">
            <ShoppingCart size={32} />
            <strong>{tx("noSales")}</strong>
            <span>{tx("createFirst")}</span>
            {hasActiveFilters && (
              <button
                type="button"
                className="sms-filter-clear"
                onClick={clearFilters}
              >
                {tx("clearFilters")}
              </button>
            )}
          </div>
        ) : (
          <div className="purchase-table-wrap">
            <table className="purchase-table">
              <thead>
                <tr>
                  <th>{tx("colInvoice")}</th>
                  <th>{tx("colCustomer")}</th>
                  <th>{tx("colDate")}</th>
                  <th>{tx("colItems")}</th>
                  <th>{tx("colTotal")}</th>
                  <th>{tx("colDue")}</th>
                  <th>{tx("colCloudStatus")}</th>
                  <th>{tx("colPayment")}</th>
                  <th>{tx("colAction")}</th>
                </tr>
              </thead>

              <tbody>
                {filteredSales.map((sale) => {
                  const cloudBadge = getCloudStatusBadge(sale, tx);
                  return (
                  <tr key={sale.id}>
                    <td><strong>{sale.invoiceNumber}</strong></td>
                    <td>{sale.customerName}</td>
                    <td>{formatDate(sale.saleDate, lang)}</td>
                    <td>{sale.items.length}</td>
                    <td>{formatMoney(sale.totalPaise, lang)}</td>
                    <td>
                      <span
                        className={
                          sale.duePaise > 0
                            ? "purchase-due"
                            : "purchase-paid"
                        }
                      >
                        {formatMoney(sale.duePaise, lang)}
                      </span>
                    </td>
                    <td>
                      <span className={cloudBadge.className}>
                        {cloudBadge.label}
                      </span>
                    </td>
                    <td>{paymentMethodLabel(sale.paymentMethod)}</td>
                    <td>
                      <div className="sms-row-actions">
                        <button
                          type="button"
                          className="purchase-icon-btn"
                          title={tx("viewSale")}
                          aria-label={tx("viewSale")}
                          onClick={() => setSelectedSale(sale)}
                        >
                          <Eye size={17} />
                        </button>
                        <button
                          type="button"
                          className="purchase-icon-btn"
                          title={tx("reprintInvoice")}
                          aria-label={tx("reprintInvoice")}
                          onClick={() => setPrintSale(sale)}
                        >
                          <Printer size={17} />
                        </button>
                      </div>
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
                <h2 id="sale-form-modal-title">{tx("modalNewTitle")}</h2>
                <p>{tx("modalNewSub")}</p>
              </div>

              <button
                className="purchase-icon-btn"
                type="button"
                aria-label={tx("closeNewModal")}
                onClick={() => {
                  if (!activeRecovery) setShowForm(false);
                }}
                disabled={saving || Boolean(activeRecovery)}
                title={
                  activeRecovery
                    ? tx("completeRecoveryBeforeClose")
                    : tx("close")
                }
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={submitSale}>
              <div className="purchase-form-grid">
                <label>
                  {tx("labelCustomer")}
                  <select
                    value={customerId}
                    onChange={(event) => setCustomerId(event.target.value)}
                  >
                    <option value="">{tx("walkInCustomer")}</option>
                    {activeCustomers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name} — {customer.phone}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span className="sms-label-action">
                    <span>{tx("labelInvoiceNumber")}</span>
                    <button
                      type="button"
                      className="sms-text-action-btn"
                      onClick={(event) => {
                        event.preventDefault();
                        setInvoiceNumber(
                          suggestUniqueInvoiceNumber(
                            sales.map((s) => s.invoiceNumber),
                            saleDate,
                          ),
                        );
                      }}
                    >
                      {tx("autoGenerateInvoice")}
                    </button>
                  </span>
                  <input
                    required
                    value={invoiceNumber}
                    onChange={(event) =>
                      setInvoiceNumber(event.target.value)
                    }
                    placeholder={tx("phInvoiceNumber")}
                  />
                </label>

                <label>
                  {tx("labelSaleDate")}
                  <input
                    required
                    type="date"
                    max={formatIstDateKey()}
                    value={saleDate}
                    onChange={(event) => setSaleDate(event.target.value)}
                  />
                </label>

                <label>
                  {tx("labelPaymentMethod")}
                  <select
                    required
                    value={paymentMethod}
                    onChange={(event) => {
                      const nextMethod = event.target.value as PaymentMethod;
                      setPaymentMethod(nextMethod);
                      if (nextMethod === "credit") {
                        setPaidAmount("0");
                      }
                    }}
                  >
                    <option value="cash">{tx("payCash")}</option>
                    <option value="upi">{tx("payUpi")}</option>
                    <option value="card">{tx("payCard")}</option>
                    <option value="bank_transfer">{tx("payBankTransfer")}</option>
                    <option value="credit">{tx("payCredit")}</option>
                    <option value="other">{tx("payOther")}</option>
                  </select>
                </label>

                <label>
                  {tx("labelSupplyType")}
                  <select
                    value={supplyType}
                    onChange={(event) =>
                      setSupplyType(event.target.value as GstSupplyType)
                    }
                  >
                    <option value="intra_state">{tx("intraState")}</option>
                    <option value="inter_state">{tx("interState")}</option>
                  </select>
                </label>

                <label>
                  {tx("labelCustomerGstin")}
                  <input
                    value={customerGstin}
                    onChange={(event) =>
                      setCustomerGstin(
                        event.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9]/g, "")
                          .slice(0, 15),
                      )
                    }
                    placeholder={tx("phCustomerGstin")}
                    maxLength={15}
                  />
                </label>

                <label>
                  {tx("labelPrescriptionRef")}
                  <select
                    value={prescriptionId}
                    onChange={(event) => setPrescriptionId(event.target.value)}
                  >
                    <option value="">{tx("noneOtcOnly")}</option>
                    {prescriptions.map((rx) => (
                      <option key={rx.id} value={rx.id}>
                        {rx.referenceNumber} — {rx.patientName} (Dr. {rx.doctorName})
                        {rx.isDuplicateRetained ? tx("dupCopyRetained") : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span className="sms-label-action">
                    <span>{tx("labelPaidAmount")}</span>
                    {estimatedTotals.roundedTotalPaise > 0 && (
                      <button
                        type="button"
                        className="sms-text-action-btn"
                        onClick={() =>
                          setPaidAmount(
                            (estimatedTotals.roundedTotalPaise / 100).toFixed(2),
                          )
                        }
                      >
                        {tx("markFullPaid")}
                      </button>
                    )}
                  </span>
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
                    {tx("unauthorizedRoleMsg", {
                      role: access.role ?? "",
                      items: unauthorizedRestrictedItems
                        .map((m) => {
                          const tags = [
                            m.schedule ? `Sch. ${m.schedule}` : "",
                            m.prescriptionRequired ? tx("rxRequiredTag") : "",
                          ].filter(Boolean);
                          return `${m.name}${tags.length > 0 ? ` (${tags.join(", ")})` : ""}`;
                        })
                        .join(", "),
                    })}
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
                    {tx("restrictedNotice", {
                      items: restrictedItemsSelected
                        .map((m) => `${m.name}${m.schedule ? ` (Sch. ${m.schedule})` : ""}`)
                        .join(", "),
                    })}
                  </span>
                </p>
              )}

              <div className="sms-quick-scan-bar">
                <label htmlFor="sms-sale-quick-scan">
                  {tx("quickScanLabel")}
                </label>
                <div className="sms-quick-scan-controls">
                  <input
                    id="sms-sale-quick-scan"
                    list="sms-sale-quick-options"
                    value={quickScanQuery}
                    onChange={(e) => {
                      setQuickScanQuery(e.target.value);
                      if (quickScanNotice) setQuickScanNotice("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleQuickScanAdd();
                      }
                    }}
                    placeholder={tx("quickScanPlaceholder")}
                  />
                  <datalist id="sms-sale-quick-options">
                    {activeMedicines.map((m) => (
                      <option key={m.id} value={m.name}>
                        {[
                          m.genericName,
                          m.strength,
                          m.barcode ? `Barcode ${m.barcode}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </option>
                    ))}
                  </datalist>
                  <button
                    type="button"
                    className="sms-quick-scan-btn"
                    onClick={handleQuickScanAdd}
                  >
                    {tx("quickScanAddBtn")}
                  </button>
                </div>
                {quickScanNotice && (
                  <span className="sms-inline-warn" role="status">
                    {quickScanNotice}
                  </span>
                )}
              </div>

              <div className="purchase-items-heading">
                <h3>{tx("saleItems")}</h3>
                <button
                  type="button"
                  className="purchase-secondary-btn"
                  onClick={addItem}
                >
                  <Plus size={16} /> {tx("addItem")}
                </button>
              </div>

              {draftItems.map((item, index) => (
                <div className="purchase-draft-item" key={index}>
                  <div className="purchase-draft-title">
                    <strong>{tx("itemNumber", { num: index + 1 })}</strong>

                    {draftItems.length > 1 && (
                      <button
                        type="button"
                        className="purchase-remove-btn"
                        onClick={() => removeItem(index)}
                      >
                        <Trash2 size={15} /> {tx("remove")}
                      </button>
                    )}
                  </div>

                  <div className="purchase-form-grid">
                    <label className="purchase-wide-field">
                      {tx("labelMedicine")}
                      <select
                        required
                        value={item.medicineId}
                        onChange={(event) =>
                          updateItem(index, "medicineId", event.target.value)
                        }
                      >
                        <option value="">{tx("selectMedicine")}</option>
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
                          <small style={{ display: "block", marginTop: 4, color: stockInfo && stockInfo.sellableQty > 0 ? "var(--success)" : "var(--danger)" }}>
                            {tx("fefoSellable", { qty: stockInfo?.sellableQty ?? 0 })}
                            {stockInfo?.earliestExpiry ? tx("earliestExp", { date: stockInfo.earliestExpiry }) : ""}
                            {stockInfo && stockInfo.blockedCount > 0
                              ? tx("blockedBatches", { count: stockInfo.blockedCount })
                              : ""}
                            {usageInfo
                              ? tx("rxRemaining", {
                                  rem: usageInfo.remainingAuthorizedQty,
                                  max: usageInfo.maxAuthorizedTotalQty,
                                })
                              : selectedPrescription
                                ? tx("notOnRx")
                                : ""}
                          </small>
                        );
                      })()}
                    </label>

                    <label>
                      {tx("labelQuantity")}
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
                      {item.medicineId && (() => {
                        const stockInfo = batchStockByMedicine.get(item.medicineId);
                        const qtyNum = Number(item.quantity);
                        if (
                          stockInfo &&
                          Number.isFinite(qtyNum) &&
                          qtyNum > stockInfo.sellableQty
                        ) {
                          return (
                            <span className="sms-inline-warn" role="alert">
                              {tx("lowStockWarn", { qty: stockInfo.sellableQty })}
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </label>

                    <label>
                      {tx("labelSellingPrice")}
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
                      {tx("labelGstRate")}
                      <select
                        value={item.gstRateBps}
                        onChange={(event) =>
                          updateItem(index, "gstRateBps", event.target.value)
                        }
                      >
                        <option value="">{tx("manualNone")}</option>
                        {COMMON_GST_RATE_BPS.map((slab) => (
                          <option key={slab.bps} value={String(slab.bps)}>
                            {slab.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      {tx("labelPriceBasis")}
                      <select
                        value={item.gstInclusive ? "incl" : "excl"}
                        onChange={(event) =>
                          updateItem(index, "gstInclusive", event.target.value === "incl")
                        }
                      >
                        <option value="incl">{tx("gstInclusiveMrp")}</option>
                        <option value="excl">{tx("gstExclusive")}</option>
                      </select>
                    </label>

                    <label>
                      {tx("labelHsnCode")}
                      <input
                        value={item.hsnCode}
                        onChange={(event) =>
                          updateItem(
                            index,
                            "hsnCode",
                            event.target.value.replace(/\D/g, "").slice(0, 8),
                          )
                        }
                        placeholder={tx("phHsnCode")}
                        maxLength={8}
                      />
                    </label>

                    <label>
                      {tx("labelDiscount")}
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
                      {tx("labelTaxOverride")}
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.tax}
                        onChange={(event) =>
                          updateItem(index, "tax", event.target.value)
                        }
                        placeholder={tx("phTaxOverride")}
                      />
                    </label>
                  </div>
                </div>
              ))}

              <div className="purchase-detail-total">
                <p>
                  {tx("taxableValue")}
                  <strong>{formatMoney(estimatedTotals.taxablePaise, lang)}</strong>
                </p>
                {supplyType === "intra_state" ? (
                  <>
                    <p>
                      CGST
                      <strong>{formatMoney(estimatedTotals.cgstPaise, lang)}</strong>
                    </p>
                    <p>
                      SGST
                      <strong>{formatMoney(estimatedTotals.sgstPaise, lang)}</strong>
                    </p>
                  </>
                ) : (
                  <p>
                    IGST
                    <strong>{formatMoney(estimatedTotals.igstPaise, lang)}</strong>
                  </p>
                )}
                <p>
                  {tx("estimatedTotalExact")}
                  <strong>{formatMoney(estimatedTotals.exactTotalPaise, lang)}</strong>
                </p>
                <p>
                  {tx("roundOffSec170")}
                  <strong>{formatMoney(estimatedTotals.roundOffPaise, lang)}</strong>
                </p>
                <p>
                  {tx("roundedPayable")}
                  <strong>{formatMoney(estimatedTotals.roundedTotalPaise, lang)}</strong>
                </p>
              </div>

              <label className="purchase-notes-field">
                {tx("labelNotes")}
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder={tx("phNotes")}
                />
              </label>

              {requiresCloudAuth && !isOnline && !activeRecovery && (
                <p className="purchase-error" role="status">
                  {tx("offlineRestrictedBlock")}
                </p>
              )}

              {saleFlowStatus === "authorizing" && (
                <p className="purchase-notice" role="status">
                  {tx("statusAuthorizing")}
                </p>
              )}

              {saleFlowStatus === "rejected" && (
                <p className="purchase-error" role="status">
                  {tx("statusRejected")}
                </p>
              )}

              {(activeRecovery || saleFlowStatus === "cloud_committed_local_pending") && (
                <p className="purchase-error" role="status">
                  {tx("statusCloudCommitted")}
                  {activeRecovery ? ` (${activeRecovery.invoiceNumber})` : ""}
                  {tx("statusCloudCommittedTail")}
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
                  {tx("cancel")}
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
                      ? tx("recoveringBtn")
                      : requiresCloudAuth
                        ? tx("btnAuthorizing")
                        : tx("btnSaving")
                    : activeRecovery
                      ? tx("retryLocalSave")
                      : saleFlowStatus === "rejected" && requiresCloudAuth
                        ? tx("btnRetryAuth")
                        : requiresCloudAuth && !isOnline
                          ? tx("btnOnlineRequired")
                          : requiresCloudAuth
                            ? tx("btnAuthorizeComplete")
                            : tx("btnCompleteSale")}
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
                <h2 id="sale-detail-modal-title">{tx("detailTitle")}</h2>
                <p>{tx("invoicePrefix", { num: selectedSale.invoiceNumber })}</p>
              </div>

              <button
                className="purchase-icon-btn"
                type="button"
                aria-label={tx("closeDetails")}
                onClick={() => setSelectedSale(null)}
              >
                <X size={19} />
              </button>
            </div>

            <div className="purchase-detail-meta">
              <p><strong>{tx("metaCustomer")}</strong> {selectedSale.customerName}</p>
              {selectedSale.customerPhone && (
                <p><strong>{tx("metaPhone")}</strong> {selectedSale.customerPhone}</p>
              )}
              <p><strong>{tx("metaDate")}</strong> {formatDate(selectedSale.saleDate, lang)}</p>
              <p>
                <strong>{tx("metaStatus")}</strong>{" "}
                {selectedSale.status === "cancelled" ? tx("statusCancelled") : tx("statusCompleted")}
              </p>
              <p>
                <strong>{tx("metaCloudVerification")}</strong>{" "}
                {getCloudStatusBadge(selectedSale, tx).label}
              </p>
              <p>
                <strong>{tx("metaPayment")}</strong>{" "}
                {paymentMethodLabel(selectedSale.paymentMethod)}
              </p>
            </div>

            <div className="purchase-detail-items">
              {selectedSale.items.map((item) => (
                <article key={item.id}>
                  <div>
                    <strong>{item.medicineName}</strong>
                    <small>
                      {tx("batchExpiryMeta", {
                        batch: item.batchNumber,
                        month: item.expiryMonth,
                        year: item.expiryYear,
                      })}
                    </small>
                    <small>
                      {item.quantity} × {formatMoney(item.unitPricePaise, lang)}
                    </small>
                  </div>
                  <strong>{formatMoney(item.lineTotalPaise, lang)}</strong>
                </article>
              ))}
            </div>

            <div className="purchase-detail-total">
              <p>
                {tx("subtotal")}
                <strong>{formatMoney(selectedSale.subtotalPaise, lang)}</strong>
              </p>
              <p>
                {tx("discount")}
                <strong>{formatMoney(selectedSale.discountPaise, lang)}</strong>
              </p>
              <p>
                {tx("tax")}
                <strong>{formatMoney(selectedSale.taxPaise, lang)}</strong>
              </p>
              <p>
                {tx("totalExact")}
                <strong>{formatMoney(selectedSale.totalPaise, lang)}</strong>
              </p>
              {selectedSale.roundOffPaise !== undefined && (
                <p>
                  {tx("roundOffSec170")}
                  <strong>
                    {formatMoney(
                      selectedSale.paidPaise + selectedSale.duePaise !== selectedSale.totalPaise
                        ? selectedSale.paidPaise + selectedSale.duePaise - selectedSale.totalPaise
                        : 0,
                      lang,
                    )}
                  </strong>
                </p>
              )}
              <p>
                {tx("paid")}
                <strong>{formatMoney(selectedSale.paidPaise, lang)}</strong>
              </p>
              <p>
                {tx("due")}
                <strong>{formatMoney(selectedSale.duePaise, lang)}</strong>
              </p>
            </div>

            <div className="purchase-form-actions">
              <button
                type="button"
                className="purchase-primary-btn"
                onClick={() => setPrintSale(selectedSale)}
              >
                <Printer size={16} /> {tx("printGstInvoice")}
              </button>
            </div>
          </div>
        </div>
      )}

      {printSale && (
        <GstInvoiceModal
          document={{ kind: "sale", record: printSale }}
          store={buildStoreHeaderInfo({
            settings: storeSettings,
            branding: readStoreBranding(tenantId),
            fallbackStoreName: access.tenantName || "Smart Medical Store",
            drugLicenceNumbers: licences
              .filter((l) => {
                const eff = computeEffectiveLicenceStatus(l);
                return eff === "active" || eff === "expiring_soon";
              })
              .map((l) => l.licenceNumber),
          })}
          onClose={() => setPrintSale(null)}
        />
      )}
    </section>
  );
}
