import {
  AlertTriangle,
  Barcode,
  Camera,
  ClipboardList,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useStoreAccess } from "./storeAccessContext";
import {
  canManageDrugLicences,
  canManagePrescriptions,
  canRecallBatch,
  canViewRestrictedRegister,
} from "./permissions";
import {
  addDrugLicence,
  computeEffectiveLicenceStatus,
  DRUG_LICENCE_CATEGORY_LABELS,
  getDrugLicenceAlerts,
  getDrugLicences,
  updateDrugLicence,
  verifyDrugLicencePharmacist,
} from "../database/local/drugLicenceService";
import {
  addPrescription,
  getPrescriptions,
} from "../database/local/prescriptionService";
import {
  buildRestrictedRegisterCsv,
  createGstNote,
  getExpiryAndRecallAlerts,
  getGstNotes,
  getGstSummaryReport,
  getRestrictedRegister,
  lookupByBarcode,
  SCHEDULE_METADATA,
  updateBatchComplianceStatus,
} from "../database/local/complianceService";
import { getMedicines } from "../database/local/medicineService";
import { getSales } from "../database/local/salesService";
import { getPurchases } from "../database/local/purchaseService";
import { getStoreSettings } from "../database/cloud/storeSettings";
import { buildStoreHeaderInfo, readStoreBranding } from "../utils/storeBranding";
import {
  buildEan13BarRects,
  createUsbScannerTracker,
  generateInternalEan13,
  isCameraBarcodeSupported,
  isValidEan13,
} from "../utils/barcode";
import {
  formatGstRatePercent,
  formatPaiseAsInr,
  getIndianFinancialYear,
  parseRupeesToPaise,
} from "../utils/gst";
import { formatIstDateKey } from "../utils/format";
import {
  saveComplianceLang,
  tCompliance,
  type ComplianceLang,
} from "../utils/i18n";
import { COMPLIANCE_DICT } from "../utils/i18nCompliance";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import type { MedicineRecord, PurchaseRecord, SaleRecord } from "../types/domain";
import type {
  BarcodeLookupResult,
  BatchComplianceStatus,
  DrugLicenceCategory,
  DrugLicenceRecord,
  DrugLicenceStatus,
  ExpiryAlertItem,
  GstNoteRecord,
  GstSummaryReport,
  PharmacistVerificationStatus,
  PrescriptionRecord,
  RestrictedRegisterEntry,
} from "../types/complianceTypes";
import GstInvoiceModal, {
  type GstDocumentPayload,
  type GstStoreHeaderInfo,
} from "./GstInvoiceModal";
import "./CompliancePage.css";

type ComplianceTab =
  | "licences"
  | "prescriptions"
  | "register"
  | "gst"
  | "notes"
  | "barcode"
  | "alerts";

const TAB_ORDER: ComplianceTab[] = [
  "licences",
  "prescriptions",
  "register",
  "gst",
  "notes",
  "barcode",
  "alerts",
];

