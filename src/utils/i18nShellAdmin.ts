import type { BilingualDict } from "./useAppLang";

export const APP_SHELL_DICT = {
  errReadRecoveryStore: {
    en: "Unable to read local recovery store.",
    hi: "स्थानीय रिकवरी स्टोर पढ़ने में असमर्थ।",
  },
  fallbackStoreName: {
    en: "My Medical Store",
    hi: "मेरा मेडिकल स्टोर",
  },
  navBlockedRecovery: {
    en: "CLOUD COMMITTED — LOCAL RECOVERY REQUIRED for invoice {invoice}. Complete local recovery before switching pages.",
    hi: "क्लाउड पर दर्ज — इनवॉइस {invoice} के लिए स्थानीय रिकवरी आवश्यक है। पृष्ठ बदलने से पहले स्थानीय रिकवरी पूरी करें।",
  },
  navBlockedRecoveryShort: {
    en: "Complete local save recovery for cloud-committed invoice {invoice} before navigating away from New Sale.",
    hi: "नई बिक्री छोड़ने से पहले क्लाउड-दर्ज इनवॉइस {invoice} की स्थानीय सहेजाई रिकवरी पूरी करें।",
  },
  recoveryAlreadyVerified: {
    en: "Cloud-committed invoice {invoice} was already saved and verified locally.",
    hi: "क्लाउड-दर्ज इनवॉइस {invoice} पहले ही स्थानीय रूप से सहेजा और सत्यापित हो चुका है।",
  },
  recoverySavedVerified: {
    en: "Cloud-committed invoice {invoice} saved and verified locally.",
    hi: "क्लाउड-दर्ज इनवॉइस {invoice} स्थानीय रूप से सहेजा और सत्यापित हो गया।",
  },
  recoveryFailedBanner: {
    en: "CLOUD COMMITTED — LOCAL RECOVERY REQUIRED ({invoice}): {detail}",
    hi: "क्लाउड पर दर्ज — स्थानीय रिकवरी आवश्यक ({invoice}): {detail}",
  },
  recoveryFailedDefault: {
    en: "Local recovery failed for {invoice}. Do not create a duplicate sale.",
    hi: "{invoice} के लिए स्थानीय रिकवरी विफल रही। डुप्लिकेट बिक्री न बनाएं।",
  },
  qaMedicinesSub: {
    en: "Medicine catalog",
    hi: "दवाइयों की सूची",
  },
  qaInventorySub: {
    en: "Batch stock & expiry",
    hi: "बैच स्टॉक और एक्सपायरी",
  },
  qaSalesSub: {
    en: "Sales & invoicing",
    hi: "बिक्री और बिलिंग",
  },
  qaPurchasesSub: {
    en: "Stock & invoices",
    hi: "स्टॉक और बिल",
  },
  qaSalesReturnsSub: {
    en: "Refunds & restock",
    hi: "रिफंड और रीस्टॉक",
  },
  qaPurchaseReturnsSub: {
    en: "Supplier returns",
    hi: "आपूर्तिकर्ता वापसी",
  },
  qaPaymentLedgerSub: {
    en: "Collections & payouts",
    hi: "लेन-देन खाता",
  },
  qaExpensesSub: {
    en: "Track store costs",
    hi: "स्टोर खर्च ट्रैक करें",
  },
  qaCustomersSub: {
    en: "Profiles & history",
    hi: "प्रोफ़ाइल और इतिहास",
  },
  qaSuppliersSub: {
    en: "Vendor directory",
    hi: "वेंडर डायरेक्टरी",
  },
  qaReportsSub: {
    en: "Business analytics",
    hi: "व्यापार विश्लेषण",
  },
  qaAccountingSub: {
    en: "Double-entry ledger",
    hi: "लेखा बही (GL)",
  },
  qaReconciliationSub: {
    en: "Bank & UPI match",
    hi: "बैंक और UPI मिलान",
  },
  qaStaffSub: {
    en: "Roles & invitations",
    hi: "भूमिकाएँ और स्टाफ",
  },
  qaAuditLogsSub: {
    en: "Activity history",
    hi: "गतिविधि इतिहास",
  },
  qaBackupSub: {
    en: "Export & restore",
    hi: "बैकअप और रीस्टोर",
  },
  qaComplianceSub: {
    en: "Licences, Rx & GST",
    hi: "लाइसेंस, Rx और GST",
  },
  qaSettingsSub: {
    en: "Store preferences",
    hi: "स्टोर प्राथमिकताएँ",
  },
  healthNetwork: {
    en: "Network connection",
    hi: "नेटवर्क कनेक्शन",
  },
  healthFirebaseConfig: {
    en: "Firebase configuration",
    hi: "Firebase कॉन्फ़िगरेशन",
  },
  healthConfigured: {
    en: "Configured",
    hi: "कॉन्फ़िगर है",
  },
  healthNotConfigured: {
    en: "Not configured",
    hi: "कॉन्फ़िगर नहीं",
  },
  healthStoreAccess: {
    en: "Store access",
    hi: "स्टोर एक्सेस",
  },
  healthVerified: {
    en: "Verified",
    hi: "सत्यापित",
  },
  healthFooter: {
    en: "Store access is verified through the access control layer.",
    hi: "एक्सेस कंट्रोल लेयर द्वारा स्टोर पहुँच सत्यापित है।",
  },
  qaOpenSalesSub: {
    en: "Open sales workspace",
    hi: "बिक्री कार्यक्षेत्र खोलें",
  },
  qaOpenMedicinesSub: {
    en: "Open medicine catalog",
    hi: "दवा सूची खोलें",
  },
  qaOpenPurchasesSub: {
    en: "Open purchase workspace",
    hi: "खरीद दर्ज करें",
  },
  qaOpenCustomersSub: {
    en: "Open customer records",
    hi: "ग्राहक रिकॉर्ड खोलें",
  },
  qaOpenPaymentsSub: {
    en: "Record & review payments",
    hi: "भुगतान खाता देखें",
  },
  qaOpenAccountingSub: {
    en: "Open ledgers & journals",
    hi: "बही-खाता खोलें",
  },
  qaOpenBankSub: {
    en: "Reconcile bank statements",
    hi: "बैंक मिलान खोलें",
  },
  qaOpenExpensesSub: {
    en: "Track store expenses",
    hi: "खर्च दर्ज करें",
  },
  qaViewMedicinesSub: {
    en: "View medicine catalog",
    hi: "दवा सूची देखें (केवल पढ़ने हेतु)",
  },
  qaViewInventorySub: {
    en: "View stock & batches",
    hi: "स्टॉक और बैच देखें",
  },
  salesReturnReasonDefault: {
    en: "Sales return for {invoice}",
    hi: "{invoice} के लिए बिक्री वापसी",
  },
  purchaseReturnReasonDefault: {
    en: "Purchase return for {invoice}",
    hi: "{invoice} के लिए खरीद वापसी",
  },
  ariaPrimaryNav: {
    en: "Primary navigation",
    hi: "मुख्य नेविगेशन",
  },
  ariaStoreModules: {
    en: "Store modules",
    hi: "स्टोर मॉड्यूल",
  },
  ariaCloseMenu: {
    en: "Close navigation menu",
    hi: "नेविगेशन मेनू बंद करें",
  },
  ariaOpenMenu: {
    en: "Open navigation menu",
    hi: "नेविगेशन मेनू खोलें",
  },
  ariaBreadcrumb: {
    en: "Breadcrumb",
    hi: "ब्रेडक्रंब",
  },
  ariaSwitchToHi: {
    en: "Switch language to Hindi",
    hi: "भाषा हिंदी में बदलें",
  },
  ariaSwitchToEn: {
    en: "Switch language to English",
    hi: "भाषा अंग्रेजी में बदलें",
  },
  recoveryStoreWarningTitle: {
    en: "Recovery store warning",
    hi: "रिकवरी स्टोर चेतावनी",
  },
  recoveryBannerStrictTitle: {
    en: "CLOUD COMMITTED — LOCAL RECOVERY REQUIRED ({count})",
    hi: "क्लाउड पर दर्ज — स्थानीय रिकवरी आवश्यक ({count})",
  },
  recoveryBannerPendingTitle: {
    en: "Pending Cloud-Committed Sale Recovery ({count})",
    hi: "लंबित क्लाउड-दर्ज बिक्री रिकवरी ({count})",
  },
  recoveryBannerBody: {
    en: "Invoice {invoice} was committed in Firestore but still needs verified local persistence. {supervisorNote}Do not re-bill.",
    hi: "इनवॉइस {invoice} Firestore में दर्ज है, लेकिन अभी सत्यापित स्थानीय सहेजाई शेष है। {supervisorNote}दोबारा बिल न बनाएं।",
  },
  recoverySupervisorNote: {
    en: "Supervisor recovery preserves original dispenser attribution. ",
    hi: "सुपरवाइज़र रिकवरी मूल वितरक का विवरण सुरक्षित रखती है। ",
  },
  terminalLockTitle: {
    en: "Terminal Local Recovery Lock ({count})",
    hi: "टर्मिनल स्थानीय रिकवरी लॉक ({count})",
  },
  terminalLockBody: {
    en: "Invoice {invoices} was committed in Firestore by another user and still needs verified local persistence on this device. This terminal is locked to prevent duplicate billing or sign-out until the original user, Store Owner, or Manager completes recovery.",
    hi: "इनवॉइस {invoices} किसी अन्य उपयोगकर्ता द्वारा Firestore में दर्ज किया गया है और इस डिवाइस पर सत्यापित स्थानीय सहेजाई शेष है। डुप्लिकेट बिलिंग या साइन-आउट रोकने के लिए यह टर्मिनल तब तक लॉक है जब तक मूल उपयोगकर्ता, स्टोर स्वामी या प्रबंधक रिकवरी पूरी न करे।",
  },
  helpKeyboardTitle: {
    en: "Keyboard navigation",
    hi: "कीबोर्ड नेविगेशन",
  },
  helpKeyboardBody: {
    en: "Press Tab to move between controls, Escape to close dialogs, and arrow keys inside Compliance tabs.",
    hi: "कंट्रोल के बीच जाने के लिए Tab, डायलॉग बंद करने के लिए Escape, और Compliance टैब में एरो कुंजियाँ दबाएं।",
  },
  helpOfflineTitle: {
    en: "Offline safety",
    hi: "ऑफ़लाइन सुरक्षा",
  },
  helpOfflineBody: {
    en: "Your local pharmacy database remains readable offline. Restricted Schedule H / H1 / X sales require an active online connection.",
    hi: "स्थानीय फ़ार्मेसी डेटाबेस ऑफ़लाइन भी उपलब्ध रहता है। शेड्यूल H / H1 / X बिक्री के लिए ऑनलाइन कनेक्शन आवश्यक है।",
  },
  helpBackupTitle: {
    en: "Backup & Restore",
    hi: "बैकअप और रीस्टोर",
  },
  helpBackupBody: {
    en: "Download SHA-256 verified store backups regularly from the Backup & Restore module before switching devices.",
    hi: "डिवाइस बदलने से पहले Backup & Restore मॉड्यूल से SHA-256 सत्यापित बैकअप नियमित डाउनलोड करें।",
  },
  loadingPlatformConsole: {
    en: "Loading platform console…",
    hi: "प्लेटफ़ॉर्म कंसोल लोड हो रहा है…",
  },
  navGroupDashboard: {
    en: "Dashboard",
    hi: "डैशबोर्ड",
  },
  navGroupBilling: {
    en: "New Sale / Billing",
    hi: "नई बिक्री / बिलिंग",
  },
  navGroupMedicinesStock: {
    en: "Medicines & Stock",
    hi: "दवाइयाँ और स्टॉक",
  },
  navGroupPurchaseSuppliers: {
    en: "Purchase & Suppliers",
    hi: "खरीद और सप्लायर",
  },
  navGroupCustomers: {
    en: "Customers",
    hi: "ग्राहक",
  },
  navGroupPaymentsExpenses: {
    en: "Payments & Expenses",
    hi: "भुगतान और खर्च",
  },
  navGroupReports: {
    en: "Reports",
    hi: "रिपोर्ट",
  },
  navGroupSettingsBackup: {
    en: "Settings & Backup",
    hi: "सेटिंग्स और बैकअप",
  },
  navGroupAdvanced: {
    en: "Advanced",
    hi: "एडवांस टूल्स",
  },
  sidebarCollapse: {
    en: "Collapse sidebar",
    hi: "साइडबार छोटा करें",
  },
  sidebarExpand: {
    en: "Expand sidebar",
    hi: "साइडबार बड़ा करें",
  },
} as const satisfies BilingualDict;

