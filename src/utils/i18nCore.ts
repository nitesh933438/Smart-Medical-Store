import type { BilingualDict } from "./useAppLang";

export const STATE_FEEDBACK_DICT = {
  loading: { en: "Loading…", hi: "लोड हो रहा है…" },
  retry: { en: "Retry", hi: "पुनः प्रयास करें" },
  dismiss: { en: "Dismiss", hi: "बंद करें" },
  accessRestrictedTitle: { en: "Access Restricted", hi: "पहुँच प्रतिबंधित" },
  accessRestrictedSub: {
    en: "You do not have permission to open this module.",
    hi: "आपको यह मॉड्यूल खोलने की अनुमति नहीं है।",
  },
  accessRestrictedBody: {
    en: "Contact your store owner or administrator if you need access to this module.",
    hi: "यदि आपको इस मॉड्यूल तक पहुँच चाहिए तो अपने स्टोर मालिक या व्यवस्थापक से संपर्क करें।",
  },
} as const satisfies BilingualDict;

export const ERROR_BOUNDARY_DICT = {
  unexpectedError: {
    en: "An unexpected error occurred.",
    hi: "एक अप्रत्याशित त्रुटि हुई।",
  },
  somethingWentWrong: { en: "Something went wrong", hi: "कुछ गलत हो गया" },
  reloadApp: { en: "Reload app", hi: "ऐप पुनः लोड करें" },
  moduleFailed: {
    en: "Module failed to load.",
    hi: "मॉड्यूल लोड करने में विफल रहा।",
  },
  moduleLoadTitle: {
    en: "Could not load this module",
    hi: "यह मॉड्यूल लोड नहीं हो सका",
  },
  moduleLoadDesc: {
    en: "The app may have been updated or this module is not cached offline yet. Reload once online to refresh.",
    hi: "ऐप अपडेट हुआ हो सकता है या यह मॉड्यूल अभी ऑफ़लाइन कैश नहीं है। रीफ़्रेश करने के लिए ऑनलाइन होने पर पुनः लोड करें।",
  },
  retry: { en: "Retry", hi: "पुनः प्रयास करें" },
} as const satisfies BilingualDict;

