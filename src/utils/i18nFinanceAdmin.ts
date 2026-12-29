import type { BilingualDict } from "./useAppLang";

export const PAYMENT_LEDGER_DICT = {
  eyebrow: { en: "ACCOUNTS MANAGEMENT", hi: "खाता प्रबंधन" },
  title: { en: "Payment Ledger", hi: "भुगतान खाता (लेज़र)" },
  subtitle: {
    en: "Track receipts, supplier payments, returns, opening balances and outstanding amounts.",
    hi: "प्राप्तियों, सप्लायर भुगतानों, वापसी, प्रारंभिक शेष और बकाया राशि को ट्रैक करें।",
  },
  refresh: { en: "Refresh", hi: "रीफ़्रेश करें" },
  noAccess: {
    en: "Store access is not available.",
    hi: "स्टोर एक्सेस उपलब्ध नहीं है।",
  },
  statCustomerReceipts: { en: "Customer receipts", hi: "ग्राहक प्राप्तियाँ" },
  statSupplierPayments: { en: "Supplier payments", hi: "सप्लायर भुगतान" },
  statCustomerOutstanding: { en: "Customer outstanding", hi: "ग्राहक बकाया" },
  statSupplierPayable: { en: "Supplier payable", hi: "सप्लायर देय" },
  statCustomerAdvances: { en: "Customer advances", hi: "ग्राहक अग्रिम" },
  statSupplierAdvances: { en: "Supplier advances", hi: "सप्लायर अग्रिम" },
  statCustomerOpening: {
    en: "Customer opening balance",
    hi: "ग्राहक प्रारंभिक शेष",
  },
  statSupplierOpening: {
    en: "Supplier opening balance",
    hi: "सप्लायर प्रारंभिक शेष",
  },
  recordTitle: { en: "Record payment", hi: "भुगतान दर्ज करें" },
  recordSub: {
    en: "Record money received or paid.",
    hi: "प्राप्त या भुगतान की गई राशि दर्ज करें।",
  },
  entryCustomerReceipt: { en: "Customer receipt", hi: "ग्राहक प्राप्ति" },
  entrySupplierPayment: { en: "Supplier payment", hi: "सप्लायर भुगतान" },
  entrySalesReturnCredit: {
    en: "Sales return credit",
    hi: "बिक्री वापसी क्रेडिट",
  },
  entrySalesReturnRefund: {
    en: "Sales return refund",
    hi: "बिक्री वापसी रिफ़ंड",
  },
  entryPurchaseReturnCredit: {
    en: "Purchase return credit",
    hi: "खरीद वापसी क्रेडिट",
  },
  entryCustomerOpening: {
    en: "Customer opening balance",
    hi: "ग्राहक प्रारंभिक शेष",
  },
  entrySupplierOpening: {
    en: "Supplier opening balance",
    hi: "सप्लायर प्रारंभिक शेष",
  },
  methodCash: { en: "Cash", hi: "नकद" },
  methodUpi: { en: "UPI", hi: "UPI" },
  methodCard: { en: "Card", hi: "कार्ड" },
  methodBankTransfer: { en: "Bank transfer", hi: "बैंक ट्रांसफ़र" },
  methodCredit: { en: "Credit", hi: "उधार (क्रेडिट)" },
  methodOther: { en: "Other", hi: "अन्य" },
  labelCustomer: { en: "Customer", hi: "ग्राहक" },
  labelSupplier: { en: "Supplier", hi: "सप्लायर" },
  selectCustomer: { en: "Select customer", hi: "ग्राहक चुनें" },
  selectSupplier: { en: "Select supplier", hi: "सप्लायर चुनें" },
  labelAmount: { en: "Amount (₹)", hi: "राशि (₹)" },
  labelMethod: { en: "Payment method", hi: "भुगतान माध्यम" },
  labelDate: { en: "Payment date", hi: "भुगतान तिथि" },
  labelNotes: { en: "Notes", hi: "नोट्स" },
  phNotes: {
    en: "Payment details (optional)",
    hi: "भुगतान विवरण (वैकल्पिक)",
  },
  infoNote: {
    en: "Payment is first adjusted against the party's opening balance, then against the oldest outstanding invoices. Any remaining amount is recorded as an advance.",
    hi: "भुगतान पहले पार्टी के प्रारंभिक शेष के विरुद्ध समायोजित होता है, फिर सबसे पुराने बकाया इनवॉइस के विरुद्ध। शेष राशि अग्रिम के रूप में दर्ज होती है।",
  },
  saving: { en: "Saving payment...", hi: "भुगतान सहेजा जा रहा है..." },
  savePayment: { en: "Save payment", hi: "भुगतान सहेजें" },
  historyTitle: { en: "Transaction history", hi: "लेन-देन इतिहास" },
  entriesCount: { en: "{count} ledger entries", hi: "{count} लेज़र प्रविष्टियाँ" },
  searchPlaceholder: { en: "Search ledger", hi: "लेज़र खोजें" },
  loading: {
    en: "Loading payment ledger...",
    hi: "भुगतान लेज़र लोड हो रहा है...",
  },
  empty: { en: "No payment entries found.", hi: "कोई भुगतान प्रविष्टि नहीं मिली।" },
  colDate: { en: "Date", hi: "तिथि" },
  colParty: { en: "Party", hi: "पार्टी" },
  colType: { en: "Type", hi: "प्रकार" },
  colReference: { en: "Reference", hi: "संदर्भ" },
  colMethod: { en: "Method", hi: "माध्यम" },
  colAmount: { en: "Amount", hi: "राशि" },
  colAllocated: { en: "Allocated", hi: "समायोजित" },
  colAdvance: { en: "Advance", hi: "अग्रिम" },
  errLoad: {
    en: "Could not load payment ledger.",
    hi: "भुगतान लेज़र लोड नहीं हो सका।",
  },
  errSignIn: {
    en: "Store access is not available. Please sign in again.",
    hi: "स्टोर एक्सेस उपलब्ध नहीं है। कृपया फिर से साइन इन करें।",
  },
  errPermission: {
    en: "You do not have permission to record this payment.",
    hi: "आपको यह भुगतान दर्ज करने की अनुमति नहीं है।",
  },
  errSelectCustomer: {
    en: "Please select a customer.",
    hi: "कृपया एक ग्राहक चुनें।",
  },
  errSelectSupplier: {
    en: "Please select a supplier.",
    hi: "कृपया एक सप्लायर चुनें।",
  },
  errAmountFormat: {
    en: "Enter a valid amount with up to 2 decimal places.",
    hi: "अधिकतम 2 दशमलव स्थानों तक की मान्य राशि दर्ज करें।",
  },
  errAmountPositive: {
    en: "Enter a valid payment amount greater than zero.",
    hi: "शून्य से अधिक मान्य भुगतान राशि दर्ज करें।",
  },
  errValidDate: {
    en: "Please select a valid payment date.",
    hi: "कृपया एक मान्य भुगतान तिथि चुनें।",
  },
  errSave: {
    en: "Could not save the payment.",
    hi: "भुगतान सहेजा नहीं जा सका।",
  },
  successSaved: {
    en: "Payment saved: {amount}. Allocated: {allocated}. Advance: {advance}.",
    hi: "भुगतान सहेजा गया: {amount}। समायोजित: {allocated}। अग्रिम: {advance}।",
  },
} as const satisfies BilingualDict;