export const AUTH_GATE_DICT = {
  firebaseMissingTitle: {
    en: "Firebase Setup Required",
    hi: "Firebase सेटअप आवश्यक है",
  },
  errFirebaseMissing: {
    en: "Firebase configuration is missing. Check your .env.local file.",
    hi: "Firebase कॉन्फ़िगरेशन उपलब्ध नहीं है। अपनी .env.local फ़ाइल जांचें।",
  },
  firebaseMissingHint: {
    en: "Add your Firebase web configuration keys to .env.local and restart the app.",
    hi: "अपनी Firebase वेब कॉन्फ़िगरेशन कुंजियाँ .env.local में जोड़ें और ऐप पुनः चलाएँ।",
  },
  fallbackAccountName: {
    en: "Account",
    hi: "खाता",
  },
  heroBadge: {
    en: "SMARTER PHARMACY MANAGEMENT",
    hi: "स्मार्ट फ़ार्मेसी प्रबंधन",
  },
  heroLine1: {
    en: "Your pharmacy.",
    hi: "आपकी फ़ार्मेसी।",
  },
  heroLine2: {
    en: "One smart",
    hi: "एक स्मार्ट",
  },
  heroLine3: {
    en: "workspace.",
    hi: "कार्यक्षेत्र।",
  },
  heroBody: {
    en: "Manage your pharmacy operations, inventory, billing and daily business from one secure workspace.",
    hi: "एक सुरक्षित कार्यक्षेत्र से अपनी फ़ार्मेसी के संचालन, इन्वेंट्री, बिलिंग और दैनिक व्यापार का प्रबंधन करें।",
  },
  heroFeature1: {
    en: "Real-time cloud synchronization",
    hi: "रीयल-टाइम क्लाउड सिंक्रोनाइज़ेशन",
  },
  heroFeature2: {
    en: "Offline-ready local workspace",
    hi: "ऑफ़लाइन-तैयार स्थानीय कार्यक्षेत्र",
  },
  heroFeature3: {
    en: "Secure role-based access control",
    hi: "सुरक्षित भूमिका-आधारित एक्सेस नियंत्रण",
  },
  heroFooterLeft: {
    en: "SMART MEDICAL STORE",
    hi: "स्मार्ट मेडिकल स्टोर",
  },
  heroFooterRight: {
    en: "BUILT FOR PHARMACIES",
    hi: "फ़ार्मेसियों के लिए निर्मित",
  },
  ariaThemeSelection: {
    en: "Theme selection",
    hi: "थीम चयन",
  },
  ariaGateUtility: {
    en: "Language and theme controls",
    hi: "भाषा और थीम नियंत्रण",
  },
  themeOptionTitle: {
    en: "{theme} theme",
    hi: "{theme} थीम",
  },
  eyebrowLogin: {
    en: "WELCOME BACK",
    hi: "पुनः स्वागत है",
  },
  eyebrowSignup: {
    en: "GET STARTED",
    hi: "शुरू करें",
  },
  eyebrowReset: {
    en: "ACCOUNT RECOVERY",
    hi: "खाता पुनर्प्राप्ति",
  },
  subtitleLogin: {
    en: "Enter your credentials to access your pharmacy workspace.",
    hi: "अपने फ़ार्मेसी कार्यक्षेत्र तक पहुँचने के लिए विवरण दर्ज करें।",
  },
  subtitleSignup: {
    en: "Create your account to register or manage your medical store.",
    hi: "अपना मेडिकल स्टोर पंजीकृत या प्रबंधित करने के लिए खाता बनाएं।",
  },
  subtitleReset: {
    en: "Enter your email address to receive a password reset link.",
    hi: "पासवर्ड रीसेट लिंक प्राप्त करने के लिए अपना ईमेल पता दर्ज करें।",
  },
  orContinueEmail: {
    en: "OR CONTINUE WITH EMAIL",
    hi: "या ईमेल से जारी रखें",
  },
  placeholderFullName: {
    en: "Enter your full name",
    hi: "अपना पूरा नाम दर्ज करें",
  },
  placeholderEmail: {
    en: "you@example.com",
    hi: "you@example.com",
  },
  placeholderPassword: {
    en: "Enter your password",
    hi: "अपना पासवर्ड दर्ज करें",
  },
  confirmPasswordLabel: {
    en: "Confirm password",
    hi: "पासवर्ड की पुष्टि करें",
  },
  placeholderConfirmPassword: {
    en: "Re-enter your password",
    hi: "अपना पासवर्ड दोबारा दर्ज करें",
  },
  passwordHintSignup: {
    en: "Minimum 6 characters required.",
    hi: "कम से कम 6 अक्षरों का पासवर्ड आवश्यक है।",
  },
  errPasswordMismatch: {
    en: "Passwords do not match. Please check and try again.",
    hi: "दोनों पासवर्ड मेल नहीं खा रहे हैं। कृपया जांचें और पुनः प्रयास करें।",
  },
  errUserDisabled: {
    en: "This account has been disabled. Contact support or your store owner.",
    hi: "यह खाता अक्षम कर दिया गया है। सहायता या स्टोर मालिक से संपर्क करें।",
  },
  errOperationNotAllowed: {
    en: "This sign-in method is currently disabled in Firebase.",
    hi: "यह साइन-इन विधि वर्तमान में Firebase में अक्षम है।",
  },
  errInvalidEmailInput: {
    en: "Please enter a valid email address.",
    hi: "कृपया एक मान्य ईमेल पता दर्ज करें।",
  },
  ariaHidePassword: {
    en: "Hide password",
    hi: "पासवर्ड छिपाएं",
  },
  ariaShowPassword: {
    en: "Show password",
    hi: "पासवर्ड दिखाएं",
  },
  hide: {
    en: "Hide",
    hi: "छिपाएं",
  },
  show: {
    en: "Show",
    hi: "दिखाएं",
  },
  submitLogin: {
    en: "Sign in to workspace →",
    hi: "कार्यक्षेत्र में साइन इन करें →",
  },
  submitSignup: {
    en: "Create account →",
    hi: "खाता बनाएं →",
  },
  submitReset: {
    en: "Send reset link →",
    hi: "रीसेट लिंक भेजें →",
  },
  noAccount: {
    en: "Don't have an account?",
    hi: "क्या आपका खाता नहीं है?",
  },
  createAccountLink: {
    en: "Create account",
    hi: "खाता बनाएं",
  },
  haveAccount: {
    en: "Already have an account?",
    hi: "क्या पहले से खाता है?",
  },
  signInLink: {
    en: "Sign in",
    hi: "साइन इन करें",
  },
  rememberedPassword: {
    en: "Remembered your password?",
    hi: "क्या आपको पासवर्ड याद आ गया?",
  },
  protectedByFirebase: {
    en: "Your account is protected by Firebase Authentication.",
    hi: "आपका खाता Firebase Authentication द्वारा सुरक्षित है।",
  },
  secureWorkspace: {
    en: "Secure workspace",
    hi: "सुरक्षित कार्यक्षेत्र",
  },
  signOutRecoveryVolatile: {
    en: "Cloud committed — local recovery required: {count} restricted sale(s) ({invoices}) exist only in memory because local recovery storage failed. Recover locally before signing out or closing this tab.",
    hi: "क्लाउड पर दर्ज — स्थानीय रिकवरी आवश्यक है: {count} प्रतिबंधित बिक्री ({invoices}) केवल मेमोरी में मौजूद हैं क्योंकि स्थानीय रिकवरी स्टोरेज विफल रहा। साइन आउट करने या यह टैब बंद करने से पहले स्थानीय रिकवरी पूरी करें।",
  },
  signOutRecoveryStoreUnavailable: {
    en: "Unable to verify the local recovery queue right now. Resolve recovery status before signing out.",
    hi: "अभी स्थानीय रिकवरी कतार सत्यापित नहीं हो सकी। साइन आउट करने से पहले रिकवरी स्थिति हल करें।",
  },
  signOutRecoveryLocalPending: {
    en: "Complete local save recovery for cloud-committed invoice {invoice} before signing out.",
    hi: "साइन आउट करने से पहले क्लाउड-दर्ज इनवॉइस {invoice} की स्थानीय सहेजाई रिकवरी पूरी करें।",
  },
  signOutRecoveryOtherUserPending: {
    en: "{count} unresolved cloud-committed sale recovery record(s) belong to another user on this terminal. Sign out to let the original pharmacist or an owner/manager sign in and recover them?",
    hi: "{count} अनसुलझे क्लाउड-दर्ज बिक्री रिकवरी रिकॉर्ड इस टर्मिनल पर किसी अन्य उपयोगकर्ता के हैं। क्या साइन आउट करें ताकि मूल फार्मासिस्ट या मालिक/प्रबंधक साइन इन करके उन्हें रिकवर कर सकें?",
  },
  signOutRecoveryContextMissing: {
    en: "{count} pending cloud-committed sale recovery record(s) exist on this device and your store recovery context could not be verified. Unlock and restore store access before signing out.",
    hi: "इस डिवाइस पर {count} लंबित क्लाउड-दर्ज बिक्री रिकवरी रिकॉर्ड मौजूद हैं और आपका स्टोर रिकवरी संदर्भ सत्यापित नहीं हो सका। साइन आउट करने से पहले सत्र अनलॉक करके स्टोर एक्सेस बहाल करें।",
  },
  signOutRecoveryGeneric: {
    en: "Pending local recovery work must be reviewed before signing out.",
    hi: "साइन आउट करने से पहले लंबित स्थानीय रिकवरी कार्य की समीक्षा आवश्यक है।",
  },
  signOutFailed: {
    en: "Unable to sign out right now. Please try again.",
    hi: "अभी साइन आउट नहीं हो सका। कृपया पुनः प्रयास करें।",
  },
} as const satisfies BilingualDict;

