import type { BilingualDict } from "./useAppLang";

export const COMPLIANCE_DICT = {
  eyebrow: {
    en: "INDIAN PHARMACY COMPLIANCE",
    hi: "भारतीय फ़ार्मेसी अनुपालन",
  },
  ariaLangToggle: {
    en: "Language toggle",
    hi: "भाषा बदलें",
  },
  ariaComplianceSections: {
    en: "Compliance sections",
    hi: "अनुपालन अनुभाग",
  },
  refresh: { en: "Refresh", hi: "रिफ्रेश" },
  fallbackStoreName: {
    en: "Smart Medical Store",
    hi: "स्मार्ट मेडिकल स्टोर",
  },
  // Error & notice messages
  errLoadRecords: {
    en: "Failed to load compliance records.",
    hi: "अनुपालन रिकॉर्ड लोड करने में विफल।",
  },
  errBarcodeLookup: {
    en: "Barcode lookup failed.",
    hi: "बारकोड खोज विफल रही।",
  },
  errAddLicence: {
    en: "Could not add drug licence.",
    hi: "ड्रग लाइसेंस नहीं जोड़ा जा सका।",
  },
  noticeLicenceSaved: {
    en: "Drug licence saved (pharmacist status: unverified until manually reviewed).",
    hi: "ड्रग लाइसेंस सहेजा गया (फार्मासिस्ट स्थिति: मैन्युअल समीक्षा तक असत्यापित)।",
  },
  noticeLicenceStatusUpdated: {
    en: "Licence status updated to {status}.",
    hi: "लाइसेंस स्थिति {status} पर अपडेट की गई।",
  },
  errUpdateLicenceStatus: {
    en: "Could not update licence status.",
    hi: "लाइसेंस स्थिति अपडेट नहीं हो सकी।",
  },
  noticePharmacistVerified: {
    en: "Manual pharmacist verification recorded ({status}). Note: external State Pharmacy Council verification is manual.",
    hi: "मैन्युअल फार्मासिस्ट सत्यापन दर्ज किया गया ({status})। नोट: बाहरी राज्य फ़ार्मेसी काउंसिल सत्यापन मैन्युअल है।",
  },
  errVerifyPharmacist: {
    en: "Could not verify pharmacist credentials.",
    hi: "फार्मासिस्ट प्रमाण-पत्र सत्यापित नहीं हो सके।",
  },
  fallbackMedicineName: {
    en: "Medicine",
    hi: "दवा",
  },
  noticeRxSaved: {
    en: "Prescription recorded as an immutable Rule 65 entry.",
    hi: "प्रिस्क्रिप्शन को अपरिवर्तनीय Rule 65 प्रविष्टि के रूप में दर्ज किया गया।",
  },
  errAddRx: {
    en: "Could not record prescription.",
    hi: "प्रिस्क्रिप्शन दर्ज नहीं किया जा सका।",
  },
  errInvalidTaxable: {
    en: "Enter a valid positive taxable amount in rupees (up to 2 decimals).",
    hi: "रुपये में मान्य धनात्मक करयोग्य राशि दर्ज करें (अधिकतम 2 दशमलव)।",
  },
  errSelectOriginalInvoice: {
    en: "Select the original invoice to link this GST note.",
    hi: "इस GST नोट को लिंक करने के लिए मूल इनवॉइस चुनें।",
  },
  defaultNoteReason: {
    en: "Return / rate adjustment",
    hi: "वापसी / दर समायोजन",
  },
  noticeNoteCreated: {
    en: "{noteNumber} created.",
    hi: "{noteNumber} बन गया।",
  },
  errCreateNote: {
    en: "Could not issue GST note.",
    hi: "GST नोट जारी नहीं हो सका।",
  },
  camUnsupported: {
    en: "Camera barcode scanning is not supported in this browser. Use a USB scanner or manual search below.",
    hi: "इस ब्राउज़र में कैमरा बारकोड स्कैनिंग समर्थित नहीं है। USB स्कैनर या मैन्युअल खोज का उपयोग करें।",
  },
  camNoDetector: {
    en: "BarcodeDetector API unavailable. Use manual lookup or USB scanner.",
    hi: "BarcodeDetector API उपलब्ध नहीं है। मैन्युअल खोज या USB स्कैनर का उपयोग करें।",
  },
  camDenied: {
    en: "Camera permission denied or unavailable.",
    hi: "कैमरा अनुमति अस्वीकार की गई या उपलब्ध नहीं है।",
  },
  batchReasonRecalled: {
    en: "Manufacturer/regulator recall",
    hi: "निर्माता/नियामक रिकॉल",
  },
  batchReasonQuarantined: {
    en: "Held for quality inspection",
    hi: "गुणवत्ता जांच हेतु रोका गया",
  },
  batchReasonActive: {
    en: "Cleared for dispensing",
    hi: "वितरण के लिए स्वीकृत",
  },
  noticeBatchStatus: {
    en: "Batch marked as {status}.",
    hi: "बैच की स्थिति {status} चिह्नित की गई।",
  },
  errBatchStatus: {
    en: "Could not update batch status.",
    hi: "बैच स्थिति अपडेट नहीं हो सकी।",
  },
  // Stat cards
  statDrugLicences: {
    en: "Drug Licences ({count} alerts)",
    hi: "ड्रग लाइसेंस ({count} अलर्ट)",
  },
  statPrescriptions: {
    en: "Prescriptions (Rule 65)",
    hi: "प्रिस्क्रिप्शन (Rule 65)",
  },
  statItcCarryForward: {
    en: "ITC Carry-Forward (Est.)",
    hi: "ITC कैरी-फ़ॉरवर्ड (अनुमानित)",
  },
  // Drug licence category display labels
  catForm20: {
    en: "Form 20 (Retail — General)",
    hi: "Form 20 (खुदरा — सामान्य)",
  },
  catForm21: {
    en: "Form 21 (Retail — Sch. C & C1)",
    hi: "Form 21 (खुदरा — Sch. C & C1)",
  },
  catForm20B: {
    en: "Form 20B (Wholesale — General)",
    hi: "Form 20B (थोक — सामान्य)",
  },
  catForm21B: {
    en: "Form 21B (Wholesale — Sch. C & C1)",
    hi: "Form 21B (थोक — Sch. C & C1)",
  },
  catForm20F: {
    en: "Form 20F (Retail — Sch. X)",
    hi: "Form 20F (खुदरा — Sch. X)",
  },
  catForm20G: {
    en: "Form 20G (Wholesale — Sch. X)",
    hi: "Form 20G (थोक — Sch. X)",
  },
  catOther: {
    en: "Other State Drug Licence",
    hi: "अन्य राज्य ड्रग लाइसेंस",
  },
  // Drug Licence tab
  licenceFormSub: {
    en: "Form 20 / 21 / 20B / 21B / 20F / 20G & Rule 63 retention fee",
    hi: "Form 20 / 21 / 20B / 21B / 20F / 20G और Rule 63 रिटेंशन शुल्क",
  },
  placeholderLicNo: { en: "e.g. BR-PAT-20-12345", hi: "उदा. BR-PAT-20-12345" },
  placeholderAuthority: { en: "State Drugs Control", hi: "राज्य औषधि नियंत्रण" },
  labelState: { en: "State", hi: "राज्य" },
  placeholderState: { en: "e.g. Maharashtra", hi: "उदा. महाराष्ट्र" },
  labelIssueDate: { en: "Issue Date", hi: "जारी तिथि" },
  labelDocRef: { en: "Document Reference", hi: "दस्तावेज़ संदर्भ" },
  placeholderDocRef: { en: "File / Ref ID", hi: "फ़ाइल / संदर्भ आईडी" },
  labelRegPharmacist: { en: "Registered Pharmacist", hi: "पंजीकृत फार्मासिस्ट" },
  labelPharmacistRegNo: { en: "Pharmacist Reg. No.", hi: "फार्मासिस्ट पंजी. सं." },
  labelPharmacistQual: { en: "Pharmacist Qualification", hi: "फार्मासिस्ट योग्यता" },
  placeholderPharmacistQual: {
    en: "e.g. D.Pharm / B.Pharm",
    hi: "उदा. D.Pharm / B.Pharm",
  },
  btnSaveLicence: { en: "Save Drug Licence", hi: "ड्रग लाइसेंस सहेजें" },
  registeredLicencesTitle: {
    en: "Registered Drug Licences",
    hi: "पंजीकृत ड्रग लाइसेंस",
  },
  registeredLicencesSub: {
    en: "Expiry & 5-year retention alerts trigger 60 days in advance. Pharmacist verification is recorded manually (not an automated council API check).",
    hi: "एक्सपायरी और 5-वर्षीय रिटेंशन अलर्ट 60 दिन पहले सक्रिय होते हैं। फार्मासिस्ट सत्यापन मैन्युअल रूप से दर्ज किया जाता है (स्वचालित काउंसिल API जांच नहीं)।",
  },
  thLicenceNo: { en: "Licence No.", hi: "लाइसेंस सं." },
  thCategory: { en: "Category", hi: "श्रेणी" },
  thAuthorityState: { en: "Authority / State", hi: "प्राधिकरण / राज्य" },
  thValidityRetention: { en: "Validity / Retention", hi: "वैधता / रिटेंशन" },
  thPharmacistVerif: { en: "Pharmacist Verification", hi: "फार्मासिस्ट सत्यापन" },
  thStatus: { en: "Status", hi: "स्थिति" },
  thActions: { en: "Actions", hi: "कार्रवाई" },
  retentionPrefix: { en: "Ret: {date}", hi: "रिटेंशन: {date}" },
  ariaUpdateLicenceStatus: {
    en: "Update status for {licenceNumber}",
    hi: "{licenceNumber} की स्थिति अपडेट करें",
  },
  statusActive: { en: "active", hi: "सक्रिय" },
  statusRenewalPending: { en: "renewal pending", hi: "नवीनीकरण लंबित" },
  statusSuspended: { en: "suspended", hi: "निलंबित" },
  statusSurrendered: { en: "surrendered", hi: "समर्पित" },
  statusExpired: { en: "expired", hi: "समाप्त" },
  statusExpiringSoon: { en: "expiring soon", hi: "शीघ्र समाप्त" },
  statusUnverified: { en: "unverified", hi: "असत्यापित" },
  statusManuallyVerified: { en: "manually verified", hi: "मैन्युअली सत्यापित" },
  statusRejected: { en: "rejected", hi: "अस्वीकृत" },
  statusRecalled: { en: "recalled", hi: "रिकॉल" },
  statusQuarantined: { en: "quarantined", hi: "क्वारंटीन" },
  statusWarning90d: { en: "warning 90d", hi: "चेतावनी 90 दिन" },
  statusCritical30d: { en: "critical 30d", hi: "गंभीर 30 दिन" },
  statusOk: { en: "ok", hi: "ठीक" },
  placeholderVerifyNote: {
    en: "Council check / cert note",
    hi: "काउंसिल जांच / प्रमाण-पत्र नोट",
  },
  btnVerify: { en: "Verify", hi: "सत्यापित करें" },
  btnReject: { en: "Reject", hi: "अस्वीकार" },
  btnCancel: { en: "Cancel", hi: "रद्द करें" },
  btnManualVerify: { en: "Manual Verify", hi: "मैन्युअल सत्यापन" },
  // Prescriptions tab
  rxFormSub: {
    en: "Minimum Rule 65 fields only — no Aadhaar or diagnosis history",
    hi: "केवल न्यूनतम Rule 65 फ़ील्ड — आधार या निदान इतिहास नहीं",
  },
  placeholderRxRef: { en: "RX-2026-001", hi: "RX-2026-001" },
  labelDate: { en: "Date", hi: "तिथि" },
  placeholderDoctor: { en: "Dr. A. Sharma", hi: "डॉ. ए. शर्मा" },
  labelDoctorRegNo: { en: "Doctor Reg. No.", hi: "डॉक्टर पंजी. सं." },
  placeholderDoctorRegNo: { en: "MCI / SMC No.", hi: "MCI / SMC सं." },
  labelDoctorAddr: { en: "Doctor Clinic Address", hi: "डॉक्टर क्लिनिक पता" },
  labelDocRefShort: { en: "Document Ref", hi: "दस्तावेज़ संदर्भ" },
  placeholderScanRef: { en: "Scan / File ref", hi: "स्कैन / फ़ाइल संदर्भ" },
  labelPatientAddr: {
    en: "Patient Address (for Sch. H/H1/X register)",
    hi: "रोगी का पता (Sch. H/H1/X रजिस्टर हेतु)",
  },
  labelPrescribedMeds: { en: "Prescribed Medicines", hi: "निर्धारित दवाइयाँ" },
  optSelectMedicine: { en: "Select medicine…", hi: "दवा चुनें…" },
  ariaRemoveItem: { en: "Remove item", hi: "दवा हटाएं" },
  btnAddAnotherMed: { en: "+ Add another medicine", hi: "+ एक और दवा जोड़ें" },
  chkDuplicateRetained: {
    en: "Duplicate prescription copy retained (mandatory for Schedule X, 2 yrs)",
    hi: "प्रिस्क्रिप्शन की डुप्लिकेट प्रति सुरक्षित रखी गई (Schedule X के लिए अनिवार्य, 2 वर्ष)",
  },
  btnSaveRx: { en: "Save Prescription", hi: "प्रिस्क्रिप्शन सहेजें" },
  recordedRxTitle: { en: "Recorded Prescriptions", hi: "दर्ज प्रिस्क्रिप्शन" },
  recordedRxSub: {
    en: "Append-only records linked during restricted medicine dispensing",
    hi: "प्रतिबंधित दवा वितरण के दौरान लिंक किए गए अपरिवर्तनीय रिकॉर्ड",
  },
  placeholderRxSearch: {
    en: "Search Rx / doctor / patient",
    hi: "Rx / डॉक्टर / रोगी खोजें",
  },
  thRefNo: { en: "Ref No.", hi: "संदर्भ सं." },
  thDate: { en: "Date", hi: "तिथि" },
  thDoctor: { en: "Doctor", hi: "डॉक्टर" },
  thPatient: { en: "Patient", hi: "रोगी" },
  thMedicines: { en: "Medicines", hi: "दवाइयाँ" },
  thDupCopy: { en: "Dup. Copy", hi: "डुप्लिकेट प्रति" },
  badgeRetained: { en: "Retained", hi: "सुरक्षित" },
  badgeSingle: { en: "Single", hi: "एकल" },
  // Restricted register tab
  registerTitle: {
    en: "Schedule H / H1 / X Dispensing Register",
    hi: "Schedule H / H1 / X वितरण रजिस्टर",
  },
  registerSub: {
    en: "Rule 65(3)(h): Schedule H1 retained 3 yrs · Schedule H & X retained 2 yrs",
    hi: "Rule 65(3)(h): Schedule H1 — 3 वर्ष सुरक्षित · Schedule H और X — 2 वर्ष सुरक्षित",
  },
  ariaFilterSchedule: { en: "Filter schedule", hi: "शेड्यूल फ़िल्टर करें" },
  optAllSchedules: { en: "All Schedules", hi: "सभी शेड्यूल" },
  optSchH: { en: "Schedule H", hi: "Schedule H" },
  optSchH1: { en: "Schedule H1 (3 yr)", hi: "Schedule H1 (3 वर्ष)" },
  optSchX: { en: "Schedule X (2 yr)", hi: "Schedule X (2 वर्ष)" },
  registerRoleRequired: {
    en: "Restricted register access requires Owner, Manager, Pharmacist, or Accountant role.",
    hi: "प्रतिबंधित रजिस्टर देखने के लिए स्वामी, प्रबंधक, फार्मासिस्ट या लेखाकार भूमिका आवश्यक है।",
  },
  thSerial: { en: "Serial", hi: "क्रमांक" },
  thSch: { en: "Sch.", hi: "शेड्यूल" },
  thDateInv: { en: "Date / Inv.", hi: "तिथि / बिल" },
  thPrescriber: { en: "Prescriber", hi: "डॉक्टर" },
  thMedBatch: { en: "Medicine / Batch", hi: "दवा / बैच" },
  thQty: { en: "Qty", hi: "मात्रा" },
  thRxRef: { en: "Rx Ref", hi: "Rx संदर्भ" },
  thRetainUntil: { en: "Retain Until", hi: "सुरक्षा तिथि तक" },
  // GST tab
  gstReportSub: {
    en: "Indian Financial Year (Apr–Mar) · Configurable multi-rate GST (GST 2.0 effective 22 Sep 2025)",
    hi: "भारतीय वित्तीय वर्ष (अप्रैल–मार्च) · बहु-दर GST (GST 2.0 प्रभावी 22 सितंबर 2025)",
  },
  ariaFinancialYear: { en: "Financial Year", hi: "वित्तीय वर्ष" },
  optAllFys: { en: "All FYs", hi: "सभी वित्तीय वर्ष" },
  optFyLabel: { en: "FY {fy}", hi: "FY {fy}" },
  ariaFromDate: { en: "From date", hi: "प्रारंभ तिथि" },
  ariaToDate: { en: "To date", hi: "अंतिम तिथि" },
  invCountLabel: { en: "({count} inv)", hi: "({count} बिल)" },
  taxableLabel: { en: "Taxable: {amount}", hi: "करयोग्य: {amount}" },
  statCnDnAdjustments: {
    en: "CN / DN Tax Adjustments",
    hi: "CN / DN कर समायोजन",
  },
  statCnDnCounts: {
    en: "CN: {cn} · DN: {dn}",
    hi: "CN: {cn} · DN: {dn}",
  },
  itcEligibilityNote: {
    en: "Verify Sec. 17(5) ITC eligibility before filing",
    hi: "फ़ाइल करने से पहले Sec. 17(5) ITC पात्रता जांचें",
  },
  salesByGstRateTitle: {
    en: "Sales Breakdown by GST Rate",
    hi: "GST दर के अनुसार बिक्री विवरण",
  },
  noSalesPeriod: {
    en: "No sales in selected period.",
    hi: "चयनित अवधि में कोई बिक्री नहीं।",
  },
  thRateSlab: { en: "Rate Slab", hi: "दर स्लैब" },
  thTaxableValue: { en: "Taxable Value", hi: "करयोग्य मूल्य" },
  thTotalTax: { en: "Total Tax", hi: "कुल कर" },
  thGrossValue: { en: "Gross Value", hi: "कुल मूल्य" },
  hsnSummaryTitle: {
    en: "HSN Summary (Sales)",
    hi: "HSN सारांश (बिक्री)",
  },
  noHsnRows: {
    en: "No HSN rows in selected period.",
    hi: "चयनित अवधि में कोई HSN रिकॉर्ड नहीं।",
  },
  thTaxable: { en: "Taxable", hi: "करयोग्य" },
  thTotal: { en: "Total", hi: "कुल" },
  recentGstInvoicesTitle: {
    en: "Recent GST Invoices (Printable)",
    hi: "हालिया GST इनवॉइस (प्रिंट योग्य)",
  },
  recentGstInvoicesSub: {
    en: "Preview, print, or download immutable sales invoices with GST breakdown",
    hi: "GST विवरण सहित अपरिवर्तनीय बिक्री इनवॉइस देखें, प्रिंट या डाउनलोड करें",
  },
  thInvoiceNo: { en: "Invoice No.", hi: "इनवॉइस सं." },
  thCustomer: { en: "Customer", hi: "ग्राहक" },
  thTax: { en: "Tax", hi: "कर" },
  thInvoice: { en: "Invoice", hi: "इनवॉइस" },
  btnViewPrint: { en: "View / Print", hi: "देखें / प्रिंट" },
  // Notes tab
  issueNoteTitle: {
    en: "Issue Credit / Debit Note",
    hi: "क्रेडिट / डेबिट नोट जारी करें",
  },
  issueNoteSub: {
    en: "Adjust immutable GST invoices without editing historical records",
    hi: "पुराने रिकॉर्ड बदले बिना अपरिवर्तनीय GST इनवॉइस समायोजित करें",
  },
  labelNoteType: { en: "Note Type", hi: "नोट प्रकार" },
  optCreditNote: { en: "Credit Note (against Sale)", hi: "क्रेडिट नोट (बिक्री के विरुद्ध)" },
  optDebitNote: { en: "Debit Note (against Purchase)", hi: "डेबिट नोट (खरीद के विरुद्ध)" },
  labelOriginalInvoice: { en: "Original Invoice", hi: "मूल इनवॉइस" },
  optSelectInvoice: { en: "Select invoice…", hi: "इनवॉइस चुनें…" },
  labelTaxableValueRupees: { en: "Taxable Value (₹)", hi: "करयोग्य मूल्य (₹)" },
  labelGstRate: { en: "GST Rate", hi: "GST दर" },
  linkedReturnLabel: { en: "Linked return ID:", hi: "लिंक वापसी आईडी:" },
  btnClearLink: { en: "Clear link", hi: "लिंक हटाएं" },
  labelReason: { en: "Reason", hi: "कारण" },
  placeholderNoteReason: {
    en: "Sales return / rate difference / damaged goods",
    hi: "बिक्री वापसी / दर अंतर / क्षतिग्रस्त सामान",
  },
  btnIssueNote: { en: "Issue GST Note", hi: "GST नोट जारी करें" },
  issuedNotesTitle: {
    en: "Issued Credit & Debit Notes",
    hi: "जारी किए गए क्रेडिट और डेबिट नोट",
  },
  issuedNotesSub: {
    en: "Rule 46(b) serial numbering (≤16 chars per Financial Year)",
    hi: "Rule 46(b) क्रमिक नंबरिंग (प्रति वित्तीय वर्ष ≤16 अक्षर)",
  },
  thNoteNo: { en: "Note No.", hi: "नोट सं." },
  thType: { en: "Type", hi: "प्रकार" },
  thParty: { en: "Party", hi: "पक्ष" },
  thOrigInv: { en: "Orig. Inv", hi: "मूल बिल" },
  thPrint: { en: "Print", hi: "प्रिंट" },
  // Barcode tab
  barcodeSub: {
    en: "USB HID scanner ready · Camera scan (where supported) · Manual fallback",
    hi: "USB HID स्कैनर तैयार · कैमरा स्कैन (जहाँ समर्थित हो) · मैन्युअल खोज",
  },
  labelBarcodeInput: {
    en: "Barcode / Batch Barcode / SKU",
    hi: "बारकोड / बैच बारकोड / SKU",
  },
  placeholderBarcode: {
    en: "Scan or type barcode…",
    hi: "बारकोड स्कैन करें या लिखें…",
  },
  btnLookupOffline: { en: "Lookup Offline", hi: "ऑफ़लाइन खोजें" },
  btnScanCamera: { en: "Scan with Camera", hi: "कैमरा से स्कैन करें" },
  btnStopCamera: { en: "Stop Camera", hi: "कैमरा बंद करें" },
  barcodeNotFound: {
    en: 'No medicine or batch matched "{query}" offline.',
    hi: 'ऑफ़लाइन "{query}" से कोई दवा या बैच नहीं मिला।',
  },
  labelMedicine: { en: "Medicine", hi: "दवा" },
  labelMatchedBy: { en: "Matched By", hi: "मिलान माध्यम" },
  labelSchedule: { en: "Schedule", hi: "शेड्यूल" },
  labelHsnGst: { en: "HSN / GST", hi: "HSN / GST" },
  labelFefoStock: { en: "Unexpired FEFO Stock", hi: "वैध FEFO स्टॉक" },
  unitsLabel: { en: "{qty} units", hi: "{qty} इकाइयाँ" },
  eanGeneratorTitle: {
    en: "Internal EAN-13 Label Generator",
    hi: "आंतरिक EAN-13 लेबल जनरेटर",
  },
  eanGeneratorSub: {
    en: "GS1 in-store prefix 200 · Pure offline SVG barcode",
    hi: "GS1 इन-स्टोर प्रीफ़िक्स 200 · पूर्णतः ऑफ़लाइन SVG बारकोड",
  },
  labelSelectMedicine: { en: "Select Medicine", hi: "दवा चुनें" },
  optChooseMedicine: { en: "Choose medicine…", hi: "दवा चुनें…" },
  ariaEanBarcode: { en: "EAN-13 barcode {code}", hi: "EAN-13 बारकोड {code}" },
  btnPrintLabel: { en: "Print Label", hi: "लेबल प्रिंट करें" },
  // Alerts tab
  alertsTitle: {
    en: "FEFO, Expiry & Batch Recall Control",
    hi: "FEFO, एक्सपायरी और बैच रिकॉल नियंत्रण",
  },
  alertsSub: {
    en: "Expired, recalled, and quarantined batches are automatically blocked from dispensing",
    hi: "समाप्त, रिकॉल और क्वारंटीन किए गए बैच वितरण से स्वतः रोके जाते हैं",
  },
  noAlertsEmpty: {
    en: "No recalled, expired, or near-expiry batches within 90 days.",
    hi: "90 दिनों के भीतर कोई रिकॉल, समाप्त या शीघ्र समाप्त होने वाला बैच नहीं है।",
  },
  thBatch: { en: "Batch", hi: "बैच" },
  thExpiry: { en: "Expiry", hi: "एक्सपायरी" },
  thAlert: { en: "Alert", hi: "अलर्ट" },
  daysLabel: { en: "{days} days", hi: "{days} दिन" },
  btnRecall: { en: "Recall", hi: "रिकॉल" },
  btnQuarantine: { en: "Quarantine", hi: "क्वारंटीन" },
  btnReactivate: { en: "Reactivate", hi: "पुनः सक्रिय" },
  scheduleRefTitle: {
    en: "Drug Schedule Reference (Drugs & Cosmetics Rules, 1945)",
    hi: "औषधि शेड्यूल संदर्भ (Drugs & Cosmetics Rules, 1945)",
  },
  thRxReq: { en: "Rx Req.", hi: "Rx आवश्यक" },
  thRegister: { en: "Register", hi: "रजिस्टर" },
  thRetention: { en: "Retention", hi: "सुरक्षा अवधि" },
  thDispensingRole: { en: "Dispensing Role", hi: "वितरण भूमिका" },
  yes: { en: "Yes", hi: "हाँ" },
  no: { en: "No", hi: "नहीं" },
  yearsShort: { en: "{years} yrs", hi: "{years} वर्ष" },
  roleOwnerManagerPharm: {
    en: "Owner / Manager / Pharmacist",
    hi: "स्वामी / प्रबंधक / फार्मासिस्ट",
  },
  roleStandard: { en: "Standard", hi: "सामान्य" },
  // Schedule metadata display labels
  schLabelOtc: { en: "OTC / Non-scheduled", hi: "OTC / गैर-शेड्यूल" },
  schLabelG: { en: "Schedule G", hi: "Schedule G" },
  schLabelC: { en: "Schedule C (Biological / Special)", hi: "Schedule C (जैविक / विशेष)" },
  schLabelC1: { en: "Schedule C1 (Other Special Products)", hi: "Schedule C1 (अन्य विशेष उत्पाद)" },
  schLabelH: { en: "Schedule H (Rx Only)", hi: "Schedule H (केवल Rx)" },
  schLabelH1: { en: "Schedule H1 (Restricted Antibiotics / Habit-forming)", hi: "Schedule H1 (प्रतिबंधित एंटीबायोटिक / आदत-बनाने वाली)" },
  schLabelX: { en: "Schedule X (Psychotropic / Controlled)", hi: "Schedule X (साइकोट्रॉपिक / नियंत्रित)" },
} as const satisfies BilingualDict;