export const STAFF_DICT = {
  eyebrow: { en: "TEAM MANAGEMENT", hi: "टीम प्रबंधन" },
  title: { en: "Staff & Permissions", hi: "स्टाफ़ और अनुमतियाँ" },
  subtitle: {
    en: "Invite employees and manage your store team.",
    hi: "कर्मचारियों को आमंत्रित करें और अपनी स्टोर टीम प्रबंधित करें।",
  },
  refresh: { en: "Refresh", hi: "रीफ़्रेश करें" },
  restrictedTitle: { en: "Restricted access", hi: "सीमित एक्सेस" },
  restrictedDesc: {
    en: "Only the store owner and manager can view staff information.",
    hi: "केवल स्टोर स्वामी और प्रबंधक ही स्टाफ़ जानकारी देख सकते हैं।",
  },
  roleOwner: { en: "Owner", hi: "स्वामी (Owner)" },
  roleManager: { en: "Manager", hi: "प्रबंधक (Manager)" },
  rolePharmacist: { en: "Pharmacist", hi: "फार्मासिस्ट (Pharmacist)" },
  roleCashier: { en: "Cashier", hi: "कैशियर (Cashier)" },
  roleAccountant: { en: "Accountant", hi: "लेखाकार (Accountant)" },
  roleStaff: { en: "Staff", hi: "स्टाफ़ (Staff)" },
  statTotal: { en: "Total staff", hi: "कुल स्टाफ़" },
  statActive: { en: "Active staff", hi: "सक्रिय स्टाफ़" },
  statPendingInvites: { en: "Pending invitations", hi: "लंबित आमंत्रण" },
  inviteTitle: { en: "Invite a team member", hi: "टीम सदस्य को आमंत्रित करें" },
  inviteSub: {
    en: "Create an invitation for an employee's email address.",
    hi: "किसी कर्मचारी के ईमेल पते के लिए आमंत्रण बनाएँ।",
  },
  labelEmail: { en: "Employee email", hi: "कर्मचारी ईमेल" },
  phEmail: { en: "employee@example.com", hi: "employee@example.com" },
  labelAssignRole: { en: "Assign role", hi: "भूमिका सौंपें" },
  creating: { en: "Creating...", hi: "बनाया जा रहा है..." },
  createInvitation: { en: "Create invitation", hi: "आमंत्रण बनाएँ" },
  inviteNote: {
    en: "Share the Store ID and Invitation ID with the employee manually. Automatic email delivery will be added separately.",
    hi: "स्टोर ID और आमंत्रण ID कर्मचारी के साथ मैन्युअल रूप से साझा करें। स्वचालित ईमेल वितरण अलग से जोड़ा जाएगा।",
  },
  pendingTitle: { en: "Pending invitations", hi: "लंबित आमंत्रण" },
  pendingSub: {
    en: "Employees who have not accepted their invitations.",
    hi: "वे कर्मचारी जिन्होंने अभी अपना आमंत्रण स्वीकार नहीं किया है।",
  },
  loadingInvites: {
    en: "Loading invitations...",
    hi: "आमंत्रण लोड हो रहे हैं...",
  },
  noPendingInvites: {
    en: "No pending invitations",
    hi: "कोई लंबित आमंत्रण नहीं",
  },
  newInvitesHint: {
    en: "New invitations will appear here.",
    hi: "नए आमंत्रण यहाँ दिखाई देंगे।",
  },
  colEmail: { en: "Email", hi: "ईमेल" },
  colRole: { en: "Role", hi: "भूमिका" },
  colInviteId: { en: "Invitation ID", hi: "आमंत्रण ID" },
  colActions: { en: "Actions", hi: "कार्रवाई" },
  copyInvitation: { en: "Copy invitation", hi: "आमंत्रण कॉपी करें" },
  cancelInvitation: { en: "Cancel invitation", hi: "आमंत्रण रद्द करें" },
  teamTitle: { en: "Store team", hi: "स्टोर टीम" },
  teamSub: {
    en: "Manage employee roles and account access.",
    hi: "कर्मचारी भूमिकाएँ और खाता एक्सेस प्रबंधित करें।",
  },
  loadingStaff: {
    en: "Loading staff members...",
    hi: "स्टाफ़ सदस्य लोड हो रहे हैं...",
  },
  noStaff: { en: "No staff members yet", hi: "अभी कोई स्टाफ़ सदस्य नहीं" },
  inviteFirstHint: {
    en: "Invite your first employee to get started.",
    hi: "शुरू करने के लिए अपने पहले कर्मचारी को आमंत्रित करें।",
  },
  colEmployee: { en: "Employee", hi: "कर्मचारी" },
  colStatus: { en: "Status", hi: "स्थिति" },
  colManage: { en: "Manage", hi: "प्रबंधन" },
  staffMemberFallback: { en: "Staff member", hi: "स्टाफ़ सदस्य" },
  roleForAria: { en: "Role for {name}", hi: "{name} की भूमिका" },
  ownerProtectedTitle: {
    en: "Store owner account cannot be suspended here",
    hi: "स्टोर स्वामी का खाता यहाँ से निलंबित नहीं किया जा सकता",
  },
  cannotSuspendSelfTitle: {
    en: "You cannot suspend your own account",
    hi: "आप अपना स्वयं का खाता निलंबित नहीं कर सकते",
  },
  suspend: { en: "Suspend", hi: "निलंबित करें" },
  activate: { en: "Activate", hi: "सक्रिय करें" },
  statusActive: { en: "active", hi: "सक्रिय" },
  statusSuspended: { en: "suspended", hi: "निलंबित" },
  guideTitle: { en: "Roles & Access Guide", hi: "भूमिका और एक्सेस मार्गदर्शिका" },
  guideSub: {
    en: "Overview of what each store role can manage, view, or cannot access.",
    hi: "प्रत्येक स्टोर भूमिका क्या प्रबंधित कर सकती है, देख सकती है या किस तक एक्सेस नहीं है, इसका विवरण।",
  },
  guideCanManage: { en: "Can Manage", hi: "प्रबंधन कर सकते हैं" },
  guideViewOnly: { en: "View Only", hi: "केवल देखें" },
  guideRestrictions: { en: "Restrictions", hi: "प्रतिबंध" },
  guideOwnerManage: {
    en: "All 19 modules (Sales, Purchases, Stock, Ledger, Accounting, Staff, Backup, Compliance, Settings)",
    hi: "सभी 19 मॉड्यूल (बिक्री, खरीद, स्टॉक, लेज़र, अकाउंटिंग, स्टाफ़, बैकअप, अनुपालन, सेटिंग्स)",
  },
  guideOwnerView: {
    en: "None — full store control",
    hi: "कोई नहीं — पूर्ण स्टोर नियंत्रण",
  },
  guideOwnerRestr: {
    en: "Tenant-isolated; immutable audit/accounting records preserved.",
    hi: "टेनेंट-पृथक; अपरिवर्तनीय ऑडिट/अकाउंटिंग रिकॉर्ड सुरक्षित रखे जाते हैं।",
  },
  guideManagerManage: {
    en: "Sales, Medicines, Inventory, Purchases, Returns, Ledger, Expenses, Customers, Suppliers, Reports, Accounting, Bank Recon, Compliance",
    hi: "बिक्री, दवाएँ, इन्वेंटरी, खरीद, वापसी, लेज़र, खर्च, ग्राहक, सप्लायर, रिपोर्ट्स, अकाउंटिंग, बैंक मिलान, अनुपालन",
  },
  guideManagerView: {
    en: "Overview, Staff & Permissions, Audit Logs, Settings",
    hi: "सारांश, स्टाफ़ और अनुमतियाँ, ऑडिट लॉग, सेटिंग्स",
  },
  guideManagerRestr: {
    en: "No Backup & Restore; cannot change Owner or staff roles.",
    hi: "बैकअप और रीस्टोर नहीं; स्वामी या स्टाफ़ भूमिकाएँ नहीं बदल सकते।",
  },
  guidePharmacistManage: {
    en: "Medicines, Inventory, New Sale, Purchases, Sales/Purchase Returns, Suppliers, Compliance (Rx & H/H1/X dispensing)",
    hi: "दवाएँ, इन्वेंटरी, नई बिक्री, खरीद, बिक्री/खरीद वापसी, सप्लायर, अनुपालन (Rx और H/H1/X वितरण)",
  },
  guidePharmacistView: {
    en: "Overview, Customers, Reports, Accounting",
    hi: "सारांश, ग्राहक, रिपोर्ट्स, अकाउंटिंग",
  },
  guidePharmacistRestr: {
    en: "No Payment Ledger, Expenses, Bank Recon, Staff, Audit Logs, Backup, or Settings.",
    hi: "भुगतान लेज़र, खर्च, बैंक मिलान, स्टाफ़, ऑडिट लॉग, बैकअप या सेटिंग्स तक पहुँच नहीं।",
  },
  guideCashierManage: {
    en: "New Sale (OTC / approved non-Rx only), Sales Returns, Customers, Customer Payment Ledger",
    hi: "नई बिक्री (केवल OTC / स्वीकृत गैर-Rx), बिक्री वापसी, ग्राहक, ग्राहक भुगतान लेज़र",
  },
  guideCashierView: {
    en: "Overview, Medicines, Inventory, Reports, Compliance",
    hi: "सारांश, दवाएँ, इन्वेंटरी, रिपोर्ट्स, अनुपालन",
  },
  guideCashierRestr: {
    en: "Blocked from Schedule H/H1/X/Rx dispensing, Supplier Ledger, Purchases, Expenses, and Accounting.",
    hi: "Schedule H/H1/X/Rx वितरण, सप्लायर लेज़र, खरीद, खर्च और अकाउंटिंग से अवरुद्ध।",
  },
  guideAccountantManage: {
    en: "Payment Ledger, Expenses, Reports, Accounting, Bank Reconciliation",
    hi: "भुगतान लेज़र, खर्च, रिपोर्ट्स, अकाउंटिंग, बैंक मिलान",
  },
  guideAccountantView: {
    en: "Overview, Medicines, Inventory, Sales, Purchases, Returns, Customers, Suppliers, Compliance",
    hi: "सारांश, दवाएँ, इन्वेंटरी, बिक्री, खरीद, वापसी, ग्राहक, सप्लायर, अनुपालन",
  },
  guideAccountantRestr: {
    en: "Cannot dispense, edit stock/sales, reopen closed reconciliations, or manage Staff/Backup/Settings.",
    hi: "वितरण, स्टॉक/बिक्री संपादन, बंद मिलान फिर खोलना, या स्टाफ़/बैकअप/सेटिंग्स प्रबंधन नहीं कर सकते।",
  },
  guideStaffManage: {
    en: "None (view-only role)",
    hi: "कोई नहीं (केवल देखने की भूमिका)",
  },
  guideStaffView: {
    en: "Overview, Medicines, Inventory & Batches",
    hi: "सारांश, दवाएँ, इन्वेंटरी और बैच",
  },
  guideStaffRestr: {
    en: "Read-only lookup access only; no billing, compliance, finance, or admin actions.",
    hi: "केवल पढ़ने की पहुँच; बिलिंग, अनुपालन, वित्त या व्यवस्थापक कार्रवाई की अनुमति नहीं।",
  },
  confirmCancelTitle: { en: "Cancel invitation", hi: "आमंत्रण रद्द करें" },
  confirmCancelMessage: {
    en: "Cancel the pending invitation for {email}? They will no longer be able to join using this invitation ID.",
    hi: "क्या {email} का लंबित आमंत्रण रद्द करें? वे इस आमंत्रण ID से अब जुड़ नहीं सकेंगे।",
  },
  confirmKeepLabel: { en: "Keep invitation", hi: "आमंत्रण रखें" },
  errLoad: {
    en: "Unable to load staff information.",
    hi: "स्टाफ़ जानकारी लोड नहीं हो सकी।",
  },
  errStoreUnavailable: {
    en: "Store information is unavailable.",
    hi: "स्टोर जानकारी उपलब्ध नहीं है।",
  },
  errCreateInvite: {
    en: "Unable to create invitation.",
    hi: "आमंत्रण बनाया नहीं जा सका।",
  },
  errCancelInvite: {
    en: "Unable to cancel invitation.",
    hi: "आमंत्रण रद्द नहीं किया जा सका।",
  },
  errUpdateRole: {
    en: "Unable to update staff role.",
    hi: "स्टाफ़ भूमिका अपडेट नहीं की जा सकी।",
  },
  errUpdateStatus: {
    en: "Unable to update staff status.",
    hi: "स्टाफ़ स्थिति अपडेट नहीं की जा सकी।",
  },
  errCopy: {
    en: "Unable to copy invitation details.",
    hi: "आमंत्रण विवरण कॉपी नहीं हो सके।",
  },
  msgInviteCreated: {
    en: "Invitation created successfully. ID: {id}",
    hi: "आमंत्रण सफलतापूर्वक बनाया गया। ID: {id}",
  },
  msgInviteCreatedNoAudit: {
    en: "Invitation created, but audit logging failed. ID: {id}",
    hi: "आमंत्रण बनाया गया, लेकिन ऑडिट लॉगिंग विफल रही। ID: {id}",
  },
  msgInviteCancelled: { en: "Invitation cancelled.", hi: "आमंत्रण रद्द किया गया।" },
  msgInviteCancelledNoAudit: {
    en: "Invitation cancelled, but audit logging failed.",
    hi: "आमंत्रण रद्द किया गया, लेकिन ऑडिट लॉगिंग विफल रही।",
  },
  msgRoleUpdated: { en: "Staff role updated.", hi: "स्टाफ़ भूमिका अपडेट हुई।" },
  msgRoleUpdatedNoAudit: {
    en: "Staff role updated, but audit logging failed.",
    hi: "स्टाफ़ भूमिका अपडेट हुई, लेकिन ऑडिट लॉगिंग विफल रही।",
  },
  msgStatusActivated: { en: "Staff member activated.", hi: "स्टाफ़ सदस्य सक्रिय किया गया।" },
  msgStatusSuspended: { en: "Staff member suspended.", hi: "स्टाफ़ सदस्य निलंबित किया गया।" },
  msgStatusNoAudit: {
    en: "Staff member {status}, but audit logging failed.",
    hi: "स्टाफ़ सदस्य {status}, लेकिन ऑडिट लॉगिंग विफल रही।",
  },
  shareHeader: {
    en: "Smart Medical Store staff invitation",
    hi: "स्मार्ट मेडिकल स्टोर स्टाफ़ आमंत्रण",
  },
  shareStoreId: { en: "Store ID", hi: "स्टोर ID" },
  shareInviteId: { en: "Invitation ID", hi: "आमंत्रण ID" },
  shareEmail: { en: "Email", hi: "ईमेल" },
  shareRole: { en: "Role", hi: "भूमिका" },
} as const satisfies BilingualDict;