export const ACCESS_GATE_DICT = {
  fallbackStoreName: {
    en: "My Store",
    hi: "मेरा स्टोर",
  },
  signedInAs: {
    en: "Signed in as {email}",
    hi: "साइन-इन खाता: {email}",
  },
  verifyEmailBody: {
    en: "Before registering a store or accepting a staff invitation, please verify {email}.",
    hi: "स्टोर पंजीकृत करने या स्टाफ आमंत्रण स्वीकार करने से पहले कृपया {email} सत्यापित करें।",
  },
  verifyEmailSteps: {
    en: "Open the verification email (check your Spam folder too), tap the link, and press Continue below.",
    hi: "सत्यापन ईमेल खोलें (स्पैम फ़ोल्डर भी जांचें), लिंक पर क्लिक करें और नीचे जारी रखें दबाएं।",
  },
  checking: {
    en: "Checking...",
    hi: "जांच हो रही है...",
  },
  verifiedContinue: {
    en: "I have verified — continue",
    hi: "मैंने सत्यापित कर लिया — जारी रखें",
  },
  resendVerification: {
    en: "Resend verification email",
    hi: "सत्यापन ईमेल पुनः भेजें",
  },
  backToRegistration: {
    en: "Back to registration",
    hi: "पंजीकरण पर वापस जाएं",
  },
  joinTitle: {
    en: "Join an existing store",
    hi: "मौजूदा स्टोर से जुड़ें",
  },
  joinSubtitle: {
    en: "Enter the Store ID and Invitation ID shared by your Store Owner.",
    hi: "अपने स्टोर स्वामी द्वारा साझा की गई Store ID और Invitation ID दर्ज करें।",
  },
  joinEmailReminder: {
    en: "Invitation will be matched with: {email}",
    hi: "आमंत्रण इस ईमेल से मिलाया जाएगा: {email}",
  },
  storeIdLabel: {
    en: "Store ID *",
    hi: "स्टोर आईडी *",
  },
  storeIdPlaceholder: {
    en: "Enter Store ID",
    hi: "स्टोर आईडी दर्ज करें",
  },
  invitationIdLabel: {
    en: "Invitation ID *",
    hi: "आमंत्रण आईडी *",
  },
  invitationIdPlaceholder: {
    en: "Enter Invitation ID",
    hi: "आमंत्रण आईडी दर्ज करें",
  },
  joiningStore: {
    en: "Joining store...",
    hi: "स्टोर से जुड़ रहे हैं...",
  },
  acceptInvitation: {
    en: "Accept invitation",
    hi: "आमंत्रण स्वीकार करें",
  },
  pendingBody: {
    en: "Your store registration request has been submitted and is waiting for administrator review. Access will unlock automatically once approved.",
    hi: "आपका स्टोर पंजीकरण अनुरोध जमा कर दिया गया है और प्रशासक की समीक्षा की प्रतीक्षा में है। स्वीकृति मिलते ही एक्सेस स्वतः चालू हो जाएगा।",
  },
  pendingNextStep: {
    en: "You can keep this tab open or click Check again below to refresh your approval status.",
    hi: "आप इस टैब को खुला रख सकते हैं या नीचे 'पुनः जांचें' पर क्लिक कर सकते हैं।",
  },
  rejectedBody: {
    en: "Your store registration request was not approved. Please contact the platform administrator if you believe this is an error.",
    hi: "आपका स्टोर पंजीकरण अनुरोध स्वीकृत नहीं किया गया। यदि आपको लगता है कि यह त्रुटि है, तो कृपया प्लेटफ़ॉर्म व्यवस्थापक से संपर्क करें।",
  },
  rejectedNextStep: {
    en: "You can sign out and switch to another verified account at any time.",
    hi: "आप किसी भी समय साइन आउट करके दूसरे सत्यापित खाते में स्विच कर सकते हैं।",
  },
  suspendedBody: {
    en: "Your store account or staff membership is currently suspended. Please contact your store owner or platform administrator.",
    hi: "आपका स्टोर खाता या स्टाफ सदस्यता वर्तमान में निलंबित है। कृपया अपने स्टोर स्वामी या प्लेटफ़ॉर्म व्यवस्थापक से संपर्क करें।",
  },
  suspendedNextStep: {
    en: "Once your store owner or platform admin reactivates access, sign in again to resume work.",
    hi: "जब आपका स्टोर स्वामी या एडमिन एक्सेस बहाल कर दे, तो कार्य जारी रखने के लिए पुनः साइन इन करें।",
  },
  pendingStorePrefix: {
    en: " (pending)",
    hi: " (लंबित)",
  },
} as const satisfies BilingualDict;