export const STORE_REG_DICT = {
  errFailed: {
    en: "Registration failed. Please try again.",
    hi: "पंजीकरण विफल रहा। कृपया पुनः प्रयास करें।",
  },
  backToSignIn: { en: "Back to sign in", hi: "साइन इन पर वापस जाएँ" },
  title: {
    en: "Register your medical store",
    hi: "अपना मेडिकल स्टोर पंजीकृत करें",
  },
  subtitle: {
    en: "Submit your store details for platform administrator approval.",
    hi: "प्लेटफ़ॉर्म व्यवस्थापक की स्वीकृति के लिए अपने स्टोर का विवरण जमा करें।",
  },
  signedInAs: {
    en: "Verified account: {email}",
    hi: "सत्यापित खाता: {email}",
  },
  storeName: { en: "Medical store name *", hi: "मेडिकल स्टोर का नाम *" },
  ownerName: { en: "Owner full name *", hi: "मालिक का पूरा नाम *" },
  ownerEmail: { en: "Owner email *", hi: "मालिक का ईमेल *" },
  phone: { en: "Mobile number *", hi: "मोबाइल नंबर *" },
  address: { en: "Full store address *", hi: "स्टोर का पूरा पता *" },
  city: { en: "City *", hi: "शहर *" },
  state: { en: "State *", hi: "राज्य *" },
  postalCode: { en: "PIN code *", hi: "पिन कोड *" },
  phStoreName: {
    en: "e.g. Aastha Medical Store",
    hi: "जैसे: आस्था मेडिकल स्टोर",
  },
  phOwnerName: {
    en: "e.g. Rajesh Sharma",
    hi: "जैसे: राजेश शर्मा",
  },
  phPhone: {
    en: "e.g. +91 98765 43210",
    hi: "जैसे: +91 98765 43210",
  },
  phAddress: {
    en: "Shop no., street, area or landmark",
    hi: "दुकान नं., गली, क्षेत्र या नज़दीकी स्थान",
  },
  phCity: {
    en: "e.g. Jaipur",
    hi: "जैसे: जयपुर",
  },
  phState: {
    en: "e.g. Rajasthan",
    hi: "जैसे: राजस्थान",
  },
  phPostalCode: {
    en: "6-digit PIN code",
    hi: "6 अंकों का पिन कोड",
  },
  errStoreNameShort: {
    en: "Please enter your medical store name (at least 2 characters).",
    hi: "कृपया मेडिकल स्टोर का नाम (कम से कम 2 अक्षर) दर्ज करें।",
  },
  errOwnerNameShort: {
    en: "Please enter the owner's full name (at least 2 characters).",
    hi: "कृपया मालिक का पूरा नाम (कम से कम 2 अक्षर) दर्ज करें।",
  },
  errPhoneInvalid: {
    en: "Please enter a valid mobile number (at least 10 digits).",
    hi: "कृपया कम से कम 10 अंकों का मान्य मोबाइल नंबर दर्ज करें।",
  },
  errAddressShort: {
    en: "Please enter the complete store address (at least 5 characters).",
    hi: "कृपया स्टोर का पूरा पता (कम से कम 5 अक्षर) दर्ज करें।",
  },
  errCityState: {
    en: "Please enter valid city and state names.",
    hi: "कृपया मान्य शहर और राज्य का नाम दर्ज करें।",
  },
  errPostalCode: {
    en: "Please enter a valid 6-digit PIN code.",
    hi: "कृपया 6 अंकों का मान्य पिन कोड दर्ज करें।",
  },
  submitting: { en: "Submitting...", hi: "जमा हो रहा है..." },
  submit: { en: "Submit store registration", hi: "स्टोर पंजीकरण जमा करें" },
  alreadyInvited: {
    en: "Already invited by a Store Owner?",
    hi: "क्या आपको किसी स्टोर मालिक ने पहले ही आमंत्रित किया है?",
  },
  joinExisting: {
    en: "Join an existing store",
    hi: "मौजूदा स्टोर से जुड़ें",
  },
  signOutSwitch: {
    en: "Sign out and switch account",
    hi: "साइन आउट करें और खाता बदलें",
  },
} as const satisfies BilingualDict;

export const AUDIT_LOGS_DICT = {
  errLoad: {
    en: "Audit logs could not be loaded.",
    hi: "ऑडिट लॉग लोड नहीं हो सके।",
  },
  accessRestricted: { en: "Access restricted", hi: "पहुँच प्रतिबंधित" },
  accessRestrictedDesc: {
    en: "Only the store owner and manager can view audit logs.",
    hi: "केवल स्टोर मालिक और प्रबंधक ही ऑडिट लॉग देख सकते हैं।",
  },
  eyebrow: { en: "SECURITY & ACTIVITY", hi: "सुरक्षा और गतिविधि" },
  title: { en: "Audit Logs", hi: "ऑडिट लॉग" },
  subtitle: {
    en: "Track important activities performed in your store.",
    hi: "अपने स्टोर में की गई महत्वपूर्ण गतिविधियों को ट्रैक करें।",
  },
  refresh: { en: "Refresh", hi: "रीफ़्रेश करें" },
  totalActivities: {
    en: "Total recorded activities",
    hi: "कुल दर्ज गतिविधियाँ",
  },
  searchPlaceholder: {
    en: "Search activity, user, action...",
    hi: "गतिविधि, उपयोगकर्ता या कार्रवाई खोजें...",
  },
  recordsCount: { en: "{count} records", hi: "{count} रिकॉर्ड" },
  loading: { en: "Loading audit logs...", hi: "ऑडिट लॉग लोड हो रहे हैं..." },
  emptyTitle: { en: "No activity found", hi: "कोई गतिविधि नहीं मिली" },
  emptySearch: {
    en: "Try another search term.",
    hi: "कोई अन्य खोज शब्द आज़माएँ।",
  },
  emptyDefault: {
    en: "Recorded store activities will appear here.",
    hi: "दर्ज की गई स्टोर गतिविधियाँ यहाँ दिखाई देंगी।",
  },
  viewDetails: { en: "View details", hi: "विवरण देखें" },
  filterAllActions: { en: "All actions", hi: "सभी कार्रवाइयाँ" },
  filterAllEntities: { en: "All modules", hi: "सभी मॉड्यूल" },
  filterFromDate: { en: "From date", hi: "प्रारंभ तिथि" },
  filterToDate: { en: "To date", hi: "अंतिम तिथि" },
  clearFilters: { en: "Clear filters", hi: "फ़िल्टर हटाएँ" },
  filteredCount: {
    en: "Showing {shown} of {total} records",
    hi: "{total} में से {shown} रिकॉर्ड दिखाए जा रहे हैं",
  },
} as const satisfies BilingualDict;

