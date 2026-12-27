export type ComplianceLang = "en" | "hi";
export type AppLang = ComplianceLang;

const LANG_STORAGE_KEY = "sms-compliance-lang";
const APP_LANG_STORAGE_KEY = "sms-app-lang";
export const APP_LANG_CHANGE_EVENT = "sms-lang-change";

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

const APP_LABELS = {
  brandName: { en: "Smart Medical", hi: "स्मार्ट मेडिकल" },
  brandTagline: { en: "STORE MANAGEMENT", hi: "स्टोर प्रबंधन" },
  workspace: { en: "Workspace", hi: "कार्यक्षेत्र" },
  skipToMain: { en: "Skip to main content", hi: "मुख्य सामग्री पर जाएं" },
  online: { en: "Online", hi: "ऑनलाइन" },
  offline: { en: "Offline", hi: "ऑफ़लाइन" },
  signOut: { en: "Sign out", hi: "साइन आउट" },
  installApp: { en: "Install App", hi: "ऐप इंस्टॉल करें" },
  appInstalled: { en: "Installed", hi: "इंस्टॉल हो गया" },
  helpTitle: { en: "Help & Shortcuts", hi: "सहायता और शॉर्टकट" },
  helpSubtitle: { en: "Support & guidance", hi: "मार्गदर्शन और मदद" },
  themeLabel: { en: "Theme", hi: "थीम" },
  themeLight: { en: "Light", hi: "लाइट" },
  themeDark: { en: "Dark", hi: "डार्क" },
  themeSystem: { en: "System", hi: "सिस्टम" },
  languageLabel: { en: "Language", hi: "भाषा" },
  loadingModule: { en: "Loading module…", hi: "मॉड्यूल लोड हो रहा है…" },
  retry: { en: "Retry", hi: "पुनः प्रयास करें" },
  reload: { en: "Reload app", hi: "ऐप रीलोड करें" },
  dismiss: { en: "Dismiss", hi: "बंद करें" },
  close: { en: "Close", hi: "बंद करें" },
  openSalesPage: { en: "Open Sales Page", hi: "बिक्री पृष्ठ खोलें" },
  retryLocalSave: { en: "Retry Local Save Now", hi: "अभी स्थानीय सहेजाई पुनः करें" },
  recovering: { en: "Recovering…", hi: "पुनर्प्राप्त हो रहा है…" },
  accessRestrictedTitle: { en: "Access Restricted", hi: "पहुँच प्रतिबंधित" },
  accessRestrictedSubtitle: {
    en: "You do not have permission to open this module.",
    hi: "आपको इस मॉड्यूल को खोलने की अनुमति नहीं है।",
  },
  accessRestrictedBody: {
    en: "Contact your store owner or administrator if you need access to this module.",
    hi: "यदि आपको इस मॉड्यूल की आवश्यकता है, तो अपने स्टोर स्वामी या व्यवस्थापक से संपर्क करें।",
  },
  quickActions: { en: "Quick actions", hi: "त्वरित कार्य" },
  quickActionsSubtitle: {
    en: "Open a store management module",
    hi: "स्टोर प्रबंधन मॉड्यूल खोलें",
  },
  storeHealth: { en: "Store health", hi: "स्टोर स्थिति" },
  storeHealthSubtitle: {
    en: "Application connection status",
    hi: "एप्लिकेशन और कनेक्शन स्थिति",
  },
  offlineBannerTitle: {
    en: "You are offline — local workspace remains available",
    hi: "आप ऑफ़लाइन हैं — स्थानीय कार्यक्षेत्र उपलब्ध है",
  },
  offlineBannerBody: {
    en: "OTC drafts, lookups, and saved records stay in your device database and sync automatically when online. Schedule H, H1, X, and prescription-restricted dispensing requires an active online connection.",
    hi: "OTC रिकॉर्ड और स्थानीय डेटा आपके डिवाइस में सुरक्षित हैं और ऑनलाइन होने पर सिंक होंगे। शेड्यूल H, H1, X और प्रिस्क्रिप्शन दवाओं के वितरण के लिए सक्रिय इंटरनेट कनेक्शन आवश्यक है।",
  },
  navOverview: { en: "Overview", hi: "सारांश" },
  navMedicines: { en: "Medicines", hi: "दवाइयाँ" },
  navInventory: { en: "Inventory & Batches", hi: "इन्वेंट्री और बैच" },
  navNewSale: { en: "New Sale", hi: "नई बिक्री" },
  navPurchases: { en: "Purchases", hi: "खरीद" },
  navSalesReturns: { en: "Sales Returns", hi: "बिक्री वापसी" },
  navPurchaseReturns: { en: "Purchase Returns", hi: "खरीद वापसी" },
  navPaymentLedger: { en: "Payment Ledger", hi: "भुगतान खाता" },
  navExpenses: { en: "Expenses", hi: "खर्च" },
  navCustomers: { en: "Customers", hi: "ग्राहक" },
  navSuppliers: { en: "Suppliers", hi: "आपूर्तिकर्ता" },
  navReports: { en: "Reports", hi: "रिपोर्ट" },
  navAccounting: { en: "Accounting", hi: "लेखांकन" },
  navReconciliation: { en: "Bank Reconciliation", hi: "बैंक मिलान" },
  navStaff: { en: "Staff & Permissions", hi: "स्टाफ और अनुमतियाँ" },
  navAuditLogs: { en: "Audit Logs", hi: "ऑडिट लॉग" },
  navBackup: { en: "Backup & Restore", hi: "बैकअप और रीस्टोर" },
  navCompliance: { en: "Compliance", hi: "अनुपालन" },
  navSettings: { en: "Settings", hi: "सेटिंग्स" },
  roleOwner: { en: "Store Owner", hi: "स्टोर स्वामी" },
  roleManager: { en: "Store Manager", hi: "स्टोर प्रबंधक" },
  rolePharmacist: { en: "Pharmacist", hi: "फार्मासिस्ट" },
  roleCashier: { en: "Cashier", hi: "कैशियर" },
  roleAccountant: { en: "Accountant", hi: "लेखाकार" },
  roleStaff: { en: "Staff Member", hi: "स्टाफ सदस्य" },
  iosInstallTitle: {
    en: "Install Smart Medical Store on iPhone / iPad",
    hi: "iPhone / iPad पर स्मार्ट मेडिकल स्टोर इंस्टॉल करें",
  },
  iosInstallStep1: {
    en: "Tap the Share button in Safari's toolbar.",
    hi: "Safari टूलबार में Share बटन पर टैप करें।",
  },
  iosInstallStep2: {
    en: 'Scroll and tap "Add to Home Screen".',
    hi: '"Add to Home Screen" चुनें।',
  },
  iosInstallStep3: {
    en: 'Tap "Add" to launch in full-screen app mode.',
    hi: 'पूर्ण-स्क्रीन ऐप मोड में चलाने के लिए "Add" पर टैप करें।',
  },
  chunkErrorTitle: {
    en: "Could not load this module",
    hi: "यह मॉड्यूल लोड नहीं हो सका",
  },
  chunkErrorBody: {
    en: "The app may have been updated or this module is not cached offline yet. Reload once online to refresh.",
    hi: "ऐप अपडेट हुआ हो सकता है या यह मॉड्यूल अभी ऑफ़लाइन कैश में नहीं है। कृपया ऑनलाइन होकर रीलोड करें।",
  },
  greetingMorning: { en: "Good morning", hi: "सुप्रभात" },
  greetingAfternoon: { en: "Good afternoon", hi: "नमस्कार" },
  greetingEvening: { en: "Good evening", hi: "शुभ संध्या" },
  welcomeSubtitle: {
    en: "Manage your pharmacy workspace here.",
    hi: "यहाँ से अपने फ़ार्मेसी कार्यक्षेत्र का प्रबंधन करें।",
  },
  footerTagline: {
    en: "Built for independent pharmacies",
    hi: "स्वतंत्र फ़ार्मेसियों के लिए निर्मित",
  },
} as const;

