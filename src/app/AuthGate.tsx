
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";

import { auth, firebaseConfigured } from "../database/cloud/firebase";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { stopTenantSyncScheduler } from "../database/cloud/syncScheduler";
import { hasBlockingPendingRecoveryForSignOut } from "../database/local/restrictedRecoveryStore";
import {
  formatSignOutRecoveryMessage,
  type SignOutPromptState,
} from "./signOutRecovery";
import {
  clearServiceAccess,
  getServiceAccess,
} from "../database/local/serviceAccess";
import {
  APP_LANG_CHANGE_EVENT,
  readAppLang,
  t,
  type AppLang,
} from "../utils/i18n";
import { AUTH_GATE_DICT } from "../utils/i18nShellAdmin";
import { translateDict } from "../utils/useAppLang";
import {
  readSessionLockMinutes,
  SESSION_LOCK_CHANGE_EVENT,
  type SessionLockMinutes,
} from "../utils/sessionLock";
import {
  applyResolvedThemeToDocument,
  getSystemPrefersDark,
  readSavedThemePreference,
  resolveTheme,
  saveThemePreference,
  THEME_CHANGE_EVENT,
  type ThemePreference,
} from "../utils/theme";
import "./AuthGate.css";
import AccessGate from "./AccessGate";
import { SessionLockScreen } from "./SessionLockScreen";

type Mode = "login" | "signup" | "reset";
type Theme = ThemePreference;

interface AuthActionsContextValue {
  signOutSafely: () => Promise<void>;
  userLabel: string;
}

const AuthActionsContext = createContext<AuthActionsContextValue | null>(null);

export function useAuthActions(): AuthActionsContextValue | null {
  return useContext(AuthActionsContext);
}

