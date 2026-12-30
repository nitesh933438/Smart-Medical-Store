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
  installGuideTitle: {
    en: "Install Smart Medical Store on any device",
    hi: "किसी भी डिवाइस पर स्मार्ट मेडिकल स्टोर इंस्टॉल करें",
  },
  installGuideNote: {
    en: "Open the published app link in your browser (not an embedded preview). Once installed, it opens like a standalone app and works offline for OTC & local records.",
    hi: "ब्राउज़र में पब्लिश किया गया ऐप लिंक खोलें (एम्बेडेड प्रीव्यू में नहीं)। इंस्टॉल होने के बाद यह सीधे ऐप की तरह खुलता है और OTC व स्थानीय रिकॉर्ड के लिए ऑफ़लाइन भी चलता है।",
  },
  installGuideAndroidTitle: {
    en: "Android Phone / Tablet (Chrome / Edge)",
    hi: "Android फ़ोन / टैबलेट (Chrome / Edge)",
  },
  installGuideAndroidStep: {
    en: 'Tap the browser menu (⋮) → "Install app" or "Add to Home screen" → Confirm.',
    hi: 'ब्राउज़र मेनू (⋮) दबाएँ → "Install app" या "Add to Home screen" चुनें → पुष्टि करें।',
  },
  installGuideIosTitle: {
    en: "iPhone / iPad (Safari)",
    hi: "iPhone / iPad (Safari)",
  },
  installGuideDesktopTitle: {
    en: "Windows / Mac / Laptop",
    hi: "Windows / Mac / लैपटॉप",
  },
  installGuideDesktopStep: {
    en: 'Chrome or Edge: Click the Install icon in the address bar (or Menu → "Install Smart Medical Store").',
    hi: 'Chrome या Edge: एड्रेस बार में Install आइकन दबाएँ (या मेनू → "Install Smart Medical Store")।',
  },
  installGuideSafariMacStep: {
    en: 'Mac Safari: Click File → "Add to Dock".',
    hi: 'Mac Safari: File → "Add to Dock" चुनें।',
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
  footerAriaLabel: {
    en: "Workspace footer",
    hi: "कार्यक्षेत्र फ़ुटर",
  },
  footerBackToTop: {
    en: "Back to top",
    hi: "ऊपर जाएं",
  },
  footerHelpShort: {
    en: "Help",
    hi: "मदद",
  },
  footerBackupShort: {
    en: "Backup",
    hi: "बैकअप",
  },
  footerOfflineReady: {
    en: "Offline-ready OTC • Cloud-synced",
    hi: "ऑफ़लाइन OTC तैयार • क्लाउड-सिंक्ड",
  },
  footerColOperations: {
    en: "Store Operations",
    hi: "स्टोर संचालन",
  },
  footerColFinance: {
    en: "Finance & Compliance",
    hi: "वित्त और अनुपालन",
  },
  footerColSupport: {
    en: "Support & Safety",
    hi: "सहायता और सुरक्षा",
  },
  footerSafetyOtc: {
    en: "OTC billing works offline and queues safely. Schedule H/H1/X sales require an active internet connection.",
    hi: "OTC बिलिंग ऑफ़लाइन चलती है और सुरक्षित कतार में रहती है। Schedule H/H1/X बिक्री के लिए इंटरनेट आवश्यक है।",
  },
  footerSafetyBackup: {
    en: "Export a SHA-256 verified backup regularly before changing devices or clearing browser storage.",
    hi: "डिवाइस बदलने या ब्राउज़र डेटा साफ़ करने से पहले नियमित रूप से SHA-256 सत्यापित बैकअप निर्यात करें।",
  },
  footerOwnerPrefix: {
    en: "Owner",
    hi: "मालिक",
  },
  footerGstinPrefix: {
    en: "GSTIN",
    hi: "GSTIN",
  },
  footerAllRights: {
    en: "All rights reserved.",
    hi: "सर्वाधिकार सुरक्षित।",
  },
  footerPoweredBy: {
    en: "Powered by Smart Medical Store",
    hi: "Smart Medical Store द्वारा संचालित",
  },
  footerHelpShortcuts: {
    en: "Help & Shortcuts",
    hi: "सहायता और शॉर्टकट",
  },
  footerSwitchLang: {
    en: "हिंदी में देखें",
    hi: "View in English",
  },
  footerRolePrefix: {
    en: "Role",
    hi: "भूमिका",
  },
  footerOnlineStatus: {
    en: "Online · Cloud Sync Ready",
    hi: "ऑनलाइन · क्लाउड सिंक तैयार",
  },
  footerOfflineStatus: {
    en: "Offline · Local OTC Mode",
    hi: "ऑफ़लाइन · लोकल OTC मोड",
  },
  footerBuiltBy: {
    en: "Developed by Nitesh Kumar",
    hi: "डेवलपर: नितेश कुमार",
  },
  footerPrivacyShort: {
    en: "Privacy & Security",
    hi: "गोपनीयता और सुरक्षा",
  },
  footerTermsShort: {
    en: "Terms & Compliance",
    hi: "नियम और अनुपालन",
  },
  footerPrivacyTitle: {
    en: "Data Privacy & Offline Security",
    hi: "डेटा गोपनीयता और ऑफ़लाइन सुरक्षा",
  },
  footerPrivacyItem1Title: {
    en: "Offline-First Local Storage: ",
    hi: "ऑफ़लाइन-प्रथम लोकल स्टोरेज: ",
  },
  footerPrivacyItem1Body: {
    en: "Daily bills, inventory batches, and accounting journals save first in your browser's encrypted-origin IndexedDB (Dexie) so billing never stops during network drops.",
    hi: "रोज़ाना के बिल, स्टॉक बैच और खाता प्रविष्टियाँ पहले आपके ब्राउज़र के IndexedDB (Dexie) में सुरक्षित सहेजी जाती हैं ताकि नेटवर्क न होने पर भी काम न रुके।",
  },
  footerPrivacyItem2Title: {
    en: "Tenant-Isolated Cloud Sync: ",
    hi: "स्टोर-आधारित सुरक्षित क्लाउड सिंक: ",
  },
  footerPrivacyItem2Body: {
    en: "Firebase Authentication and Firestore security rules restrict every store record by tenant ID and user role. No third-party ad or analytics trackers are used.",
    hi: "Firebase Auth और Firestore नियम हर स्टोर का डेटा केवल उसके अधिकृत स्टाफ़ तक सीमित रखते हैं। किसी भी थर्ड-पार्टी विज्ञापन या ट्रैकर का उपयोग नहीं होता।",
  },
  footerPrivacyItem3Title: {
    en: "Device-Local Branding & Shell PWA: ",
    hi: "डिवाइस-लोकल ब्रांडिंग और सुरक्षित PWA: ",
  },
  footerPrivacyItem3Body: {
    en: "Store logo, digital signature, profile avatar, and bill footer notes stay on this device. The service worker caches only static UI files, keeping auth and patient API traffic network-only.",
    hi: "स्टोर लोगो, डिजिटल हस्ताक्षर, प्रोफ़ाइल फ़ोटो और बिल फ़ुटर नोट आपके डिवाइस पर रहते हैं। PWA केवल ऐप शेल कैश करता है, संवेदनशील डेटा कभी कैश नहीं होता।",
  },
  footerTermsTitle: {
    en: "Terms & Pharmacy Compliance Notice",
    hi: "नियम और फ़ार्मेसी अनुपालन सूचना",
  },
  footerTermsItem1Title: {
    en: "Schedule H / H1 / X & Rx Control: ",
    hi: "Schedule H / H1 / X और प्रिस्क्रिप्शन नियंत्रण: ",
  },
  footerTermsItem1Body: {
    en: "OTC sales work offline and queue automatically. Prescription-restricted medicines require an active internet connection, verified drug licence, and authorized pharmacist binding.",
    hi: "OTC बिक्री ऑफ़लाइन चलती है और अपने-आप सिंक कतार में जुड़ती है। प्रतिबंधित दवाओं की बिक्री के लिए सक्रिय इंटरनेट, सत्यापित लाइसेंस और फार्मासिस्ट अनुमति अनिवार्य है।",
  },
  footerTermsItem2Title: {
    en: "Accounting & GST Reports: ",
    hi: "लेखांकन और GST रिपोर्ट: ",
  },
  footerTermsItem2Body: {
    en: "Built-in double-entry journals, Rule 65 logs, and GST summaries assist internal pharmacy reconciliation and do not replace certified CA audits or official GSTN filings.",
    hi: "डबल-एंट्री जर्नल, Rule 65 रजिस्टर और GST सारांश आंतरिक मिलान में मदद करते हैं; ये प्रमाणित CA ऑडिट या आधिकारिक GSTN फाइलिंग का विकल्प नहीं हैं।",
  },
  footerTermsItem3Title: {
    en: "Backup Responsibility: ",
    hi: "बैकअप सुरक्षा जिम्मेदारी: ",
  },
  footerTermsItem3Body: {
    en: "Export a SHA-256 verified Backup v5 file regularly and always before clearing browser storage, resetting a device, or changing browsers.",
    hi: "ब्राउज़र डेटा साफ़ करने, डिवाइस रीसेट करने या नया ब्राउज़र बदलने से पहले नियमित रूप से SHA-256 सत्यापित बैकअप फ़ाइल अवश्य निर्यात करें।",
  },
  // Common actions & states
  confirm: { en: "Confirm", hi: "पुष्टि करें" },
  cancel: { en: "Cancel", hi: "रद्द करें" },
  save: { en: "Save", hi: "सहेजें" },
  saving: { en: "Saving...", hi: "सहेजा जा रहा है..." },
  pleaseWait: { en: "Please wait...", hi: "कृपया प्रतीक्षा करें..." },
  closeDialog: { en: "Close dialog", hi: "डायलॉग बंद करें" },
  backToSignIn: { en: "Back to sign in", hi: "साइन इन पर वापस जाएं" },
  switchAccount: { en: "Sign out and switch account", hi: "साइन आउट करें और खाता बदलें" },
  viewOnlyNotice: {
    en: "You have view-only access. Only the store owner can edit settings.",
    hi: "आपके पास केवल देखने की अनुमति है। सेटिंग्स केवल स्टोर स्वामी बदल सकते हैं।",
  },
  // Sync & conflict resolution
  syncCloud: { en: "Cloud sync", hi: "क्लाउड सिंक" },
  syncCloudOff: { en: "Cloud off", hi: "क्लाउड बंद" },
  syncPaused: { en: "Paused", hi: "रुका हुआ" },
  syncingNow: { en: "Syncing…", hi: "सिंक हो रहा है…" },
  syncSynced: { en: "Synced", hi: "सिंक हो गया" },
  syncPending: { en: "Pending", hi: "लंबित" },
  syncSyncing: { en: "Syncing", hi: "सिंक जारी" },
  syncFailed: { en: "Failed", hi: "विफल" },
  syncQueuedLabel: { en: "queued", hi: "कतार में" },
  syncFailedLabel: { en: "failed", hi: "विफल" },
  syncPendingLabel: { en: "pending", hi: "लंबित" },
  syncConflictsLabel: { en: "conflicts", hi: "विवाद" },
  syncConflictsTitle: { en: "Sync conflicts needing review", hi: "समीक्षा हेतु सिंक विवाद" },
  syncLastConfirmed: { en: "Last confirmed", hi: "अंतिम पुष्टि" },
  syncLastAttempt: { en: "Last attempt", hi: "अंतिम प्रयास" },
  syncLastPull: { en: "Last cloud pull", hi: "अंतिम क्लाउड पुल" },
  syncNextRetry: { en: "Next retry", hi: "अगला प्रयास" },
  syncNow: { en: "Sync now", hi: "अभी सिंक करें" },
  syncRetryFailed: { en: "Retry failed", hi: "विफल पुनः प्रयास करें" },
  syncRetryOne: { en: "Retry", hi: "पुनः प्रयास" },
  syncBackgroundActive: { en: "Background sync active", hi: "बैकग्राउंड सिंक सक्रिय" },
  syncOfflineSub: {
    en: "Offline — local changes are queued safely",
    hi: "ऑफ़लाइन — स्थानीय बदलाव सुरक्षित कतार में हैं",
  },
  syncNotConfigured: {
    en: "Firebase cloud sync is not configured",
    hi: "Firebase क्लाउड सिंक कॉन्फ़िगर नहीं है",
  },
  syncOfflineNote: {
    en: "Operations remain safely stored on this device and will sync automatically when connectivity returns.",
    hi: "सभी बदलाव इस डिवाइस में सुरक्षित हैं और इंटरनेट आने पर स्वतः सिंक हो जाएंगे।",
  },
  syncQueuedFailed: { en: "Queued / Failed", hi: "कतारबद्ध / विफल" },
  syncKeepLocal: { en: "Keep local", hi: "स्थानीय रखें" },
  syncAcceptCloud: { en: "Accept cloud", hi: "क्लाउड स्वीकार करें" },
  syncDismissConflict: { en: "Dismiss", hi: "छोड़ दें" },
  syncConflictAdminOnly: {
    en: "Owner/manager required to accept cloud",
    hi: "क्लाउड स्वीकार करने के लिए स्वामी/प्रबंधक आवश्यक",
  },
  syncClosePanel: { en: "Close sync panel", hi: "सिंक पैनल बंद करें" },
  syncNotYetConfirmed: { en: "Not yet confirmed", hi: "अभी पुष्टि नहीं हुई" },
  // Session lock & shared device
  sessionLockTitle: { en: "Session Locked", hi: "सत्र लॉक किया गया" },
  sessionLockSubtitle: {
    en: "This terminal locked automatically after inactivity to protect store records.",
    hi: "स्टोर रिकॉर्ड की सुरक्षा के लिए निष्क्रियता के बाद यह टर्मिनल स्वतः लॉक हो गया है।",
  },
  sessionLockSafeNote: {
    en: "Your unsynced offline work and any pending sale recovery records remain safely preserved on this device.",
    hi: "आपका अनसिंक किया गया ऑफ़लाइन डेटा और लंबित बिक्री रिकवरी रिकॉर्ड इस डिवाइस में सुरक्षित हैं।",
  },
  sessionLockPasswordLabel: { en: "Account password", hi: "खाता पासवर्ड" },
  sessionLockPasswordPlaceholder: {
    en: "Re-enter password to unlock",
    hi: "अनलॉक करने के लिए पासवर्ड दर्ज करें",
  },
  sessionLockUnlock: { en: "Unlock workspace", hi: "कार्यक्षेत्र अनलॉक करें" },
  sessionLockUnlockGoogle: { en: "Unlock with Google", hi: "Google से अनलॉक करें" },
  sessionLockWrongAccount: {
    en: "Please verify with the same account that locked this session.",
    hi: "कृपया उसी खाते से सत्यापित करें जिसने यह सत्र लॉक किया था।",
  },
  sessionLockFailed: {
    en: "Unable to verify your credentials. Please try again.",
    hi: "आपकी पहचान सत्यापित नहीं हो सकी। कृपया पुनः प्रयास करें।",
  },
  sessionLockOfflineNotice: {
    en: "Offline mode: Internet access is required to re-authenticate and unlock without signing out.",
    hi: "ऑफ़लाइन स्थिति: बिना साइन आउट किए अनलॉक और पुनः सत्यापन के लिए इंटरनेट कनेक्शन आवश्यक है।",
  },
  sessionLockOfflineFailed: {
    en: "Internet connection required to verify credentials while locked. Reconnect to unlock, or use Switch Account safely (your offline queue and pending recovery records remain preserved).",
    hi: "लॉक की गई स्थिति में पहचान सत्यापित करने के लिए इंटरनेट कनेक्शन आवश्यक है। अनलॉक करने के लिए पुनः कनेक्ट करें, या सुरक्षित रूप से खाता बदलें (आपकी ऑफ़लाइन कतार और लंबित रिकवरी रिकॉर्ड सुरक्षित रहेंगे)।",
  },
  // Auth & AccessGate
  authSecuringWorkspace: { en: "Securing your workspace...", hi: "आपका कार्यक्षेत्र सुरक्षित किया जा रहा है..." },
  authSignInTitle: { en: "Sign in to your account", hi: "अपने खाते में साइन इन करें" },
  authSignUpTitle: { en: "Create your account", hi: "अपना खाता बनाएं" },
  authResetTitle: { en: "Reset your password", hi: "अपना पासवर्ड रीसेट करें" },
  authContinueGoogle: { en: "Continue with Google", hi: "Google के साथ जारी रखें" },
  authEmailLabel: { en: "Email address", hi: "ईमेल पता" },
  authPasswordLabel: { en: "Password", hi: "पासवर्ड" },
  authFullNameLabel: { en: "Full name", hi: "पूरा नाम" },
  authForgotPassword: { en: "Forgot password?", hi: "पासवर्ड भूल गए?" },
  authStaySignedIn: { en: "Stay Signed In", hi: "साइन इन बने रहें" },
  authSignOutAnyway: { en: "Sign Out Anyway", hi: "फिर भी साइन आउट करें" },
  authSignOutBlocked: {
    en: "Sign-out blocked: Local sale recovery pending",
    hi: "साइन आउट रोका गया: स्थानीय बिक्री रिकवरी लंबित है",
  },
  authSignOutWarning: {
    en: "Shared terminal recovery notice",
    hi: "साझा टर्मिनल रिकवरी सूचना",
  },
  gateVerifyingAccess: { en: "Verifying your store access...", hi: "आपकी स्टोर पहुँच सत्यापित हो रही है..." },
  gateVerifyEmailTitle: { en: "Verify your email address", hi: "अपना ईमेल पता सत्यापित करें" },
  gatePendingTitle: { en: "Account awaiting approval", hi: "खाता अनुमोदन की प्रतीक्षा में है" },
  gateRejectedTitle: { en: "Store application rejected", hi: "स्टोर आवेदन अस्वीकार कर दिया गया" },
  gateSuspendedTitle: { en: "Account access suspended", hi: "खाते की पहुँच निलंबित कर दी गई है" },
  gateErrorTitle: { en: "Access verification failed", hi: "पहुँच सत्यापन विफल रहा" },
  gateCheckAgain: { en: "Check again", hi: "पुनः जांचें" },
  // Settings
  settingsEyebrow: { en: "PREFERENCES", hi: "प्राथमिकताएं" },
  settingsTitle: { en: "Settings", hi: "सेटिंग्स" },
  settingsSubtitle: {
    en: "Manage your store profile and application preferences.",
    hi: "अपने स्टोर प्रोफ़ाइल और ऐप प्राथमिकताओं का प्रबंधन करें।",
  },
  settingsProfileTitle: { en: "Store Profile", hi: "स्टोर प्रोफ़ाइल" },
  settingsProfileSub: {
    en: "Basic information about your medical store.",
    hi: "आपके मेडिकल स्टोर की बुनियादी जानकारी।",
  },
  settingsAppearanceTitle: { en: "Appearance", hi: "दिखावट" },
  settingsAppearanceSub: {
    en: "Choose your preferred application theme.",
    hi: "अपनी पसंदीदा ऐप थीम और भाषा चुनें।",
  },
  settingsSecurityTitle: { en: "Account & Security", hi: "खाता और सुरक्षा" },
  settingsSecuritySub: {
    en: "Your current account and store access information.",
    hi: "आपके वर्तमान खाते और स्टोर पहुँच की जानकारी।",
  },
  settingsSaveButton: { en: "Save Settings", hi: "सेटिंग्स सहेजें" },
  settingsSharedDeviceTitle: { en: "Shared Device & Session Security", hi: "साझा डिवाइस और सत्र सुरक्षा" },
  settingsSharedDeviceSub: {
    en: "Protect shared pharmacy counters with idle auto-lock and pre-switch safety checks.",
    hi: "साझा फ़ार्मेसी काउंटर को ऑटो-लॉक और सुरक्षित स्विच जांच से सुरक्षित रखें।",
  },
  settingsAutoLockLabel: { en: "Idle Auto-Lock Timeout", hi: "निष्क्रिय ऑटो-लॉक समय" },
  settingsAutoLockHint: {
    en: "Locking hides store screens without clearing unsynced local work or recovery records.",
    hi: "लॉक करने से स्क्रीन छिप जाती है, लेकिन अनसिंक डेटा और रिकवरी रिकॉर्ड सुरक्षित रहते हैं।",
  },
  settingsCheckPendingBtn: {
    en: "Check Pending Work on This Device",
    hi: "इस डिवाइस पर लंबित कार्य जांचें",
  },
  settingsChecking: { en: "Checking...", hi: "जांच हो रही है..." },
  settingsPendingSafe: {
    en: "No unsynced queue entries, open conflicts, or recovery locks found for this store.",
    hi: "इस स्टोर के लिए कोई अनसिंक कतार, खुला विवाद या रिकवरी लॉक नहीं मिला।",
  },
  settingsPendingWarn: {
    en: "Pending local work exists. Sync and download a SHA-256 verified backup before switching devices or clearing browser storage.",
    hi: "लंबित स्थानीय कार्य मौजूद हैं। डिवाइस बदलने या ब्राउज़र डेटा साफ़ करने से पहले सिंक करें और SHA-256 सत्यापित बैकअप डाउनलोड करें।",
  },
  authErrFullName: {
    en: "Please enter your full name.",
    hi: "कृपया अपना पूरा नाम दर्ज करें।",
  },
  authAccountCreated: {
    en: "Your account has been created. Please verify your email address.",
    hi: "आपका खाता बन गया है। कृपया अपना ईमेल पता सत्यापित करें।",
  },
  authResetLinkSent: {
    en: "Password reset link sent. Please check your inbox.",
    hi: "पासवर्ड रीसेट लिंक भेज दिया गया है। कृपया अपना इनबॉक्स जांचें।",
  },
  authErrEmailInUse: {
    en: "This email is already registered.",
    hi: "यह ईमेल पहले से पंजीकृत है।",
  },
  authErrInvalidEmail: {
    en: "Please enter a valid email address.",
    hi: "कृपया एक मान्य ईमेल पता दर्ज करें।",
  },
  authErrInvalidCredential: {
    en: "Incorrect email or password.",
    hi: "गलत ईमेल या पासवर्ड।",
  },
  authErrWeakPassword: {
    en: "Password must contain at least 6 characters.",
    hi: "पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।",
  },
  authErrUserNotFound: {
    en: "No account found with this email.",
    hi: "इस ईमेल से कोई खाता नहीं मिला।",
  },
  authErrTooManyRequests: {
    en: "Too many attempts. Please try later.",
    hi: "बहुत अधिक प्रयास किए गए। कृपया बाद में प्रयास करें।",
  },
  authErrNetwork: {
    en: "Network error. Check your internet.",
    hi: "नेटवर्क त्रुटि। कृपया अपना इंटरनेट जांचें।",
  },
  authErrGeneric: {
    en: "Authentication failed.",
    hi: "प्रमाणीकरण विफल रहा।",
  },
  authErrPopupClosed: {
    en: "Google sign-in was cancelled.",
    hi: "Google साइन-इन रद्द कर दिया गया।",
  },
  authErrPopupBlocked: {
    en: "Popup blocked. Allow popups and try again.",
    hi: "पॉपअप ब्लॉक है। पॉपअप की अनुमति दें और फिर से प्रयास करें।",
  },
  authErrUnauthorizedDomain: {
    en: "This domain is not authorized in Firebase.",
    hi: "यह डोमेन Firebase में अधिकृत नहीं है।",
  },
  authErrDifferentCredential: {
    en: "This email uses another sign-in method.",
    hi: "यह ईमेल किसी अन्य साइन-इन विधि का उपयोग करता है।",
  },
  authErrGoogleFailed: {
    en: "Google login failed.",
    hi: "Google लॉगिन विफल रहा।",
  },
  gateErrVerifyPermissions: {
    en: "We could not verify your account permissions. Please check your connection and try again.",
    hi: "हम आपके खाते की अनुमतियाँ सत्यापित नहीं कर सके। कृपया कनेक्शन जांचें और पुनः प्रयास करें।",
  },
  gateErrMissingInviteFields: {
    en: "Please enter both Store ID and Invitation ID.",
    hi: "कृपया स्टोर आईडी और आमंत्रण आईडी दोनों दर्ज करें।",
  },
  gateErrJoinFailed: {
    en: "Unable to join this store. Please verify your invitation details.",
    hi: "इस स्टोर से जुड़ने में असमर्थ। कृपया अपने आमंत्रण विवरण जांचें।",
  },
  gateVerifyEmailSent: {
    en: "Verification email sent. Please check your inbox and spam folder.",
    hi: "सत्यापन ईमेल भेज दिया गया है। कृपया अपना इनबॉक्स और स्पैम फ़ोल्डर जांचें।",
  },
  gateVerifyEmailSendFailed: {
    en: "Could not send verification email right now. Please try again shortly.",
    hi: "अभी सत्यापन ईमेल नहीं भेजा जा सका। कृपया थोड़ी देर में पुनः प्रयास करें।",
  },
  gateVerifyEmailNotYet: {
    en: "Email is not verified yet. Open the link from your inbox and try again.",
    hi: "ईमेल अभी सत्यापित नहीं हुआ है। अपने इनबॉक्स का लिंक खोलें और फिर प्रयास करें।",
  },
  gateVerifyEmailRefreshFailed: {
    en: "Unable to refresh account status. Please try again.",
    hi: "खाता स्थिति रीफ़्रेश करने में असमर्थ। कृपया पुनः प्रयास करें।",
  },
  settingsErrLoad: {
    en: "Unable to load store settings.",
    hi: "स्टोर सेटिंग्स लोड करने में असमर्थ।",
  },
  settingsErrPendingCheck: {
    en: "Unable to inspect pending local work on this device.",
    hi: "डिवाइस पर लंबित कार्य की जांच नहीं हो सकी।",
  },
  settingsErrOwnerOnly: {
    en: "Only the store owner can update these settings.",
    hi: "केवल स्टोर मालिक ही इन सेटिंग्स को अपडेट कर सकते हैं।",
  },
  settingsErrStoreNameRequired: {
    en: "Store name is required.",
    hi: "स्टोर का नाम आवश्यक है।",
  },
  settingsErrInvalidPhone: {
    en: "Please enter a valid phone number.",
    hi: "कृपया एक मान्य फ़ोन नंबर दर्ज करें।",
  },
  settingsErrInvalidEmail: {
    en: "Please enter a valid email address.",
    hi: "कृपया एक मान्य ईमेल पता दर्ज करें।",
  },
  settingsErrInvalidGstin: {
    en: "Please enter a valid 15-character GSTIN.",
    hi: "कृपया 15 अक्षरों का मान्य GSTIN दर्ज करें।",
  },
  settingsSaveSuccess: {
    en: "Store settings saved successfully to cloud.",
    hi: "स्टोर सेटिंग्स क्लाउड पर सफलतापूर्वक सहेजी गईं।",
  },
  settingsErrSave: {
    en: "Unable to save store settings.",
    hi: "स्टोर सेटिंग्स सहेजने में असमर्थ।",
  },
  settingsLoading: {
    en: "Loading store settings...",
    hi: "स्टोर सेटिंग्स लोड हो रही हैं...",
  },
  syncErrResolveConflict: {
    en: "Failed to resolve conflict.",
    hi: "विवाद हल करने में विफल।",
  },
  syncConflictPendingLocal: {
    en: "Pending local edit",
    hi: "लंबित स्थानीय बदलाव",
  },
  syncConflictImmutable: {
    en: "Immutable record mismatch",
    hi: "अपरिवर्तनीय रिकॉर्ड बेमेल",
  },
  syncConflictDivergence: {
    en: "Stock or balance divergence",
    hi: "स्टॉक या शेष अंतर",
  },
  syncConflictVersion: {
    en: "Version conflict",
    hi: "संस्करण विवाद",
  },
  syncConflictTenantMismatch: {
    en: "Tenant mismatch",
    hi: "टेनेंट बेमेल",
  },
  syncConflictInvalidRemote: {
    en: "Invalid cloud record",
    hi: "अमान्य क्लाउड रिकॉर्ड",
  },
  pwaUpdateTitle: {
    en: "New application update ready",
    hi: "नया एप्लिकेशन अपडेट तैयार है",
  },
  pwaUpdateBody: {
    en: "A newer version is ready offline. Finish any open billing before reloading to apply the update.",
    hi: "नया संस्करण ऑफ़लाइन तैयार है। अपडेट लागू करने के लिए रीलोड करने से पहले खुला बिल पूरा करें।",
  },
  pwaUpdateNow: {
    en: "Update Now",
    hi: "अभी अपडेट करें",
  },
  pwaUpdateLater: {
    en: "Later",
    hi: "बाद में",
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

export function formatCurrencyINR(paise: number, lang: AppLang = "en"): string {
  const safePaise = Number.isFinite(paise) ? Math.round(paise) : 0;
  const rupees = safePaise / 100;
  const locale = lang === "hi" ? "hi-IN" : "en-IN";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "INR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(rupees);
  } catch {
    return `₹${rupees.toFixed(2)}`;
  }
}

export function formatLocalizedDate(
  timestamp: number | undefined,
  lang: AppLang = "en",
): string {
  if (!timestamp || !Number.isFinite(timestamp)) {
    return lang === "hi" ? "अभी पुष्टि नहीं हुई" : "Not yet confirmed";
  }
  const locale = lang === "hi" ? "hi-IN" : "en-IN";
  try {
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    }).format(new Date(timestamp));
  } catch {
    return lang === "hi" ? "अज्ञात" : "Unknown";
  }
}

export function formatLocalizedNumber(value: number, lang: AppLang = "en"): string {
  const safe = Number.isFinite(value) ? value : 0;
  const locale = lang === "hi" ? "hi-IN" : "en-IN";
  try {
    return new Intl.NumberFormat(locale).format(safe);
  } catch {
    return String(safe);
  }
}

export function getComplianceLabelKeys(): ReadonlyArray<ComplianceLabelKey> {
  return Object.keys(LABELS) as ComplianceLabelKey[];
}

export function getAppLabelKeys(): ReadonlyArray<AppLabelKey> {
  return Object.keys(APP_LABELS) as AppLabelKey[];
}

export function getComplianceDictionaryEntry(key: ComplianceLabelKey): {
  readonly en: string;
  readonly hi: string;
} {
  return LABELS[key];
}

export function getAppDictionaryEntry(key: AppLabelKey): {
  readonly en: string;
  readonly hi: string;
} {
  return APP_LABELS[key];
}