export const SETTINGS_DICT = {
  storeNameLabel: {
    en: "Store Name *",
    hi: "स्टोर का नाम *",
  },
  storeNamePlaceholder: {
    en: "Enter store name",
    hi: "स्टोर का नाम दर्ज करें",
  },
  ownerNameLabel: {
    en: "Owner Name",
    hi: "मालिक का नाम",
  },
  ownerNamePlaceholder: {
    en: "Owner full name",
    hi: "मालिक का पूरा नाम",
  },
  phoneLabel: {
    en: "Phone Number",
    hi: "फ़ोन नंबर",
  },
  phonePlaceholder: {
    en: "Contact number",
    hi: "संपर्क नंबर",
  },
  emailLabel: {
    en: "Email Address",
    hi: "ईमेल पता",
  },
  emailPlaceholder: {
    en: "Store email",
    hi: "स्टोर ईमेल",
  },
  gstinLabel: {
    en: "GSTIN (Optional)",
    hi: "GSTIN (वैकल्पिक)",
  },
  gstinPlaceholder: {
    en: "e.g. 27ABCDE1234F1Z5",
    hi: "उदा. 27ABCDE1234F1Z5",
  },
  addressLabel: {
    en: "Address",
    hi: "पता",
  },
  addressPlaceholder: {
    en: "Street address",
    hi: "सड़क का पता",
  },
  cityLabel: {
    en: "City",
    hi: "शहर",
  },
  cityPlaceholder: {
    en: "City",
    hi: "शहर",
  },
  stateLabel: {
    en: "State",
    hi: "राज्य",
  },
  statePlaceholder: {
    en: "State",
    hi: "राज्य",
  },
  postalCodeLabel: {
    en: "Postal Code",
    hi: "पिन कोड",
  },
  postalCodePlaceholder: {
    en: "Postal code",
    hi: "पिन कोड",
  },
  languageDualLabel: {
    en: "Language / भाषा",
    hi: "भाषा / Language",
  },
  langEnglish: {
    en: "English",
    hi: "English (अंग्रेजी)",
  },
  langHindi: {
    en: "हिन्दी (Hindi)",
    hi: "हिन्दी",
  },
  recoveryLocksLabel: {
    en: "Recovery locks",
    hi: "रिकवरी लॉक",
  },
  accountIdLabel: {
    en: "Account ID",
    hi: "खाता आईडी",
  },
  storeIdLabel: {
    en: "Store ID",
    hi: "स्टोर आईडी",
  },
  storeNameSummaryLabel: {
    en: "Store Name",
    hi: "स्टोर का नाम",
  },
  currentRoleLabel: {
    en: "Current Role",
    hi: "वर्तमान भूमिका",
  },
  notAvailable: {
    en: "Not available",
    hi: "उपलब्ध नहीं",
  },
  permissionsFooterNote: {
    en: "Store access and permissions are controlled by your account role.",
    hi: "स्टोर पहुँच और अनुमतियाँ आपकी खाते की भूमिका से नियंत्रित होती हैं।",
  },
  autoLock5: { en: "5 minutes", hi: "5 मिनट" },
  autoLock15: { en: "15 minutes", hi: "15 मिनट" },
  autoLock30: { en: "30 minutes", hi: "30 मिनट" },
  autoLock60: { en: "60 minutes", hi: "60 मिनट" },
  autoLock0: { en: "Disabled", hi: "बंद" },
  brandingTitle: {
    en: "Bill Branding (Logo, Signature & Footer)",
    hi: "बिल ब्रांडिंग (लोगो, हस्ताक्षर और फुटर)",
  },
  brandingSub: {
    en: "Add your medical logo, owner signature, and a custom note. Automatically applied to every A4/Thermal bill and PDF.",
    hi: "अपना मेडिकल लोगो, हस्ताक्षर और कस्टम नोट जोड़ें। हर A4/थर्मल बिल और PDF में अपने-आप जुड़ जाएगा।",
  },
  logoLabel: { en: "Medical Store Logo", hi: "मेडिकल स्टोर लोगो" },
  uploadLogo: { en: "Upload logo", hi: "लोगो अपलोड करें" },
  removeLogo: { en: "Remove logo", hi: "लोगो हटाएँ" },
  noLogoHint: {
    en: "No logo added yet (PNG, JPG or WebP, max 5 MB).",
    hi: "अभी कोई लोगो नहीं जोड़ा गया (PNG, JPG या WebP, अधिकतम 5 MB)।",
  },
  signatureLabel: { en: "Owner / Authorised Signature", hi: "स्वामी / अधिकृत हस्ताक्षर" },
  drawSignatureTab: { en: "Draw signature", hi: "हस्ताक्षर बनाएँ" },
  uploadSignatureBtn: { en: "Upload image", hi: "इमेज अपलोड करें" },
  clearPad: { en: "Clear", hi: "साफ़ करें" },
  applySignature: { en: "Use signature", hi: "हस्ताक्षर लगाएँ" },
  removeSignature: { en: "Remove signature", hi: "हस्ताक्षर हटाएँ" },
  signaturePadHint: {
    en: "Sign inside the box using mouse, stylus, or finger.",
    hi: "माउस, स्टाइलस या उंगली से बॉक्स के अंदर हस्ताक्षर करें।",
  },
  footerNoteLabel: {
    en: "Custom Bill Footer / Note",
    hi: "कस्टम बिल फुटर / नोट",
  },
  footerNotePlaceholder: {
    en: "e.g. Thank you for visiting! Please check medicines before leaving.",
    hi: "जैसे: आने के लिए धन्यवाद! कृपया दवाइयाँ जाँचकर ले जाएँ।",
  },
  livePreviewTitle: { en: "Live Bill Header Preview", hi: "बिल हेडर लाइव पूर्वावलोकन" },
  livePreviewSub: {
    en: "Updates automatically on every A4 invoice, Thermal receipt, and PDF download.",
    hi: "हर A4 बिल, थर्मल रसीद और PDF डाउनलोड में अपने-आप लागू होता है।",
  },
  localBrandingNote: {
    en: "Store name, owner name, phone, email, GSTIN and address sync securely to the cloud across devices. Logo, signature and bill footer note are saved on this device and embedded offline into every PDF and HTML bill.",
    hi: "स्टोर का नाम, स्वामी का नाम, फ़ोन, ईमेल, GSTIN और पता सभी डिवाइस पर क्लाउड में सुरक्षित सिंक होते हैं। लोगो, हस्ताक्षर और बिल नोट इस डिवाइस पर सेव होकर ऑफ़लाइन भी हर PDF और HTML बिल में जुड़ते हैं।",
  },
  brandingErrSaveLocal: {
    en: "Could not save logo/signature in browser storage (image may be too large).",
    hi: "लोगो/हस्ताक्षर ब्राउज़र में सेव नहीं हो सके (इमेज बहुत बड़ी हो सकती है)।",
  },
  brandingNoticeApplied: {
    en: "Signature ready — click Save Settings to apply it across all bills.",
    hi: "हस्ताक्षर तैयार है — सभी बिलों पर लगाने के लिए सेटिंग्स सेव करें पर क्लिक करें।",
  },
} as const satisfies BilingualDict;

