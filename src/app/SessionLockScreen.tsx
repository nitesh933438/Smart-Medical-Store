import { useEffect, useId, useState, type FormEvent } from "react";
import {
  Eye,
  EyeOff,
  LockKeyhole,
  LogOut,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  type User,
} from "firebase/auth";

import { t, type AppLang } from "../utils/i18n";
import { AUTH_GATE_DICT } from "../utils/i18nShellAdmin";
import { translateDict } from "../utils/useAppLang";
import { GateUtilityControls } from "./GateUtilityControls";
import { useAccessibleDialog } from "./useAccessibleDialog";

export interface SessionLockSignOutPromptProps {
  blocked: boolean;
  title: string;
  message: string;
  stayLabel: string;
  signOutAnywayLabel: string;
  onStaySignedIn: () => void;
  onConfirmSignOut: () => void;
}

export interface SessionLockScreenProps {
  user: User;
  lang: AppLang;
  onUnlock: () => void;
  onSignOut: () => void;
  signOutPrompt?: SessionLockSignOutPromptProps | null;
}

function isDeviceOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * Shared-device idle lock overlay. Protects visible store/patient records without
 * deleting IndexedDB pending sync operations or restricted recovery records.
 * Re-authentication intentionally remains fail-closed against Firebase Auth
 * (no local password/PIN hashes are persisted).
 */