function statusBadgeClass(status: string): string {
  if (status === "active" || status === "ok") return "cp-badge cp-badge-ok";
  if (status === "expiring_soon" || status === "renewal_pending" || status === "warning_90d") {
    return "cp-badge cp-badge-warn";
  }
  if (
    status === "expired" ||
    status === "suspended" ||
    status === "recalled" ||
    status === "critical_30d" ||
    status === "quarantined"
  ) {
    return "cp-badge cp-badge-danger";
  }
  return "cp-badge cp-badge-info";
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = filename;
  window.document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

export interface ComplianceGstNoteSeed {
  noteType: "credit_note" | "debit_note";
  referenceId: string;
  returnId: string;
  reason?: string;
}

export default function CompliancePage({
  initialGstNoteSeed,
  onClearGstNoteSeed,
}: {
  initialGstNoteSeed?: ComplianceGstNoteSeed | null;
  onClearGstNoteSeed?: () => void;
} = {}) {
  const { access } = useStoreAccess();
  const tenantId = access.tenantId ?? "";
  const userId = access.userId ?? "";
  const role = access.role;

  const { lang, tx } = useModuleT(COMPLIANCE_DICT);
  const [activeTab, setActiveTab] = useState<ComplianceTab>("licences");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const formatLicenceCategory = useCallback(
    (category: DrugLicenceCategory): string => {
      switch (category) {
        case "form_20":
          return tx("catForm20");
        case "form_21":
          return tx("catForm21");
        case "form_20B":
          return tx("catForm20B");
        case "form_21B":
          return tx("catForm21B");
        case "form_20F":
          return tx("catForm20F");
        case "form_20G":
          return tx("catForm20G");
        default:
          return tx("catOther");
      }
    },
    [tx],
  );

  const formatComplianceStatus = useCallback(
    (status: string): string => {
      switch (status) {
        case "active":
          return tx("statusActive");
        case "renewal_pending":
          return tx("statusRenewalPending");
        case "suspended":
          return tx("statusSuspended");
        case "surrendered":
          return tx("statusSurrendered");
        case "expired":
          return tx("statusExpired");
        case "expiring_soon":
          return tx("statusExpiringSoon");
        case "unverified":
          return tx("statusUnverified");
        case "manually_verified":
          return tx("statusManuallyVerified");
        case "rejected":
          return tx("statusRejected");
        case "recalled":
          return tx("statusRecalled");
        case "quarantined":
          return tx("statusQuarantined");
        case "warning_90d":
          return tx("statusWarning90d");
        case "critical_30d":
          return tx("statusCritical30d");
        case "ok":
          return tx("statusOk");
        case "pending":
          return tx("statusPending");
        case "completed":
          return tx("statusCompleted");
        case "auto_verified":
          return tx("statusAutoVerified");
        default:
          return status.replace("_", " ");
      }
    },
    [tx],
  );

  const formatScheduleLabel = useCallback(
    (schedule: string, fallback: string): string => {
      switch (schedule) {
        case "OTC":
          return tx("schLabelOtc");
        case "G":
          return tx("schLabelG");
        case "C":
          return tx("schLabelC");
        case "C1":
          return tx("schLabelC1");
        case "H":
          return tx("schLabelH");
        case "H1":
          return tx("schLabelH1");
        case "X":
          return tx("schLabelX");
        default:
          return fallback;
      }
    },
    [tx],
  );

  // Shared records
  const [licences, setLicences] = useState<DrugLicenceRecord[]>([]);
  const [licenceAlertsCount, setLicenceAlertsCount] = useState(0);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [registerEntries, setRegisterEntries] = useState<RestrictedRegisterEntry[]>([]);
  const [registerFilter, setRegisterFilter] = useState<"ALL" | "H" | "H1" | "X">("ALL");
  const [medicines, setMedicines] = useState<MedicineRecord[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [gstNotes, setGstNotes] = useState<GstNoteRecord[]>([]);
  const [gstReport, setGstReport] = useState<GstSummaryReport | null>(null);
  const [expiryAlerts, setExpiryAlerts] = useState<ExpiryAlertItem[]>([]);
  const [storeHeader, setStoreHeader] = useState<GstStoreHeaderInfo>({
    storeName: access.tenantName || tx("fallbackStoreName"),
  });
  const [previewDoc, setPreviewDoc] = useState<GstDocumentPayload | null>(null);

  // Filters
  const [defaultFy] = useState(() => getIndianFinancialYear(Date.now()));
  const [fyFilter, setFyFilter] = useState(defaultFy);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [rxSearch, setRxSearch] = useState("");

  // Drug licence form
  const [licNumber, setLicNumber] = useState("");
  const [licCategory, setLicCategory] = useState<DrugLicenceCategory>("form_20");
  const [licAuthority, setLicAuthority] = useState("");
  const [licState, setLicState] = useState("");
  const [licIssueDate, setLicIssueDate] = useState(() => formatIstDateKey(Date.now()));
  const [licValidUntil, setLicValidUntil] = useState("");
  const [licRetentionDue, setLicRetentionDue] = useState("");
  const [licDocRef, setLicDocRef] = useState("");
  const [licPharmacistName, setLicPharmacistName] = useState("");
  const [licPharmacistReg, setLicPharmacistReg] = useState("");
  const [licPharmacistQual, setLicPharmacistQual] = useState("");
  const [verifyTargetId, setVerifyTargetId] = useState<string | null>(null);
  const [verifyNote, setVerifyNote] = useState("");

  // Prescription form
  const [rxRefNo, setRxRefNo] = useState("");
  const [rxDate, setRxDate] = useState(() => formatIstDateKey(Date.now()));
  const [rxDoctor, setRxDoctor] = useState("");
  const [rxDoctorReg, setRxDoctorReg] = useState("");
  const [rxDoctorAddr, setRxDoctorAddr] = useState("");
  const [rxPatient, setRxPatient] = useState("");
  const [rxPatientAddr, setRxPatientAddr] = useState("");
  const [rxDuplicate, setRxDuplicate] = useState(false);
  const [rxDocRef, setRxDocRef] = useState("");
  const [rxDraftItems, setRxDraftItems] = useState<
    Array<{ medicineId: string; prescribedQuantity: number }>
  >([{ medicineId: "", prescribedQuantity: 1 }]);

  // Credit/Debit note form
  const [noteType, setNoteType] = useState<"credit_note" | "debit_note">("credit_note");
  const [noteInvoiceId, setNoteInvoiceId] = useState("");
  const [noteReturnId, setNoteReturnId] = useState("");
  const [noteReason, setNoteReason] = useState("");
  const [noteTaxableRupees, setNoteTaxableRupees] = useState("");
  const [noteRateBps, setNoteRateBps] = useState(500);

  // Barcode & scanner
  const [barcodeQuery, setBarcodeQuery] = useState("");
  const [barcodeResult, setBarcodeResult] = useState<BarcodeLookupResult | null>(null);
  const [barcodeSearched, setBarcodeSearched] = useState(false);
  const [selectedMedForBarcode, setSelectedMedForBarcode] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraMessage, setCameraMessage] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const canEditLicences = canManageDrugLicences(role);
  const canEditRx = canManagePrescriptions(role);
  const canSeeRegister = canViewRestrictedRegister(role);
  const canChangeBatchStatus = canRecallBatch(role);
  const canIssueGstNotes =
    role === "owner" || role === "manager" || role === "pharmacist";

  useEffect(() => {
    if (!initialGstNoteSeed) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setActiveTab("notes");
      setNoteType(initialGstNoteSeed.noteType);
      setNoteInvoiceId(initialGstNoteSeed.referenceId);
      setNoteReturnId(initialGstNoteSeed.returnId);
      if (initialGstNoteSeed.reason) {
        setNoteReason(initialGstNoteSeed.reason);
      }
      onClearGstNoteSeed?.();
    });
    return () => {
      cancelled = true;
    };
  }, [initialGstNoteSeed, onClearGstNoteSeed]);

  const refreshData = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setError("");
    try {
      const [licRows, licAlerts, rxRows, medRows, saleRows, purRows, noteRows, report, alerts] =
        await Promise.all([
          getDrugLicences(tenantId),
          getDrugLicenceAlerts(tenantId),
          getPrescriptions(tenantId),
          getMedicines(tenantId),
          getSales(tenantId),
          getPurchases(tenantId),
          getGstNotes(tenantId),
          getGstSummaryReport(tenantId, {
            financialYear: fyFilter || undefined,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          }),
          getExpiryAndRecallAlerts(tenantId),
        ]);
      setLicences(licRows);
      setLicenceAlertsCount(licAlerts.length);
      setPrescriptions(rxRows);
      setMedicines(medRows);
      setSales(saleRows);
      setPurchases(purRows);
      setGstNotes(noteRows);
      setGstReport(report);
      setExpiryAlerts(alerts);

      if (canSeeRegister) {
        const regRows = await getRestrictedRegister(
          tenantId,
          registerFilter === "ALL" ? undefined : registerFilter,
        );
        setRegisterEntries(regRows);
      } else {
        setRegisterEntries([]);
      }

      const activeLicNos = licRows
        .filter((l) => computeEffectiveLicenceStatus(l) === "active")
        .map((l) => l.licenceNumber);
      setStoreHeader((prev) => ({
        ...prev,
        storeName: access.tenantName || prev.storeName,
        drugLicenceNumbers: activeLicNos,
      }));
    } catch (err) {
      setError(logAndLocalizeError("CompliancePage.load", err, lang, tx("errLoadRecords")));
    } finally {
      setLoading(false);
    }
  }, [access.tenantName, canSeeRegister, fromDate, fyFilter, lang, registerFilter, tenantId, toDate, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void refreshData();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refreshData]);

  useEffect(() => {
    if (!tenantId) return;
    let cancelled = false;
    (async () => {
      const localBranding = readStoreBranding(tenantId);
      if (!cancelled && localBranding) {
        setStoreHeader((prev) =>
          buildStoreHeaderInfo({
            branding: localBranding,
            fallbackStoreName: prev.storeName,
            drugLicenceNumbers: prev.drugLicenceNumbers,
          }),
        );
      }
      try {
        const settings = await getStoreSettings(tenantId);
        if (!cancelled && settings) {
          setStoreHeader((prev) =>
            buildStoreHeaderInfo({
              settings,
              branding: readStoreBranding(tenantId),
              fallbackStoreName: prev.storeName,
              drugLicenceNumbers: prev.drugLicenceNumbers,
            }),
          );
        }
      } catch {
        // Offline mode gracefully keeps local header info.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const runBarcodeLookup = useCallback(
    async (code: string) => {
      if (!tenantId) return;
      const trimmed = code.trim();
      if (!trimmed) return;
      setBarcodeQuery(trimmed);
      setBarcodeSearched(true);
      setError("");
      try {
        const result = await lookupByBarcode(tenantId, trimmed);
        setBarcodeResult(result);
      } catch (err) {
        setError(logAndLocalizeError("CompliancePage.barcode", err, lang, tx("errBarcodeLookup")));
      }
    },
    [lang, tenantId, tx],
  );

  // USB HID barcode scanner burst listener active when on Barcode tab
  useEffect(() => {
    if (activeTab !== "barcode") return;
    const tracker = createUsbScannerTracker((scanned) => {
      void runBarcodeLookup(scanned);
    });
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      tracker.handleKeyDown(event.key);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeTab, runBarcodeLookup]);

  function handleLangSwitch(next: ComplianceLang) {
    saveComplianceLang(next);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const idx = TAB_ORDER.indexOf(activeTab);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setActiveTab(TAB_ORDER[(idx + 1) % TAB_ORDER.length]);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveTab(TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length]);
    }
  }

  async function handleAddLicence(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      await addDrugLicence({
        tenantId,
        licenceNumber: licNumber,
        category: licCategory,
        issuingAuthority: licAuthority,
        state: licState,
        issueDate: licIssueDate,
        validUntil: licValidUntil || undefined,
        retentionFeeDueDate: licRetentionDue || undefined,
        documentRef: licDocRef || undefined,
        pharmacistName: licPharmacistName || undefined,
        pharmacistRegNo: licPharmacistReg || undefined,
        pharmacistQualification: licPharmacistQual || undefined,
        createdBy: userId,
      });
      setLicNumber("");
      setLicAuthority("");
      setLicState("");
      setLicValidUntil("");
      setLicRetentionDue("");
      setLicDocRef("");
      setLicPharmacistName("");
      setLicPharmacistReg("");
      setLicPharmacistQual("");
      setNotice(tx("noticeLicenceSaved"));
      await refreshData();
    } catch (err) {
      setError(logAndLocalizeError("CompliancePage.addLicence", err, lang, tx("errAddLicence")));
    }
  }

  async function handleLicenceStatusChange(
    licenceId: string,
    status: DrugLicenceStatus,
  ) {
    setError("");
    setNotice("");
    try {
      await updateDrugLicence(tenantId, licenceId, { status, updatedBy: userId });
      setNotice(
        tx("noticeLicenceStatusUpdated", {
          status: formatComplianceStatus(status),
        }),
      );
      await refreshData();
    } catch (err) {
      setError(logAndLocalizeError("CompliancePage.updateLicenceStatus", err, lang, tx("errUpdateLicenceStatus")));
    }
  }

  async function handleVerifyPharmacist(
    licenceId: string,
    verificationStatus: PharmacistVerificationStatus,
  ) {
    setError("");
    setNotice("");
    try {
      await verifyDrugLicencePharmacist(
        tenantId,
        licenceId,
        verificationStatus,
        verifyNote,
        userId,
      );
      setVerifyTargetId(null);
      setVerifyNote("");
      setNotice(
        tx("noticePharmacistVerified", {
          status: formatComplianceStatus(verificationStatus),
        }),
      );
      await refreshData();
    } catch (err) {
      setError(logAndLocalizeError("CompliancePage.verifyPharmacist", err, lang, tx("errVerifyPharmacist")));
    }
  }

  async function handleAddPrescription(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      const items = rxDraftItems
        .filter((item) => item.medicineId)
        .map((item) => {
          const med = medicines.find((m) => m.id === item.medicineId);
          return {
            medicineId: item.medicineId,
            medicineName: med?.name ?? tx("fallbackMedicineName"),
            prescribedQuantity: item.prescribedQuantity,
          };
        });
      await addPrescription({
        tenantId,
        referenceNumber: rxRefNo,
        prescriptionDate: rxDate,
        doctorName: rxDoctor,
        doctorRegistrationNo: rxDoctorReg || undefined,
        doctorAddress: rxDoctorAddr || undefined,
        patientName: rxPatient,
        patientAddress: rxPatientAddr || undefined,
        items,
        isDuplicateRetained: rxDuplicate,
        documentRef: rxDocRef || undefined,
        createdBy: userId,
      });
      setRxRefNo("");
      setRxDoctor("");
      setRxDoctorReg("");
      setRxDoctorAddr("");
      setRxPatient("");
      setRxPatientAddr("");
      setRxDuplicate(false);
      setRxDocRef("");
      setRxDraftItems([{ medicineId: "", prescribedQuantity: 1 }]);
      setNotice(tx("noticeRxSaved"));
      await refreshData();
    } catch (err) {
      setError(logAndLocalizeError("CompliancePage.addRx", err, lang, tx("errAddRx")));
    }
  }

  async function handleCreateNote(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      const taxablePaise = parseRupeesToPaise(noteTaxableRupees || "");
      if (taxablePaise === null || taxablePaise <= 0) {
        throw new Error(tx("errInvalidTaxable"));
      }
      const sourceRecord =
        noteType === "credit_note"
          ? sales.find((s) => s.id === noteInvoiceId)
          : purchases.find((p) => p.id === noteInvoiceId);
      if (!sourceRecord) {
        throw new Error(tx("errSelectOriginalInvoice"));
      }
      const supplyType = sourceRecord.supplyType ?? "intra_state";
      const totalTax = Math.round((taxablePaise * noteRateBps) / 10000);
      const cgstPaise = supplyType === "inter_state" ? 0 : Math.floor(totalTax / 2);
      const sgstPaise = supplyType === "inter_state" ? 0 : totalTax - cgstPaise;
      const igstPaise = supplyType === "inter_state" ? totalTax : 0;

      const created = await createGstNote({
        tenantId,
        noteType,
        noteDate: formatIstDateKey(Date.now()),
        referenceType: noteType === "credit_note" ? "sale" : "purchase",
        referenceId: sourceRecord.id,
        referenceInvoiceNumber: sourceRecord.invoiceNumber,
        partyType: noteType === "credit_note" ? "customer" : "supplier",
        partyId:
          noteType === "credit_note"
            ? (sourceRecord as SaleRecord).customerId
            : (sourceRecord as PurchaseRecord).supplierId,
        partyName:
          noteType === "credit_note"
            ? (sourceRecord as SaleRecord).customerName
            : (sourceRecord as PurchaseRecord).supplierName,
        partyGstin:
          noteType === "credit_note"
            ? (sourceRecord as SaleRecord).customerGstin
            : (sourceRecord as PurchaseRecord).supplierGstin,
        supplyType,
        taxableValuePaise: taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        returnId: noteReturnId.trim() || undefined,
        reason: noteReason || tx("defaultNoteReason"),
        createdBy: userId,
      });
      setNoteReason("");
      setNoteReturnId("");
      setNoteTaxableRupees("");
      setNotice(tx("noticeNoteCreated", { noteNumber: created.noteNumber }));
      await refreshData();
    } catch (err) {
      setError(logAndLocalizeError("CompliancePage.createNote", err, lang, tx("errCreateNote")));
    }
  }

  async function handleStartCameraScan() {
    setCameraMessage("");
    if (!isCameraBarcodeSupported()) {
      setCameraMessage(tx("camUnsupported"));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setCameraActive(true);
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      const DetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
        }
      ).BarcodeDetector;
      if (!DetectorCtor) {
        stopCamera();
        setCameraMessage(tx("camNoDetector"));
        return;
      }
      const detector = new DetectorCtor({
        formats: ["ean_13", "ean_8", "code_128", "qr_code"],
      });
      const timer = window.setInterval(async () => {
        if (!videoRef.current || !streamRef.current) {
          window.clearInterval(timer);
          return;
        }
        try {
          const hits = await detector.detect(videoRef.current);
          const value = hits.find((h) => h.rawValue)?.rawValue;
          if (value) {
            window.clearInterval(timer);
            stopCamera();
            await runBarcodeLookup(value);
          }
        } catch {
          // Wait for next video frame.
        }
      }, 450);
    } catch {
      stopCamera();
      setCameraMessage(tx("camDenied"));
    }
  }

  async function handleBatchStatusUpdate(
    batchId: string,
    status: BatchComplianceStatus,
  ) {
    const defaultReason =
      status === "recalled"
        ? tx("batchReasonRecalled")
        : status === "quarantined"
          ? tx("batchReasonQuarantined")
          : tx("batchReasonActive");
    setError("");
    setNotice("");
    try {
      await updateBatchComplianceStatus(
        tenantId,
        batchId,
        status,
        defaultReason,
        userId,
      );
      setNotice(
        tx("noticeBatchStatus", { status: formatComplianceStatus(status) }),
      );
      await refreshData();
    } catch (err) {
      setError(logAndLocalizeError("CompliancePage.batchStatus", err, lang, tx("errBatchStatus")));
    }
  }

  const filteredPrescriptions = useMemo(() => {
    const q = rxSearch.trim().toLowerCase();
    if (!q) return prescriptions;
    return prescriptions.filter(
      (rx) =>
        rx.referenceNumber.toLowerCase().includes(q) ||
        rx.doctorName.toLowerCase().includes(q) ||
        rx.patientName.toLowerCase().includes(q) ||
        rx.items.some((i) => i.medicineName.toLowerCase().includes(q)),
    );
  }, [prescriptions, rxSearch]);

  const barcodePreviewCode = useMemo(() => {
    const med = medicines.find((m) => m.id === selectedMedForBarcode);
    if (!med) return "";
    if (med.barcode && isValidEan13(med.barcode)) return med.barcode;
    return generateInternalEan13(med.id);
  }, [medicines, selectedMedForBarcode]);

  const barcodeRects = useMemo(() => {
    if (!barcodePreviewCode || !isValidEan13(barcodePreviewCode)) return [];
    return buildEan13BarRects(barcodePreviewCode);
  }, [barcodePreviewCode]);

  const fyOptions = useMemo(() => {
    const currentStart = Number(defaultFy.slice(0, 4));
    return [currentStart + 1, currentStart, currentStart - 1, currentStart - 2].map(
      (y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`,
    );
  }, [defaultFy]);

  return (
    <section className="cp-page">
      <div className="cp-header">
        <div>
          <div className="rl-eyebrow">{tx("eyebrow")}</div>
          <h1>{tCompliance("complianceTitle", lang)}</h1>
          <p>{tCompliance("complianceSubtitle", lang)}</p>
        </div>

        <div className="cp-header-actions">
          <div className="cp-lang-switch" role="group" aria-label={tx("ariaLangToggle")}>
            <button
              type="button"
              className={lang === "en" ? "active" : ""}
              onClick={() => handleLangSwitch("en")}
            >
              EN
            </button>
            <button
              type="button"
              className={lang === "hi" ? "active" : ""}
              onClick={() => handleLangSwitch("hi")}
            >
              हिं
            </button>
          </div>
          <button
            type="button"
            className="rl-button rl-button-secondary"
            onClick={() => void refreshData()}
            disabled={loading}
          >
            <RefreshCw size={15} />
            {tx("refresh")}
          </button>
        </div>
      </div>

      <div className="cp-banner">
        <ShieldAlert size={16} />
        <span>{tCompliance("statutoryNote", lang)}</span>
      </div>

      {error && <div className="rl-alert rl-alert-error">{error}</div>}
      {notice && <div className="rl-alert rl-alert-success">{notice}</div>}

      <div className="rl-stat-grid">
        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-green">
            <FileCheck2 size={18} />
          </span>
          <span className="rl-stat-label">
            {tx("statDrugLicences", { count: licenceAlertsCount })}
          </span>
          <strong>{licences.length}</strong>
        </div>
        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-blue">
            <ClipboardList size={18} />
          </span>
          <span className="rl-stat-label">{tx("statPrescriptions")}</span>
          <strong>{prescriptions.length}</strong>
        </div>
        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-purple">
            <FileSpreadsheet size={18} />
          </span>
          <span className="rl-stat-label">
            {(gstReport?.netPayableTaxPaise ?? 0) < 0
              ? tx("statItcCarryForward")
              : `${tCompliance("netGst", lang)} (${fyFilter})`}
          </span>
          <strong>
            {formatPaiseAsInr(Math.abs(gstReport?.netPayableTaxPaise ?? 0))}
          </strong>
        </div>
        <div className="rl-stat-card">
          <span className="rl-stat-icon rl-stat-orange">
            <AlertTriangle size={18} />
          </span>
          <span className="rl-stat-label">{tCompliance("expiryAlerts", lang)}</span>
          <strong>{expiryAlerts.length}</strong>
        </div>
      </div>

      <div
        className="cp-tabs"
        role="tablist"
        aria-label={tx("ariaComplianceSections")}
        onKeyDown={handleTabKeyDown}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "licences"}
          className={`cp-tab ${activeTab === "licences" ? "active" : ""}`}
          onClick={() => setActiveTab("licences")}
        >
          <FileCheck2 size={15} />
          {tCompliance("tabLicences", lang)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "prescriptions"}
          className={`cp-tab ${activeTab === "prescriptions" ? "active" : ""}`}
          onClick={() => setActiveTab("prescriptions")}
        >
          <ClipboardList size={15} />
          {tCompliance("tabPrescriptions", lang)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "register"}
          className={`cp-tab ${activeTab === "register" ? "active" : ""}`}
          onClick={() => setActiveTab("register")}
        >
          <FileText size={15} />
          {tCompliance("tabRegister", lang)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "gst"}
          className={`cp-tab ${activeTab === "gst" ? "active" : ""}`}
          onClick={() => setActiveTab("gst")}
        >
          <FileSpreadsheet size={15} />
          {tCompliance("tabGst", lang)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "notes"}
          className={`cp-tab ${activeTab === "notes" ? "active" : ""}`}
          onClick={() => setActiveTab("notes")}
        >
          <FileText size={15} />
          {tCompliance("tabNotes", lang)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "barcode"}
          className={`cp-tab ${activeTab === "barcode" ? "active" : ""}`}
          onClick={() => setActiveTab("barcode")}
        >
          <Barcode size={15} />
          {tCompliance("tabBarcode", lang)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "alerts"}
          className={`cp-tab ${activeTab === "alerts" ? "active" : ""}`}
          onClick={() => setActiveTab("alerts")}
        >
          <AlertTriangle size={15} />
          {tCompliance("tabAlerts", lang)}
        </button>
      </div>

      {/* TAB 1: DRUG LICENCES */}
      {activeTab === "licences" && (
        <div className={canEditLicences ? "rl-layout" : ""}>
          {canEditLicences && (
            <article className="rl-card">
              <div className="rl-card-heading">
                <div className="rl-icon-box">
                  <FileCheck2 size={18} />
                </div>
                <div>
                  <h2>{tCompliance("addLicence", lang)}</h2>
                  <p>{tx("licenceFormSub")}</p>
                </div>
              </div>
              <form className="rl-form" onSubmit={handleAddLicence}>
                <label className="rl-field">
                  <span>{tCompliance("licenceNumber", lang)} *</span>
                  <input
                    required
                    value={licNumber}
                    onChange={(e) => setLicNumber(e.target.value)}
                    placeholder={tx("placeholderLicNo")}
                  />
                </label>
                <label className="rl-field">
                  <span>{tCompliance("category", lang)}</span>
                  <select
                    value={licCategory}
                    onChange={(e) => setLicCategory(e.target.value as DrugLicenceCategory)}
                  >
                    {Object.keys(DRUG_LICENCE_CATEGORY_LABELS).map((k) => (
                      <option key={k} value={k}>
                        {formatLicenceCategory(k as DrugLicenceCategory)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="rl-two-columns">
                  <label className="rl-field">
                    <span>{tCompliance("issuingAuthority", lang)} *</span>
                    <input
                      required
                      value={licAuthority}
                      onChange={(e) => setLicAuthority(e.target.value)}
                      placeholder={tx("placeholderAuthority")}
                    />
                  </label>
                  <label className="rl-field">
                    <span>{tx("labelState")} *</span>
                    <input
                      required
                      value={licState}
                      onChange={(e) => setLicState(e.target.value)}
                      placeholder={tx("placeholderState")}
                    />
                  </label>
                </div>
                <div className="rl-two-columns">
                  <label className="rl-field">
                    <span>{tx("labelIssueDate")} *</span>
                    <input
                      type="date"
                      required
                      value={licIssueDate}
                      onChange={(e) => setLicIssueDate(e.target.value)}
                    />
                  </label>
                  <label className="rl-field">
                    <span>{tCompliance("validUntil", lang)}</span>
                    <input
                      type="date"
                      value={licValidUntil}
                      onChange={(e) => setLicValidUntil(e.target.value)}
                    />
                  </label>
                </div>
                <div className="rl-two-columns">
                  <label className="rl-field">
                    <span>{tCompliance("retentionDue", lang)}</span>
                    <input
                      type="date"
                      value={licRetentionDue}
                      onChange={(e) => setLicRetentionDue(e.target.value)}
                    />
                  </label>
                  <label className="rl-field">
                    <span>{tx("labelDocRef")}</span>
                    <input
                      value={licDocRef}
                      onChange={(e) => setLicDocRef(e.target.value)}
                      placeholder={tx("placeholderDocRef")}
                    />
                  </label>
                </div>
                <div className="rl-two-columns">
                  <label className="rl-field">
                    <span>{tx("labelRegPharmacist")}</span>
                    <input
                      value={licPharmacistName}
                      onChange={(e) => setLicPharmacistName(e.target.value)}
                    />
                  </label>
                  <label className="rl-field">
                    <span>{tx("labelPharmacistRegNo")}</span>
                    <input
                      value={licPharmacistReg}
                      onChange={(e) => setLicPharmacistReg(e.target.value)}
                    />
                  </label>
                </div>
                <label className="rl-field">
                  <span>{tx("labelPharmacistQual")}</span>
                  <input
                    value={licPharmacistQual}
                    onChange={(e) => setLicPharmacistQual(e.target.value)}
                    placeholder={tx("placeholderPharmacistQual")}
                  />
                </label>
                <button type="submit" className="rl-button rl-button-primary rl-full-button">
                  {tx("btnSaveLicence")}
                </button>
              </form>
            </article>
          )}

          <article className="rl-card">
            <div className="rl-card-heading">
              <div className="rl-icon-box">
                <FileCheck2 size={18} />
              </div>
              <div>
                <h2>{tx("registeredLicencesTitle")}</h2>
                <p>{tx("registeredLicencesSub")}</p>
              </div>
            </div>
            {licences.length === 0 ? (
              <div className="rl-empty">{tCompliance("noRecords", lang)}</div>
            ) : (
              <div className="rl-table-wrap">
                <table className="rl-table">
                  <thead>
                    <tr>
                      <th>{tx("thLicenceNo")}</th>
                      <th>{tx("thCategory")}</th>
                      <th>{tx("thAuthorityState")}</th>
                      <th>{tx("thValidityRetention")}</th>
                      <th>{tx("thPharmacistVerif")}</th>
                      <th>{tx("thStatus")}</th>
                      {canEditLicences && <th>{tx("thActions")}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {licences.map((lic) => {
                      const effective = computeEffectiveLicenceStatus(lic);
                      const vStatus = lic.pharmacistVerificationStatus ?? "unverified";
                      return (
                        <tr key={lic.id}>
                          <td>
                            <strong>{lic.licenceNumber}</strong>
                            {lic.documentRef && <div><small>{lic.documentRef}</small></div>}
                          </td>
                          <td>{formatLicenceCategory(lic.category)}</td>
                          <td>
                            {lic.issuingAuthority}
                            <div><small>{lic.state}</small></div>
                          </td>
                          <td>
                            {lic.validUntil || "—"}
                            {lic.retentionFeeDueDate && (
                              <div><small>{tx("retentionPrefix", { date: lic.retentionFeeDueDate })}</small></div>
                            )}
                          </td>
                          <td>
                            <div>{lic.pharmacistName || "—"}{lic.pharmacistRegNo ? ` (${lic.pharmacistRegNo})` : ""}</div>
                            <span
                              className={
                                vStatus === "manually_verified"
                                  ? "cp-badge cp-badge-ok"
                                  : vStatus === "rejected"
                                    ? "cp-badge cp-badge-danger"
                                    : "cp-badge cp-badge-warn"
                              }
                            >
                              {formatComplianceStatus(vStatus)}
                            </span>
                            {lic.pharmacistQualification && (
                              <div><small>{lic.pharmacistQualification}</small></div>
                            )}
                          </td>
                          <td>
                            <span className={statusBadgeClass(effective)}>
                              {formatComplianceStatus(effective)}
                            </span>
                          </td>
                          {canEditLicences && (
                            <td>
                              <select
                                aria-label={tx("ariaUpdateLicenceStatus", { licenceNumber: lic.licenceNumber })}
                                value={lic.status}
                                onChange={(e) =>
                                  void handleLicenceStatusChange(
                                    lic.id,
                                    e.target.value as DrugLicenceStatus,
                                  )
                                }
                              >
                                <option value="active">{tx("statusActive")}</option>
                                <option value="renewal_pending">{tx("statusRenewalPending")}</option>
                                <option value="suspended">{tx("statusSuspended")}</option>
                                <option value="surrendered">{tx("statusSurrendered")}</option>
                              </select>
                              {lic.pharmacistRegNo && (
                                <div style={{ marginTop: 6 }}>
                                  {verifyTargetId === lic.id ? (
                                    <div style={{ display: "grid", gap: 4 }}>
                                      <input
                                        aria-label={tx("placeholderVerifyNote")}
                                        value={verifyNote}
                                        onChange={(e) => setVerifyNote(e.target.value)}
                                        placeholder={tx("placeholderVerifyNote")}
                                      />
                                      <div style={{ display: "flex", gap: 4 }}>
                                        <button
                                          type="button"
                                          className="rl-button rl-button-primary"
                                          onClick={() =>
                                            void handleVerifyPharmacist(lic.id, "manually_verified")
                                          }
                                        >
                                          {tx("btnVerify")}
                                        </button>
                                        <button
                                          type="button"
                                          className="rl-button rl-button-secondary"
                                          onClick={() =>
                                            void handleVerifyPharmacist(lic.id, "rejected")
                                          }
                                        >
                                          {tx("btnReject")}
                                        </button>
                                        <button
                                          type="button"
                                          className="rl-button rl-button-secondary"
                                          onClick={() => {
                                            setVerifyTargetId(null);
                                            setVerifyNote("");
                                          }}
                                        >
                                          {tx("btnCancel")}
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      className="rl-button rl-button-secondary"
                                      onClick={() => {
                                        setVerifyTargetId(lic.id);
                                        setVerifyNote(lic.pharmacistVerificationNote || "");
                                      }}
                                    >
                                      {tx("btnManualVerify")}
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </div>
      )}

      {/* TAB 2: PRESCRIPTIONS */}
      {activeTab === "prescriptions" && (
        <div className={canEditRx ? "rl-layout" : ""}>
          {canEditRx && (
            <article className="rl-card">
              <div className="rl-card-heading">
                <div className="rl-icon-box">
                  <ClipboardList size={18} />
                </div>
                <div>
                  <h2>{tCompliance("addPrescription", lang)}</h2>
                  <p>{tx("rxFormSub")}</p>
                </div>
              </div>
              <form className="rl-form" onSubmit={handleAddPrescription}>
                <div className="rl-two-columns">
                  <label className="rl-field">
                    <span>{tCompliance("rxReference", lang)} *</span>
                    <input
                      required
                      value={rxRefNo}
                      onChange={(e) => setRxRefNo(e.target.value)}
                      placeholder={tx("placeholderRxRef")}
                    />
                  </label>
                  <label className="rl-field">
                    <span>{tx("labelDate")} *</span>
                    <input
                      type="date"
                      required
                      value={rxDate}
                      onChange={(e) => setRxDate(e.target.value)}
                    />
                  </label>
                </div>
                <div className="rl-two-columns">
                  <label className="rl-field">
                    <span>{tCompliance("doctorName", lang)} *</span>
                    <input
                      required
                      value={rxDoctor}
                      onChange={(e) => setRxDoctor(e.target.value)}
                      placeholder={tx("placeholderDoctor")}
                    />
                  </label>
                  <label className="rl-field">
                    <span>{tx("labelDoctorRegNo")}</span>
                    <input
                      value={rxDoctorReg}
                      onChange={(e) => setRxDoctorReg(e.target.value)}
                      placeholder={tx("placeholderDoctorRegNo")}
                    />
                  </label>
                </div>
                <label className="rl-field">
                  <span>{tx("labelDoctorAddr")}</span>
                  <input
                    value={rxDoctorAddr}
                    onChange={(e) => setRxDoctorAddr(e.target.value)}
                  />
                </label>
                <div className="rl-two-columns">
                  <label className="rl-field">
                    <span>{tCompliance("patientName", lang)} *</span>
                    <input
                      required
                      value={rxPatient}
                      onChange={(e) => setRxPatient(e.target.value)}
                    />
                  </label>
                  <label className="rl-field">
                    <span>{tx("labelDocRefShort")}</span>
                    <input
                      value={rxDocRef}
                      onChange={(e) => setRxDocRef(e.target.value)}
                      placeholder={tx("placeholderScanRef")}
                    />
                  </label>
                </div>
                <label className="rl-field">
                  <span>{tx("labelPatientAddr")}</span>
                  <input
                    value={rxPatientAddr}
                    onChange={(e) => setRxPatientAddr(e.target.value)}
                  />
                </label>

                <div className="rl-field">
                  <span>{tx("labelPrescribedMeds")}</span>
                  <div className="cp-rx-items">
                    {rxDraftItems.map((row, idx) => (
                      <div key={idx} className="cp-rx-row">
                        <select
                          aria-label={tx("labelSelectMedicine")}
                          required
                          value={row.medicineId}
                          onChange={(e) => {
                            const next = [...rxDraftItems];
                            next[idx] = { ...row, medicineId: e.target.value };
                            setRxDraftItems(next);
                          }}
                        >
                          <option value="">{tx("optSelectMedicine")}</option>
                          {medicines.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} [{m.schedule ?? "OTC"}]
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label={tx("thQty")}
                          type="number"
                          min={1}
                          required
                          value={row.prescribedQuantity}
                          onChange={(e) => {
                            const next = [...rxDraftItems];
                            next[idx] = {
                              ...row,
                              prescribedQuantity: Math.max(1, Number(e.target.value) || 1),
                            };
                            setRxDraftItems(next);
                          }}
                        />
                        <button
                          type="button"
                          className="rl-button rl-button-secondary cp-btn-sm"
                          aria-label={tx("ariaRemoveItem")}
                          disabled={rxDraftItems.length === 1}
                          onClick={() =>
                            setRxDraftItems(rxDraftItems.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="rl-button rl-button-secondary cp-btn-sm"
                      onClick={() =>
                        setRxDraftItems([
                          ...rxDraftItems,
                          { medicineId: "", prescribedQuantity: 1 },
                        ])
                      }
                    >
                      {tx("btnAddAnotherMed")}
                    </button>
                  </div>
                </div>

                <label className="rl-check">
                  <input
                    type="checkbox"
                    checked={rxDuplicate}
                    onChange={(e) => setRxDuplicate(e.target.checked)}
                  />
                  {tx("chkDuplicateRetained")}
                </label>

                <button type="submit" className="rl-button rl-button-primary rl-full-button">
                  {tx("btnSaveRx")}
                </button>
              </form>
            </article>
          )}

          <article className="rl-card">
            <div className="rl-card-heading rl-history-heading">
              <div>
                <h2>{tx("recordedRxTitle")}</h2>
                <p>{tx("recordedRxSub")}</p>
              </div>
              <label className="rl-search">
                <Search size={14} />
                <input
                  value={rxSearch}
                  onChange={(e) => setRxSearch(e.target.value)}
                  placeholder={tx("placeholderRxSearch")}
                />
              </label>
            </div>
            {filteredPrescriptions.length === 0 ? (
              <div className="rl-empty">{tCompliance("noRecords", lang)}</div>
            ) : (
              <div className="rl-table-wrap">
                <table className="rl-table">
                  <thead>
                    <tr>
                      <th>{tx("thRefNo")}</th>
                      <th>{tx("thDate")}</th>
                      <th>{tx("thDoctor")}</th>
                      <th>{tx("thPatient")}</th>
                      <th>{tx("thMedicines")}</th>
                      <th>{tx("thDupCopy")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPrescriptions.map((rx) => (
                      <tr key={rx.id}>
                        <td><strong>{rx.referenceNumber}</strong></td>
                        <td>{rx.prescriptionDate}</td>
                        <td>{rx.doctorName}</td>
                        <td>{rx.patientName}</td>
                        <td>
                          {rx.items.map((i) => `${i.medicineName} ×${i.prescribedQuantity}`).join(", ")}
                        </td>
                        <td>
                          <span className={rx.isDuplicateRetained ? "cp-badge cp-badge-ok" : "cp-badge cp-badge-info"}>
                            {rx.isDuplicateRetained ? tx("badgeRetained") : tx("badgeSingle")}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </div>
      )}

      {/* TAB 3: RESTRICTED REGISTER */}
      {activeTab === "register" && (
        <article className="rl-card">
          <div className="cp-toolbar">
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>{tx("registerTitle")}</h2>
              <small style={{ color: "var(--text-secondary)" }}>
                {tx("registerSub")}
              </small>
            </div>
            <div className="cp-filter-group">
              <select
                aria-label={tx("ariaFilterSchedule")}
                value={registerFilter}
                onChange={(e) =>
                  setRegisterFilter(e.target.value as "ALL" | "H" | "H1" | "X")
                }
              >
                <option value="ALL">{tx("optAllSchedules")}</option>
                <option value="H">{tx("optSchH")}</option>
                <option value="H1">{tx("optSchH1")}</option>
                <option value="X">{tx("optSchX")}</option>
              </select>
              {canSeeRegister && (
                <button
                  type="button"
                  className="rl-button rl-button-secondary cp-btn-sm"
                  disabled={registerEntries.length === 0}
                  onClick={() =>
                    downloadTextFile(
                      `restricted-register-${registerFilter.toLowerCase()}.csv`,
                      buildRestrictedRegisterCsv(registerEntries),
                      "text/csv;charset=utf-8",
                    )
                  }
                >
                  <Download size={14} />
                  {tCompliance("exportCsv", lang)}
                </button>
              )}
            </div>
          </div>

          {!canSeeRegister ? (
            <div className="rl-empty">{tx("registerRoleRequired")}</div>
          ) : registerEntries.length === 0 ? (
            <div className="rl-empty">{tCompliance("noRecords", lang)}</div>
          ) : (
            <div className="rl-table-wrap">
              <table className="rl-table">
                <thead>
                  <tr>
                    <th>{tx("thSerial")}</th>
                    <th>{tx("thSch")}</th>
                    <th>{tx("thDateInv")}</th>
                    <th>{tx("thPrescriber")}</th>
                    <th>{tx("thPatient")}</th>
                    <th>{tx("thMedBatch")}</th>
                    <th>{tx("thQty")}</th>
                    <th>{tx("thRxRef")}</th>
                    <th>{tx("thRetainUntil")}</th>
                  </tr>
                </thead>
                <tbody>
                  {registerEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.serialNumber}</td>
                      <td>
                        <span className={entry.schedule === "X" ? "cp-badge cp-badge-danger" : "cp-badge cp-badge-warn"}>
                          {entry.schedule}
                        </span>
                      </td>
                      <td>
                        {entry.saleDate}
                        <div><small>{entry.invoiceNumber}</small></div>
                      </td>
                      <td>{entry.doctorName}</td>
                      <td>{entry.patientName}</td>
                      <td>
                        {entry.medicineName}
                        <div><small>{entry.batchNumber} ({String(entry.expiryMonth).padStart(2, "0")}/{entry.expiryYear})</small></div>
                      </td>
                      <td>{entry.quantitySupplied}</td>
                      <td>{entry.prescriptionReference || "—"}</td>
                      <td>{entry.retentionUntilDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      )}

      {/* TAB 4: GST REPORTS */}
      {activeTab === "gst" && (
        <div>
          <article className="rl-card">
            <div className="cp-toolbar">
              <div>
                <h2 style={{ margin: 0, fontSize: 16 }}>{tCompliance("gstSummary", lang)}</h2>
                <small style={{ color: "var(--text-secondary)" }}>
                  {tx("gstReportSub")}
                </small>
              </div>
              <div className="cp-filter-group">
                <select
                  aria-label={tx("ariaFinancialYear")}
                  value={fyFilter}
                  onChange={(e) => setFyFilter(e.target.value)}
                >
                  <option value="">{tx("optAllFys")}</option>
                  {fyOptions.map((fy) => (
                    <option key={fy} value={fy}>
                      {tx("optFyLabel", { fy })}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  aria-label={tx("ariaFromDate")}
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
                <input
                  type="date"
                  aria-label={tx("ariaToDate")}
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </div>
            </div>

            {gstReport && (
              <>
                <div className="rl-stat-grid">
                  <div className="rl-stat-card">
                    <span className="rl-stat-label">
                      {tCompliance("outputGst", lang)} {tx("invCountLabel", { count: gstReport.salesCount })}
                    </span>
                    <strong>{formatPaiseAsInr(gstReport.outputTaxPaise)}</strong>
                    <small>{tx("taxableLabel", { amount: formatPaiseAsInr(gstReport.outputTaxablePaise) })}</small>
                  </div>
                  <div className="rl-stat-card">
                    <span className="rl-stat-label">
                      {tCompliance("inputGst", lang)} {tx("invCountLabel", { count: gstReport.purchasesCount })}
                    </span>
                    <strong>{formatPaiseAsInr(gstReport.inputTaxPaise)}</strong>
                    <small>{tx("taxableLabel", { amount: formatPaiseAsInr(gstReport.inputTaxablePaise) })}</small>
                  </div>
                  <div className="rl-stat-card">
                    <span className="rl-stat-label">{tx("statCnDnAdjustments")}</span>
                    <strong>
                      {formatPaiseAsInr(gstReport.debitNoteTaxPaise - gstReport.creditNoteTaxPaise)}
                    </strong>
                    <small>
                      {tx("statCnDnCounts", { cn: gstReport.creditNotesCount, dn: gstReport.debitNotesCount })}
                    </small>
                  </div>
                  <div className="rl-stat-card">
                    <span className="rl-stat-label">
                      {gstReport.netPayableTaxPaise < 0
                        ? tx("statItcCarryForward")
                        : tCompliance("netGst", lang)}
                    </span>
                    <strong>{formatPaiseAsInr(Math.abs(gstReport.netPayableTaxPaise))}</strong>
                    <small>
                      C: {formatPaiseAsInr(gstReport.netPayableCgstPaise)} · S:{" "}
                      {formatPaiseAsInr(gstReport.netPayableSgstPaise)} · I:{" "}
                      {formatPaiseAsInr(gstReport.netPayableIgstPaise)} · {tx("itcEligibilityNote")}
                    </small>
                  </div>
                </div>

                <h3>{tx("salesByGstRateTitle")}</h3>
                {gstReport.bySalesRate.length === 0 ? (
                  <p>{tx("noSalesPeriod")}</p>
                ) : (
                  <div className="rl-table-wrap">
                    <table className="rl-table">
                      <thead>
                        <tr>
                          <th>{tx("thRateSlab")}</th>
                          <th>{tx("thTaxableValue")}</th>
                          <th>CGST</th>
                          <th>SGST</th>
                          <th>IGST</th>
                          <th>{tx("thTotalTax")}</th>
                          <th>{tx("thGrossValue")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gstReport.bySalesRate.map((bucket) => (
                          <tr key={bucket.gstRateBps}>
                            <td><strong>{formatGstRatePercent(bucket.gstRateBps)}</strong></td>
                            <td>{formatPaiseAsInr(bucket.taxableValuePaise)}</td>
                            <td>{formatPaiseAsInr(bucket.cgstPaise)}</td>
                            <td>{formatPaiseAsInr(bucket.sgstPaise)}</td>
                            <td>{formatPaiseAsInr(bucket.igstPaise)}</td>
                            <td>{formatPaiseAsInr(bucket.totalTaxPaise)}</td>
                            <td>{formatPaiseAsInr(bucket.totalPaise)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <h3 className="cp-section-gap">{tx("hsnSummaryTitle")}</h3>
                {gstReport.bySalesHsn.length === 0 ? (
                  <p>{tx("noHsnRows")}</p>
                ) : (
                  <div className="rl-table-wrap">
                    <table className="rl-table">
                      <thead>
                        <tr>
                          <th>HSN</th>
                          <th>GST %</th>
                          <th>{tx("thQty")}</th>
                          <th>{tx("thTaxable")}</th>
                          <th>CGST</th>
                          <th>SGST</th>
                          <th>IGST</th>
                          <th>{tx("thTotal")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gstReport.bySalesHsn.map((h) => (
                          <tr key={`${h.hsnCode}-${h.gstRateBps}`}>
                            <td><strong>{h.hsnCode}</strong></td>
                            <td>{formatGstRatePercent(h.gstRateBps)}</td>
                            <td>{h.quantity}</td>
                            <td>{formatPaiseAsInr(h.taxableValuePaise)}</td>
                            <td>{formatPaiseAsInr(h.cgstPaise)}</td>
                            <td>{formatPaiseAsInr(h.sgstPaise)}</td>
                            <td>{formatPaiseAsInr(h.igstPaise)}</td>
                            <td>{formatPaiseAsInr(h.totalPaise)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </article>

          <article className="rl-card cp-section-gap">
            <div className="rl-card-heading">
              <div>
                <h2>{tx("recentGstInvoicesTitle")}</h2>
                <p>{tx("recentGstInvoicesSub")}</p>
              </div>
            </div>
            {sales.length === 0 ? (
              <div className="rl-empty">{tCompliance("noRecords", lang)}</div>
            ) : (
              <div className="rl-table-wrap">
                <table className="rl-table">
                  <thead>
                    <tr>
                      <th>{tx("thInvoiceNo")}</th>
                      <th>{tx("thDate")}</th>
                      <th>{tx("thCustomer")}</th>
                      <th>{tx("thTax")}</th>
                      <th>{tx("thTotal")}</th>
                      <th>{tx("thInvoice")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sales.slice(0, 12).map((sale) => (
                      <tr key={sale.id}>
                        <td><strong>{sale.invoiceNumber}</strong></td>
                        <td>{formatIstDateKey(sale.saleDate)}</td>
                        <td>{sale.customerName}</td>
                        <td>{formatPaiseAsInr(sale.taxPaise)}</td>
                        <td>{formatPaiseAsInr(sale.totalPaise)}</td>
                        <td>
                          <button
                            type="button"
                            className="rl-button rl-button-secondary cp-btn-sm"
                            onClick={() => setPreviewDoc({ kind: "sale", record: sale })}
                          >
                            <Printer size={13} />
                            {tx("btnViewPrint")}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </div>
      )}

      {/* TAB 5: CREDIT / DEBIT NOTES */}
      {activeTab === "notes" && (
        <div className={canIssueGstNotes ? "rl-layout" : ""}>
          {canIssueGstNotes && (
            <article className="rl-card">
              <div className="rl-card-heading">
                <div className="rl-icon-box">
                  <FileText size={18} />
                </div>
                <div>
                  <h2>{tx("issueNoteTitle")}</h2>
                  <p>{tx("issueNoteSub")}</p>
                </div>
              </div>
              <form className="rl-form" onSubmit={handleCreateNote}>
                <label className="rl-field">
                  <span>{tx("labelNoteType")}</span>
                  <select
                    value={noteType}
                    onChange={(e) => {
                      setNoteType(e.target.value as "credit_note" | "debit_note");
                      setNoteInvoiceId("");
                    }}
                  >
                    <option value="credit_note">{tx("optCreditNote")}</option>
                    <option value="debit_note">{tx("optDebitNote")}</option>
                  </select>
                </label>
                <label className="rl-field">
                  <span>{tx("labelOriginalInvoice")} *</span>
                  <select
                    required
                    value={noteInvoiceId}
                    onChange={(e) => setNoteInvoiceId(e.target.value)}
                  >
                    <option value="">{tx("optSelectInvoice")}</option>
                    {(noteType === "credit_note" ? sales : purchases).map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} —{" "}
                        {noteType === "credit_note"
                          ? (inv as SaleRecord).customerName
                          : (inv as PurchaseRecord).supplierName}{" "}
                        ({formatPaiseAsInr(inv.totalPaise)})
                      </option>
                    ))}
                  </select>
                </label>
                <div className="rl-two-columns">
                  <label className="rl-field">
                    <span>{tx("labelTaxableValueRupees")} *</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={noteTaxableRupees}
                      onChange={(e) => setNoteTaxableRupees(e.target.value)}
                    />
                  </label>
                  <label className="rl-field">
                    <span>{tx("labelGstRate")}</span>
                    <select
                      value={noteRateBps}
                      onChange={(e) => setNoteRateBps(Number(e.target.value))}
                    >
                      <option value={0}>0%</option>
                      <option value={500}>5%</option>
                      <option value={1200}>12%</option>
                      <option value={1800}>18%</option>
                      <option value={2800}>28%</option>
                    </select>
                  </label>
                </div>
                {noteReturnId && (
                  <p className="cp-inline-hint">
                    {tx("linkedReturnLabel")} <code>{noteReturnId}</code>{" "}
                    <button
                      type="button"
                      className="rl-button rl-button-secondary cp-btn-sm"
                      onClick={() => setNoteReturnId("")}
                    >
                      {tx("btnClearLink")}
                    </button>
                  </p>
                )}
                <label className="rl-field">
                  <span>{tx("labelReason")} *</span>
                  <input
                    required
                    value={noteReason}
                    onChange={(e) => setNoteReason(e.target.value)}
                    placeholder={tx("placeholderNoteReason")}
                  />
                </label>
                <button type="submit" className="rl-button rl-button-primary rl-full-button">
                  {tx("btnIssueNote")}
                </button>
              </form>
            </article>
          )}

          <article className="rl-card">
            <div className="rl-card-heading">
              <div>
                <h2>{tx("issuedNotesTitle")}</h2>
                <p>{tx("issuedNotesSub")}</p>
              </div>
            </div>
            {gstNotes.length === 0 ? (
              <div className="rl-empty">{tCompliance("noRecords", lang)}</div>
            ) : (
              <div className="rl-table-wrap">
                <table className="rl-table">
                  <thead>
                    <tr>
                      <th>{tx("thNoteNo")}</th>
                      <th>{tx("thType")}</th>
                      <th>{tx("thDate")}</th>
                      <th>{tx("thParty")}</th>
                      <th>{tx("thOrigInv")}</th>
                      <th>{tx("thTax")}</th>
                      <th>{tx("thTotal")}</th>
                      <th>{tx("thPrint")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gstNotes.map((note) => (
                      <tr key={note.id}>
                        <td><strong>{note.noteNumber}</strong></td>
                        <td>
                          <span className={note.noteType === "credit_note" ? "cp-badge cp-badge-info" : "cp-badge cp-badge-warn"}>
                            {note.noteType === "credit_note" ? "CN" : "DN"}
                          </span>
                        </td>
                        <td>{note.noteDate}</td>
                        <td>{note.partyName}</td>
                        <td>{note.referenceInvoiceNumber}</td>
                        <td>{formatPaiseAsInr(note.totalTaxPaise)}</td>
                        <td>{formatPaiseAsInr(note.totalPaise)}</td>
                        <td>
                          <button
                            type="button"
                            className="rl-button rl-button-secondary cp-btn-sm"
                            aria-label={tCompliance("print", lang)}
                            onClick={() => setPreviewDoc({ kind: "note", record: note })}
                          >
                            <Printer size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </div>
      )}

      {/* TAB 6: BARCODE & SCANNER */}
      {activeTab === "barcode" && (
        <div className="rl-layout">
          <article className="rl-card">
            <div className="rl-card-heading">
              <div className="rl-icon-box">
                <Barcode size={18} />
              </div>
              <div>
                <h2>{tCompliance("barcodeLookup", lang)}</h2>
                <p>{tx("barcodeSub")}</p>
              </div>
            </div>

            <form
              className="rl-form"
              onSubmit={(e) => {
                e.preventDefault();
                void runBarcodeLookup(barcodeQuery);
              }}
            >
              <label className="rl-field">
                <span>{tx("labelBarcodeInput")}</span>
                <input
                  value={barcodeQuery}
                  onChange={(e) => setBarcodeQuery(e.target.value)}
                  placeholder={tx("placeholderBarcode")}
                />
              </label>
              <div className="cp-inline-actions">
                <button type="submit" className="rl-button rl-button-primary">
                  <Search size={14} />
                  {tx("btnLookupOffline")}
                </button>
                {!cameraActive ? (
                  <button
                    type="button"
                    className="rl-button rl-button-secondary"
                    onClick={() => void handleStartCameraScan()}
                  >
                    <Camera size={14} />
                    {tx("btnScanCamera")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="rl-button rl-button-secondary"
                    onClick={stopCamera}
                  >
                    {tx("btnStopCamera")}
                  </button>
                )}
              </div>
            </form>

            {cameraMessage && <p className="rl-info-note" style={{ marginTop: 10 }}>{cameraMessage}</p>}
            {cameraActive && (
              <div style={{ marginTop: 12 }}>
                <video ref={videoRef} className="cp-camera-video" playsInline muted />
              </div>
            )}

            {barcodeSearched && !barcodeResult && (
              <div className="rl-alert rl-alert-error" style={{ marginTop: 14 }}>
                {tx("barcodeNotFound", { query: barcodeQuery })}
              </div>
            )}

            {barcodeResult && (
              <div className="rl-info-panel" style={{ marginTop: 14 }}>
                <span>{tx("labelMedicine")}</span>
                <strong>{barcodeResult.medicineName}</strong>
                <span>{tx("labelMatchedBy")}</span>
                <strong>
                  {barcodeResult.matchedBy === "batch_barcode"
                    ? tx("matchBatchBarcode")
                    : barcodeResult.matchedBy === "medicine_barcode"
                      ? tx("matchMedicineBarcode")
                      : tx("matchSku")}
                </strong>
                <span>{tx("labelSchedule")}</span>
                <strong>{barcodeResult.schedule ?? "OTC"}</strong>
                <span>{tx("labelHsnGst")}</span>
                <strong>
                  {barcodeResult.hsnCode || "—"} / {formatGstRatePercent(barcodeResult.gstRateBps)}
                </strong>
                <span>{tx("labelFefoStock")}</span>
                <strong>{tx("unitsLabel", { qty: barcodeResult.availableUnexpiredQty })}</strong>
              </div>
            )}
          </article>

          <article className="rl-card">
            <div className="rl-card-heading">
              <div className="rl-icon-box">
                <Printer size={18} />
              </div>
              <div>
                <h2>{tx("eanGeneratorTitle")}</h2>
                <p>{tx("eanGeneratorSub")}</p>
              </div>
            </div>
            <label className="rl-field">
              <span>{tx("labelSelectMedicine")}</span>
              <select
                value={selectedMedForBarcode}
                onChange={(e) => setSelectedMedForBarcode(e.target.value)}
              >
                <option value="">{tx("optChooseMedicine")}</option>
                {medicines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} {m.barcode ? `(${m.barcode})` : ""}
                  </option>
                ))}
              </select>
            </label>

            {barcodePreviewCode && (
              <div className="cp-barcode-box cp-section-gap">
                <svg
                  width="220"
                  height="76"
                  viewBox="0 0 95 40"
                  role="img"
                  aria-label={tx("ariaEanBarcode", { code: barcodePreviewCode })}
                >
                  {barcodeRects.map((rect) => (
                    <rect
                      key={rect.x}
                      x={rect.x}
                      y={0}
                      width={rect.w}
                      height={36}
                      fill="#0f172a"
                    />
                  ))}
                </svg>
                <strong style={{ letterSpacing: 3 }}>{barcodePreviewCode}</strong>
                <button
                  type="button"
                  className="rl-button rl-button-secondary cp-btn-sm"
                  onClick={() => window.print()}
                >
                  <Printer size={13} />
                  {tx("btnPrintLabel")}
                </button>
              </div>
            )}
          </article>
        </div>
      )}

      {/* TAB 7: FEFO & EXPIRY / RECALL ALERTS */}
      {activeTab === "alerts" && (
        <article className="rl-card">
          <div className="rl-card-heading">
            <div className="rl-icon-box">
              <AlertTriangle size={18} />
            </div>
            <div>
              <h2>{tx("alertsTitle")}</h2>
              <p>{tx("alertsSub")}</p>
            </div>
          </div>
          {expiryAlerts.length === 0 ? (
            <div className="rl-empty">{tx("noAlertsEmpty")}</div>
          ) : (
            <div className="rl-table-wrap">
              <table className="rl-table">
                <thead>
                  <tr>
                    <th>{tx("labelMedicine")}</th>
                    <th>{tx("thBatch")}</th>
                    <th>{tx("thExpiry")}</th>
                    <th>{tx("thQty")}</th>
                    <th>{tx("thAlert")}</th>
                    <th>{tx("thStatus")}</th>
                    {canChangeBatchStatus && <th>{tx("thActions")}</th>}
                  </tr>
                </thead>
                <tbody>
                  {expiryAlerts.map((item) => (
                    <tr key={item.batchId}>
                      <td><strong>{item.medicineName}</strong></td>
                      <td>{item.batchNumber}</td>
                      <td>
                        {String(item.expiryMonth).padStart(2, "0")}/{item.expiryYear}
                        <div><small>{tx("daysLabel", { days: item.daysToExpiry })}</small></div>
                      </td>
                      <td>{item.quantity}</td>
                      <td>
                        <span className={statusBadgeClass(item.severity)}>
                          {formatComplianceStatus(item.severity)}
                        </span>
                      </td>
                      <td>
                        <span className={statusBadgeClass(item.status)}>
                          {formatComplianceStatus(item.status)}
                        </span>
                      </td>
                      {canChangeBatchStatus && (
                        <td>
                          <div className="cp-inline-actions">
                            {item.status !== "recalled" && (
                              <button
                                type="button"
                                className="rl-button rl-button-secondary cp-btn-sm"
                                onClick={() => void handleBatchStatusUpdate(item.batchId, "recalled")}
                              >
                                {tx("btnRecall")}
                              </button>
                            )}
                            {item.status !== "quarantined" && (
                              <button
                                type="button"
                                className="rl-button rl-button-secondary cp-btn-sm"
                                onClick={() =>
                                  void handleBatchStatusUpdate(item.batchId, "quarantined")
                                }
                              >
                                {tx("btnQuarantine")}
                              </button>
                            )}
                            {item.status !== "active" && (
                              <button
                                type="button"
                                className="rl-button rl-button-primary cp-btn-sm"
                                onClick={() => void handleBatchStatusUpdate(item.batchId, "active")}
                              >
                                {tx("btnReactivate")}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="cp-section-gap">
            <h3>{tx("scheduleRefTitle")}</h3>
            <div className="rl-table-wrap">
              <table className="rl-table">
                <thead>
                  <tr>
                    <th>{tx("labelSchedule")}</th>
                    <th>{tx("thRxReq")}</th>
                    <th>{tx("thRegister")}</th>
                    <th>{tx("thRetention")}</th>
                    <th>{tx("thDispensingRole")}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.values(SCHEDULE_METADATA).map((meta) => (
                    <tr key={meta.schedule}>
                      <td>
                        <strong>{meta.schedule}</strong> — {formatScheduleLabel(meta.schedule, meta.label)}
                      </td>
                      <td>{meta.requiresPrescription ? tx("yes") : tx("no")}</td>
                      <td>{meta.requiresSeparateRegister ? tx("yes") : tx("no")}</td>
                      <td>{meta.retentionYears > 0 ? tx("yearsShort", { years: meta.retentionYears }) : "—"}</td>
                      <td>
                        {meta.pharmacistOrOwnerOnly
                          ? tx("roleOwnerManagerPharm")
                          : tx("roleStandard")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </article>
      )}

      {previewDoc && (() => {
        const localBranding = readStoreBranding(tenantId);
        return (
          <GstInvoiceModal
            document={previewDoc}
            store={{
              ...storeHeader,
              storeName: localBranding?.storeName || storeHeader.storeName,
              ownerName: localBranding?.ownerName || storeHeader.ownerName,
              phone: localBranding?.phone || storeHeader.phone,
              gstin: localBranding?.gstin || storeHeader.gstin,
              state: localBranding?.state || storeHeader.state,
              logoUrl: localBranding?.logoDataUrl || storeHeader.logoUrl,
              signatureUrl: localBranding?.signatureDataUrl || storeHeader.signatureUrl,
              invoiceFooterNote:
                localBranding?.invoiceFooterNote || storeHeader.invoiceFooterNote,
            }}
            onClose={() => setPreviewDoc(null)}
          />
        );
      })()}
    </section>
  );
}