export const SUPER_ADMIN_DICT = {
  brand: { en: "Smart Medical", hi: "स्मार्ट मेडिकल" },
  tagline: { en: "Platform Admin", hi: "प्लेटफ़ॉर्म एडमिन" },
  platform: { en: "Platform", hi: "प्लेटफ़ॉर्म" },
  superAdmin: { en: "Super Admin", hi: "सुपर एडमिन" },
  adminFallback: { en: "Platform administrator", hi: "प्लेटफ़ॉर्म एडमिन" },
  unnamedStore: { en: "Unnamed store", hi: "अनाम स्टोर" },
  notAvailable: { en: "Not available", hi: "उपलब्ध नहीं" },
  navOverview: { en: "Overview", hi: "सारांश" },
  navApps: { en: "Applications", hi: "आवेदन" },
  navStores: { en: "Stores", hi: "स्टोर" },
  navSystem: { en: "System & Access", hi: "सिस्टम और एक्सेस" },
  ariaSidebarNav: {
    en: "Platform administration navigation",
    hi: "प्लेटफ़ॉर्म एडमिन नेविगेशन",
  },
  ariaAdminSections: {
    en: "Admin sections",
    hi: "एडमिन अनुभाग",
  },
  ariaOpenMenu: { en: "Open navigation menu", hi: "मेनू खोलें" },
  ariaSwitchToHi: { en: "Switch to Hindi", hi: "हिंदी में बदलें" },
  ariaSwitchToEn: { en: "Switch to English", hi: "अंग्रेजी में बदलें" },
  switchToHindiBtn: { en: "Switch to हिंदी", hi: "Switch to English" },
  ariaThemeSelection: { en: "Theme selection", hi: "थीम चयन" },
  themeLight: { en: "Light", hi: "लाइट" },
  themeDark: { en: "Dark", hi: "डार्क" },
  themeSystem: { en: "System", hi: "सिस्टम" },
  themeLightMode: { en: "Light", hi: "लाइट मोड" },
  themeDarkMode: { en: "Dark", hi: "डार्क मोड" },
  themeOptionTitle: { en: "{theme} theme", hi: "{theme} थीम" },
  refresh: { en: "Refresh", hi: "रिफ्रेश" },
  signOut: { en: "Sign out", hi: "साइन आउट" },
  viewDetails: { en: "Details", hi: "विवरण देखें" },
  approve: { en: "Approve", hi: "स्वीकृत करें" },
  reject: { en: "Reject", hi: "अस्वीकार करें" },
  suspend: { en: "Suspend", hi: "निलंबित करें" },
  activate: { en: "Activate", hi: "सक्रिय करें" },
  close: { en: "Close", hi: "बंद करें" },
  cancel: { en: "Cancel", hi: "रद्द करें" },
  retry: { en: "Retry", hi: "पुनः प्रयास" },
  clear: { en: "Clear", hi: "रीसेट" },
  newest: { en: "Newest first", hi: "नया पहले" },
  oldest: { en: "Oldest first", hi: "पुराना पहले" },
  byName: { en: "Store name", hi: "नाम के अनुसार" },
  all: { en: "All", hi: "सभी" },
  pending: { en: "Pending", hi: "लंबित" },
  approved: { en: "Approved", hi: "स्वीकृत" },
  rejected: { en: "Rejected", hi: "अस्वीकृत" },
  active: { en: "Active", hi: "सक्रिय" },
  suspended: { en: "Suspended", hi: "निलंबित" },
  online: { en: "Online", hi: "ऑनलाइन" },
  offline: { en: "Offline", hi: "ऑफ़लाइन" },
  copied: { en: "Copied", hi: "कॉपी हो गया" },
  copiedLabel: { en: "{label} copied", hi: "{label} कॉपी हो गया" },
  copyLabel: { en: "Copy {label}", hi: "{label} कॉपी करें" },
  labelApplicationId: { en: "Application ID", hi: "आवेदन आईडी" },
  labelStoreId: { en: "Store ID", hi: "स्टोर आईडी" },
  labelAdminUid: { en: "Admin UID", hi: "एडमिन UID" },
  labelOwnerUid: { en: "Owner UID", hi: "मालिक UID" },
  errCopyClipboard: {
    en: "Unable to copy to clipboard.",
    hi: "क्लिपबोर्ड पर कॉपी नहीं हो सका।",
  },
  errFirebaseMissing: {
    en: "Firebase database is not configured.",
    hi: "Firebase डेटाबेस कॉन्फ़िगर नहीं है।",
  },
  errPermApps: {
    en: "Permission denied while loading store applications. Publish the latest firestore.rules and verify your UID is active in platformAdmins.",
    hi: "स्टोर आवेदन लोड करने की अनुमति नहीं मिली। Firebase में नवीनतम firestore.rules प्रकाशित करें और सुनिश्चित करें कि आपका UID platformAdmins में active है।",
  },
  errPermStores: {
    en: "Permission denied while loading stores. Publish the latest firestore.rules and verify your UID is active in platformAdmins.",
    hi: "स्टोर रिकॉर्ड लोड करने की अनुमति नहीं मिली। Firebase में नवीनतम firestore.rules प्रकाशित करें और सुनिश्चित करें कि आपका UID platformAdmins में active है।",
  },
  errLoadStores: {
    en: "Store data could not be loaded. Check your connection and try again.",
    hi: "स्टोर डेटा लोड नहीं हो सका। अपना इंटरनेट कनेक्शन जांचें।",
  },
  errLoadApps: {
    en: "Application data could not be loaded. Check your connection and try again.",
    hi: "आवेदन डेटा लोड नहीं हो सका। अपना इंटरनेट कनेक्शन जांचें।",
  },
  errLiveStores: {
    en: "Unable to receive live store updates.",
    hi: "लाइव स्टोर अपडेट प्राप्त नहीं हो सके।",
  },
  errStorePermissions: {
    en: "Store data could not be loaded. Check Firestore permissions.",
    hi: "स्टोर डेटा लोड नहीं हो सका। Firestore अनुमतियाँ जांचें।",
  },
  errAppPermissions: {
    en: "Application data could not be loaded. Check Firestore permissions.",
    hi: "आवेदन डेटा लोड नहीं हो सका। Firestore अनुमतियाँ जांचें।",
  },
  successApproved: {
    en: "{store} approved and store tenant created.",
    hi: "{store} को स्वीकृत कर दिया गया और स्टोर सक्रिय है।",
  },
  successRejected: {
    en: "{store} application rejected.",
    hi: "{store} का आवेदन अस्वीकार कर दिया गया।",
  },
  successSuspended: {
    en: "{store} has been suspended.",
    hi: "{store} को निलंबित कर दिया गया।",
  },
  successActivated: {
    en: "{store} has been activated.",
    hi: "{store} को पुनः सक्रिय कर दिया गया।",
  },
  errActionPermission: {
    en: "Permission denied for this action. Verify deployed firestore.rules and active platformAdmins access.",
    hi: "इस कार्रवाई की अनुमति नहीं मिली। नवीनतम firestore.rules और platformAdmins स्थिति जांचें।",
  },
  errActionGeneric: {
    en: "Action could not be completed. Please try again.",
    hi: "कार्रवाई पूरी नहीं हो सकी। कृपया पुनः प्रयास करें।",
  },
  subtitleOverview: {
    en: "Monitor registered pharmacies, pending applications, and platform controls.",
    hi: "पंजीकृत मेडिकल स्टोर और नए आवेदनों को एक ही स्थान से नियंत्रित करें।",
  },
  subtitleApplications: {
    en: "Search, review, approve, or reject store registration requests.",
    hi: "सभी स्टोर पंजीकरण अनुरोध देखें, जांचें, स्वीकृत या अस्वीकार करें।",
  },
  subtitleStores: {
    en: "Search active and suspended pharmacies, inspect details, and toggle access.",
    hi: "सभी स्वीकृत स्टोर खोजें, विवरण देखें, सक्रिय या निलंबित करें।",
  },
  subtitleSystem: {
    en: "Inspect your admin session, Firestore listener health, and display preferences.",
    hi: "अपने एडमिन खाते, लाइव कनेक्शन और थीम/भाषा सेटिंग्स का प्रबंधन करें।",
  },
  ariaPlatformMetrics: { en: "Platform metrics", hi: "प्लेटफ़ॉर्म आंकड़े" },
  statTotalStores: { en: "Total stores", hi: "कुल स्टोर" },
  statViewAllStores: { en: "View all stores", hi: "सभी पंजीकृत रिकॉर्ड" },
  statActiveStores: { en: "Active stores", hi: "सक्रिय स्टोर" },
  statFilterActive: { en: "Filter active", hi: "फ़िल्टर: सक्रिय" },
  statSuspendedStores: { en: "Suspended stores", hi: "निलंबित स्टोर" },
  statFilterSuspended: { en: "Filter suspended", hi: "फ़िल्टर: निलंबित" },
  statPendingApps: { en: "Pending applications", hi: "लंबित आवेदन" },
  statReviewQueue: { en: "Review queue", hi: "समीक्षा करें" },
  panelPendingAppsTitle: { en: "Pending store applications", hi: "लंबित स्टोर आवेदन" },
  panelPendingAppsSub: {
    en: "Review new registration requests before granting access.",
    hi: "एक्सेस देने से पहले नए पंजीकरण अनुरोधों की समीक्षा करें।",
  },
  viewAll: { en: "View all", hi: "सभी आवेदन देखें" },
  appsUnavailable: { en: "Applications unavailable", hi: "आवेदन लोड त्रुटि" },
  fixGuide: { en: "Fix guide", hi: "समाधान देखें" },
  noPendingAppsTitle: { en: "No pending applications", hi: "कोई लंबित आवेदन नहीं" },
  noPendingAppsSub: {
    en: "New store registration requests will appear here.",
    hi: "नए स्टोर पंजीकरण अनुरोध यहाँ दिखाई देंगे।",
  },
  panelRecentStoresTitle: { en: "Recent registered stores", hi: "हालिया पंजीकृत स्टोर" },
  panelRecentStoresSub: {
    en: "Live store records synced from Firebase.",
    hi: "Firebase से लाइव अपडेट किए गए स्टोर रिकॉर्ड।",
  },
  manageAllStores: { en: "Manage all stores", hi: "सभी स्टोर देखें" },
  storesUnavailable: { en: "Stores unavailable", hi: "स्टोर लोड त्रुटि" },
  noStoresTitle: { en: "No stores registered yet", hi: "अभी कोई स्टोर पंजीकृत नहीं है" },
  noStoresSub: {
    en: "Approved stores will appear here automatically.",
    hi: "आवेदन स्वीकृत करने के बाद स्टोर यहाँ दिखेंगे।",
  },
  thStore: { en: "Store", hi: "स्टोर" },
  thStoreId: { en: "Store ID", hi: "स्टोर आईडी" },
  thOwner: { en: "Owner", hi: "मालिक" },
  thLocation: { en: "Location", hi: "स्थान" },
  thStatus: { en: "Status", hi: "स्थिति" },
  thSubmitted: { en: "Submitted", hi: "दिनांक" },
  thCreated: { en: "Created", hi: "पंजीकरण" },
  thActions: { en: "Actions", hi: "कार्रवाई" },
  dtEmail: { en: "Email", hi: "ईमेल" },
  dtPhone: { en: "Phone", hi: "फ़ोन" },
  dtAddress: { en: "Address", hi: "पता" },
  dtAppIdUid: { en: "Application ID / UID", hi: "आवेदन आईडी / UID" },
  dtLinkedStoreId: { en: "Linked Store ID", hi: "स्टोर आईडी" },
  dtRegDate: { en: "Registration date", hi: "पंजीकरण तिथि" },
  dtOwnerName: { en: "Owner name", hi: "मालिक का नाम" },
  dtOwnerPhone: { en: "Owner phone", hi: "फ़ोन" },
  dtOwnerEmail: { en: "Owner email", hi: "मालिक का ईमेल" },
  dtOwnerUid: { en: "Owner UID", hi: "मालिक UID" },
  statusConnected: { en: "Connected", hi: "कनेक्टेड" },
  statusPermDenied: { en: "Permission denied", hi: "अनुमति नहीं" },
  statusLoading: { en: "Loading…", hi: "लोड हो रहा है…" },
  statusError: { en: "Error", hi: "त्रुटि" },
  ariaFilterApps: { en: "Filter applications by status", hi: "स्थिति से आवेदन फ़िल्टर करें" },
  ariaSearchApps: { en: "Search applications", hi: "आवेदन खोजें" },
  placeholderSearchApps: {
    en: "Search store, owner, email or city…",
    hi: "स्टोर, मालिक, ईमेल या शहर खोजें…",
  },
  ariaSortApps: { en: "Sort applications", hi: "आवेदन क्रमबद्ध करें" },
  noMatchAppsTitle: { en: "No matching applications", hi: "कोई मेल खाने वाला आवेदन नहीं मिला" },
  noMatchAppsSub: {
    en: "Try a different filter or clear the search box.",
    hi: "दूसरा फ़िल्टर या खोज शब्द आज़माएँ।",
  },
  ariaFilterStores: { en: "Filter stores by status", hi: "स्थिति से स्टोर फ़िल्टर करें" },
  ariaSearchStores: { en: "Search registered stores", hi: "पंजीकृत स्टोर खोजें" },
  placeholderSearchStores: {
    en: "Search store, owner, email or ID…",
    hi: "स्टोर, मालिक, ईमेल या आईडी खोजें…",
  },
  ariaSortStores: { en: "Sort stores", hi: "स्टोर क्रमबद्ध करें" },
  noMatchStoresTitle: { en: "No matching stores found", hi: "कोई मेल खाने वाला स्टोर नहीं मिला" },
  noMatchStoresSub: {
    en: "Try another search term or status filter.",
    hi: "दूसरा खोज शब्द या फ़िल्टर आज़माएँ।",
  },
  noStoresYetSub: {
    en: "Approved store applications will appear here.",
    hi: "आवेदन स्वीकृत होने पर स्टोर यहाँ जुड़ेंगे।",
  },
  adminSessionTitle: { en: "Admin session", hi: "एडमिन सत्र" },
  adminSessionSub: {
    en: "Signed-in platform administrator details.",
    hi: "वर्तमान लॉग-इन खाता विवरण।",
  },
  roleLabel: { en: "Role", hi: "भूमिका" },
  networkLabel: { en: "Network", hi: "कनेक्शन" },
  listenersTitle: { en: "Firestore listeners", hi: "लाइव डेटा कनेक्शन" },
  listenersSub: {
    en: "Real-time access status for admin collections.",
    hi: "रीयल-टाइम कलेक्शन एक्सेस स्थिति।",
  },
  themeLabel: { en: "Theme", hi: "थीम" },
  languageLabel: { en: "Language", hi: "भाषा" },
  currentLangValue: { en: "English", hi: "हिंदी" },
  fixPermTitle: {
    en: "How to fix permission-denied errors",
    hi: "Permission denied कैसे ठीक करें",
  },
  fixPermSub: {
    en: "Complete these two steps in your Firebase project:",
    hi: "Firebase Console में ये दो जाँच करें:",
  },
  fixPermStep1a: {
    en: "Publish the latest ",
    hi: "नवीनतम ",
  },
  fixPermStep1b: {
    en: " via ",
    hi: " प्रकाशित करें: ",
  },
  fixPermStep1c: {
    en: " or Firebase Console → Firestore Database → Rules → Publish.",
    hi: " या Firebase Console → Firestore Database → Rules → Publish।",
  },
  fixPermStep2a: {
    en: "Confirm ",
    hi: "Firestore Data में पुष्टि करें कि ",
  },
  fixPermStep2b: {
    en: " exists in Firestore Data with ",
    hi: " दस्तावेज़ मौजूद है और उसमें ",
  },
  fixPermStep2c: {
    en: ", then refresh this page.",
    hi: " है, फिर यह पृष्ठ रिफ्रेश करें।",
  },
  prefsTitle: { en: "Preferences & session", hi: "दिखावट और सत्र" },
  prefsSub: {
    en: "Theme and language preferences apply instantly across devices.",
    hi: "सभी डिवाइस पर तुरंत लागू होता है।",
  },
  storeModalSub: { en: "Registered store details", hi: "पंजीकृत स्टोर विवरण" },
  appModalSub: { en: "Store registration application", hi: "स्टोर पंजीकरण आवेदन विवरण" },
  confirmApproveTitle: { en: "Approve store application?", hi: "आवेदन स्वीकृत करें?" },
  confirmRejectTitle: { en: "Reject store application?", hi: "आवेदन अस्वीकार करें?" },
  confirmSuspendTitle: { en: "Suspend store access?", hi: "स्टोर निलंबित करें?" },
  confirmActivateTitle: { en: "Activate store access?", hi: "स्टोर सक्रिय करें?" },
  confirmApproveBody: {
    en: 'Approve "{store}" owned by {owner}?',
    hi: 'क्या आप "{store}" ({owner}) को स्वीकृत करना चाहते हैं?',
  },
  confirmRejectBody: {
    en: 'Reject the registration application from "{store}"?',
    hi: 'क्या आप "{store}" का आवेदन अस्वीकार करना चाहते हैं?',
  },
  confirmSuspendBody: {
    en: 'Suspend access for "{store}"?',
    hi: 'क्या आप "{store}" को निलंबित करना चाहते हैं?',
  },
  confirmActivateBody: {
    en: 'Restore active access for "{store}"?',
    hi: 'क्या आप "{store}" को पुनः सक्रिय करना चाहते हैं?',
  },
  confirmApproveNote: {
    en: "This atomically creates the store tenant, assigns owner access, and activates the user profile.",
    hi: "यह नया स्टोर टेनेंट बनाएगा और मालिक का खाता सक्रिय करेगा।",
  },
  confirmRejectNote: {
    en: "The applicant's pending account will be marked rejected.",
    hi: "आवेदक का खाता अस्वीकृत के रूप में चिह्नित किया जाएगा।",
  },
  confirmSuspendNote: {
    en: "All members of this store will see the suspended screen until reactivated.",
    hi: "जब तक आप इसे पुनः सक्रिय नहीं करते, इस स्टोर के सभी सदस्य लॉग-इन नहीं कर पाएंगे।",
  },
  confirmActivateNote: {
    en: "Active members will regain access to their store workspace immediately.",
    hi: "सक्रिय सदस्य तुरंत अपने स्टोर कार्यक्षेत्र में प्रवेश कर पाएंगे।",
  },
  processing: { en: "Processing…", hi: "प्रोसेस हो रहा है…" },
} as const satisfies BilingualDict;
