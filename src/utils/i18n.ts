export type ComplianceLang = "en" | "hi";

const LANG_STORAGE_KEY = "sms-compliance-lang";

const LABELS = {
  complianceTitle: { en: "Compliance Center", hi: "अनुपालन केंद्र" },
  complianceSubtitle: {
    en: "Drug licences, GST reporting, prescriptions, restricted registers & barcodes",
    hi: "ड्रग लाइसेंस, जीएसटी रिपोर्ट, प्रिस्क्रिप्शन, प्रतिबंधित रजिस्टर और बारकोड",
  },
  tabLicences: { en: "Drug Licences", hi: "ड्रग लाइसेंस" },
  tabPrescriptions: { en: "Prescriptions", hi: "प्रिस्क्रिप्शन" },
  tabRegister: { en: "H / H1 / X Register", hi: "H / H1 / X रजिस्टर" },
  tabGst: { en: "GST Reports", hi: "जीएसटी रिपोर्ट" },
  tabNotes: { en: "Credit / Debit Notes", hi: "क्रेडिट / डेबिट नोट" },
  tabBarcode: { en: "Barcode & Scanner", hi: "बारकोड और स्कैनर" },
  tabAlerts: { en: "FEFO & Alerts", hi: "FEFO और अलर्ट" },
  addLicence: { en: "Add Drug Licence", hi: "ड्रग लाइसेंस जोड़ें" },
  addPrescription: { en: "Record Prescription", hi: "प्रिस्क्रिप्शन दर्ज करें" },
  exportCsv: { en: "Export CSV", hi: "CSV निर्यात करें" },
  print: { en: "Print", hi: "प्रिंट करें" },
  licenceNumber: { en: "Licence Number", hi: "लाइसेंस नंबर" },
  category: { en: "Form Category", hi: "फ़ॉर्म श्रेणी" },
  issuingAuthority: { en: "Issuing Authority", hi: "जारीकर्ता प्राधिकरण" },
  validUntil: { en: "Valid Until", hi: "वैधता तिथि" },
  retentionDue: { en: "Retention Fee Due (5 yr)", hi: "रिटेंशन शुल्क देय (5 वर्ष)" },
  patientName: { en: "Patient Name", hi: "रोगी का नाम" },
  doctorName: { en: "Prescriber / Doctor", hi: "डॉक्टर का नाम" },
  rxReference: { en: "Prescription Ref No.", hi: "प्रिस्क्रिप्शन संदर्भ सं." },
  gstSummary: { en: "GST Tax Summary", hi: "जीएसटी कर सारांश" },
  outputGst: { en: "Output GST (Sales)", hi: "आउटपुट जीएसटी (बिक्री)" },
  inputGst: { en: "Input GST (Purchases)", hi: "इनपुट जीएसटी (खरीद)" },
  netGst: { en: "Net GST Payable", hi: "शुद्ध देय जीएसटी" },
  expiryAlerts: { en: "Expiry & Recall Alerts", hi: "एक्सपायरी और रिकॉल अलर्ट" },
  barcodeLookup: { en: "Offline Barcode Lookup", hi: "ऑफ़लाइन बारकोड खोज" },
  noRecords: { en: "No records found yet.", hi: "अभी कोई रिकॉर्ड नहीं मिला।" },
  statutoryNote: {
    en: "Statutory records are append-only and retained offline for inspection.",
    hi: "वैधानिक रिकॉर्ड अपरिवर्तनीय हैं और निरीक्षण के लिए ऑफ़लाइन सुरक्षित हैं।",
  },
} as const;

export type ComplianceLabelKey = keyof typeof LABELS;

export function tCompliance(key: ComplianceLabelKey, lang: ComplianceLang): string {
  return LABELS[key][lang];
}

export function readComplianceLang(): ComplianceLang {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    return saved === "hi" ? "hi" : "en";
  } catch {
    return "en";
  }
}

export function saveComplianceLang(lang: ComplianceLang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Non-fatal in restricted storage environments.
  }
}