export const BACKUP_RESTORE_DICT = {
  eyebrow: { en: "DATA MANAGEMENT", hi: "डेटा प्रबंधन" },
  title: { en: "Backup & Restore", hi: "बैकअप और रीस्टोर" },
  subtitle: {
    en: "Export SHA-256 verified store backups, inspect restore diffs, and recover safely without losing immutable audit history.",
    hi: "SHA-256 सत्यापित स्टोर बैकअप निर्यात करें, रीस्टोर अंतर देखें और अपरिवर्तनीय ऑडिट इतिहास खोए बिना सुरक्षित रूप से रिकवर करें।",
  },
  restoreCompletedTitle: { en: "Restore completed", hi: "रीस्टोर पूर्ण हुआ" },
  restoreCompletedDesc: {
    en: "Your local store records have been restored and verified. Reload the application to refresh every open module cleanly.",
    hi: "आपके लोकल स्टोर रिकॉर्ड रीस्टोर और सत्यापित हो गए हैं। सभी खुले मॉड्यूल को रीफ़्रेश करने के लिए ऐप को पुनः लोड करें।",
  },
  reloadApp: { en: "Reload Application", hi: "एप्लिकेशन पुनः लोड करें" },
  createTitle: { en: "Create Backup", hi: "बैकअप बनाएँ" },
  createDesc: {
    en: "Export all 27 local store tables (including Accounting Ledger, Reconciliations, GST Notes, and Compliance Registers) into a signed v5 JSON backup file.",
    hi: "सभी 27 लोकल स्टोर तालिकाओं (अकाउंटिंग लेज़र, मिलान, GST नोट्स और अनुपालन रजिस्टर सहित) को हस्ताक्षरित v5 JSON बैकअप फ़ाइल में निर्यात करें।",
  },
  bullet1: {
    en: "Medicines, batches & stock movements",
    hi: "दवाएँ, बैच और स्टॉक मूवमेंट",
  },
  bullet2: {
    en: "Sales, purchases, returns & payment allocations",
    hi: "बिक्री, खरीद, वापसी और भुगतान आवंटन",
  },
  bullet3: {
    en: "Chart of accounts, journal entries & bank reconciliations",
    hi: "खाता चार्ट, जर्नल प्रविष्टियाँ और बैंक मिलान",
  },
  bullet4: {
    en: "Prescriptions, restricted register & GST credit/debit notes",
    hi: "प्रिस्क्रिप्शन, प्रतिबंधित रजिस्टर और GST क्रेडिट/डेबिट नोट्स",
  },
  bullet5: {
    en: "SHA-256 integrity manifest & tamper checksum",
    hi: "SHA-256 अखंडता मैनिफ़ेस्ट और टैम्पर चेकसम",
  },
  creatingBackup: { en: "Creating Backup...", hi: "बैकअप बन रहा है..." },
  downloadLocal: { en: "Download Local Backup", hi: "लोकल बैकअप डाउनलोड करें" },
  exportingCloud: { en: "Exporting Cloud...", hi: "क्लाउड निर्यात हो रहा है..." },
  downloadCloud: {
    en: "Download Cloud Snapshot",
    hi: "क्लाउड स्नैपशॉट डाउनलोड करें",
  },
  restoreTitle: { en: "Restore Backup", hi: "बैकअप रीस्टोर करें" },
  restoreDesc: {
    en: "Validate structure, store ownership, prototype-safety, and SHA-256 integrity before replacing local data.",
    hi: "लोकल डेटा बदलने से पहले संरचना, स्टोर स्वामित्व, सुरक्षा और SHA-256 अखंडता की जाँच करें।",
  },
  chooseFile: { en: "Choose backup file", hi: "बैकअप फ़ाइल चुनें" },
  fileHint: {
    en: "Select a .json backup file (v1–v5 supported, up to 50 MB)",
    hi: ".json बैकअप फ़ाइल चुनें (v1–v5 समर्थित, अधिकतम 50 MB)",
  },
  validating: {
    en: "Validating backup checksum and schema...",
    hi: "बैकअप चेकसम और स्कीमा सत्यापित हो रहे हैं...",
  },
  previewTitle: { en: "Validation Preview", hi: "सत्यापन पूर्वावलोकन" },
  previewCloud: { en: "Cloud Snapshot", hi: "क्लाउड स्नैपशॉट" },
  previewLocal: { en: "Local Backup", hi: "लोकल बैकअप" },
  previewMeta: {
    en: "Schema v{version} · {source} · {count} total records",
    hi: "स्कीमा v{version} · {source} · कुल {count} रिकॉर्ड",
  },
  badgeVerified: { en: "SHA-256 Verified", hi: "SHA-256 सत्यापित" },
  badgeLegacy: { en: "Legacy (No Checksum)", hi: "पुराना (बिना चेकसम)" },
  badgeMismatch: { en: "Checksum Mismatch", hi: "चेकसम बेमेल" },
  exportedPrefix: { en: "Exported:", hi: "निर्यात समय:" },
  colTable: { en: "Table", hi: "तालिका" },
  colIncoming: { en: "Incoming", hi: "बैकअप में" },
  colCurrentLocal: { en: "Current Local", hi: "वर्तमान लोकल" },
  confirmLegacy: {
    en: "I explicitly confirm restoring an unverified legacy schema v{version} backup without a SHA-256 checksum.",
    hi: "मैं बिना SHA-256 चेकसम वाले पुराने स्कीमा v{version} बैकअप को रीस्टोर करने की स्पष्ट पुष्टि करता/करती हूँ।",
  },
  confirmHistory: {
    en: "Explicitly allow replacing newer local immutable records missing from this backup ({details}).",
    hi: "इस बैकअप में अनुपस्थित नए अपरिवर्तनीय लोकल रिकॉर्ड ({details}) को बदलने की स्पष्ट अनुमति दें।",
  },
  confirmReplace: {
    en: "I understand local data for this store will be replaced using an automatic rollback-protected transaction.",
    hi: "मैं समझता/समझती हूँ कि इस स्टोर का लोकल डेटा स्वचालित रोलबैक-सुरक्षित लेन-देन के माध्यम से बदल दिया जाएगा।",
  },
  clearSelection: { en: "Clear Selection", hi: "चयन साफ़ करें" },
  restoring: { en: "Restoring...", hi: "रीस्टोर हो रहा है..." },
  restoreVerified: {
    en: "Restore Verified Backup",
    hi: "सत्यापित बैकअप रीस्टोर करें",
  },
  policyTitle: {
    en: "Backup Retention & Safe Recovery Policy",
    hi: "बैकअप संरक्षण और सुरक्षित रिकवरी नीति",
  },
  policyBody: {
    en: "Download a fresh backup before closing a financial year or clearing browser data. Local backups capture IndexedDB state on this device, while Cloud Snapshot exports Firestore tenant collections (requiring online access). Restores run inside an atomic rollback transaction and automatically strip sensitive credential keys.",
    hi: "वित्तीय वर्ष बंद करने या ब्राउज़र डेटा साफ़ करने से पहले नया बैकअप डाउनलोड करें। लोकल बैकअप इस डिवाइस की IndexedDB स्थिति सहेजता है, जबकि क्लाउड स्नैपशॉट Firestore टेनेंट कलेक्शन निर्यात करता है (ऑनलाइन आवश्यक)। रीस्टोर परमाणु रोलबैक लेन-देन में चलता है और संवेदनशील क्रेडेंशियल कुंजियाँ स्वतः हटा देता है।",
  },
  ownerOnlyNote: {
    en: "Only the store owner can create or restore backups.",
    hi: "केवल स्टोर स्वामी ही बैकअप बना या रीस्टोर कर सकते हैं।",
  },
  errStoreMissing: {
    en: "Store information is missing.",
    hi: "स्टोर जानकारी अनुपलब्ध है।",
  },
  errCreateBackup: {
    en: "Unable to create backup.",
    hi: "बैकअप बनाया नहीं जा सका।",
  },
  errExportCloud: {
    en: "Unable to export Cloud Firestore snapshot.",
    hi: "क्लाउड Firestore स्नैपशॉट निर्यात नहीं किया जा सका।",
  },
  errSelectJson: {
    en: "Please select a JSON backup file.",
    hi: "कृपया एक JSON बैकअप फ़ाइल चुनें।",
  },
  errValidate: {
    en: "Backup validation failed. Select a valid store backup.",
    hi: "बैकअप सत्यापन विफल रहा। कृपया एक मान्य स्टोर बैकअप चुनें।",
  },
  errSelectFirst: {
    en: "Please select and validate a backup file first.",
    hi: "कृपया पहले एक बैकअप फ़ाइल चुनें और सत्यापित करें।",
  },
  errChecksumBlocked: {
    en: "Restore blocked: SHA-256 backup checksum verification failed.",
    hi: "रीस्टोर अवरुद्ध: SHA-256 बैकअप चेकसम सत्यापन विफल रहा।",
  },
  errConfirmHistory: {
    en: "Confirm history replacement explicitly before restoring a backup that omits newer immutable records.",
    hi: "नए अपरिवर्तनीय रिकॉर्ड छोड़ने वाले बैकअप को रीस्टोर करने से पहले इतिहास बदलने की स्पष्ट पुष्टि करें।",
  },
  errConfirmLegacy: {
    en: "Confirm unverified legacy restore explicitly before restoring a schema v1–v4 backup without a SHA-256 checksum.",
    hi: "बिना SHA-256 चेकसम वाले स्कीमा v1–v4 बैकअप को रीस्टोर करने से पहले असत्यापित रीस्टोर की स्पष्ट पुष्टि करें।",
  },
  errPendingRecovery: {
    en: "Reconcile pending cloud-committed restricted sales in New Sale before restoring a backup.",
    hi: "बैकअप रीस्टोर करने से पहले 'नई बिक्री' में लंबित क्लाउड-कमिट प्रतिबंधित बिक्री का मिलान करें।",
  },
  errConfirmReplace: {
    en: "Please confirm that you want to replace local store records.",
    hi: "कृपया पुष्टि करें कि आप लोकल स्टोर रिकॉर्ड बदलना चाहते हैं।",
  },
  errRestore: {
    en: "Unable to restore backup.",
    hi: "बैकअप रीस्टोर नहीं किया जा सका।",
  },
  msgLocalDownloaded: {
    en: "Local backup v{version} downloaded ({count} records, SHA-256 verified).",
    hi: "लोकल बैकअप v{version} डाउनलोड हुआ ({count} रिकॉर्ड, SHA-256 सत्यापित)।",
  },
  msgCloudDownloaded: {
    en: "Cloud snapshot v{version} downloaded ({count} records, SHA-256 verified).",
    hi: "क्लाउड स्नैपशॉट v{version} डाउनलोड हुआ ({count} रिकॉर्ड, SHA-256 सत्यापित)।",
  },
  msgRestored: {
    en: "Backup restored cleanly ({count} record(s), schema v{version}). Reload the application to refresh active workspaces.",
    hi: "बैकअप सफलतापूर्वक रीस्टोर हुआ ({count} रिकॉर्ड, स्कीमा v{version})। सक्रिय कार्यक्षेत्र रीफ़्रेश करने के लिए ऐप पुनः लोड करें।",
  },
  tblMedicines: { en: "Medicines", hi: "दवाएँ" },
  tblBatches: { en: "Batches", hi: "बैच" },
  tblStockMovements: { en: "Stock Movements", hi: "स्टॉक मूवमेंट" },
  tblPurchases: { en: "Purchases", hi: "खरीद" },
  tblPurchaseItems: { en: "Purchase Items", hi: "खरीद आइटम" },
  tblSuppliers: { en: "Suppliers", hi: "सप्लायर" },
  tblCustomers: { en: "Customers", hi: "ग्राहक" },
  tblSales: { en: "Sales", hi: "बिक्री" },
  tblSaleItems: { en: "Sale Items", hi: "बिक्री आइटम" },
  tblExpenses: { en: "Expenses", hi: "खर्च" },
  tblAuditLogs: { en: "Audit Logs", hi: "ऑडिट लॉग" },
  tblSyncQueue: { en: "Offline Sync Queue", hi: "ऑफ़लाइन सिंक कतार" },
  tblSalesReturns: { en: "Sales Returns", hi: "बिक्री वापसी" },
  tblSalesReturnItems: { en: "Sales Return Items", hi: "बिक्री वापसी आइटम" },
  tblPurchaseReturns: { en: "Purchase Returns", hi: "खरीद वापसी" },
  tblPurchaseReturnItems: { en: "Purchase Return Items", hi: "खरीद वापसी आइटम" },
  tblPaymentLedger: { en: "Payment Ledger", hi: "भुगतान लेज़र" },
  tblPaymentAllocations: { en: "Payment Allocations", hi: "भुगतान आवंटन" },
  tblDrugLicences: { en: "Drug Licences", hi: "ड्रग लाइसेंस" },
  tblPrescriptions: { en: "Prescriptions", hi: "प्रिस्क्रिप्शन" },
  tblRestrictedRegister: { en: "Restricted Register", hi: "प्रतिबंधित रजिस्टर" },
  tblGstNotes: { en: "GST Credit/Debit Notes", hi: "GST क्रेडिट/डेबिट नोट्स" },
  tblAccounts: { en: "Chart of Accounts", hi: "खाता चार्ट" },
  tblJournalEntries: { en: "Journal Entries", hi: "जर्नल प्रविष्टियाँ" },
  tblReconciliations: { en: "Bank Reconciliations", hi: "बैंक मिलान" },
  tblBankStatementLines: { en: "Bank Statement Lines", hi: "बैंक स्टेटमेंट पंक्तियाँ" },
  tblReconciliationHistory: { en: "Reconciliation History", hi: "मिलान इतिहास" },
  missJournalEntries: { en: "{count} journal entries", hi: "{count} जर्नल प्रविष्टियाँ" },
  missAuditLogs: { en: "{count} audit logs", hi: "{count} ऑडिट लॉग" },
  missRestricted: { en: "{count} restricted register", hi: "{count} प्रतिबंधित रजिस्टर" },
  missGstNotes: { en: "{count} GST notes", hi: "{count} GST नोट्स" },
  missReconHistory: { en: "{count} recon history", hi: "{count} मिलान इतिहास" },
} as const satisfies BilingualDict;