export const DASHBOARD_DICT = {
  errLoad: {
    en: "Unable to load dashboard data.",
    hi: "डैशबोर्ड डेटा लोड करने में असमर्थ।",
  },
  title: { en: "Business overview", hi: "व्यवसाय अवलोकन" },
  subtitle: {
    en: "Live summary from your local store records.",
    hi: "आपके स्थानीय स्टोर रिकॉर्ड से लाइव सारांश।",
  },
  refresh: { en: "Refresh", hi: "रीफ़्रेश करें" },
  loading: { en: "Loading...", hi: "लोड हो रहा है..." },
  todaySales: { en: "Today's Sales", hi: "आज की बिक्री" },
  todaySalesNote: {
    en: "{count} completed invoices today",
    hi: "आज {count} पूर्ण बिल",
  },
  totalMedicines: { en: "Total Medicines", hi: "कुल दवाएँ" },
  totalMedicinesNote: {
    en: "Active medicine records",
    hi: "सक्रिय दवा रिकॉर्ड",
  },
  lowStockItems: { en: "Low Stock Items", hi: "कम स्टॉक वाली वस्तुएँ" },
  lowStockNote: {
    en: "{out} out of stock · {low} low stock",
    hi: "{out} स्टॉक समाप्त · {low} कम स्टॉक",
  },
  pendingPayments: { en: "Pending Payments", hi: "लंबित भुगतान" },
  pendingPaymentsNote: {
    en: "Customer: {customer} · Supplier: {supplier}",
    hi: "ग्राहक: {customer} · आपूर्तिकर्ता: {supplier}",
  },
  salesPerformance: { en: "Sales performance", hi: "बिक्री प्रदर्शन" },
  salesPerformanceSub: {
    en: "Revenue and payment collection · Last 7 days",
    hi: "राजस्व और भुगतान वसूली · पिछले 7 दिन",
  },
  salesRevenue: { en: "Sales revenue", hi: "बिक्री राजस्व" },
  collected: { en: "Collected", hi: "प्राप्त भुगतान" },
  loadingChart: {
    en: "Loading sales chart...",
    hi: "बिक्री चार्ट लोड हो रहा है...",
  },
  noSalesTitle: { en: "No sales data yet", hi: "अभी कोई बिक्री डेटा नहीं" },
  noSalesDesc: {
    en: "Completed sales will appear here.",
    hi: "पूर्ण की गई बिक्री यहाँ दिखाई देगी।",
  },
  salesTooltip: { en: "Sales: {amount}", hi: "बिक्री: {amount}" },
  collectedTooltip: { en: "Collected: {amount}", hi: "वसूली: {amount}" },
  salesCount: { en: "{count} sales", hi: "{count} बिक्री" },
  expiredBatches: { en: "Expired Batches", hi: "समाप्त (Expired) बैच" },
  expiredNote: {
    en: "Expired stock — do not sell",
    hi: "समाप्त स्टॉक — बिक्री न करें",
  },
  expiringSoon: { en: "Expiring Soon", hi: "शीघ्र समाप्त होने वाले" },
  expiringSoonNote: {
    en: "Expiry within the next 3 months",
    hi: "अगले 3 महीनों में समाप्ति",
  },
  customerDues: { en: "Customer Dues", hi: "ग्राहक बकाया" },
  customerDuesNote: {
    en: "Amount to collect from customers",
    hi: "ग्राहकों से वसूलने योग्य राशि",
  },
  supplierDues: { en: "Supplier Dues", hi: "आपूर्तिकर्ता बकाया" },
  supplierDuesNote: {
    en: "Amount payable to suppliers",
    hi: "आपूर्तिकर्ताओं को देय राशि",
  },
  inventoryValue: { en: "Total Inventory Value", hi: "कुल स्टॉक मूल्य" },
  inventoryValueNote: {
    en: "Current inventory purchase value",
    hi: "वर्तमान स्टॉक का क्रय मूल्य",
  },
  recentActivity: { en: "Recent activity", hi: "हालिया गतिविधि" },
  recentActivitySub: {
    en: "Latest recorded store activities",
    hi: "नवीनतम दर्ज स्टोर गतिविधियाँ",
  },
  loadingActivity: {
    en: "Loading activity...",
    hi: "गतिविधि लोड हो रही है...",
  },
  noActivityTitle: { en: "No recent activity", hi: "कोई हालिया गतिविधि नहीं" },
  noActivityDesc: {
    en: "Newly recorded activities will appear here.",
    hi: "नई दर्ज गतिविधियाँ यहाँ दिखाई देंगी।",
  },
  estGrossProfit: {
    en: "Est. Gross Profit (Today)",
    hi: "अनुमानित सकल लाभ (आज)",
  },
  estGrossProfitNote: {
    en: "Taxable sales − batch purchase cost ({matched}/{total} items matched)",
    hi: "कर-योग्य बिक्री − बैच खरीद लागत ({matched}/{total} आइटम मिलान)",
  },
  estGrossProfitUnmatched: {
    en: "Add batch purchase costs to estimate margin",
    hi: "मार्जिन अनुमान के लिए बैच खरीद मूल्य दर्ज करें",
  },
  recalledQuarantined: {
    en: "Recalled / Quarantined",
    hi: "रिकॉल / क्वारंटाइन बैच",
  },
  recalledQuarantinedNote: {
    en: "Held stock — blocked from billing",
    hi: "रोका गया स्टॉक — बिलिंग के लिए बंद",
  },
  pendingTasksTitle: {
    en: "Pending tasks",
    hi: "लंबित कार्य",
  },
  pendingTasksSub: {
    en: "Action items requiring store owner attention",
    hi: "स्टोर मालिक के ध्यान के लिए ज़रूरी कार्य",
  },
  pendingTasksAllClear: {
    en: "Everything looks up to date today.",
    hi: "आज सभी कार्य अद्यतन हैं।",
  },
  taskExpiredStock: {
    en: "{count} expired batch(es) need removal or supplier return",
    hi: "{count} समाप्त बैच हटाने या वापसी हेतु शेष हैं",
  },
  taskRecalledStock: {
    en: "{count} recalled or quarantined batch(es) on hold",
    hi: "{count} रिकॉल या क्वारंटाइन बैच रोक पर हैं",
  },
  taskExpiringSoon: {
    en: "{count} batch(es) expiring within 3 months",
    hi: "{count} बैच अगले 3 महीनों में समाप्त होंगे",
  },
  taskLowStock: {
    en: "{count} medicine(s) low or out of stock",
    hi: "{count} दवाएँ कम या स्टॉक से बाहर हैं",
  },
  taskCustomerDue: {
    en: "{amount} pending from customers",
    hi: "ग्राहकों से {amount} बकाया है",
  },
  taskSupplierDue: {
    en: "{amount} payable to suppliers",
    hi: "सप्लायर को {amount} देय है",
  },
  taskOpenAction: {
    en: "Open",
    hi: "खोलें",
  },
} as const satisfies BilingualDict;

