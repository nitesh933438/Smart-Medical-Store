import type { ErrorTranslationEntry } from "./i18nErrorsExactA";

/**
 * Exact backend/service error messages (Part B):
 * Sales, Purchases, Returns, Payments, Double-Entry Accounting,
 * Bank Reconciliation, Financial Reports, GST Notes, Drug Licences,
 * Prescriptions, and Restricted Dispensing.
 */
export const ERROR_EXACT_PART_B: Record<string, ErrorTranslationEntry> = {
  // Sales, Purchases & Returns
  "Add at least one medicine to the purchase.": {
    code: "PURCHASE_EMPTY_ITEMS",
    en: "Add at least one medicine to the purchase.",
    hi: "खरीद में कम से कम एक दवा जोड़ें।",
  },
  "Add at least one medicine to the sale.": {
    code: "SALE_EMPTY_ITEMS",
    en: "Add at least one medicine to the sale.",
    hi: "बिक्री में कम से कम एक दवा जोड़ें।",
  },
  "Add at least one item to the purchase return.": {
    code: "PURCHASE_RET_EMPTY_ITEMS",
    en: "Add at least one item to the purchase return.",
    hi: "खरीद रिटर्न में कम से कम एक वस्तु जोड़ें।",
  },
  "Add at least one item to the sales return.": {
    code: "SALES_RET_EMPTY_ITEMS",
    en: "Add at least one item to the sales return.",
    hi: "बिक्री रिटर्न में कम से कम एक वस्तु जोड़ें।",
  },
  "A return item is missing its purchase item ID.": {
    code: "PURCHASE_RET_MISSING_ITEM_ID",
    en: "A return item is missing its original purchase item reference.",
    hi: "रिटर्न वस्तु में मूल खरीद वस्तु का संदर्भ गायब है।",
  },
  "A return item is missing its sale item ID.": {
    code: "SALES_RET_MISSING_ITEM_ID",
    en: "A return item is missing its original sale item reference.",
    hi: "रिटर्न वस्तु में मूल बिक्री वस्तु का संदर्भ गायब है।",
  },
  "A selected item does not belong to this purchase.": {
    code: "PURCHASE_ITEM_MISMATCH",
    en: "A selected item does not belong to this purchase.",
    hi: "चयनित वस्तु इस खरीद से संबंधित नहीं है।",
  },
  "A selected sale item does not belong to this sale.": {
    code: "SALE_ITEM_MISMATCH",
    en: "A selected sale item does not belong to this sale.",
    hi: "चयनित वस्तु इस बिक्री से संबंधित नहीं है।",
  },
  "Duplicate medicine lines have conflicting unit price or GST settings. Combine them into a single line.": {
    code: "SALE_DUPLICATE_CONFLICTING_LINES",
    en: "Duplicate medicine lines have conflicting unit price or GST settings. Combine them into a single line.",
    hi: "दोहरी दवा पंक्तियों में अलग-अलग मूल्य या GST सेटिंग्स हैं। कृपया उन्हें एक ही पंक्ति में जोड़ें।",
  },
  "Invoice number is required.": {
    code: "INVOICE_NUMBER_REQUIRED",
    en: "Invoice number is required.",
    hi: "इनवॉइस नंबर आवश्यक है।",
  },
  "This invoice number already exists.": {
    code: "INVOICE_NUMBER_EXISTS",
    en: "This invoice number already exists.",
    hi: "यह इनवॉइस नंबर पहले से मौजूद है।",
  },
  "Invalid discount or tax.": {
    code: "DISCOUNT_OR_TAX_INVALID",
    en: "Invalid discount or tax.",
    hi: "अमान्य छूट या कर।",
  },
  "Invalid paid amount.": {
    code: "PAID_AMOUNT_INVALID",
    en: "Invalid paid amount.",
    hi: "अमान्य भुगतान राशि।",
  },
  "Invalid payment method.": {
    code: "PAYMENT_METHOD_INVALID",
    en: "Invalid payment method.",
    hi: "अमान्य भुगतान माध्यम।",
  },
  "Invalid purchase date.": {
    code: "PURCHASE_DATE_INVALID",
    en: "Invalid purchase date.",
    hi: "अमान्य खरीद तिथि।",
  },
  "Invalid purchase item total.": {
    code: "PURCHASE_ITEM_TOTAL_INVALID",
    en: "Invalid purchase item total.",
    hi: "अमान्य खरीद वस्तु योग।",
  },
  "Invalid purchase payment method.": {
    code: "PURCHASE_PAYMENT_METHOD_INVALID",
    en: "Invalid purchase payment method.",
    hi: "अमान्य खरीद भुगतान माध्यम।",
  },
  "Invalid purchase price or MRP.": {
    code: "PURCHASE_PRICE_MRP_INVALID",
    en: "Invalid purchase price or MRP.",
    hi: "अमान्य खरीद मूल्य या MRP।",
  },
  "Invalid purchase total or paid amount.": {
    code: "PURCHASE_TOTAL_PAID_INVALID",
    en: "Invalid purchase total or paid amount.",
    hi: "अमान्य खरीद कुल या भुगतान राशि।",
  },
  "Invalid line total.": {
    code: "SALE_LINE_TOTAL_INVALID",
    en: "Invalid line total.",
    hi: "अमान्य पंक्ति योग।",
  },
  "Invalid sale total.": {
    code: "SALE_TOTAL_INVALID",
    en: "Invalid sale total.",
    hi: "अमान्य बिक्री योग।",
  },
  "Item discount cannot exceed its purchase value.": {
    code: "PURCHASE_DISCOUNT_EXCEEDS",
    en: "Item discount cannot exceed its purchase value.",
    hi: "वस्तु पर छूट उसके खरीद मूल्य से अधिक नहीं हो सकती।",
  },
  "Only completed purchases can be returned.": {
    code: "PURCHASE_RET_ONLY_COMPLETED",
    en: "Only completed purchases can be returned.",
    hi: "केवल पूर्ण की गई खरीद का ही रिटर्न किया जा सकता है।",
  },
  "Only completed sales can be returned.": {
    code: "SALES_RET_ONLY_COMPLETED",
    en: "Only completed sales can be returned.",
    hi: "केवल पूर्ण की गई बिक्री का ही रिटर्न किया जा सकता है।",
  },
  "Paid amount cannot exceed the payable sale total.": {
    code: "SALE_PAID_EXCEEDS_TOTAL",
    en: "Paid amount cannot exceed the payable sale total.",
    hi: "भुगतान की गई राशि देय बिक्री योग से अधिक नहीं हो सकती।",
  },
  "Please enter a valid sale date.": {
    code: "SALE_DATE_INVALID",
    en: "Please enter a valid sale date.",
    hi: "कृपया मान्य बिक्री तिथि दर्ज करें।",
  },
  "Sale date cannot be in the future; please enter a valid sale date.": {
    code: "SALE_DATE_FUTURE",
    en: "Sale date cannot be in the future; please enter a valid sale date.",
    hi: "बिक्री तिथि भविष्य की नहीं हो सकती; कृपया आज या पिछली मान्य तिथि दर्ज करें।",
  },
  "Please enter a valid calendar date.": {
    code: "CALENDAR_DATE_INVALID",
    en: "Please enter a valid calendar date.",
    hi: "कृपया मान्य कैलेंडर तिथि दर्ज करें।",
  },
  "Please select a purchase.": {
    code: "PURCHASE_SELECT_REQUIRED",
    en: "Please select a purchase.",
    hi: "कृपया एक खरीद चुनें।",
  },
  "Please select a sale.": {
    code: "SALE_SELECT_REQUIRED",
    en: "Please select a sale.",
    hi: "कृपया एक बिक्री चुनें।",
  },
  "Return quantity must be a positive whole number.": {
    code: "RETURN_QTY_INVALID",
    en: "Return quantity must be a positive whole number.",
    hi: "रिटर्न मात्रा एक धनात्मक पूर्ण संख्या होनी चाहिए।",
  },
  "Sale amount is too large.": {
    code: "SALE_AMOUNT_TOO_LARGE",
    en: "Sale amount is too large.",
    hi: "बिक्री राशि बहुत अधिक है।",
  },
  "The original purchase has invalid accounting values.": {
    code: "PURCHASE_ORIG_ACCOUNTING_INVALID",
    en: "The original purchase has invalid accounting values.",
    hi: "मूल खरीद में अमान्य लेखांकन मान हैं।",
  },
  "The original sale has invalid accounting values.": {
    code: "SALE_ORIG_ACCOUNTING_INVALID",
    en: "The original sale has invalid accounting values.",
    hi: "मूल बिक्री में अमान्य लेखांकन मान हैं।",
  },
  "The purchase return amount is invalid or exceeds the remaining purchase value.": {
    code: "PURCHASE_RET_AMOUNT_INVALID",
    en: "The purchase return amount is invalid or exceeds the remaining purchase value.",
    hi: "खरीद रिटर्न राशि अमान्य है या शेष खरीद मूल्य से अधिक है।",
  },
  "The return amount is invalid or exceeds the remaining sale value.": {
    code: "SALES_RET_AMOUNT_INVALID",
    en: "The return amount is invalid or exceeds the remaining sale value.",
    hi: "रिटर्न राशि अमान्य है या शेष बिक्री मूल्य से अधिक है।",
  },
  "The same purchase item cannot be added twice.": {
    code: "PURCHASE_DUPLICATE_ITEM",
    en: "The same purchase item cannot be added twice.",
    hi: "एक ही खरीद वस्तु को दो बार नहीं जोड़ा जा सकता।",
  },
  "The same sale item cannot be added twice.": {
    code: "SALE_DUPLICATE_ITEM",
    en: "The same sale item cannot be added twice.",
    hi: "एक ही बिक्री वस्तु को दो बार नहीं जोड़ा जा सकता।",
  },
  "The selected purchase was not found in this store.": {
    code: "PURCHASE_NOT_FOUND_STORE",
    en: "The selected purchase was not found in this store.",
    hi: "चयनित खरीद इस स्टोर में नहीं मिली।",
  },
  "The selected sale was not found in this store.": {
    code: "SALE_NOT_FOUND_STORE",
    en: "The selected sale was not found in this store.",
    hi: "चयनित बिक्री इस स्टोर में नहीं मिली।",
  },

  // Payment Ledger
  "A reason is required to adjust an opening balance.": {
    code: "PAYMENT_OPENING_REASON_REQUIRED",
    en: "A reason is required to adjust an opening balance.",
    hi: "प्रारंभिक शेष समायोजित करने के लिए कारण आवश्यक है।",
  },
  "A reason is required to reverse a payment entry.": {
    code: "PAYMENT_REV_REASON_REQUIRED",
    en: "A reason is required to reverse a payment entry.",
    hi: "भुगतान प्रविष्टि को उलटने के लिए कारण आवश्यक है।",
  },
  "Enter a valid payment amount.": {
    code: "PAYMENT_AMOUNT_INVALID",
    en: "Enter a valid payment amount.",
    hi: "कृपया मान्य भुगतान राशि दर्ज करें।",
  },
  "Only customer receipts and supplier payments can be reversed.": {
    code: "PAYMENT_REV_TYPE_DENIED",
    en: "Only customer receipts and supplier payments can be reversed.",
    hi: "केवल ग्राहक प्राप्तियाँ और आपूर्तिकर्ता भुगतान ही उलटे जा सकते हैं।",
  },
  "Opening balance cannot be lower than the amount already adjusted through payments.": {
    code: "PAYMENT_OPENING_TOO_LOW",
    en: "Opening balance cannot be lower than the amount already adjusted through payments.",
    hi: "प्रारंभिक शेष भुगतानों द्वारा पहले ही समायोजित राशि से कम नहीं हो सकता।",
  },
  "Opening balance date must be a valid YYYY-MM-DD date.": {
    code: "PAYMENT_OPENING_DATE_INVALID",
    en: "Opening balance date must be a valid YYYY-MM-DD date.",
    hi: "प्रारंभिक शेष की तिथि मान्य YYYY-MM-DD प्रारूप में होनी चाहिए।",
  },
  "Opening balance must be a valid non-negative amount.": {
    code: "PAYMENT_OPENING_INVALID",
    en: "Opening balance must be a valid non-negative amount.",
    hi: "प्रारंभिक शेष मान्य गैर-ऋणात्मक राशि होनी चाहिए।",
  },
  "Original payment ledger entry not found.": {
    code: "PAYMENT_ENTRY_NOT_FOUND",
    en: "Original payment ledger entry not found.",
    hi: "मूल भुगतान खाता प्रविष्टि नहीं मिली।",
  },
  "The party opening balance contains an invalid amount.": {
    code: "PAYMENT_PARTY_OPENING_INVALID",
    en: "The party opening balance contains an invalid amount.",
    hi: "पार्टी के प्रारंभिक शेष में अमान्य राशि है।",
  },
  "This payment ledger entry has already been reversed.": {
    code: "PAYMENT_ALREADY_REVERSED",
    en: "This payment ledger entry has already been reversed.",
    hi: "यह भुगतान खाता प्रविष्टि पहले ही उलटी जा चुकी है।",
  },
  "Transaction date must be in YYYY-MM-DD format.": {
    code: "TXN_DATE_FORMAT",
    en: "Transaction date must be in YYYY-MM-DD format.",
    hi: "लेन-देन तिथि YYYY-MM-DD प्रारूप में होनी चाहिए।",
  },

  // Double-Entry Accounting & Reports
  "A journal entry must contain at least 2 lines.": {
    code: "JE_MIN_LINES_2",
    en: "A journal entry must contain at least 2 lines.",
    hi: "जर्नल प्रविष्टि में कम से कम 2 पंक्तियाँ होनी चाहिए।",
  },
  "A journal entry requires at least 2 lines.": {
    code: "JE_REQ_LINES_2",
    en: "A journal entry requires at least 2 lines.",
    hi: "जर्नल प्रविष्टि के लिए कम से कम 2 पंक्तियाँ आवश्यक हैं।",
  },
  "A reason is required to reverse a posted journal entry.": {
    code: "JE_REV_REASON_REQUIRED",
    en: "A reason is required to reverse a posted journal entry.",
    hi: "पोस्ट की गई जर्नल प्रविष्टि को उलटने के लिए कारण आवश्यक है।",
  },
  "Account code must be 3–16 alphanumeric characters.": {
    code: "ACCT_CODE_INVALID",
    en: "Account code must be 3–16 alphanumeric characters.",
    hi: "खाता कोड 3–16 अक्षरांकीय वर्णों का होना चाहिए।",
  },
  "Account name cannot be empty.": {
    code: "ACCT_NAME_EMPTY",
    en: "Account name cannot be empty.",
    hi: "खाते का नाम खाली नहीं हो सकता।",
  },
  "Account name is required.": {
    code: "ACCT_NAME_REQUIRED",
    en: "Account name is required.",
    hi: "खाते का नाम आवश्यक है।",
  },
  "Account not found in this store.": {
    code: "ACCT_NOT_FOUND_STORE",
    en: "Account not found in this store.",
    hi: "यह खाता इस स्टोर में नहीं मिला।",
  },
  "Bank account not configured.": {
    code: "ACCT_BANK_MISSING",
    en: "Bank account is not configured.",
    hi: "बैंक खाता कॉन्फ़िगर नहीं है।",
  },
  "Cash account not configured.": {
    code: "ACCT_CASH_MISSING",
    en: "Cash account is not configured.",
    hi: "नकद खाता कॉन्फ़िगर नहीं है।",
  },
  "Effective date must be a valid YYYY-MM-DD date.": {
    code: "EFFECTIVE_DATE_INVALID",
    en: "Effective date must be a valid YYYY-MM-DD date.",
    hi: "प्रभावी तिथि मान्य YYYY-MM-DD प्रारूप में होनी चाहिए।",
  },
  "Financial year must be in YYYY-YY format (e.g. 2026-27).": {
    code: "FY_FORMAT_INVALID",
    en: "Financial year must be in YYYY-YY format (e.g. 2026-27).",
    hi: "वित्तीय वर्ष YYYY-YY प्रारूप में होना चाहिए (जैसे 2026-27)।",
  },
  "Journal entry date must be a valid YYYY-MM-DD calendar date.": {
    code: "JE_DATE_INVALID",
    en: "Journal entry date must be a valid YYYY-MM-DD calendar date.",
    hi: "जर्नल प्रविष्टि की तिथि मान्य YYYY-MM-DD कैलेंडर तिथि होनी चाहिए।",
  },
  "Journal entry narration is required.": {
    code: "JE_NARRATION_REQUIRED",
    en: "Journal entry narration is required.",
    hi: "जर्नल प्रविष्टि का विवरण आवश्यक है।",
  },
  "Journal entry not found.": {
    code: "JE_NOT_FOUND",
    en: "Journal entry not found.",
    hi: "जर्नल प्रविष्टि नहीं मिली।",
  },
  "Journal entry operationId is required.": {
    code: "JE_OP_ID_REQUIRED",
    en: "Journal entry operation reference is required.",
    hi: "जर्नल प्रविष्टि संचालन संदर्भ आवश्यक है।",
  },
  "Journal entry total must be greater than zero.": {
    code: "JE_TOTAL_ZERO",
    en: "Journal entry total must be greater than zero.",
    hi: "जर्नल प्रविष्टि का कुल शून्य से अधिक होना चाहिए।",
  },
  "Narration is required.": {
    code: "NARRATION_REQUIRED",
    en: "Narration is required.",
    hi: "विवरण आवश्यक है।",
  },
  "Only posted journal entries can be reversed (delete drafts directly).": {
    code: "JE_REV_ONLY_POSTED",
    en: "Only posted journal entries can be reversed (delete drafts directly).",
    hi: "केवल पोस्ट की गई जर्नल प्रविष्टियाँ ही उलटी जा सकती हैं (ड्राफ़्ट सीधे हटाएँ)।",
  },
  "Period start and end dates must be valid YYYY-MM-DD dates.": {
    code: "PERIOD_DATES_INVALID",
    en: "Period start and end dates must be valid YYYY-MM-DD dates.",
    hi: "अवधि की प्रारंभ और समाप्ति तिथियाँ मान्य YYYY-MM-DD प्रारूप में होनी चाहिए।",
  },
  "Reversal date must be a valid YYYY-MM-DD calendar date.": {
    code: "REV_DATE_INVALID",
    en: "Reversal date must be a valid YYYY-MM-DD calendar date.",
    hi: "रिवर्सल तिथि मान्य YYYY-MM-DD कैलेंडर तिथि होनी चाहिए।",
  },
  "Selected account is missing or inactive.": {
    code: "ACCT_MISSING_OR_INACTIVE",
    en: "Selected account is missing or inactive.",
    hi: "चयनित खाता गायब या निष्क्रिय है।",
  },
  "Selected account was not found in this store.": {
    code: "ACCT_SELECTED_NOT_FOUND_STORE",
    en: "Selected account was not found in this store.",
    hi: "चयनित खाता इस स्टोर में नहीं मिला।",
  },
  "Selected account was not found.": {
    code: "ACCT_SELECTED_NOT_FOUND",
    en: "Selected account was not found.",
    hi: "चयनित खाता नहीं मिला।",
  },
  "Selected cash/bank account not found.": {
    code: "ACCT_CASH_BANK_NOT_FOUND",
    en: "Selected cash or bank account was not found.",
    hi: "चयनित नकद या बैंक खाता नहीं मिला।",
  },
  "Start date cannot be after end date.": {
    code: "DATE_RANGE_INVERTED",
    en: "Start date cannot be after end date.",
    hi: "प्रारंभ तिथि समाप्ति तिथि के बाद नहीं हो सकती।",
  },
  "System control accounts cannot be deactivated.": {
    code: "ACCT_CONTROL_DEACTIVATE_DENIED",
    en: "System control accounts cannot be deactivated.",
    hi: "सिस्टम नियंत्रण खातों को निष्क्रिय नहीं किया जा सकता।",
  },

  // Bank Reconciliation
  "A reason is required to reopen a closed reconciliation.": {
    code: "RECON_REOPEN_REASON_REQUIRED",
    en: "A reason is required to reopen a closed reconciliation.",
    hi: "बंद मिलान को फिर से खोलने के लिए कारण आवश्यक है।",
  },
  "A reason is required to unmatch a reconciled statement line.": {
    code: "RECON_UNMATCH_REASON_REQUIRED",
    en: "A reason is required to unmatch a reconciled statement line.",
    hi: "मिलान की गई स्टेटमेंट पंक्ति को अलग करने के लिए कारण आवश्यक है।",
  },
  "All matched journal entries must belong to this store and be posted.": {
    code: "RECON_JE_INVALID",
    en: "All matched journal entries must belong to this store and be posted.",
    hi: "सभी मिलान की गई जर्नल प्रविष्टियाँ इसी स्टोर की और पोस्ट की गई होनी चाहिए।",
  },
  "Bank CSV header must contain Date and Description/Narration columns.": {
    code: "RECON_CSV_MISSING_DESC",
    en: "Bank CSV header must contain Date and Description/Narration columns.",
    hi: "बैंक CSV हेडर में Date और Description/Narration कॉलम होने चाहिए।",
  },
  "Bank CSV header must contain Debit/Credit columns or a signed Amount column.": {
    code: "RECON_CSV_MISSING_AMOUNT",
    en: "Bank CSV header must contain Debit/Credit columns or a signed Amount column.",
    hi: "बैंक CSV हेडर में Debit/Credit कॉलम या चिह्नित Amount कॉलम होना चाहिए।",
  },
  "Bank statement CSV exceeds the 2 MB file size limit.": {
    code: "RECON_CSV_TOO_LARGE",
    en: "Bank statement CSV exceeds the 2 MB file size limit.",
    hi: "बैंक स्टेटमेंट CSV फ़ाइल 2 MB की अधिकतम सीमा से अधिक है।",
  },
  "Bank statement CSV is empty.": {
    code: "RECON_CSV_EMPTY",
    en: "Bank statement CSV is empty.",
    hi: "बैंक स्टेटमेंट CSV फ़ाइल खाली है।",
  },
  "Bank statement CSV must include a header row and at least one transaction row.": {
    code: "RECON_CSV_NO_ROWS",
    en: "Bank statement CSV must include a header row and at least one transaction row.",
    hi: "बैंक स्टेटमेंट CSV में एक हेडर पंक्ति और कम से कम एक लेन-देन पंक्ति होनी चाहिए।",
  },
  "Cannot import statement lines into a closed reconciliation.": {
    code: "RECON_IMPORT_CLOSED",
    en: "Cannot import statement lines into a closed reconciliation.",
    hi: "बंद मिलान में स्टेटमेंट पंक्तियाँ आयात नहीं की जा सकतीं।",
  },
  "Cannot unmatch items on a closed reconciliation.": {
    code: "RECON_UNMATCH_CLOSED",
    en: "Cannot unmatch items on a closed reconciliation.",
    hi: "बंद मिलान में वस्तुएँ अलग नहीं की जा सकतीं।",
  },
  "Matched amount must be between 1 paisa and the statement line amount.": {
    code: "RECON_MATCH_AMOUNT_RANGE",
    en: "Matched amount must be between ₹0.01 and the statement line amount.",
    hi: "मिलान राशि ₹0.01 और स्टेटमेंट पंक्ति की राशि के बीच होनी चाहिए।",
  },
  "Only closed reconciliations can be reopened.": {
    code: "RECON_REOPEN_ONLY_CLOSED",
    en: "Only closed reconciliations can be reopened.",
    hi: "केवल बंद मिलान को ही फिर से खोला जा सकता है।",
  },
  "Reconciliation is closed. Owner or manager must reopen before editing matches.": {
    code: "RECON_CLOSED_EDIT_DENIED",
    en: "Reconciliation is closed. Owner or manager must reopen before editing matches.",
    hi: "मिलान बंद है। मिलान बदलने से पहले मालिक या प्रबंधक को इसे फिर से खोलना होगा।",
  },
  "Reconciliation period start cannot exceed end date.": {
    code: "RECON_PERIOD_INVERTED",
    en: "Reconciliation period start date cannot be after end date.",
    hi: "मिलान अवधि की प्रारंभ तिथि समाप्ति तिथि के बाद नहीं हो सकती।",
  },
  "Reconciliation record not found.": {
    code: "RECON_RECORD_NOT_FOUND",
    en: "Reconciliation record not found.",
    hi: "मिलान रिकॉर्ड नहीं मिला।",
  },
  "Reconciliation session not found.": {
    code: "RECON_SESSION_NOT_FOUND",
    en: "Reconciliation session not found.",
    hi: "मिलान सत्र नहीं मिला।",
  },
  "Select at least one book journal entry to match.": {
    code: "RECON_SELECT_JE",
    en: "Select at least one book journal entry to match.",
    hi: "मिलान के लिए कम से कम एक बुक जर्नल प्रविष्टि चुनें।",
  },
  "Statement balances must be valid integer paise amounts.": {
    code: "RECON_BALANCES_INVALID",
    en: "Statement balances must be valid amounts.",
    hi: "स्टेटमेंट शेष मान्य राशियाँ होनी चाहिए।",
  },
  "Statement line not found in this reconciliation.": {
    code: "RECON_LINE_NOT_FOUND_SESSION",
    en: "Statement line not found in this reconciliation.",
    hi: "यह स्टेटमेंट पंक्ति इस मिलान में नहीं मिली।",
  },
  "Statement line not found.": {
    code: "RECON_LINE_NOT_FOUND",
    en: "Statement line not found.",
    hi: "स्टेटमेंट पंक्ति नहीं मिली।",
  },
  "This reconciliation is already closed.": {
    code: "RECON_ALREADY_CLOSED",
    en: "This reconciliation is already closed.",
    hi: "यह मिलान पहले ही बंद किया जा चुका है।",
  },

  // GST Notes, Drug Licences, Prescriptions & Restricted Dispensing
  "Cannot charge GST on a credit/debit note against a zero-tax (exempt) invoice.": {
    code: "GST_NOTE_TAX_ON_EXEMPT",
    en: "Cannot charge GST on a credit/debit note against a zero-tax (exempt) invoice.",
    hi: "शून्य-कर (कर-मुक्त) इनवॉइस के विरुद्ध क्रेडिट/डेबिट नोट पर GST नहीं लगाया जा सकता।",
  },
  "Credit notes must reference a sale invoice and customer.": {
    code: "GST_CREDIT_NOTE_REF_REQ",
    en: "Credit notes must reference a sale invoice and customer.",
    hi: "क्रेडिट नोट में बिक्री इनवॉइस और ग्राहक का संदर्भ आवश्यक है।",
  },
  "Debit notes must reference a purchase invoice and supplier.": {
    code: "GST_DEBIT_NOTE_REF_REQ",
    en: "Debit notes must reference a purchase invoice and supplier.",
    hi: "डेबिट नोट में खरीद इनवॉइस और आपूर्तिकर्ता का संदर्भ आवश्यक है।",
  },
  "GST note date must be a valid calendar date in YYYY-MM-DD format.": {
    code: "GST_NOTE_DATE_INVALID",
    en: "GST note date must be a valid calendar date in YYYY-MM-DD format.",
    hi: "GST नोट की तिथि YYYY-MM-DD प्रारूप में मान्य कैलेंडर तिथि होनी चाहिए।",
  },
  "GST note party GSTIN does not match the GSTIN recorded on the referenced invoice.": {
    code: "GST_NOTE_GSTIN_MISMATCH",
    en: "GST note party GSTIN does not match the GSTIN recorded on the referenced invoice.",
    hi: "GST नोट का पार्टी GSTIN संदर्भित इनवॉइस पर दर्ज GSTIN से मेल नहीं खाता।",
  },
  "GST note party ID does not match the party on the referenced invoice.": {
    code: "GST_NOTE_PARTY_MISMATCH",
    en: "GST note party does not match the party on the referenced invoice.",
    hi: "GST नोट की पार्टी संदर्भित इनवॉइस की पार्टी से मेल नहीं खाती।",
  },
  "GST note reference invoice number does not match the referenced invoice.": {
    code: "GST_NOTE_INV_MISMATCH",
    en: "GST note reference invoice number does not match the referenced invoice.",
    hi: "GST नोट का संदर्भ इनवॉइस नंबर मूल इनवॉइस से मेल नहीं खाता।",
  },
  "GST note total accounting invariant failed.": {
    code: "GST_NOTE_INVARIANT_FAILED",
    en: "GST note total accounting check failed.",
    hi: "GST नोट कुल लेखांकन जाँच विफल रही।",
  },
  "GST note value cannot be zero. Enter a positive taxable value or tax amount.": {
    code: "GST_NOTE_ZERO_VALUE",
    en: "GST note value cannot be zero. Enter a positive taxable value or tax amount.",
    hi: "GST नोट का मान शून्य नहीं हो सकता। धनात्मक कर-योग्य मूल्य या कर राशि दर्ज करें।",
  },
  "Inter-state GST notes cannot contain CGST or SGST.": {
    code: "GST_NOTE_INTER_STATE_TAX",
    en: "Inter-state GST notes cannot contain CGST or SGST.",
    hi: "अंतर-राज्यीय GST नोट में CGST या SGST नहीं हो सकता।",
  },
  "Intra-state GST notes cannot contain IGST.": {
    code: "GST_NOTE_INTRA_STATE_TAX",
    en: "Intra-state GST notes cannot contain IGST.",
    hi: "अंतः-राज्यीय GST नोट में IGST नहीं हो सकता।",
  },
  "Invalid GST note amounts.": {
    code: "GST_NOTE_AMOUNTS_INVALID",
    en: "Invalid GST note amounts.",
    hi: "अमान्य GST नोट राशियाँ।",
  },
  "Invalid party GSTIN.": {
    code: "GST_PARTY_GSTIN_INVALID",
    en: "Invalid party GSTIN.",
    hi: "अमान्य पार्टी GSTIN।",
  },
  "Invalid customer GSTIN.": {
    code: "GST_CUSTOMER_GSTIN_INVALID",
    en: "Invalid customer GSTIN.",
    hi: "अमान्य ग्राहक GSTIN।",
  },
  "Invalid invoice number format.": {
    code: "GST_INV_FORMAT_INVALID",
    en: "Invalid invoice number format.",
    hi: "अमान्य इनवॉइस नंबर प्रारूप।",
  },
  "Invalid supplier invoice number.": {
    code: "GST_SUPPLIER_INV_INVALID",
    en: "Invalid supplier invoice number.",
    hi: "अमान्य आपूर्तिकर्ता इनवॉइस नंबर।",
  },
  "Referenced return record does not belong to the specified invoice.": {
    code: "GST_NOTE_RETURN_MISMATCH",
    en: "Referenced return record does not belong to the specified invoice.",
    hi: "संदर्भित रिटर्न रिकॉर्ड निर्दिष्ट इनवॉइस से संबंधित नहीं है।",
  },
  "Add a pharmacist registration number before verifying credentials.": {
    code: "LICENCE_PHARMACIST_REG_REQ",
    en: "Add a pharmacist registration number before verifying credentials.",
    hi: "प्रमाणपत्र सत्यापित करने से पहले फार्मासिस्ट पंजीकरण संख्या दर्ज करें।",
  },
  "Cannot create an active drug licence whose validity or retention fee due date is already in the past.": {
    code: "LICENCE_PAST_DATE_CREATE",
    en: "Cannot create an active drug licence whose validity or retention fee due date is already in the past.",
    hi: "ऐसा सक्रिय ड्रग लाइसेंस नहीं बनाया जा सकता जिसकी वैधता या रिटेंशन शुल्क की अंतिम तिथि बीत चुकी हो।",
  },
  "Cannot mark this drug licence as active while its validity or retention fee due date is already in the past. Update the validity/retention date first.": {
    code: "LICENCE_PAST_DATE_ACTIVATE",
    en: "Cannot activate this drug licence while its validity or retention fee due date is in the past. Update the date first.",
    hi: "वैधता या रिटेंशन शुल्क की तिथि बीत चुकी होने पर इस लाइसेंस को सक्रिय नहीं किया जा सकता। पहले तिथि अपडेट करें।",
  },
  "Cannot mark this drug licence as active while its validity or retention fee due date is in the past. Update the validity/retention date first.": {
    code: "LICENCE_PAST_DATE_ACTIVATE_ALT",
    en: "Cannot activate this drug licence while its validity or retention fee due date is in the past. Update the date first.",
    hi: "वैधता या रिटेंशन शुल्क की तिथि बीत चुकी होने पर इस लाइसेंस को सक्रिय नहीं किया जा सकता। पहले तिथि अपडेट करें।",
  },
  "Drug licence not found in this store.": {
    code: "LICENCE_NOT_FOUND_STORE",
    en: "Drug licence not found in this store.",
    hi: "इस स्टोर में ड्रग लाइसेंस नहीं मिला।",
  },
  "Drug licence number is required.": {
    code: "LICENCE_NUMBER_REQUIRED",
    en: "Drug licence number is required.",
    hi: "ड्रग लाइसेंस नंबर आवश्यक है।",
  },
  "Issuing authority is required.": {
    code: "LICENCE_AUTHORITY_REQUIRED",
    en: "Issuing authority is required.",
    hi: "जारी करने वाला प्राधिकरण आवश्यक है।",
  },
  "Record a brief verification note (e.g., checked State Pharmacy Council register / certificate copy).": {
    code: "LICENCE_VERIFY_NOTE_REQ",
    en: "Record a brief verification note (e.g., checked State Pharmacy Council register / certificate copy).",
    hi: "कृपया संक्षिप्त सत्यापन नोट दर्ज करें (जैसे राज्य फार्मेसी परिषद रजिस्टर / प्रमाणपत्र प्रति जाँची)।",
  },
  "Valid until date cannot be earlier than issue date.": {
    code: "LICENCE_DATES_INVERTED",
    en: "Valid until date cannot be earlier than issue date.",
    hi: "वैधता तिथि जारी तिथि से पहले नहीं हो सकती।",
  },
  "Add at least one prescribed medicine.": {
    code: "RX_EMPTY_ITEMS",
    en: "Add at least one prescribed medicine.",
    hi: "कम से कम एक निर्धारित दवा जोड़ें।",
  },
  "Dispensed quantity must be a positive whole number.": {
    code: "RX_DISPENSED_QTY_INVALID",
    en: "Dispensed quantity must be a positive whole number.",
    hi: "वितरित मात्रा एक धनात्मक पूर्ण संख्या होनी चाहिए।",
  },
  "Each prescribed item requires a valid medicine.": {
    code: "RX_ITEM_MED_REQUIRED",
    en: "Each prescribed item requires a valid medicine.",
    hi: "प्रत्येक निर्धारित वस्तु के लिए मान्य दवा आवश्यक है।",
  },
  "Patient name is required.": {
    code: "RX_PATIENT_REQUIRED",
    en: "Patient name is required.",
    hi: "मरीज का नाम आवश्यक है।",
  },
  "Prescribed quantity must be a positive whole number.": {
    code: "RX_PRESCRIBED_QTY_INVALID",
    en: "Prescribed quantity must be a positive whole number.",
    hi: "निर्धारित मात्रा एक धनात्मक पूर्ण संख्या होनी चाहिए।",
  },
  "Prescribing doctor name is required.": {
    code: "RX_DOCTOR_REQUIRED",
    en: "Prescribing doctor name is required.",
    hi: "पर्चा लिखने वाले डॉक्टर का नाम आवश्यक है।",
  },
  "Prescription does not belong to this store.": {
    code: "RX_WRONG_STORE",
    en: "Prescription does not belong to this store.",
    hi: "यह पर्चा इस स्टोर से संबंधित नहीं है।",
  },
  "Prescription not found in cloud database.": {
    code: "RX_CLOUD_NOT_FOUND",
    en: "Prescription not found in cloud database.",
    hi: "क्लाउड डेटाबेस में पर्चा नहीं मिला।",
  },
  "Prescription not found in cloud database. Sync the prescription before dispensing.": {
    code: "RX_CLOUD_NOT_FOUND_SYNC",
    en: "Prescription not found in cloud database. Sync the prescription before dispensing.",
    hi: "क्लाउड डेटाबेस में पर्चा नहीं मिला। दवा देने से पहले पर्चे को सिंक करें।",
  },
  "Prescription reference number is required.": {
    code: "RX_REF_REQUIRED",
    en: "Prescription reference number is required.",
    hi: "पर्चा संदर्भ संख्या आवश्यक है।",
  },
  "Prescription valid until date cannot be earlier than prescription date.": {
    code: "RX_DATES_INVERTED",
    en: "Prescription valid until date cannot be earlier than prescription date.",
    hi: "पर्चे की वैधता तिथि पर्चे की तिथि से पहले नहीं हो सकती।",
  },
  "Referenced prescription was not found in this store.": {
    code: "RX_NOT_FOUND_STORE",
    en: "Referenced prescription was not found in this store.",
    hi: "संदर्भित पर्चा इस स्टोर में नहीं मिला।",
  },
  "A valid prescription is required for atomic cloud authorization.": {
    code: "RX_VALID_REQ_CLOUD",
    en: "A valid prescription is required for online cloud authorization.",
    hi: "ऑनलाइन क्लाउड प्राधिकरण के लिए एक मान्य पर्चा आवश्यक है।",
  },
  "Schedule X dispensing requires a duplicate prescription copy marked as retained (Rule 65(9)(a)).": {
    code: "RX_SCHEDULE_X_DUPLICATE",
    en: "Schedule X dispensing requires a duplicate prescription copy marked as retained (Rule 65(9)(a)).",
    hi: "Schedule X दवा वितरण के लिए सुरक्षित रखी गई डुप्लिकेट पर्चा प्रति चिह्नित करना आवश्यक है (Rule 65(9)(a))।",
  },
  "Restricted and prescription-required sales require an immutable sale audit log entry committed atomically.": {
    code: "RX_AUDIT_LOG_REQUIRED",
    en: "Restricted and prescription-required sales require an immutable audit log entry.",
    hi: "प्रतिबंधित और पर्चे वाली बिक्री के लिए अपरिवर्तनीय ऑडिट लॉग प्रविष्टि आवश्यक है।",
  },
  "Restricted sale journal entry is invalid, unbalanced, or mismatched with the sale.": {
    code: "RX_JE_INVALID",
    en: "Restricted sale accounting entry is invalid, unbalanced, or mismatched with the sale.",
    hi: "प्रतिबंधित बिक्री की लेखांकन प्रविष्टि अमान्य, असंतुलित या बिक्री से मेल नहीं खा रही है।",
  },
  "Restricted sale validation failed.": {
    code: "RX_VALIDATION_FAILED",
    en: "Restricted sale validation failed.",
    hi: "प्रतिबंधित बिक्री सत्यापन विफल रहा।",
  },
  "Cloud prerequisite check failed.": {
    code: "RX_CLOUD_PREREQ_FAILED",
    en: "Cloud prerequisite check failed.",
    hi: "क्लाउड पूर्व-आवश्यकता जाँच विफल रही।",
  },
  "Cloud prerequisite check failed after sync.": {
    code: "RX_CLOUD_PREREQ_AFTER_SYNC_FAILED",
    en: "Cloud prerequisite check failed after sync.",
    hi: "सिंक के बाद क्लाउड पूर्व-आवश्यकता जाँच विफल रही।",
  },
  "Unable to verify cloud prerequisites before restricted dispensing.": {
    code: "RX_CLOUD_PREREQ_VERIFY_FAILED",
    en: "Unable to verify cloud prerequisites before restricted dispensing.",
    hi: "प्रतिबंधित दवा वितरण से पहले क्लाउड पूर्व-आवश्यकताओं का सत्यापन नहीं हो सका।",
  },
  "Cloud authorization failed — sale was NOT completed. Check your connection and retry.": {
    code: "RX_CLOUD_AUTH_FAILED",
    en: "Cloud authorization failed — sale was NOT completed. Check your connection and retry.",
    hi: "क्लाउड प्राधिकरण विफल रहा — बिक्री पूरी नहीं हुई। अपना कनेक्शन जाँचें और फिर प्रयास करें।",
  },
  "Only cloud-verified restricted sales can be persisted through this path.": {
    code: "RX_CLOUD_VERIFIED_ONLY",
    en: "Only cloud-verified restricted sales can be saved through this path.",
    hi: "इस मार्ग से केवल क्लाउड-सत्यापित प्रतिबंधित बिक्री ही सहेजी जा सकती है।",
  },
  "Local verification failed: committed restricted sale was not persisted.": {
    code: "RX_LOCAL_VERIFY_FAILED",
    en: "Local verification failed: the committed restricted sale could not be saved locally.",
    hi: "स्थानीय सत्यापन विफल रहा: पूर्ण प्रतिबंधित बिक्री स्थानीय रूप से सहेजी नहीं जा सकी।",
  },
  "Pending recovery record not found or you are not authorized to recover it for this store.": {
    code: "RX_RECOVERY_NOT_FOUND",
    en: "Pending recovery record not found or you are not authorized to recover it for this store.",
    hi: "लंबित रिकवरी रिकॉर्ड नहीं मिला या आपको इस स्टोर में इसे पुनर्प्राप्त करने की अनुमति नहीं है।",
  },
  "You are not authorized to recover this pending restricted sale for this store.": {
    code: "RX_RECOVERY_UNAUTHORIZED",
    en: "You are not authorized to recover this pending restricted sale for this store.",
    hi: "आपको इस स्टोर के लिए यह लंबित प्रतिबंधित बिक्री पुनर्प्राप्त करने की अनुमति नहीं है।",
  },
  "You are offline. Restricted (Schedule H/H1/X) and prescription-required sales cannot be completed offline in this pilot. Reconnect to the internet and retry.": {
    code: "RX_OFFLINE_BLOCKED",
    en: "You are offline. Restricted (Schedule H/H1/X) and prescription-required sales cannot be completed offline. Reconnect to the internet and retry.",
    hi: "आप ऑफ़लाइन हैं। प्रतिबंधित (Schedule H/H1/X) और पर्चे वाली बिक्री ऑफ़लाइन पूरी नहीं की जा सकती। इंटरनेट से जुड़ें और फिर प्रयास करें।",
  },
  "Canvas unavailable.": {
    code: "PDF_CANVAS_UNAVAILABLE",
    en: "PDF rendering is unavailable in this browser. Try Download HTML or Print.",
    hi: "इस ब्राउज़र में PDF रेंडरिंग उपलब्ध नहीं है। HTML डाउनलोड या प्रिंट का प्रयास करें।",
  },
  "Could not generate a safe image preview.": {
    code: "BRANDING_IMAGE_UNSAFE",
    en: "Could not generate a safe image preview. Please choose another PNG or JPG image.",
    hi: "सुरक्षित इमेज पूर्वावलोकन नहीं बन सका। कृपया कोई अन्य PNG या JPG इमेज चुनें।",
  },
  "Image is too large. Please choose a file under 5 MB.": {
    code: "BRANDING_IMAGE_TOO_LARGE",
    en: "Image is too large. Please choose a file under 5 MB.",
    hi: "इमेज बहुत बड़ी है। कृपया 5 MB से छोटी फ़ाइल चुनें।",
  },
  "Please select a PNG, JPG, or WebP image file.": {
    code: "BRANDING_IMAGE_TYPE",
    en: "Please select a PNG, JPG, or WebP image file.",
    hi: "कृपया PNG, JPG या WebP इमेज फ़ाइल चुनें।",
  },
  "Unable to process image in this browser.": {
    code: "BRANDING_IMAGE_PROCESS",
    en: "Unable to process this image in your browser. Please try a different image.",
    hi: "इस ब्राउज़र में यह इमेज प्रोसेस नहीं हो सकी। कृपया कोई अन्य इमेज आज़माएँ।",
  },
  "ENVIRONMENT MISCONFIGURATION: Staging build cannot connect to the production Firebase project (smart-medical-store-33f28). Use a dedicated staging project.": {
    code: "ENV_STAGING_PROD_PROJECT_MISMATCH",
    en: "Staging build cannot connect to the production Firebase project. Use a dedicated staging project.",
    hi: "स्टेजिंग बिल्ड प्रोडक्शन फायरबेस प्रोजेक्ट से कनेक्ट नहीं हो सकता। कृपया समर्पित स्टेजिंग प्रोजेक्ट का उपयोग करें।",
  },
};