export function SessionLockScreen({
  user,
  lang,
  onUnlock,
  onSignOut,
  signOutPrompt,
}: SessionLockScreenProps) {
  const titleId = useId();
  const descId = useId();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState<boolean>(isDeviceOffline);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => setOffline(false);
    const handleOffline = () => setOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    open: true,
    disabled: true, // Prevent Escape from bypassing the lock screen.
    onClose: () => {},
    lockScroll: false,
  });

  const hasPasswordProvider = user.providerData.some(
    (p) => p.providerId === "password",
  );
  const hasGoogleProvider = user.providerData.some(
    (p) => p.providerId === "google.com",
  );

  async function handlePasswordUnlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user.email || !password || busy) return;

    if (isDeviceOffline()) {
      setOffline(true);
      setError(t("sessionLockOfflineFailed", lang));
      return;
    }

    setBusy(true);
    setError("");
    try {
      const cred = EmailAuthProvider.credential(user.email, password);
      await reauthenticateWithCredential(user, cred);
      setPassword("");
      onUnlock();
    } catch (err) {
      console.error("[SessionLockScreen.passwordUnlock]", err);
      const code = (err as { code?: string }).code;
      if (code === "auth/network-request-failed" || isDeviceOffline()) {
        setOffline(true);
        setError(t("sessionLockOfflineFailed", lang));
      } else {
        setError(t("sessionLockFailed", lang));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleUnlock() {
    if (busy) return;

    if (isDeviceOffline()) {
      setOffline(true);
      setError(t("sessionLockOfflineFailed", lang));
      return;
    }

    setBusy(true);
    setError("");
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const result = await reauthenticateWithPopup(user, provider);
      if (result.user.uid !== user.uid) {
        setError(t("sessionLockWrongAccount", lang));
        return;
      }
      onUnlock();
    } catch (err) {
      console.error("[SessionLockScreen.googleUnlock]", err);
      const code = (err as { code?: string }).code;
      if (code === "auth/user-mismatch") {
        setError(t("sessionLockWrongAccount", lang));
      } else if (code === "auth/network-request-failed" || isDeviceOffline()) {
        setOffline(true);
        setError(t("sessionLockOfflineFailed", lang));
      } else {
        setError(t("sessionLockFailed", lang));
      }
    } finally {
      setBusy(false);
    }
  }

  const accountLabel =
    user.displayName ||
    user.email ||
    translateDict(AUTH_GATE_DICT, "fallbackAccountName", lang);

  return (
    <div className="sms-gate-page">
      <div
        ref={dialogRef}
        className="sms-gate-card is-narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="sms-gate-topbar is-end">
          <GateUtilityControls lang={lang} disabled={busy} />
        </div>

        <div className="sms-gate-badge tone-accent" aria-hidden="true">
          <LockKeyhole size={24} />
        </div>

        <h2 id={titleId}>{t("sessionLockTitle", lang)}</h2>
        <p id={descId}>{t("sessionLockSubtitle", lang)}</p>

        <div className="sms-banner tone-info" role="status" style={{ textAlign: "left", marginTop: 12 }}>
          <div className="sms-banner-body">
            <div className="sms-banner-text">
              <strong style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                <ShieldCheck size={14} aria-hidden="true" />
                {accountLabel}
              </strong>
              {t("sessionLockSafeNote", lang)}
            </div>
          </div>
        </div>

        {offline && (
          <div className="sms-banner tone-warning" role="status" style={{ textAlign: "left", marginTop: 12 }}>
            <div className="sms-banner-body">
              <div className="sms-banner-text" style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                <WifiOff size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{t("sessionLockOfflineNotice", lang)}</span>
              </div>
            </div>
          </div>
        )}

        {signOutPrompt && (
          <div
            className="sms-banner tone-error"
            role="alert"
            aria-live="assertive"
            style={{ marginTop: 12, textAlign: "left" }}
          >
            <div className="sms-banner-body">
              <div className="sms-banner-text">
                <strong style={{ display: "block", marginBottom: 4 }}>
                  {signOutPrompt.title}
                </strong>
                <span>{signOutPrompt.message}</span>
                <div className="sms-signout-prompt-actions" style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="sms-btn-secondary"
                    onClick={signOutPrompt.onStaySignedIn}
                  >
                    {signOutPrompt.stayLabel}
                  </button>
                  {!signOutPrompt.blocked && (
                    <button
                      type="button"
                      className="sms-btn-primary"
                      onClick={signOutPrompt.onConfirmSignOut}
                    >
                      {signOutPrompt.signOutAnywayLabel}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="sms-banner tone-error" role="alert" style={{ marginTop: 12, textAlign: "left" }}>
            <div className="sms-banner-body">
              <div className="sms-banner-text">{error}</div>
            </div>
          </div>
        )}

        {hasPasswordProvider && user.email && (
          <form
            onSubmit={(e) => void handlePasswordUnlock(e)}
            style={{ display: "grid", gap: 12, marginTop: 16, textAlign: "left" }}
          >
            <label className="sms-gate-label">
              {t("sessionLockPasswordLabel", lang)}
              <div className="sms-password-wrap">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("sessionLockPasswordPlaceholder", lang)}
                  autoComplete="current-password"
                  required
                  disabled={busy}
                  className="sms-gate-input"
                />
                <button
                  type="button"
                  className="sms-password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={busy}
                  aria-label={translateDict(
                    AUTH_GATE_DICT,
                    showPassword ? "ariaHidePassword" : "ariaShowPassword",
                    lang,
                  )}
                >
                  {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                </button>
              </div>
            </label>
            <button type="submit" className="sms-btn-primary" disabled={busy}>
              {busy ? t("pleaseWait", lang) : t("sessionLockUnlock", lang)}
            </button>
          </form>
        )}

        {hasGoogleProvider && (
          <button
            type="button"
            className="sms-btn-primary"
            style={{ width: "100%", marginTop: 12 }}
            onClick={() => void handleGoogleUnlock()}
            disabled={busy}
          >
            {busy ? t("pleaseWait", lang) : t("sessionLockUnlockGoogle", lang)}
          </button>
        )}

        {!hasPasswordProvider && !hasGoogleProvider && (
          <button
            type="button"
            className="sms-btn-primary"
            style={{ width: "100%", marginTop: 12 }}
            onClick={onSignOut}
            disabled={busy}
          >
            {t("backToSignIn", lang)}
          </button>
        )}

        <div className="sms-gate-footer-actions" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="sms-gate-back-link"
            onClick={onSignOut}
            disabled={busy}
          >
            <LogOut size={14} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: 6 }} />
            {t("switchAccount", lang)}
          </button>
        </div>
      </div>
    </div>
  );
}
