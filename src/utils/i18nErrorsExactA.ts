export interface ErrorTranslationEntry {
  code: string;
  en: string;
  hi: string;
}

/**
 * Exact backend/service error messages (Part A):
 * Auth, Access, RBAC, Store Registration, Admin, Staff, Sync, Backup,
 * Audit, Customers, Suppliers, Medicines, Inventory, Expenses, GST/Barcode utils.
 */
export const ERROR_EXACT_PART_A: Record<string, ErrorTranslationEntry> = {
  // Access, Auth, Session & RBAC
  "A verified user and store are required.": {
    code: "ACCESS_VERIFIED_REQUIRED",
    en: "A verified user and store are required.",
    hi: "सत्यापित उपयोगकर्ता और स्टोर आवश्यक है।",
  },
  "Platform administrators do not use store services.": {
    code: "ACCESS_ADMIN_NO_STORE_SERVICE",
    en: "Platform administrators do not use store services.",
    hi: "प्लेटफ़ॉर्म व्यवस्थापक स्टोर सेवाओं का उपयोग नहीं करते हैं।",
  },
  "Your store session is not active. Please sign in again.": {
    code: "ACCESS_SESSION_INACTIVE",
    en: "Your store session is not active. Please sign in again.",
    hi: "आपका स्टोर सत्र सक्रिय नहीं है। कृपया फिर से साइन इन करें।",
  },
  "You cannot access data belonging to another store.": {
    code: "ACCESS_CROSS_TENANT_DENIED",
    en: "You cannot access data belonging to another store.",
    hi: "आप किसी दूसरे स्टोर का डेटा एक्सेस नहीं कर सकते।",
  },
  "You do not have permission to view this information.": {
    code: "ACCESS_VIEW_DENIED",
    en: "You do not have permission to view this information.",
    hi: "आपको यह जानकारी देखने की अनुमति नहीं है।",
  },
  "You do not have permission to modify this information.": {
    code: "ACCESS_MODIFY_DENIED",
    en: "You do not have permission to modify this information.",
    hi: "आपको यह जानकारी बदलने की अनुमति नहीं है।",
  },
  "useStoreAccess must be used inside AccessGate": {
    code: "STORE_ACCESS_CONTEXT_REQUIRED",
    en: "Store access context is unavailable. Please reload the app.",
    hi: "स्टोर एक्सेस संदर्भ उपलब्ध नहीं है। कृपया ऐप पुनः लोड करें।",
  },
  "Authentication required. Please sign in again.": {
    code: "AUTH_REQUIRED",
    en: "Authentication required. Please sign in again.",
    hi: "प्रमाणीकरण आवश्यक है। कृपया फिर से साइन इन करें।",
  },
  "Authenticated user ID is required.": {
    code: "AUTH_USER_ID_REQUIRED",
    en: "Authenticated user ID is required.",
    hi: "प्रमाणीकृत उपयोगकर्ता आईडी आवश्यक है।",
  },
  "Please sign in before registering your store.": {
    code: "AUTH_SIGN_IN_BEFORE_REG",
    en: "Please sign in before registering your store.",
    hi: "अपना स्टोर पंजीकृत करने से पहले कृपया साइन इन करें।",
  },
  "Please sign in first.": {
    code: "AUTH_SIGN_IN_FIRST",
    en: "Please sign in first.",
    hi: "कृपया पहले साइन इन करें।",
  },
  "Please verify your email address before accepting a staff invitation.": {
    code: "AUTH_VERIFY_EMAIL_INVITE",
    en: "Please verify your email address before accepting a staff invitation.",
    hi: "स्टाफ़ निमंत्रण स्वीकार करने से पहले कृपया अपना ईमेल पता सत्यापित करें।",
  },
  "Please verify your email address before registering a store.": {
    code: "AUTH_VERIFY_EMAIL_REG",
    en: "Please verify your email address before registering a store.",
    hi: "स्टोर पंजीकृत करने से पहले कृपया अपना ईमेल पता सत्यापित करें।",
  },
  "Valid store access is required.": {
    code: "ACCESS_VALID_STORE_REQUIRED",
    en: "Valid store access is required.",
    hi: "मान्य स्टोर एक्सेस आवश्यक है।",
  },
  "Your account must have an email address.": {
    code: "AUTH_EMAIL_REQUIRED",
    en: "Your account must have an email address.",
    hi: "आपके खाते में एक ईमेल पता होना आवश्यक है।",
  },
  "This account already has a profile. Contact the store owner.": {
    code: "AUTH_PROFILE_EXISTS",
    en: "This account already has a profile. Contact the store owner.",
    hi: "इस खाते की प्रोफ़ाइल पहले से मौजूद है। स्टोर मालिक से संपर्क करें।",
  },
  "Audit actor does not match the active user.": {
    code: "AUDIT_ACTOR_MISMATCH",
    en: "Audit actor does not match the active user.",
    hi: "ऑडिट उपयोगकर्ता सक्रिय उपयोगकर्ता से मेल नहीं खाता।",
  },
  "Audit description is required.": {
    code: "AUDIT_DESC_REQUIRED",
    en: "Audit description is required.",
    hi: "ऑडिट विवरण आवश्यक है।",
  },
  "The active user does not match the customer creator.": {
    code: "ACTOR_MISMATCH_CUSTOMER",
    en: "The active user does not match the customer creator.",
    hi: "सक्रिय उपयोगकर्ता ग्राहक रिकॉर्ड बनाने वाले से मेल नहीं खाता।",
  },
  "The active user does not match the expense creator.": {
    code: "ACTOR_MISMATCH_EXPENSE",
    en: "The active user does not match the expense creator.",
    hi: "सक्रिय उपयोगकर्ता खर्च रिकॉर्ड बनाने वाले से मेल नहीं खाता।",
  },
  "The active user does not match the payment creator.": {
    code: "ACTOR_MISMATCH_PAYMENT_CREATOR",
    en: "The active user does not match the payment creator.",
    hi: "सक्रिय उपयोगकर्ता भुगतान रिकॉर्ड बनाने वाले से मेल नहीं खाता।",
  },
  "The active user does not match the payment receiver.": {
    code: "ACTOR_MISMATCH_PAYMENT_RECEIVER",
    en: "The active user does not match the payment receiver.",
    hi: "सक्रिय उपयोगकर्ता भुगतान प्राप्तकर्ता से मेल नहीं खाता।",
  },
  "The active user does not match the purchase creator.": {
    code: "ACTOR_MISMATCH_PURCHASE",
    en: "The active user does not match the purchase creator.",
    hi: "सक्रिय उपयोगकर्ता खरीद रिकॉर्ड बनाने वाले से मेल नहीं खाता।",
  },
  "The active user does not match the recovery owner.": {
    code: "ACTOR_MISMATCH_RECOVERY",
    en: "The active user does not match the recovery owner.",
    hi: "सक्रिय उपयोगकर्ता रिकवरी स्वामी से मेल नहीं खाता।",
  },
  "The active user does not match the return creator.": {
    code: "ACTOR_MISMATCH_RETURN",
    en: "The active user does not match the return creator.",
    hi: "सक्रिय उपयोगकर्ता रिटर्न रिकॉर्ड बनाने वाले से मेल नहीं खाता।",
  },
  "The active user does not match the reversal actor.": {
    code: "ACTOR_MISMATCH_REVERSAL",
    en: "The active user does not match the reversal actor.",
    hi: "सक्रिय उपयोगकर्ता रिवर्सल करने वाले से मेल नहीं खाता।",
  },
  "The active user does not match the sale creator.": {
    code: "ACTOR_MISMATCH_SALE",
    en: "The active user does not match the sale creator.",
    hi: "सक्रिय उपयोगकर्ता बिक्री रिकॉर्ड बनाने वाले से मेल नहीं खाता।",
  },
  "The active user does not match the supplier creator.": {
    code: "ACTOR_MISMATCH_SUPPLIER",
    en: "The active user does not match the supplier creator.",
    hi: "सक्रिय उपयोगकर्ता आपूर्तिकर्ता रिकॉर्ड बनाने वाले से मेल नहीं खाता।",
  },

  // Firebase / Cloud Availability
  "Firebase database is not configured.": {
    code: "CLOUD_DB_NOT_CONFIGURED",
    en: "Firebase database is not configured.",
    hi: "क्लाउड डेटाबेस कॉन्फ़िगर नहीं है।",
  },
  "Firebase is not configured.": {
    code: "CLOUD_NOT_CONFIGURED",
    en: "Firebase is not configured.",
    hi: "क्लाउड सेवा कॉन्फ़िगर नहीं है।",
  },
  "Firestore is not initialized.": {
    code: "CLOUD_NOT_INITIALIZED",
    en: "Firestore is not initialized.",
    hi: "क्लाउड डेटाबेस तैयार नहीं है।",
  },
  "Cloud database is not configured.": {
    code: "CLOUD_DB_UNAVAILABLE",
    en: "Cloud database is not configured.",
    hi: "क्लाउड डेटाबेस कॉन्फ़िगर नहीं है।",
  },
  "Cloud Firestore is not configured for cloud snapshot export.": {
    code: "BACKUP_CLOUD_NOT_CONFIGURED",
    en: "Cloud Firestore is not configured for cloud snapshot export.",
    hi: "क्लाउड स्नैपशॉट निर्यात के लिए क्लाउड डेटाबेस कॉन्फ़िगर नहीं है।",
  },
  "Cloud sync is unavailable: Firestore is not initialized.": {
    code: "SYNC_UNAVAILABLE",
    en: "Cloud sync is unavailable: Firestore is not initialized.",
    hi: "क्लाउड सिंक उपलब्ध नहीं है: डेटाबेस तैयार नहीं है।",
  },
  "Inbound cloud sync is unavailable: Firestore is not initialized.": {
    code: "SYNC_INBOUND_UNAVAILABLE",
    en: "Inbound cloud sync is unavailable: Firestore is not initialized.",
    hi: "इनबाउंड क्लाउड सिंक उपलब्ध नहीं है: डेटाबेस तैयार नहीं है।",
  },
  "Cloud database (Firestore) is not initialized. Restricted dispensing requires online cloud authorization.": {
    code: "RX_CLOUD_REQUIRED_AUTH",
    en: "Cloud database is not initialized. Restricted dispensing requires online cloud authorization.",
    hi: "क्लाउड डेटाबेस तैयार नहीं है। प्रतिबंधित दवा वितरण के लिए ऑनलाइन क्लाउड प्राधिकरण आवश्यक है।",
  },
  "Cloud database (Firestore) is not initialized. Restricted dispensing requires online cloud verification.": {
    code: "RX_CLOUD_REQUIRED_VERIFY",
    en: "Cloud database is not initialized. Restricted dispensing requires online cloud verification.",
    hi: "क्लाउड डेटाबेस तैयार नहीं है। प्रतिबंधित दवा वितरण के लिए ऑनलाइन क्लाउड सत्यापन आवश्यक है।",
  },
  "Immediate cloud sync failed.": {
    code: "SYNC_IMMEDIATE_FAILED",
    en: "Immediate cloud sync failed.",
    hi: "तत्काल क्लाउड सिंक विफल रहा।",
  },
  "Unable to read durable recovery database.": {
    code: "RECOVERY_DB_READ_FAILED",
    en: "Unable to read local recovery database.",
    hi: "स्थानीय रिकवरी डेटाबेस पढ़ा नहीं जा सका।",
  },

  // Store Registration, Applications & Settings
  "Application ID and owner ID do not match.": {
    code: "APP_OWNER_MISMATCH",
    en: "Application ID and owner ID do not match.",
    hi: "आवेदन आईडी और स्वामी आईडी मेल नहीं खाते।",
  },
  "Invalid store ID.": {
    code: "STORE_ID_INVALID",
    en: "Invalid store ID.",
    hi: "अमान्य स्टोर आईडी।",
  },
  "Invalid store application.": {
    code: "STORE_APP_INVALID",
    en: "Invalid store application.",
    hi: "अमान्य स्टोर आवेदन।",
  },
  "Invalid store settings.": {
    code: "STORE_SETTINGS_INVALID",
    en: "Invalid store settings.",
    hi: "अमान्य स्टोर सेटिंग्स।",
  },
  "Invalid store status.": {
    code: "STORE_STATUS_INVALID",
    en: "Invalid store status.",
    hi: "अमान्य स्टोर स्थिति।",
  },
  "Invalid theme preference.": {
    code: "THEME_PREF_INVALID",
    en: "Invalid theme preference.",
    hi: "अमान्य थीम प्राथमिकता।",
  },
  "Only pending applications can be processed.": {
    code: "STORE_APP_NOT_PENDING",
    en: "Only pending applications can be processed.",
    hi: "केवल लंबित आवेदनों को संसाधित किया जा सकता है।",
  },
  "Owner email is missing.": {
    code: "OWNER_EMAIL_MISSING",
    en: "Owner email is missing.",
    hi: "मालिक का ईमेल पता गायब है।",
  },
  "Owner email must match your signed-in account.": {
    code: "OWNER_EMAIL_MISMATCH",
    en: "Owner email must match your signed-in account.",
    hi: "मालिक का ईमेल आपके साइन-इन खाते से मेल खाना चाहिए।",
  },
  "Owner name is missing.": {
    code: "OWNER_NAME_MISSING",
    en: "Owner name is missing.",
    hi: "मालिक का नाम गायब है।",
  },
  "Please fill in all store registration fields.": {
    code: "STORE_REG_INCOMPLETE",
    en: "Please fill in all store registration fields.",
    hi: "कृपया स्टोर पंजीकरण के सभी फ़ील्ड भरें।",
  },
  "State is required.": {
    code: "STATE_REQUIRED",
    en: "State is required.",
    hi: "राज्य आवश्यक है।",
  },
  "Store information is missing.": {
    code: "STORE_INFO_MISSING",
    en: "Store information is missing.",
    hi: "स्टोर की जानकारी गायब है।",
  },
  "Store information is required.": {
    code: "STORE_INFO_REQUIRED",
    en: "Store information is required.",
    hi: "स्टोर की जानकारी आवश्यक है।",
  },
  "Store name is missing.": {
    code: "STORE_NAME_MISSING",
    en: "Store name is missing.",
    hi: "स्टोर का नाम गायब है।",
  },
  "Store name is required.": {
    code: "STORE_NAME_REQUIRED",
    en: "Store name is required.",
    hi: "स्टोर का नाम आवश्यक है।",
  },
  "User information is required.": {
    code: "USER_INFO_REQUIRED",
    en: "User information is required.",
    hi: "उपयोगकर्ता जानकारी आवश्यक है।",
  },
  "User name is required.": {
    code: "USER_NAME_REQUIRED",
    en: "User name is required.",
    hi: "उपयोगकर्ता का नाम आवश्यक है।",
  },
  "Record information is required.": {
    code: "RECORD_INFO_REQUIRED",
    en: "Record information is required.",
    hi: "रिकॉर्ड जानकारी आवश्यक है।",
  },

  // Staff & Invitations
  "A pending invitation already exists for this email address.": {
    code: "STAFF_INVITE_EXISTS",
    en: "A pending invitation already exists for this email address.",
    hi: "इस ईमेल पते के लिए पहले से एक लंबित निमंत्रण मौजूद है।",
  },
  "Direct staff creation is disabled. Create a staff invitation instead.": {
    code: "STAFF_DIRECT_CREATE_DISABLED",
    en: "Direct staff creation is disabled. Create a staff invitation instead.",
    hi: "सीधे स्टाफ़ बनाना बंद है। इसके बजाय स्टाफ़ निमंत्रण भेजें।",
  },
  "Employee User ID is required.": {
    code: "STAFF_UID_REQUIRED",
    en: "Employee User ID is required.",
    hi: "कर्मचारी उपयोगकर्ता आईडी आवश्यक है।",
  },
  "Enter a valid employee email.": {
    code: "STAFF_EMAIL_INVALID",
    en: "Enter a valid employee email.",
    hi: "कृपया मान्य कर्मचारी ईमेल पता दर्ज करें।",
  },
  "Invalid employee role.": {
    code: "STAFF_EMP_ROLE_INVALID",
    en: "Invalid employee role.",
    hi: "अमान्य कर्मचारी भूमिका।",
  },
  "Invalid invitation ID.": {
    code: "STAFF_INVITE_ID_INVALID",
    en: "Invalid invitation ID.",
    hi: "अमान्य निमंत्रण आईडी।",
  },
  "Invalid staff role.": {
    code: "STAFF_ROLE_INVALID",
    en: "Invalid staff role.",
    hi: "अमान्य स्टाफ़ भूमिका।",
  },
  "Invalid staff status.": {
    code: "STAFF_STATUS_INVALID",
    en: "Invalid staff status.",
    hi: "अमान्य स्टाफ़ स्थिति।",
  },
  "Invitation data is invalid.": {
    code: "STAFF_INVITE_INVALID",
    en: "Invitation data is invalid.",
    hi: "निमंत्रण डेटा अमान्य है।",
  },
  "Invitation not found.": {
    code: "STAFF_INVITE_NOT_FOUND",
    en: "Invitation not found.",
    hi: "निमंत्रण नहीं मिला।",
  },
  "Invitation store does not match.": {
    code: "STAFF_INVITE_STORE_MISMATCH",
    en: "Invitation store does not match.",
    hi: "निमंत्रण का स्टोर मेल नहीं खाता।",
  },
  "Only pending invitations can be cancelled.": {
    code: "STAFF_INVITE_CANCEL_ONLY_PENDING",
    en: "Only pending invitations can be cancelled.",
    hi: "केवल लंबित निमंत्रण रद्द किए जा सकते हैं।",
  },
  "Staff member not found.": {
    code: "STAFF_NOT_FOUND",
    en: "Staff member not found.",
    hi: "स्टाफ़ सदस्य नहीं मिला।",
  },
  "This account cannot be modified as staff.": {
    code: "STAFF_CANNOT_MODIFY",
    en: "This account cannot be modified as staff.",
    hi: "इस खाते को स्टाफ़ के रूप में संशोधित नहीं किया जा सकता।",
  },
  "This account is already a store member.": {
    code: "STAFF_ALREADY_MEMBER",
    en: "This account is already a store member.",
    hi: "यह खाता पहले से स्टोर का सदस्य है।",
  },
  "This invitation is no longer available.": {
    code: "STAFF_INVITE_UNAVAILABLE",
    en: "This invitation is no longer available.",
    hi: "यह निमंत्रण अब उपलब्ध नहीं है।",
  },
  "This invitation was created for a different email address.": {
    code: "STAFF_INVITE_EMAIL_MISMATCH",
    en: "This invitation was created for a different email address.",
    hi: "यह निमंत्रण किसी अन्य ईमेल पते के लिए बनाया गया था।",
  },
  "You cannot invite your own account.": {
    code: "STAFF_CANNOT_INVITE_SELF",
    en: "You cannot invite your own account.",
    hi: "आप अपने स्वयं के खाते को आमंत्रित नहीं कर सकते।",
  },
  "You cannot modify your own account status.": {
    code: "STAFF_CANNOT_SELF_STATUS",
    en: "You cannot modify your own account status.",
    hi: "आप अपने खाते की स्थिति स्वयं नहीं बदल सकते।",
  },
  "You cannot modify your own staff role.": {
    code: "STAFF_CANNOT_SELF_ROLE",
    en: "You cannot modify your own staff role.",
    hi: "आप अपनी स्टाफ़ भूमिका स्वयं नहीं बदल सकते।",
  },

  // Sync & Conflicts
  "A valid tenantId is required for inbound sync.": {
    code: "SYNC_TENANT_REQUIRED_INBOUND",
    en: "A valid store identifier is required for inbound sync.",
    hi: "इनबाउंड सिंक के लिए मान्य स्टोर पहचान आवश्यक है।",
  },
  "A valid tenantId is required to run sync.": {
    code: "SYNC_TENANT_REQUIRED_RUN",
    en: "A valid store identifier is required to run sync.",
    hi: "सिंक चलाने के लिए मान्य स्टोर पहचान आवश्यक है।",
  },
  "A valid tenantId is required.": {
    code: "SYNC_TENANT_REQUIRED",
    en: "A valid store identifier is required.",
    hi: "मान्य स्टोर पहचान आवश्यक है।",
  },
  "Cross-tenant conflict resolution rejected.": {
    code: "SYNC_CONFLICT_CROSS_TENANT",
    en: "Cross-tenant conflict resolution was rejected.",
    hi: "दूसरे स्टोर का सिंक विवाद हल करने का अनुरोध अस्वीकार किया गया।",
  },
  "Cross-tenant sync payload rejected: payload tenantId does not match operation tenantId.": {
    code: "SYNC_PAYLOAD_CROSS_TENANT",
    en: "Cross-tenant sync payload was rejected because store IDs do not match.",
    hi: "स्टोर आईडी मेल न खाने के कारण क्रॉस-टेनेंट सिंक डेटा अस्वीकार किया गया।",
  },
  "Invalid sync target path.": {
    code: "SYNC_INVALID_PATH",
    en: "Invalid sync target path.",
    hi: "अमान्य सिंक लक्ष्य पथ।",
  },
  "Only the store owner or manager can accept cloud data for stock, accounting, or immutable conflicts.": {
    code: "SYNC_CONFLICT_ROLE_DENIED",
    en: "Only the store owner or manager can accept cloud data for stock, accounting, or immutable conflicts.",
    hi: "स्टॉक, लेखांकन या अपरिवर्तनीय विवादों के लिए क्लाउड डेटा केवल स्टोर मालिक या प्रबंधक स्वीकार कर सकते हैं।",
  },
  "Sync conflict not found for this store.": {
    code: "SYNC_CONFLICT_NOT_FOUND",
    en: "Sync conflict not found for this store.",
    hi: "इस स्टोर के लिए सिंक विवाद नहीं मिला।",
  },
  "Sync operation not found for this store.": {
    code: "SYNC_OP_NOT_FOUND",
    en: "Sync operation not found for this store.",
    hi: "इस स्टोर के लिए सिंक संचालन नहीं मिला।",
  },
  "Sync operation requires a valid recordId.": {
    code: "SYNC_RECORD_ID_REQUIRED",
    en: "Sync operation requires a valid record identifier.",
    hi: "सिंक संचालन के लिए मान्य रिकॉर्ड आईडी आवश्यक है।",
  },
  "Sync operation requires a valid tenantId.": {
    code: "SYNC_OP_TENANT_REQUIRED",
    en: "Sync operation requires a valid store identifier.",
    hi: "सिंक संचालन के लिए मान्य स्टोर आईडी आवश्यक है।",
  },
  "Sync scheduler is not authorized for this store.": {
    code: "SYNC_SCHEDULER_UNAUTHORIZED",
    en: "Sync scheduler is not authorized for this store.",
    hi: "सिंक शेड्यूलर इस स्टोर के लिए अधिकृत नहीं है।",
  },
  "This conflict cannot accept cloud data safely.": {
    code: "SYNC_CONFLICT_UNSAFE_CLOUD",
    en: "This conflict cannot accept cloud data safely.",
    hi: "इस विवाद में क्लाउड डेटा सुरक्षित रूप से स्वीकार नहीं किया जा सकता।",
  },

  // Backup & Restore
  "Backup cloudComplianceData must be an object.": {
    code: "BACKUP_COMPLIANCE_INVALID",
    en: "Backup cloud compliance data format is invalid.",
    hi: "बैकअप क्लाउड अनुपालन डेटा का प्रारूप अमान्य है।",
  },
  "Backup data is missing.": {
    code: "BACKUP_DATA_MISSING",
    en: "Backup data is missing.",
    hi: "बैकअप डेटा गायब है।",
  },
  "Backup file exceeds the maximum allowed size of 50 MB.": {
    code: "BACKUP_SIZE_EXCEEDED",
    en: "Backup file exceeds the maximum allowed size of 50 MB.",
    hi: "बैकअप फ़ाइल अधिकतम अनुमत आकार 50 MB से अधिक है।",
  },
  "Backup file is empty.": {
    code: "BACKUP_FILE_EMPTY",
    en: "Backup file is empty.",
    hi: "बैकअप फ़ाइल खाली है।",
  },
  "Backup database version is not supported.": {
    code: "BACKUP_DB_VERSION_UNSUPPORTED",
    en: "Backup database version is not supported.",
    hi: "इस बैकअप का डेटाबेस संस्करण समर्थित नहीं है।",
  },
  "Backup manifest database version does not match header database version.": {
    code: "BACKUP_DB_VERSION_MISMATCH",
    en: "Backup manifest database version does not match the header database version.",
    hi: "बैकअप मेनिफ़ेस्ट डेटाबेस संस्करण हेडर डेटाबेस संस्करण से मेल नहीं खाता।",
  },
  "Backup manifest schema version does not match header schema version.": {
    code: "BACKUP_SCHEMA_MISMATCH",
    en: "Backup manifest schema version does not match the header version.",
    hi: "बैकअप मेनिफ़ेस्ट स्कीमा संस्करण हेडर संस्करण से मेल नहीं खाता।",
  },
  "Backup manifest store ID does not match the active store. Restore is not allowed.": {
    code: "BACKUP_STORE_MISMATCH",
    en: "Backup manifest store ID does not match the active store. Restore is not allowed.",
    hi: "बैकअप स्टोर आईडी सक्रिय स्टोर से मेल नहीं खाती। पुनर्स्थापना की अनुमति नहीं है।",
  },
  "Backup version is not supported.": {
    code: "BACKUP_VERSION_UNSUPPORTED",
    en: "Backup version is not supported.",
    hi: "यह बैकअप संस्करण समर्थित नहीं है।",
  },
  "Invalid backup file structure.": {
    code: "BACKUP_STRUCTURE_INVALID",
    en: "Invalid backup file structure.",
    hi: "बैकअप फ़ाइल की संरचना अमान्य है।",
  },
  "Invalid backup file. Please select a valid JSON file.": {
    code: "BACKUP_JSON_INVALID",
    en: "Invalid backup file. Please select a valid JSON file.",
    hi: "अमान्य बैकअप फ़ाइल। कृपया एक मान्य JSON फ़ाइल चुनें।",
  },
  "Restore blocked: SHA-256 backup checksum mismatch. File may be missing its checksum, tampered, or corrupted.": {
    code: "BACKUP_CHECKSUM_MISSING_OR_MISMATCH",
    en: "Restore blocked: SHA-256 backup checksum mismatch. File may be missing its checksum, tampered, or corrupted.",
    hi: "पुनर्स्थापना अवरुद्ध: SHA-256 चेकसम मेल नहीं खाया। फ़ाइल का चेकसम गायब, बदला हुआ या क्षतिग्रस्त हो सकता है।",
  },
  "Restore blocked: SHA-256 backup checksum mismatch. File may be tampered or corrupted.": {
    code: "BACKUP_CHECKSUM_MISMATCH",
    en: "Restore blocked: SHA-256 backup checksum mismatch. File may be tampered or corrupted.",
    hi: "पुनर्स्थापना अवरुद्ध: SHA-256 चेकसम मेल नहीं खाया। फ़ाइल बदली हुई या क्षतिग्रस्त हो सकती है।",
  },
  "This backup belongs to another store. Restore is not allowed.": {
    code: "BACKUP_OTHER_STORE",
    en: "This backup belongs to another store. Restore is not allowed.",
    hi: "यह बैकअप किसी दूसरे स्टोर का है। पुनर्स्थापना की अनुमति नहीं है।",
  },
  "This file is not a Smart Medical Store backup.": {
    code: "BACKUP_NOT_APP_FILE",
    en: "This file is not a Smart Medical Store backup.",
    hi: "यह फ़ाइल Smart Medical Store का बैकअप नहीं है।",
  },
  "Web Crypto SHA-256 is unavailable to verify backup checksum.": {
    code: "BACKUP_CRYPTO_UNAVAILABLE",
    en: "Browser SHA-256 verification is unavailable to verify this backup.",
    hi: "इस बैकअप का चेकसम सत्यापित करने के लिए ब्राउज़र की SHA-256 सुरक्षा सुविधा उपलब्ध नहीं है।",
  },

  // Customers & Suppliers
  "A customer with this mobile number already exists.": {
    code: "CUSTOMER_DUPLICATE_MOBILE",
    en: "A customer with this mobile number already exists.",
    hi: "इस मोबाइल नंबर वाला ग्राहक पहले से मौजूद है।",
  },
  "Another customer already uses this mobile number.": {
    code: "CUSTOMER_MOBILE_IN_USE",
    en: "Another customer already uses this mobile number.",
    hi: "कोई अन्य ग्राहक पहले से इस मोबाइल नंबर का उपयोग कर रहा है।",
  },
  "Associated customer was not found in this store.": {
    code: "CUSTOMER_ASSOC_NOT_FOUND",
    en: "Associated customer was not found in this store.",
    hi: "संबंधित ग्राहक इस स्टोर में नहीं मिला।",
  },
  "Customer name is required.": {
    code: "CUSTOMER_NAME_REQUIRED",
    en: "Customer name is required.",
    hi: "ग्राहक का नाम आवश्यक है।",
  },
  "Customer not found.": {
    code: "CUSTOMER_NOT_FOUND",
    en: "Customer not found.",
    hi: "ग्राहक नहीं मिला।",
  },
  "Selected customer is not available.": {
    code: "CUSTOMER_UNAVAILABLE",
    en: "Selected customer is not available.",
    hi: "चयनित ग्राहक उपलब्ध नहीं है।",
  },
  "The selected customer was not found.": {
    code: "CUSTOMER_SELECTED_NOT_FOUND",
    en: "The selected customer was not found.",
    hi: "चयनित ग्राहक नहीं मिला।",
  },
  "This customer has financial history. Mark the customer inactive instead.": {
    code: "CUSTOMER_HAS_HISTORY",
    en: "This customer has financial history. Mark the customer inactive instead.",
    hi: "इस ग्राहक का वित्तीय इतिहास मौजूद है। इसे हटाने के बजाय निष्क्रिय करें।",
  },
  "Please select a customer.": {
    code: "CUSTOMER_SELECT_REQUIRED",
    en: "Please select a customer.",
    hi: "कृपया एक ग्राहक चुनें।",
  },
  "A supplier with this phone number already exists.": {
    code: "SUPPLIER_DUPLICATE_PHONE",
    en: "A supplier with this phone number already exists.",
    hi: "इस फ़ोन नंबर वाला आपूर्तिकर्ता पहले से मौजूद है।",
  },
  "Another supplier already uses this phone number.": {
    code: "SUPPLIER_PHONE_IN_USE",
    en: "Another supplier already uses this phone number.",
    hi: "कोई अन्य आपूर्तिकर्ता पहले से इस फ़ोन नंबर का उपयोग कर रहा है।",
  },
  "Selected supplier was not found in this store.": {
    code: "SUPPLIER_NOT_FOUND_STORE",
    en: "Selected supplier was not found in this store.",
    hi: "चयनित आपूर्तिकर्ता इस स्टोर में नहीं मिला।",
  },
  "Supplier information is missing.": {
    code: "SUPPLIER_INFO_MISSING",
    en: "Supplier information is missing.",
    hi: "आपूर्तिकर्ता जानकारी गायब है।",
  },
  "Supplier name is required.": {
    code: "SUPPLIER_NAME_REQUIRED",
    en: "Supplier name is required.",
    hi: "आपूर्तिकर्ता का नाम आवश्यक है।",
  },
  "Supplier not found.": {
    code: "SUPPLIER_NOT_FOUND",
    en: "Supplier not found.",
    hi: "आपूर्तिकर्ता नहीं मिला।",
  },
  "The selected supplier was not found.": {
    code: "SUPPLIER_SELECTED_NOT_FOUND",
    en: "The selected supplier was not found.",
    hi: "चयनित आपूर्तिकर्ता नहीं मिला।",
  },
  "This supplier has purchase or financial history. Mark it inactive instead.": {
    code: "SUPPLIER_HAS_HISTORY",
    en: "This supplier has purchase or financial history. Mark it inactive instead.",
    hi: "इस आपूर्तिकर्ता का खरीद या वित्तीय इतिहास मौजूद है। इसे हटाने के बजाय निष्क्रिय करें।",
  },
  "This supplier is inactive. Select an active supplier.": {
    code: "SUPPLIER_INACTIVE",
    en: "This supplier is inactive. Select an active supplier.",
    hi: "यह आपूर्तिकर्ता निष्क्रिय है। कृपया सक्रिय आपूर्तिकर्ता चुनें।",
  },
  "Please select a supplier.": {
    code: "SUPPLIER_SELECT_REQUIRED",
    en: "Please select a supplier.",
    hi: "कृपया एक आपूर्तिकर्ता चुनें।",
  },
  "Enter a valid 10-digit mobile number.": {
    code: "MOBILE_INVALID",
    en: "Enter a valid 10-digit mobile number.",
    hi: "कृपया मान्य 10 अंकों का मोबाइल नंबर दर्ज करें।",
  },
  "Enter a valid email address.": {
    code: "EMAIL_INVALID",
    en: "Enter a valid email address.",
    hi: "कृपया मान्य ईमेल पता दर्ज करें।",
  },
  "Phone number cannot be empty.": {
    code: "PHONE_EMPTY",
    en: "Phone number cannot be empty.",
    hi: "फ़ोन नंबर खाली नहीं हो सकता।",
  },
  "Phone number is required.": {
    code: "PHONE_REQUIRED",
    en: "Phone number is required.",
    hi: "फ़ोन नंबर आवश्यक है।",
  },

  // Medicines & Inventory
  "A medicine with the same name, SKU or barcode already exists.": {
    code: "MED_DUPLICATE",
    en: "A medicine with the same name, SKU, or barcode already exists.",
    hi: "इसी नाम, SKU या बारकोड वाली दवा पहले से मौजूद है।",
  },
  "Another medicine with the same name, SKU or barcode already exists.": {
    code: "MED_DUPLICATE_OTHER",
    en: "Another medicine with the same name, SKU, or barcode already exists.",
    hi: "किसी अन्य दवा में यही नाम, SKU या बारकोड पहले से उपयोग में है।",
  },
  "A selected medicine is unavailable.": {
    code: "MED_UNAVAILABLE",
    en: "A selected medicine is unavailable.",
    hi: "चयनित दवा उपलब्ध नहीं है।",
  },
  "A selected medicine was not found.": {
    code: "MED_SELECTED_NOT_FOUND",
    en: "A selected medicine was not found.",
    hi: "चयनित दवा नहीं मिली।",
  },
  "Invalid medicine selected.": {
    code: "MED_INVALID_SELECTION",
    en: "Invalid medicine selected.",
    hi: "अमान्य दवा चुनी गई है।",
  },
  "Medicine name is required.": {
    code: "MED_NAME_REQUIRED",
    en: "Medicine name is required.",
    hi: "दवा का नाम आवश्यक है।",
  },
  "Medicine not found in this store.": {
    code: "MED_NOT_FOUND_STORE",
    en: "Medicine not found in this store.",
    hi: "यह दवा इस स्टोर में नहीं मिली।",
  },
  "Medicine quantity must be a positive whole number.": {
    code: "MED_QTY_POSITIVE_INT",
    en: "Medicine quantity must be a positive whole number.",
    hi: "दवा की मात्रा एक धनात्मक पूर्ण संख्या होनी चाहिए।",
  },
  "Medicine update failed.": {
    code: "MED_UPDATE_FAILED",
    en: "Medicine update failed.",
    hi: "दवा अपडेट नहीं हो सकी।",
  },
  "Only the store owner or manager can delete medicines.": {
    code: "MED_DELETE_DENIED",
    en: "Only the store owner or manager can delete medicines.",
    hi: "दवाएँ केवल स्टोर मालिक या प्रबंधक हटा सकते हैं।",
  },
  "Only a store owner or manager may downgrade a medicine's legal schedule or approve a Schedule G/C/C1 non-prescription exemption.": {
    code: "MED_SCHEDULE_DOWNGRADE_DENIED",
    en: "Only a store owner or manager may downgrade a medicine's legal schedule or approve a Schedule G/C/C1 non-prescription exemption.",
    hi: "दवा का कानूनी शेड्यूल कम करने या Schedule G/C/C1 बिना-पर्चे की छूट देने का अधिकार केवल मालिक या प्रबंधक को है।",
  },
  "Provide a documented reason (classificationDecisionReason / scheduleChangeReason) to downgrade a legal schedule or exempt prescription requirement.": {
    code: "MED_SCHEDULE_REASON_REQUIRED",
    en: "Provide a documented reason to downgrade a legal schedule or exempt a prescription requirement.",
    hi: "कानूनी शेड्यूल कम करने या पर्चे की आवश्यकता से छूट के लिए लिखित कारण दर्ज करें।",
  },
  "This medicine has available stock. Remove or adjust its stock before deleting it.": {
    code: "MED_DELETE_HAS_STOCK",
    en: "This medicine has available stock. Remove or adjust its stock before deleting it.",
    hi: "इस दवा का स्टॉक उपलब्ध है। हटाने से पहले स्टॉक हटाएँ या समायोजित करें।",
  },
  "Associated batch not found in this store.": {
    code: "BATCH_ASSOC_NOT_FOUND",
    en: "Associated batch not found in this store.",
    hi: "संबंधित बैच इस स्टोर में नहीं मिला।",
  },
  "Batch not found in this store.": {
    code: "BATCH_NOT_FOUND_STORE",
    en: "Batch not found in this store.",
    hi: "यह बैच इस स्टोर में नहीं मिला।",
  },
  "Batch not found.": {
    code: "BATCH_NOT_FOUND",
    en: "Batch not found.",
    hi: "बैच नहीं मिला।",
  },
  "Batch number is required.": {
    code: "BATCH_NUMBER_REQUIRED",
    en: "Batch number is required.",
    hi: "बैच नंबर आवश्यक है।",
  },
  "Cannot delete a batch with available stock.": {
    code: "BATCH_DELETE_HAS_STOCK",
    en: "Cannot delete a batch with available stock.",
    hi: "उपलब्ध स्टॉक वाला बैच हटाया नहीं जा सकता।",
  },
  "Cannot delete a batch with stock movement, sale, or purchase history.": {
    code: "BATCH_DELETE_HAS_HISTORY",
    en: "Cannot delete a batch with stock movement, sale, or purchase history.",
    hi: "स्टॉक गतिविधि, बिक्री या खरीद इतिहास वाले बैच को हटाया नहीं जा सकता।",
  },
  "Enter a valid non-zero stock adjustment.": {
    code: "STOCK_ADJ_INVALID",
    en: "Enter a valid non-zero stock adjustment.",
    hi: "कृपया शून्य से भिन्न मान्य स्टॉक समायोजन दर्ज करें।",
  },
  "Expiry month must be between 1 and 12.": {
    code: "BATCH_EXPIRY_MONTH_INVALID",
    en: "Expiry month must be between 1 and 12.",
    hi: "समाप्ति माह 1 से 12 के बीच होना चाहिए।",
  },
  "Invalid batch expiry date.": {
    code: "BATCH_EXPIRY_DATE_INVALID",
    en: "Invalid batch expiry date.",
    hi: "अमान्य बैच समाप्ति तिथि।",
  },
  "Please enter a valid expiry year.": {
    code: "BATCH_EXPIRY_YEAR_INVALID",
    en: "Please enter a valid expiry year.",
    hi: "कृपया मान्य समाप्ति वर्ष दर्ज करें।",
  },
  "Please provide a reason for stock adjustment.": {
    code: "STOCK_ADJ_REASON_REQUIRED",
    en: "Please provide a reason for stock adjustment.",
    hi: "कृपया स्टॉक समायोजन का कारण दर्ज करें।",
  },
  "Please provide a reason to reverse this stock movement.": {
    code: "STOCK_REV_REASON_REQUIRED",
    en: "Please provide a reason to reverse this stock movement.",
    hi: "इस स्टॉक गतिविधि को उलटने का कारण दर्ज करें।",
  },
  "A reason is required when changing batch compliance status.": {
    code: "BATCH_STATUS_REASON_REQUIRED",
    en: "A reason is required when changing batch compliance status.",
    hi: "बैच अनुपालन स्थिति बदलने के लिए कारण आवश्यक है।",
  },
  "Prices must be valid non-negative amounts in paise.": {
    code: "PRICE_INVALID_PAISE",
    en: "Prices must be valid non-negative amounts.",
    hi: "कीमतें मान्य गैर-ऋणात्मक राशि होनी चाहिए।",
  },
  "Purchase price cannot be greater than MRP.": {
    code: "PRICE_PURCHASE_EXCEEDS_MRP",
    en: "Purchase price cannot be greater than MRP.",
    hi: "खरीद मूल्य MRP से अधिक नहीं हो सकता।",
  },
  "Reversing this movement would make batch stock negative.": {
    code: "STOCK_REV_NEGATIVE",
    en: "Reversing this movement would make batch stock negative.",
    hi: "इस गतिविधि को उलटने से बैच स्टॉक ऋणात्मक हो जाएगा।",
  },
  "Stock cannot become negative.": {
    code: "STOCK_NEGATIVE",
    en: "Stock cannot become negative.",
    hi: "स्टॉक ऋणात्मक नहीं हो सकता।",
  },
  "Stock movement not found in this store.": {
    code: "STOCK_MOVEMENT_NOT_FOUND",
    en: "Stock movement not found in this store.",
    hi: "स्टॉक गतिविधि इस स्टोर में नहीं मिली।",
  },
  "Stock movement quantity change must be a non-zero integer.": {
    code: "STOCK_MOVEMENT_QTY_INVALID",
    en: "Stock movement quantity change must be a non-zero whole number.",
    hi: "स्टॉक गतिविधि की मात्रा शून्य से भिन्न पूर्ण संख्या होनी चाहिए।",
  },
  "Stock quantity must be a non-negative whole number.": {
    code: "STOCK_QTY_INVALID",
    en: "Stock quantity must be a non-negative whole number.",
    hi: "स्टॉक मात्रा गैर-ऋणात्मक पूर्ण संख्या होनी चाहिए।",
  },
  "The updated stock quantity is invalid.": {
    code: "STOCK_UPDATED_QTY_INVALID",
    en: "The updated stock quantity is invalid.",
    hi: "अपडेट की गई स्टॉक मात्रा अमान्य है।",
  },
  "This batch number already exists for this medicine.": {
    code: "BATCH_DUPLICATE_MED",
    en: "This batch number already exists for this medicine.",
    hi: "इस दवा के लिए यह बैच नंबर पहले से मौजूद है।",
  },
  "This batch number already exists.": {
    code: "BATCH_DUPLICATE",
    en: "This batch number already exists.",
    hi: "यह बैच नंबर पहले से मौजूद है।",
  },
  "This stock movement has already been reversed.": {
    code: "STOCK_MOVEMENT_ALREADY_REV",
    en: "This stock movement has already been reversed.",
    hi: "यह स्टॉक गतिविधि पहले ही उलटी जा चुकी है।",
  },

  // Expenses
  "Expense amount must be greater than zero.": {
    code: "EXPENSE_AMOUNT_INVALID",
    en: "Expense amount must be greater than zero.",
    hi: "खर्च की राशि शून्य से अधिक होनी चाहिए।",
  },
  "Expense not found.": {
    code: "EXPENSE_NOT_FOUND",
    en: "Expense not found.",
    hi: "खर्च रिकॉर्ड नहीं मिला।",
  },
  "Expense title is required.": {
    code: "EXPENSE_TITLE_REQUIRED",
    en: "Expense title is required.",
    hi: "खर्च का शीर्षक आवश्यक है।",
  },
  "Invalid expense category.": {
    code: "EXPENSE_CATEGORY_INVALID",
    en: "Invalid expense category.",
    hi: "अमान्य खर्च श्रेणी।",
  },
  "Invalid expense date.": {
    code: "EXPENSE_DATE_INVALID",
    en: "Invalid expense date.",
    hi: "अमान्य खर्च तिथि।",
  },

  // Barcode & GST utilities
  "EAN-13 prefix must be exactly 12 numeric digits.": {
    code: "BARCODE_EAN13_PREFIX_INVALID",
    en: "EAN-13 prefix must be exactly 12 numeric digits.",
    hi: "EAN-13 उपसर्ग ठीक 12 अंकों का होना चाहिए।",
  },
  "Cannot encode invalid EAN-13 barcode.": {
    code: "BARCODE_EAN13_INVALID",
    en: "Cannot encode invalid EAN-13 barcode.",
    hi: "अमान्य EAN-13 बारकोड एन्कोड नहीं किया जा सकता।",
  },
  "Invalid character in GSTIN prefix.": {
    code: "GST_GSTIN_CHAR_INVALID",
    en: "Invalid character in GSTIN prefix.",
    hi: "GSTIN उपसर्ग में अमान्य अक्षर है।",
  },
  "GSTIN is required.": {
    code: "GST_GSTIN_REQUIRED",
    en: "GSTIN is required.",
    hi: "GSTIN आवश्यक है।",
  },
  "GSTIN must be 15 characters matching Indian format (e.g. 27ABCDE1234F1Z5).": {
    code: "GST_GSTIN_FORMAT",
    en: "GSTIN must be 15 characters matching Indian format (e.g. 27ABCDE1234F1Z5).",
    hi: "GSTIN 15 अक्षरों का मान्य भारतीय प्रारूप होना चाहिए (जैसे 27ABCDE1234F1Z5)।",
  },
  "HSN code is required.": {
    code: "GST_HSN_REQUIRED",
    en: "HSN code is required.",
    hi: "HSN कोड आवश्यक है।",
  },
  "HSN code must be 4, 6, or 8 digits (e.g. 3004 or 300490).": {
    code: "GST_HSN_FORMAT",
    en: "HSN code must be 4, 6, or 8 digits (e.g. 3004 or 300490).",
    hi: "HSN कोड 4, 6 या 8 अंकों का होना चाहिए (जैसे 3004 या 300490)।",
  },
  "Invoice number must be 1–16 characters using only letters, digits, '-' or '/' (CGST Rule 46(b)).": {
    code: "GST_RULE46_INVOICE_INVALID",
    en: "Invoice number must be 1–16 characters using only letters, digits, '-' or '/' (CGST Rule 46(b)).",
    hi: "इनवॉइस नंबर 1–16 अक्षरों का होना चाहिए और इसमें केवल अक्षर, अंक, '-' या '/' होने चाहिए (CGST Rule 46(b))।",
  },
  "Supplier invoice number is required.": {
    code: "GST_SUPPLIER_INV_REQUIRED",
    en: "Supplier invoice number is required.",
    hi: "आपूर्तिकर्ता इनवॉइस नंबर आवश्यक है।",
  },
  "Supplier invoice number must be 40 characters or fewer.": {
    code: "GST_SUPPLIER_INV_TOO_LONG",
    en: "Supplier invoice number must be 40 characters or fewer.",
    hi: "आपूर्तिकर्ता इनवॉइस नंबर 40 अक्षरों या उससे कम का होना चाहिए।",
  },
  "Invalid date for financial year calculation.": {
    code: "GST_FY_DATE_INVALID",
    en: "Invalid date for financial year calculation.",
    hi: "वित्तीय वर्ष गणना के लिए अमान्य तिथि।",
  },
  "Quantity must be a positive whole number.": {
    code: "GST_QTY_INVALID",
    en: "Quantity must be a positive whole number.",
    hi: "मात्रा एक धनात्मक पूर्ण संख्या होनी चाहिए।",
  },
  "Unit price must be a non-negative integer in paise.": {
    code: "GST_UNIT_PRICE_INVALID",
    en: "Unit price must be a non-negative integer amount.",
    hi: "इकाई मूल्य गैर-ऋणात्मक पूर्ण राशि होनी चाहिए।",
  },
  "Discount must be a non-negative integer in paise.": {
    code: "GST_DISCOUNT_INVALID",
    en: "Discount must be a non-negative amount.",
    hi: "छूट गैर-ऋणात्मक राशि होनी चाहिए।",
  },
  "GST rate must be between 0% and 50% (0–5000 bps).": {
    code: "GST_RATE_RANGE",
    en: "GST rate must be between 0% and 50%.",
    hi: "GST दर 0% से 50% के बीच होनी चाहिए।",
  },
  "GST rate must be an integer between 0 and 5000 bps (0%–50%).": {
    code: "GST_RATE_INT_RANGE",
    en: "GST rate must be a valid rate between 0% and 50%.",
    hi: "GST दर 0% से 50% के बीच मान्य होनी चाहिए।",
  },
  "GST tax components must be non-negative integers in paise.": {
    code: "GST_TAX_COMPONENTS_INVALID",
    en: "GST tax components must be non-negative amounts.",
    hi: "GST कर घटक गैर-ऋणात्मक राशियाँ होनी चाहिए।",
  },
  "Line gross amount exceeds safe integer range.": {
    code: "GST_GROSS_OVERFLOW",
    en: "Line amount is too large to calculate safely.",
    hi: "पंक्ति की राशि सुरक्षित गणना सीमा से अधिक है।",
  },
  "Discount cannot exceed line gross value.": {
    code: "GST_DISCOUNT_EXCEEDS_GROSS",
    en: "Discount cannot exceed the line amount.",
    hi: "छूट पंक्ति की राशि से अधिक नहीं हो सकती।",
  },
  "Calculated line total is invalid.": {
    code: "GST_LINE_TOTAL_INVALID",
    en: "Calculated line total is invalid.",
    hi: "गणना किया गया पंक्ति योग अमान्य है।",
  },
  "Amount for rounding must be a non-negative integer in paise.": {
    code: "GST_ROUNDING_INVALID",
    en: "Rounding amount must be non-negative.",
    hi: "राउंडिंग के लिए राशि गैर-ऋणात्मक होनी चाहिए।",
  },
};