export const RECONCILIATION_DICT = {
  eyebrow: { en: "BANK & CASH RECONCILIATION", hi: "बैंक और नकद मिलान" },
  title: { en: "Bank & Cash Reconciliation", hi: "बैंक और नकद मिलान" },
  subtitle: {
    en: "Import bank statements, match deposits and withdrawals against posted book vouchers, and lock closed periods.",
    hi: "बैंक स्टेटमेंट आयात करें, जमा और निकासी का बुक वाउचर से मिलान करें और बंद अवधियों को लॉक करें।",
  },
  refresh: { en: "Refresh", hi: "रीफ़्रेश करें" },
  newReconciliation: { en: "New Reconciliation", hi: "नया मिलान" },
  dismissError: { en: "Dismiss error", hi: "त्रुटि बंद करें" },
  dismissNotice: { en: "Dismiss notice", hi: "सूचना बंद करें" },
  loading: {
    en: "Loading reconciliations...",
    hi: "मिलान डेटा लोड हो रहा है...",
  },
  emptyTitle: {
    en: "No reconciliation sessions yet",
    hi: "अभी कोई मिलान सत्र नहीं",
  },
  emptyDesc: {
    en: "Start a Cash or Bank reconciliation session to match statements against your General Ledger.",
    hi: "अपने सामान्य लेज़र से स्टेटमेंट मिलान करने के लिए नकद या बैंक मिलान सत्र शुरू करें।",
  },
  sessionsCount: { en: "Sessions ({count})", hi: "सत्र ({count})" },
  sessionMeta: {
    en: "Diff: {diff} · {matched} matched / {open} open",
    hi: "अंतर: {diff} · {matched} मिलान / {open} खुले",
  },
  periodMeta: {
    en: "Period: {start} to {end}",
    hi: "अवधि: {start} से {end}",
  },
  importCsvBtn: { en: "Import Statement CSV", hi: "स्टेटमेंट CSV आयात करें" },
  closeBtn: { en: "Close Reconciliation", hi: "मिलान बंद करें" },
  reopenBtn: { en: "Reopen (Supervisor)", hi: "पुनः खोलें (सुपरवाइज़र)" },
  stmtOpenClose: {
    en: "Statement Opening → Closing",
    hi: "स्टेटमेंट प्रारंभिक → अंतिम",
  },
  bookOpenClose: { en: "Book Opening → Closing", hi: "बुक प्रारंभिक → अंतिम" },
  clearedBalance: { en: "Cleared Statement Balance", hi: "क्लियर स्टेटमेंट शेष" },
  unreconciledDiff: { en: "Unreconciled Difference", hi: "असंतुलित अंतर" },
  csvFormatHint: {
    en: "Format: Date, Description, Reference, Debit, Credit, Balance (or signed Amount). Max 2 MB.",
    hi: "फ़ॉर्मैट: Date, Description, Reference, Debit, Credit, Balance (या चिह्नित Amount)। अधिकतम 2 MB।",
  },
  cancel: { en: "Cancel", hi: "रद्द करें" },
  importLinesBtn: { en: "Import Lines", hi: "पंक्तियाँ आयात करें" },
  statementLinesCount: {
    en: "Statement Lines ({count})",
    hi: "स्टेटमेंट पंक्तियाँ ({count})",
  },
  selectLineHint: {
    en: "Select an unmatched or partial line",
    hi: "अमिलान या आंशिक पंक्ति चुनें",
  },
  noLines: {
    en: "No statement lines imported yet.",
    hi: "अभी कोई स्टेटमेंट पंक्ति आयात नहीं की गई।",
  },
  noRef: { en: "No ref", hi: "कोई संदर्भ नहीं" },
  selectForMatch: { en: "Select for Match", hi: "मिलान के लिए चुनें" },
  unmatch: { en: "Unmatch", hi: "मिलान हटाएँ" },
  bookVouchersCount: {
    en: "Book Journal Vouchers ({count})",
    hi: "बुक जर्नल वाउचर ({count})",
  },
  postedEntriesHint: {
    en: "Posted entries affecting {account}",
    hi: "{account} को प्रभावित करने वाली पोस्ट की गई प्रविष्टियाँ",
  },
  noVouchers: {
    en: "No posted vouchers affect this account in the selected date range.",
    hi: "चुनी गई तिथि सीमा में इस खाते को प्रभावित करने वाला कोई पोस्ट वाउचर नहीं है।",
  },
  phMatchAmount: { en: "Match amount ₹", hi: "मिलान राशि ₹" },
  phMatchNote: {
    en: "Match note (optional)",
    hi: "मिलान नोट (वैकल्पिक)",
  },
  matchSelectedBtn: { en: "Match Selected", hi: "चयनित का मिलान करें" },
  auditHistoryCount: {
    en: "Reconciliation Audit History ({count})",
    hi: "मिलान ऑडिट इतिहास ({count})",
  },
  noHistory: {
    en: "No actions recorded yet.",
    hi: "अभी कोई कार्रवाई दर्ज नहीं है।",
  },
  actionLoggedFallback: { en: "Action logged", hi: "कार्रवाई दर्ज हुई" },
  createModalTitle: {
    en: "New Reconciliation Session",
    hi: "नया मिलान सत्र",
  },
  close: { en: "Close", hi: "बंद करें" },
  labelAccount: { en: "Cash / Bank Account *", hi: "नकद / बैंक खाता *" },
  labelBookType: { en: "Book Type *", hi: "बुक प्रकार *" },
  bookBank: { en: "Bank Statement", hi: "बैंक स्टेटमेंट" },
  bookCash: { en: "Cash Register", hi: "कैश रजिस्टर" },
  labelPeriodStart: { en: "Period Start *", hi: "अवधि प्रारंभ *" },
  labelPeriodEnd: { en: "Period End *", hi: "अवधि अंत *" },
  labelStmtOpen: {
    en: "Statement Opening Balance (₹) *",
    hi: "स्टेटमेंट प्रारंभिक शेष (₹) *",
  },
  labelStmtClose: {
    en: "Statement Closing Balance (₹) *",
    hi: "स्टेटमेंट अंतिम शेष (₹) *",
  },
  labelNotes: { en: "Notes", hi: "नोट्स" },
  phNotes: { en: "Optional period notes", hi: "वैकल्पिक अवधि नोट्स" },
  createSessionBtn: { en: "Create Session", hi: "सत्र बनाएँ" },
  unmatchModalTitle: {
    en: "Unmatch Statement Line",
    hi: "स्टेटमेंट पंक्ति का मिलान हटाएँ",
  },
  unmatchDesc: {
    en: "Provide an audit reason for unmatching \"{desc}\" ({date}).",
    hi: "\"{desc}\" ({date}) का मिलान हटाने के लिए ऑडिट कारण दें।",
  },
  labelReason: { en: "Reason *", hi: "कारण *" },
  phUnmatchReason: {
    en: "e.g. Matched to wrong receipt voucher",
    hi: "जैसे गलत रसीद वाउचर से मिलान हो गया",
  },
  confirmUnmatchBtn: { en: "Confirm Unmatch", hi: "मिलान हटाने की पुष्टि करें" },
  closeModalTitle: {
    en: "Close Reconciliation Period",
    hi: "मिलान अवधि बंद करें",
  },
  closeDescStart: {
    en: "Closing locks statement lines and matches. Current unreconciled difference:",
    hi: "बंद करने पर स्टेटमेंट पंक्तियाँ और मिलान लॉक हो जाएँगे। वर्तमान असंतुलित अंतर:",
  },
  closeDescEnd: {
    en: ". Only an Owner or Manager can reopen a closed reconciliation.",
    hi: "। केवल स्वामी या प्रबंधक ही बंद मिलान को फिर खोल सकते हैं।",
  },
  labelClosingNotes: { en: "Closing Notes", hi: "समापन नोट्स" },
  phClosingNotes: {
    en: "Optional sign-off notes",
    hi: "वैकल्पिक हस्ताक्षर नोट्स",
  },
  closeAndLockBtn: { en: "Close & Lock", hi: "बंद और लॉक करें" },
  reopenModalTitle: {
    en: "Supervisor Reopen Reconciliation",
    hi: "सुपरवाइज़र द्वारा मिलान पुनः खोलें",
  },
  labelReopenReason: {
    en: "Supervisor Reopen Reason *",
    hi: "सुपरवाइज़र द्वारा पुनः खोलने का कारण *",
  },
  phReopenReason: {
    en: "e.g. Late bank charge adjustment required",
    hi: "जैसे देर से आए बैंक शुल्क का समायोजन आवश्यक",
  },
  reopenConfirmBtn: { en: "Reopen Reconciliation", hi: "मिलान पुनः खोलें" },
  errLoad: {
    en: "Unable to load reconciliation data.",
    hi: "मिलान डेटा लोड नहीं हो सका।",
  },
  errLoadSession: {
    en: "Unable to load reconciliation session.",
    hi: "मिलान सत्र लोड नहीं हो सका।",
  },
  errBalances: {
    en: "Enter valid opening and closing statement balances in ₹.",
    hi: "₹ में मान्य प्रारंभिक और अंतिम स्टेटमेंट शेष दर्ज करें।",
  },
  errCreate: {
    en: "Unable to create reconciliation session.",
    hi: "मिलान सत्र बनाया नहीं जा सका।",
  },
  errImport: { en: "CSV import failed.", hi: "CSV आयात विफल रहा।" },
  errReadFile: {
    en: "Unable to read selected statement file.",
    hi: "चयनित स्टेटमेंट फ़ाइल पढ़ी नहीं जा सकी।",
  },
  errMatchAmount: {
    en: "Matched amount must be a positive rupee value.",
    hi: "मिलान राशि धनात्मक रुपये मूल्य होनी चाहिए।",
  },
  errMatch: {
    en: "Unable to match statement line.",
    hi: "स्टेटमेंट पंक्ति का मिलान नहीं हो सका।",
  },
  errUnmatch: {
    en: "Unable to unmatch line.",
    hi: "पंक्ति का मिलान हटाया नहीं जा सका।",
  },
  errClose: {
    en: "Unable to close reconciliation.",
    hi: "मिलान बंद नहीं किया जा सका।",
  },
  errReopen: {
    en: "Unable to reopen reconciliation.",
    hi: "मिलान पुनः खोला नहीं जा सका।",
  },
  noticeOpened: {
    en: "Opened {bookType} reconciliation for {start} to {end}.",
    hi: "{start} से {end} तक के लिए {bookType} मिलान खोला गया।",
  },
  noticeImported: {
    en: "Imported {imported} line(s); skipped {dup} duplicate(s).",
    hi: "{imported} पंक्तियाँ आयात की गईं; {dup} डुप्लीकेट छोड़ी गईं।",
  },
  noticeMatched: {
    en: "Marked line {status} ({amount}).",
    hi: "पंक्ति {status} ({amount}) के रूप में चिह्नित की गई।",
  },
  noticeUnmatched: {
    en: "Statement line unmatched and history logged.",
    hi: "स्टेटमेंट पंक्ति का मिलान हटाया गया और इतिहास दर्ज हुआ।",
  },
  noticeClosed: {
    en: "Reconciliation closed and locked against edits.",
    hi: "मिलान बंद किया गया और संपादन के लिए लॉक कर दिया गया।",
  },
  noticeReopened: {
    en: "Reconciliation reopened by supervisor.",
    hi: "सुपरवाइज़र द्वारा मिलान पुनः खोला गया।",
  },
  matchUnmatched: { en: "Unmatched", hi: "अमिलान" },
  matchPartial: { en: "Partially Matched", hi: "आंशिक मिलान" },
  matchMatched: { en: "Matched", hi: "मिलान पूर्ण" },
  actCreate: { en: "Created", hi: "सत्र बनाया" },
  actImport: { en: "Imported Lines", hi: "पंक्तियाँ आयात" },
  actMatch: { en: "Matched", hi: "मिलान किया" },
  actPartialMatch: { en: "Partially Matched", hi: "आंशिक मिलान किया" },
  actUnmatch: { en: "Unmatched", hi: "मिलान हटाया" },
  actClose: { en: "Closed", hi: "बंद किया" },
  actReopen: { en: "Reopened", hi: "पुनः खोला" },
  srcManual: { en: "Manual Journal", hi: "मैनुअल जर्नल" },
  srcOpeningBalance: { en: "Opening Balance", hi: "प्रारंभिक शेष" },
  srcSale: { en: "Sale", hi: "बिक्री" },
  srcPurchase: { en: "Purchase", hi: "खरीद" },
  srcSalesReturn: { en: "Sales Return", hi: "बिक्री वापसी" },
  srcPurchaseReturn: { en: "Purchase Return", hi: "खरीद वापसी" },
  srcExpense: { en: "Expense", hi: "व्यय" },
  srcPaymentReceipt: { en: "Payment Receipt", hi: "भुगतान प्राप्ति" },
  srcPaymentDisbursement: { en: "Payment Disbursement", hi: "भुगतान संवितरण" },
  srcPaymentReversal: { en: "Payment Reversal", hi: "भुगतान रिवर्सल" },
  srcGstCreditNote: { en: "GST Credit Note", hi: "GST क्रेडिट नोट" },
  srcGstDebitNote: { en: "GST Debit Note", hi: "GST डेबिट नोट" },
  srcInventoryAdjustment: { en: "Inventory Adjustment", hi: "इन्वेंटरी समायोजन" },
  srcReversal: { en: "Reversal", hi: "रिवर्सल" },
} as const satisfies BilingualDict;