export type AppLabelKey = keyof typeof APP_LABELS;

const NAV_LABEL_KEYS: Record<string, AppLabelKey> = {
  Overview: "navOverview",
  Medicines: "navMedicines",
  "Inventory & Batches": "navInventory",
  "New Sale": "navNewSale",
  Purchases: "navPurchases",
  "Sales Returns": "navSalesReturns",
  "Purchase Returns": "navPurchaseReturns",
  "Payment Ledger": "navPaymentLedger",
  Expenses: "navExpenses",
  Customers: "navCustomers",
  Suppliers: "navSuppliers",
  Reports: "navReports",
  Accounting: "navAccounting",
  "Bank Reconciliation": "navReconciliation",
  "Staff & Permissions": "navStaff",
  "Audit Logs": "navAuditLogs",
  "Backup & Restore": "navBackup",
  Compliance: "navCompliance",
  Settings: "navSettings",
};

const ROLE_LABEL_KEYS: Record<string, AppLabelKey> = {
  owner: "roleOwner",
  manager: "roleManager",
  pharmacist: "rolePharmacist",
  cashier: "roleCashier",
  accountant: "roleAccountant",
  staff: "roleStaff",
};

export function tCompliance(key: ComplianceLabelKey, lang: ComplianceLang): string {
  return LABELS[key][lang];
}

export function t(key: AppLabelKey, lang: AppLang): string {
  return APP_LABELS[key][lang];
}

export function tNav(page: string, lang: AppLang): string {
  const key = NAV_LABEL_KEYS[page];
  return key ? APP_LABELS[key][lang] : page;
}

export function tRole(role: string | null | undefined, lang: AppLang): string {
  if (!role) return lang === "hi" ? "स्टोर सदस्य" : "Store Member";
  const key = ROLE_LABEL_KEYS[role];
  return key ? APP_LABELS[key][lang] : lang === "hi" ? "स्टोर सदस्य" : "Store Member";
}

export function readComplianceLang(): ComplianceLang {
  try {
    const saved =
      localStorage.getItem(LANG_STORAGE_KEY) ||
      localStorage.getItem(APP_LANG_STORAGE_KEY);
    return saved === "hi" ? "hi" : "en";
  } catch {
    return "en";
  }
}

export function readAppLang(): AppLang {
  try {
    const saved =
      localStorage.getItem(APP_LANG_STORAGE_KEY) ||
      localStorage.getItem(LANG_STORAGE_KEY);
    return saved === "hi" ? "hi" : "en";
  } catch {
    return "en";
  }
}

export function saveComplianceLang(lang: ComplianceLang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
    localStorage.setItem(APP_LANG_STORAGE_KEY, lang);
  } catch {
    // Non-fatal in restricted storage environments.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<AppLang>(APP_LANG_CHANGE_EVENT, { detail: lang }),
    );
  }
}

export function saveAppLang(lang: AppLang): void {
  saveComplianceLang(lang);
}

export function applyLangToDocument(lang: AppLang): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang;
  }
}