export default function AuthGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [mode, setMode] = useState<Mode>("login");
  const [theme, setTheme] = useState<Theme>(readSavedThemePreference);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [signOutPrompt, setSignOutPrompt] =
    useState<SignOutPromptState | null>(null);
  const [lang, setLang] = useState<AppLang>(readAppLang);
  const [idleLockMinutes, setIdleLockMinutes] = useState<SessionLockMinutes>(
    readSessionLockMinutes,
  );
  const [sessionLocked, setSessionLocked] = useState(false);
  const tx = useCallback(
    (key: keyof typeof AUTH_GATE_DICT, vars?: Record<string, string | number>) =>
      translateDict(AUTH_GATE_DICT, key, lang, vars),
    [lang],
  );

  useEffect(() => {
    const handleLang = (event: Event) => {
      const next = (event as CustomEvent<AppLang>).detail;
      if (next === "en" || next === "hi") setLang(next);
    };
    const handleLockSetting = (event: Event) => {
      const next = (event as CustomEvent<SessionLockMinutes>).detail;
      if (typeof next === "number") setIdleLockMinutes(next);
    };
    window.addEventListener(APP_LANG_CHANGE_EVENT, handleLang);
    window.addEventListener(SESSION_LOCK_CHANGE_EVENT, handleLockSetting);
    return () => {
      window.removeEventListener(APP_LANG_CHANGE_EVENT, handleLang);
      window.removeEventListener(SESSION_LOCK_CHANGE_EVENT, handleLockSetting);
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setSessionLocked(false);
      return;
    }
    if (idleLockMinutes <= 0 || sessionLocked) return;

    const timeoutMs = idleLockMinutes * 60 * 1000;
    let timerId: number | null = null;
    let lastResetAt = 0;

    const scheduleLock = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        stopTenantSyncScheduler();
        setSessionLocked(true);
      }, timeoutMs);
    };

    const handleActivity = () => {
      const now = Date.now();
      if (now - lastResetAt < 2000) return;
      lastResetAt = now;
      scheduleLock();
    };

    scheduleLock();
    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "touchstart",
      "scroll",
    ];
    for (const evt of events) {
      window.addEventListener(evt, handleActivity, { passive: true });
    }

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      for (const evt of events) {
        window.removeEventListener(evt, handleActivity);
      }
    };
  }, [user, idleLockMinutes, sessionLocked]);

  useEffect(() => {
    if (!auth) {
      setChecking(false);
      return;
    }

    const fallbackTimer = window.setTimeout(() => {
      setChecking(false);
    }, 5000);

    const unsubscribe = onAuthStateChanged(
      auth,
      (currentUser) => {
        window.clearTimeout(fallbackTimer);
        setUser(currentUser);
        setChecking(false);
      },
      (authError) => {
        window.clearTimeout(fallbackTimer);
        console.error("Auth state listener error:", authError);
        setChecking(false);
      },
    );

    return () => {
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    saveThemePreference(theme);

    const applyTheme = () => {
      applyResolvedThemeToDocument(resolveTheme(theme, getSystemPrefersDark()));
    };

    applyTheme();

    if (typeof window === "undefined" || !window.matchMedia) {
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", applyTheme);

    const handleExternalTheme = (event: Event) => {
      const detail = (event as CustomEvent<ThemePreference>).detail;
      if (detail === "light" || detail === "dark" || detail === "system") {
        setTheme(detail);
      }
    };
    window.addEventListener(THEME_CHANGE_EVENT, handleExternalTheme);

    return () => {
      media.removeEventListener("change", applyTheme);
      window.removeEventListener(THEME_CHANGE_EVENT, handleExternalTheme);
    };
  }, [theme]);

  const executeSignOut = useCallback(async () => {
    if (!auth) return;
    try {
      setSignOutPrompt(null);
      setSessionLocked(false);
      stopTenantSyncScheduler();
      clearServiceAccess();
      await signOut(auth);
    } catch (err) {
      console.error("[AuthGate.signOut]", err);
      setSignOutPrompt({ blocked: true, errorKey: "signOutFailed" });
    }
  }, []);

  const handleSignOutClick = useCallback(async () => {
    if (!auth) return;
    let sessionOpts:
      | {
          tenantId?: string;
          userId?: string;
          role?: ReturnType<typeof getServiceAccess>["role"];
        }
      | undefined;
    try {
      const access = getServiceAccess();
      sessionOpts = {
        tenantId: access.tenantId,
        userId: access.userId,
        role: access.role,
      };
    } catch {
      sessionOpts = undefined;
    }

    try {
      const check = await hasBlockingPendingRecoveryForSignOut(sessionOpts);
      if (check.blocked) {
        if (check.reason) {
          console.warn("[AuthGate.signOutBlocked]", check.reasonCode, check.reason);
        }
        setSignOutPrompt({
          blocked: true,
          reasonCode: check.reasonCode,
          reasonParams: check.reasonParams,
        });
        return;
      }
      if (check.warningOnly) {
        if (check.reason) {
          console.warn("[AuthGate.signOutWarning]", check.reasonCode, check.reason);
        }
        setSignOutPrompt({
          blocked: false,
          reasonCode: check.reasonCode,
          reasonParams: check.reasonParams,
        });
        return;
      }
    } catch (err) {
      console.error("[AuthGate.signOutRecoveryCheck]", err);
      setSignOutPrompt({
        blocked: true,
        reasonCode: "RECOVERY_STORE_UNAVAILABLE",
      });
      return;
    }

    await executeSignOut();
  }, [executeSignOut]);

  function notify(text: string, isError = false) {
    setMessage(text);
    setError(isError);
  }

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setMessage("");
    setError(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth || busy) return;

    setBusy(true);
    setMessage("");

    try {
      const normalizedEmail = email.trim().toLowerCase();

      if (mode === "signup") {
        if (name.trim().length < 2) {
          throw new Error(t("authErrFullName", lang));
        }

        const credential = await createUserWithEmailAndPassword(
          auth,
          normalizedEmail,
          password
        );

        await updateProfile(credential.user, {
          displayName: name.trim(),
        });

        try {
          await sendEmailVerification(credential.user);
        } catch {
          // Account creation succeeded; user can resend verification from the next screen.
        }

        notify(t("authAccountCreated", lang));
      } else if (mode === "login") {
        await signInWithEmailAndPassword(auth, normalizedEmail, password);
      } else {
        await sendPasswordResetEmail(auth, normalizedEmail);
        notify(t("authResetLinkSent", lang));
      }
    } catch (err) {
      const code = (err as { code?: string }).code;

      const messages: Record<string, string> = {
        "auth/email-already-in-use": t("authErrEmailInUse", lang),
        "auth/invalid-email": t("authErrInvalidEmail", lang),
        "auth/invalid-credential": t("authErrInvalidCredential", lang),
        "auth/weak-password": t("authErrWeakPassword", lang),
        "auth/user-not-found": t("authErrUserNotFound", lang),
        "auth/too-many-requests": t("authErrTooManyRequests", lang),
        "auth/network-request-failed": t("authErrNetwork", lang),
      };

      notify(
        (code && messages[code]) ||
          logAndLocalizeError("AuthGate.submit", err, lang, t("authErrGeneric", lang)),
        true
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleLogin() {
    if (!auth || busy) return;

    setBusy(true);
    setMessage("");

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string }).code;

      const messages: Record<string, string> = {
        "auth/popup-closed-by-user": t("authErrPopupClosed", lang),
        "auth/popup-blocked": t("authErrPopupBlocked", lang),
        "auth/unauthorized-domain": t("authErrUnauthorizedDomain", lang),
        "auth/account-exists-with-different-credential":
          t("authErrDifferentCredential", lang),
        "auth/network-request-failed": t("authErrNetwork", lang),
      };

      notify(
        (code && messages[code]) ||
          logAndLocalizeError("AuthGate.google", err, lang, t("authErrGoogleFailed", lang)),
        true
      );
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return (
      <div className="auth-loading">
        <div className="auth-spinner" />
        <span>{t("authSecuringWorkspace", lang)}</span>
      </div>
    );
  }

  if (!firebaseConfigured || !auth) {
    return (
      <div className="auth-loading">
        {tx("errFirebaseMissing")}
      </div>
    );
  }

  if (user) {
    const userLabel = user.displayName || user.email || tx("fallbackAccountName");
    const promptProps = signOutPrompt
      ? {
          blocked: signOutPrompt.blocked,
          title: signOutPrompt.blocked
            ? t("authSignOutBlocked", lang)
            : t("authSignOutWarning", lang),
          message: formatSignOutRecoveryMessage(signOutPrompt, lang),
          stayLabel: t("authStaySignedIn", lang),
          signOutAnywayLabel: t("authSignOutAnyway", lang),
          onStaySignedIn: () => setSignOutPrompt(null),
          onConfirmSignOut: () => {
            void executeSignOut();
          },
        }
      : null;

    if (sessionLocked) {
      return (
        <SessionLockScreen
          user={user}
          lang={lang}
          onUnlock={() => {
            setSignOutPrompt(null);
            setSessionLocked(false);
          }}
          onSignOut={() => void handleSignOutClick()}
          signOutPrompt={promptProps}
        />
      );
    }

    return (
      <AuthActionsContext.Provider
        value={{ signOutSafely: handleSignOutClick, userLabel }}
      >
        <AccessGate key={user.uid} user={user}>
          <div className="authenticated-app">
            {children}
            {promptProps && (
              <div
                className="sms-signout-prompt"
                role="alert"
                aria-live="assertive"
              >
                <strong>{promptProps.title}</strong>
                <p>{promptProps.message}</p>
                <div className="sms-signout-prompt-actions">
                  <button
                    type="button"
                    className="sms-btn-secondary"
                    onClick={promptProps.onStaySignedIn}
                  >
                    {promptProps.stayLabel}
                  </button>
                  {!promptProps.blocked && (
                    <button
                      type="button"
                      className="sms-btn-primary"
                      onClick={promptProps.onConfirmSignOut}
                    >
                      {promptProps.signOutAnywayLabel}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </AccessGate>
      </AuthActionsContext.Provider>
    );
  }

  return (
    <main className="auth-page">
      <div className="auth-glow auth-glow-one" />
      <div className="auth-glow auth-glow-two" />

      <section className="auth-layout">
        <aside className="auth-visual">
          <div className="auth-brand">
            <div className="auth-brand-icon">✚</div>
            <div>
              <strong>{t("brandName", lang)}</strong>
              <span>{t("brandTagline", lang)}</span>
            </div>
          </div>

          <div className="auth-visual-content">
            <div className="auth-eyebrow">
              <span className="auth-live-dot" />
              {tx("heroBadge")}
            </div>

            <h1>
              {tx("heroLine1")}
              <br />
              <span>{tx("heroLine2")}</span>
              <br />
              {tx("heroLine3")}
            </h1>

            <p>{tx("heroBody")}</p>

            <div className="auth-feature-list">
              <div><span>✓</span> {tx("heroFeature1")}</div>
              <div><span>✓</span> {tx("heroFeature2")}</div>
              <div><span>✓</span> {tx("heroFeature3")}</div>
            </div>
          </div>

          <div className="auth-visual-footer">
            <span>{tx("heroFooterLeft")}</span>
            <span>{tx("heroFooterRight")}</span>
          </div>
        </aside>

        <section className="auth-panel">
          <div className="auth-panel-top">
            <span className="auth-mobile-brand">✚ {t("brandName", lang)}</span>

            <div className="auth-theme-picker" aria-label={tx("ariaThemeSelection")}>
              {(["light", "dark", "system"] as Theme[]).map((item) => {
                const themeLabel =
                  item === "light"
                    ? t("themeLight", lang)
                    : item === "dark"
                      ? t("themeDark", lang)
                      : t("themeSystem", lang);
                return (
                  <button
                    key={item}
                    type="button"
                    className={theme === item ? "selected" : ""}
                    onClick={() => setTheme(item)}
                    aria-pressed={theme === item}
                    title={tx("themeOptionTitle", { theme: themeLabel })}
                  >
                    {item === "light" ? "☀" : item === "dark" ? "☾" : "◐"}
                    <span>{themeLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="auth-form-wrap">
            {mode !== "login" && (
              <button
                type="button"
                className="auth-top-back"
                onClick={() => switchMode("login")}
                disabled={busy}
              >
                <span aria-hidden="true">←</span> {t("backToSignIn", lang)}
              </button>
            )}

            <div className="auth-form-heading">
              <div className="auth-small-label">
                {mode === "login"
                  ? tx("eyebrowLogin")
                  : mode === "signup"
                    ? tx("eyebrowSignup")
                    : tx("eyebrowReset")}
              </div>

              <h2>
                {mode === "login" ? t("authSignInTitle", lang) :
                 mode === "signup" ? t("authSignUpTitle", lang) :
                 t("authResetTitle", lang)}
              </h2>

              <p>
                {mode === "login"
                  ? tx("subtitleLogin")
                  : mode === "signup"
                    ? tx("subtitleSignup")
                    : tx("subtitleReset")}
              </p>
            </div>

            {mode !== "reset" && (
              <>
                <button
                  type="button"
                  className="auth-google"
                  onClick={handleGoogleLogin}
                  disabled={busy}
                >
                  <svg viewBox="0 0 48 48" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.73 7.18l7.64 5.93c4.46-4.12 7.13-10.2 7.13-17.58Z"/>
                    <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.88.93 7.55 2.56 10.78l7.97-6.19Z"/>
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.87-5.87l-7.64-5.93c-2.12 1.42-4.83 2.27-8.23 2.27-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
                  </svg>
                  {t("authContinueGoogle", lang)}
                </button>

                <div className="auth-divider"><span>{tx("orContinueEmail")}</span></div>
              </>
            )}

            <form className="auth-form" onSubmit={handleSubmit}>
              {mode === "signup" && (
                <label>
                  {t("authFullNameLabel", lang)}
                  <input
                    type="text"
                    placeholder={tx("placeholderFullName")}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    minLength={2}
                    required
                  />
                </label>
              )}

              <label>
                {t("authEmailLabel", lang)}
                <input
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </label>

              {mode !== "reset" && (
                <label>
                  <span className="auth-password-label">
                    {t("authPasswordLabel", lang)}
                    {mode === "login" && (
                      <button
                        type="button"
                        className="auth-text-button"
                        onClick={() => switchMode("reset")}
                        disabled={busy}
                      >
                        {t("authForgotPassword", lang)}
                      </button>
                    )}
                  </span>

                  <div className="auth-password-wrap">
                    <input
                      type={showPassword ? "text" : "password"}
                      placeholder={tx("placeholderPassword")}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      minLength={6}
                      required
                    />
                    <button
                      type="button"
                      className="auth-eye"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={
                        showPassword
                          ? tx("ariaHidePassword")
                          : tx("ariaShowPassword")
                      }
                    >
                      {showPassword ? tx("hide") : tx("show")}
                    </button>
                  </div>
                </label>
              )}

              {message && (
                <div className={`auth-message ${error ? "is-error" : "is-success"}`}>
                  {message}
                </div>
              )}

              <button type="submit" className="auth-submit" disabled={busy}>
                {busy ? (
                  <><span className="auth-button-spinner" /> {t("pleaseWait", lang)}</>
                ) : mode === "login" ? tx("submitLogin") :
                  mode === "signup" ? tx("submitSignup") :
                  tx("submitReset")}
              </button>
            </form>

            <div className="auth-switch">
              {mode === "login" ? (
                <>{tx("noAccount")}{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signup")}
                    disabled={busy}
                  >
                    {tx("createAccountLink")}
                  </button>
                </>
              ) : mode === "signup" ? (
                <>{tx("haveAccount")}{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    disabled={busy}
                  >
                    {tx("signInLink")}
                  </button>
                </>
              ) : (
                <>{tx("rememberedPassword")}{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    disabled={busy}
                  >
                    {tx("signInLink")}
                  </button>
                </>
              )}
            </div>

            <div className="auth-security">
              <span>♧</span>
              {tx("protectedByFirebase")}
            </div>
          </div>

          <footer className="auth-panel-footer">
            © 2026 Smart Medical Store <span>{tx("secureWorkspace")}</span>
          </footer>
        </section>
      </section>
    </main>
  );
}
