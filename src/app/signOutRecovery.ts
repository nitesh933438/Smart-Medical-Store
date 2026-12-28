import type { SignOutRecoveryReasonCode } from "../database/local/restrictedRecoveryStore";
import type { AppLang } from "../utils/i18n";
import { AUTH_GATE_DICT } from "../utils/i18nShellAdmin";
import { translateDict } from "../utils/useAppLang";

export interface SignOutPromptState {
  blocked: boolean;
  reasonCode?: SignOutRecoveryReasonCode;
  reasonParams?: Record<string, string | number>;
  errorKey?: "signOutFailed";
}

export function formatSignOutRecoveryMessage(
  prompt: Pick<SignOutPromptState, "reasonCode" | "reasonParams" | "errorKey">,
  lang: AppLang,
): string {
  if (prompt.errorKey === "signOutFailed") {
    return translateDict(AUTH_GATE_DICT, "signOutFailed", lang);
  }
  switch (prompt.reasonCode) {
    case "RECOVERY_VOLATILE_BLOCKED":
      return translateDict(
        AUTH_GATE_DICT,
        "signOutRecoveryVolatile",
        lang,
        prompt.reasonParams,
      );
    case "RECOVERY_STORE_UNAVAILABLE":
      return translateDict(
        AUTH_GATE_DICT,
        "signOutRecoveryStoreUnavailable",
        lang,
      );
    case "RECOVERY_LOCAL_PENDING":
      return translateDict(
        AUTH_GATE_DICT,
        "signOutRecoveryLocalPending",
        lang,
        prompt.reasonParams,
      );
    case "RECOVERY_OTHER_USER_PENDING":
      return translateDict(
        AUTH_GATE_DICT,
        "signOutRecoveryOtherUserPending",
        lang,
        prompt.reasonParams,
      );
    case "RECOVERY_CONTEXT_MISSING_PENDING":
      return translateDict(
        AUTH_GATE_DICT,
        "signOutRecoveryContextMissing",
        lang,
        prompt.reasonParams,
      );
    default:
      return translateDict(AUTH_GATE_DICT, "signOutRecoveryGeneric", lang);
  }
}