export const GST_INVOICE_DICT = {
  dlPrefix: { en: "DL No.: {value}", hi: "DL सं.: {value}" },
  dlNotConfigured: { en: "Not configured", hi: "सेट नहीं है" },
  dlNotRecorded: { en: "Not recorded", hi: "दर्ज नहीं है" },
  gstinNotConfigured: {
    en: "GSTIN: Not configured",
    hi: "GSTIN: सेट नहीं है",
  },
  gstinUnregistered: {
    en: "GSTIN: Unregistered / Not set",
    hi: "GSTIN: अपंजीकृत / सेट नहीं",
  },
  badgeSale: { en: "GST TAX INVOICE — SALE", hi: "GST कर चालान — बिक्री" },
  badgeSaleHtml: { en: "GST TAX INVOICE (SALE)", hi: "GST कर चालान (बिक्री)" },
  badgePurchase: { en: "GST PURCHASE INVOICE", hi: "GST खरीद चालान" },
  badgeCreditNote: { en: "GST CREDIT NOTE", hi: "GST क्रेडिट नोट" },
  badgeDebitNote: { en: "GST DEBIT NOTE", hi: "GST डेबिट नोट" },
  billedTo: { en: "Billed To", hi: "ग्राहक (बिल प्राप्तकर्ता)" },
  billedToHtml: { en: "Billed To (Customer)", hi: "बिल प्राप्तकर्ता (ग्राहक)" },
  supplier: { en: "Supplier", hi: "आपूर्तिकर्ता" },
  customer: { en: "Customer", hi: "ग्राहक" },
  interState: { en: "Inter-State (IGST)", hi: "अंतर-राज्य (IGST)" },
  intraState: { en: "Intra-State (CGST + SGST)", hi: "राज्य के भीतर (CGST + SGST)" },
  rxRef: { en: "Rx Ref: {ref}", hi: "प्रिस्क्रिप्शन संदर्भ: {ref}" },
  downloadHtml: { en: "Download HTML", hi: "HTML डाउनलोड करें" },
  print: { en: "Print", hi: "प्रिंट करें" },
  closePreview: { en: "Close invoice preview", hi: "चालान पूर्वावलोकन बंद करें" },
  pharmacyAddress: { en: "Pharmacy Address", hi: "फ़ार्मेसी पता" },
  phone: { en: "Phone: {phone}", hi: "फ़ोन: {phone}" },
  docNo: { en: "Document No.:", hi: "दस्तावेज़ सं.:" },
  date: { en: "Date:", hi: "तारीख़:" },
  fy: { en: "Financial Year:", hi: "वित्तीय वर्ष:" },
  fyShort: { en: "FY:", hi: "वित्तीय वर्ष:" },
  drugLicence: { en: "Drug Licence:", hi: "ड्रग लाइसेंस:" },
  supplyType: { en: "Tax Supply Type", hi: "कर आपूर्ति प्रकार" },
  supplyLabel: { en: "Supply:", hi: "आपूर्ति:" },
  compliance: { en: "Compliance:", hi: "अनुपालन:" },
  colParticulars: { en: "Particulars", hi: "विवरण" },
  colItem: { en: "Item", hi: "वस्तु" },
  colHsn: { en: "HSN", hi: "HSN" },
  colBatchExp: { en: "Batch / Exp", hi: "बैच / समाप्ति" },
  colQty: { en: "Qty", hi: "मात्रा" },
  colGst: { en: "GST", hi: "GST" },
  colTaxable: { en: "Taxable", hi: "कर योग्य" },
  colTotal: { en: "Total", hi: "कुल" },
  totalTaxable: { en: "Total Taxable Value", hi: "कुल कर योग्य मूल्य" },
  taxableValue: { en: "Taxable Value", hi: "कर योग्य मूल्य" },
  invoiceTotalExact: { en: "Invoice Total (Exact)", hi: "चालान कुल (सटीक)" },
  roundOff: { en: "Round Off (CGST Sec. 170)", hi: "राउंड ऑफ़ (CGST धारा 170)" },
  roundedPayable: { en: "Rounded Payable", hi: "कुल देय (राउंड किया हुआ)" },
  originalInv: { en: "Original Inv: {num}", hi: "मूल चालान: {num}" },
  immutableWarn: {
    en: "Immutable financial document record. Corrections require issuing a linked Credit Note or Debit Note — historical invoices are never edited directly. This printout is not an automated GSTN e-Invoice or GSTR filing.",
    hi: "अपरिवर्तनीय वित्तीय दस्तावेज़ रिकॉर्ड। सुधार के लिए संबद्ध क्रेडिट नोट या डेबिट नोट जारी करना आवश्यक है — पुराने चालान सीधे संपादित नहीं किए जाते। यह प्रिंटआउट स्वचालित GSTN ई-इनवॉइस या GSTR फाइलिंग नहीं है।",
  },
  htmlNote: {
    en: "Note: Internal pharmacy invoice record only — not an automated GSTN e-Invoice / GSTR filing. Verify applicable GST rate, HSN code, and statutory disclosures with a qualified tax practitioner.",
    hi: "नोट: यह केवल आंतरिक फ़ार्मेसी चालान रिकॉर्ड है — स्वचालित GSTN ई-इनवॉइस / GSTR फाइलिंग नहीं। कृपया लागू GST दर, HSN कोड और वैधानिक विवरण योग्य कर सलाहकार से सत्यापित करें।",
  },
  footerJurisdiction: {
    en: "Subject to local jurisdiction · Verify applicable GST rate & HSN before filing returns.",
    hi: "स्थानीय अधिकार क्षेत्र के अधीन · रिटर्न दाखिल करने से पहले लागू GST दर और HSN सत्यापित करें।",
  },
  footerSignatory: {
    en: "For {store} · Authorised Signatory",
    hi: "{store} के लिए · अधिकृत हस्ताक्षरकर्ता",
  },
  layoutA4: { en: "A4 Invoice", hi: "A4 चालान" },
  layoutThermal: { en: "Thermal 80mm", hi: "थर्मल 80mm" },
  layoutGroupLabel: { en: "Invoice print layout", hi: "चालान प्रिंट लेआउट" },
  colRate: { en: "Rate", hi: "दर" },
  colDiscount: { en: "Disc", hi: "छूट" },
  totalDiscount: { en: "Total Discount", hi: "कुल छूट" },
  paymentMethod: { en: "Payment Method", hi: "भुगतान माध्यम" },
  amountReceived: { en: "Amount Received", hi: "प्राप्त राशि" },
  amountPaid: { en: "Amount Paid", hi: "भुगतान राशि" },
  balanceDue: { en: "Balance Due", hi: "शेष बकाया" },
  customerPhone: { en: "Phone:", hi: "फ़ोन:" },
  invoiceTime: { en: "Time (IST):", hi: "समय (IST):" },
  printOrPdf: { en: "Print / PDF", hi: "प्रिंट / PDF" },
  receiptThankYou: {
    en: "Thank you for visiting! Get well soon.",
    hi: "आने के लिए धन्यवाद! शीघ्र स्वस्थ हों।",
  },
  payCash: { en: "Cash", hi: "नकद" },
  payUpi: { en: "UPI", hi: "UPI" },
  payCard: { en: "Card", hi: "कार्ड" },
  payBank: { en: "Bank Transfer", hi: "बैंक ट्रांसफ़र" },
  payCredit: { en: "Credit", hi: "उधार" },
  payOther: { en: "Other", hi: "अन्य" },
  thermalItems: { en: "Items ({count})", hi: "आइटम ({count})" },
  thermalQtyRate: { en: "{qty} × {rate}", hi: "{qty} × {rate}" },
  thermalDisc: { en: "Disc: -{amount}", hi: "छूट: -{amount}" },
  thermalGstBreakup: { en: "GST ({rate}): {amount}", hi: "GST ({rate}): {amount}" },
  downloadPdf: { en: "Download PDF", hi: "PDF डाउनलोड करें" },
  generatingPdf: { en: "Creating PDF…", hi: "PDF बन रही है…" },
  pdfError: {
    en: "Could not create PDF file. You can try Download HTML or Print.",
    hi: "PDF नहीं बन सकी। कृपया HTML डाउनलोड या प्रिंट का प्रयास करें।",
  },
  proprietorPrefix: { en: "Prop.: {name}", hi: "स्वामी: {name}" },
  signatureAlt: { en: "Authorised signature", hi: "अधिकृत हस्ताक्षर" },
} as const satisfies BilingualDict;
