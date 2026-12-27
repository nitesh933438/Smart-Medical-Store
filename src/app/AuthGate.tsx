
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
import { hasBlockingPendingRecoveryForSignOut } from "../database/local/restrictedRecoveryStore";
import { getServiceAccess } from "../database/local/serviceAccess";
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
  const [signOutPrompt, setSignOutPrompt] = useState<{
    blocked: boolean;
    reason: string;
  } | null>(null);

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

    const check = await hasBlockingPendingRecoveryForSignOut(sessionOpts);
    if (check.blocked && check.reason) {
      setSignOutPrompt({ blocked: true, reason: check.reason });
      return;
    }
    if (check.warningOnly && check.reason) {
      setSignOutPrompt({ blocked: false, reason: check.reason });
      return;
    }

    setSignOutPrompt(null);
    await signOut(auth);
  }, []);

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
          throw new Error("Please enter your full name.");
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

        notify("Your account has been created. Please verify your email address.");
      } else if (mode === "login") {
        await signInWithEmailAndPassword(auth, normalizedEmail, password);
      } else {
        await sendPasswordResetEmail(auth, normalizedEmail);
        notify("Password reset link sent. Please check your inbox.");
      }
    } catch (err) {
      const code = (err as { code?: string }).code;

      const messages: Record<string, string> = {
        "auth/email-already-in-use": "This email is already registered.",
        "auth/invalid-email": "Please enter a valid email address.",
        "auth/invalid-credential": "Incorrect email or password.",
        "auth/weak-password": "Password must contain at least 6 characters.",
        "auth/user-not-found": "No account found with this email.",
        "auth/too-many-requests": "Too many attempts. Please try later.",
        "auth/network-request-failed": "Network error. Check your internet.",
      };

      notify(
        (code && messages[code]) ||
        (err instanceof Error ? err.message : "Authentication failed."),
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
        "auth/popup-closed-by-user": "Google sign-in was cancelled.",
        "auth/popup-blocked": "Popup blocked. Allow popups and try again.",
        "auth/unauthorized-domain": "This domain is not authorized in Firebase.",
        "auth/account-exists-with-different-credential":
          "This email uses another sign-in method.",
        "auth/network-request-failed": "Network error. Check your internet.",
      };

      notify(
        (code && messages[code]) ||
        (err instanceof Error ? err.message : "Google login failed."),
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
        <span>Securing your workspace...</span>
      </div>
    );
  }

  if (!firebaseConfigured || !auth) {
    return (
      <div className="auth-loading">
        Firebase configuration is missing. Check your .env.local file.
      </div>
    );
  }

  if (user) {
    const userLabel = user.displayName || user.email || "Account";
    return (
      <AuthActionsContext.Provider
        value={{ signOutSafely: handleSignOutClick, userLabel }}
      >
        <AccessGate user={user}>
          <div className="authenticated-app">
            {children}
            {signOutPrompt && (
              <div
                className="sms-signout-prompt"
                role="alert"
                aria-live="assertive"
              >
                <strong>
                  {signOutPrompt.blocked
                    ? "Sign-out blocked: Local sale recovery pending"
                    : "Shared terminal recovery notice"}
                </strong>
                <p>{signOutPrompt.reason}</p>
                <div className="sms-signout-prompt-actions">
                  <button
                    type="button"
                    className="sms-btn-secondary"
                    onClick={() => setSignOutPrompt(null)}
                  >
                    Stay Signed In
                  </button>
                  {!signOutPrompt.blocked && (
                    <button
                      type="button"
                      className="sms-btn-primary"
                      onClick={() => {
                        setSignOutPrompt(null);
                        if (auth) void signOut(auth);
                      }}
                    >
                      Sign Out Anyway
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
              <strong>Smart Medical</strong>
              <span>STORE MANAGEMENT</span>
            </div>
          </div>

          <div className="auth-visual-content">
            <div className="auth-eyebrow">
              <span className="auth-live-dot" />
              SMARTER PHARMACY MANAGEMENT
            </div>

            <h1>
              Your pharmacy.
              <br />
              <span>One smart</span>
              <br />
              workspace.
            </h1>

            <p>
              Manage your pharmacy operations with a connected,
              organized and intelligent workspace.
            </p>

            <div className="auth-feature-list">
              <div><span>✓</span> Inventory and batch management</div>
              <div><span>✓</span> Smart billing and sales workflow</div>
              <div><span>✓</span> Secure store access and permissions</div>
            </div>
          </div>

          <div className="auth-visual-footer">
            <span>SMART MEDICAL STORE</span>
            <span>BUILT FOR PHARMACIES</span>
          </div>
        </aside>

        <section className="auth-panel">
          <div className="auth-panel-top">
            <span className="auth-mobile-brand">✚ Smart Medical Store</span>

            <div className="auth-theme-picker" aria-label="Theme selection">
              {(["light", "dark", "system"] as Theme[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  className={theme === item ? "selected" : ""}
                  onClick={() => setTheme(item)}
                  aria-pressed={theme === item}
                  title={`${item} theme`}
                >
                  {item === "light" ? "☀" : item === "dark" ? "☾" : "◐"}
                  <span>{item}</span>
                </button>
              ))}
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
                <span aria-hidden="true">←</span> Back to sign in
              </button>
            )}

            <div className="auth-form-heading">
              <div className="auth-small-label">
                {mode === "login" ? "WELCOME BACK" :
                 mode === "signup" ? "GET STARTED" : "ACCOUNT RECOVERY"}
              </div>

              <h2>
                {mode === "login" ? "Sign in to your account" :
                 mode === "signup" ? "Create your account" :
                 "Reset your password"}
              </h2>

              <p>
                {mode === "login"
                  ? "Enter your details to access your workspace."
                  : mode === "signup"
                    ? "Create an account to get started."
                    : "We'll send a password reset link to your email."}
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
                  Continue with Google
                </button>

                <div className="auth-divider"><span>OR CONTINUE WITH EMAIL</span></div>
              </>
            )}

            <form className="auth-form" onSubmit={handleSubmit}>
              {mode === "signup" && (
                <label>
                  Full name
                  <input
                    type="text"
                    placeholder="Enter your full name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    minLength={2}
                    required
                  />
                </label>
              )}

              <label>
                Email address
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
                    Password
                    {mode === "login" && (
                      <button
                        type="button"
                        className="auth-text-button"
                        onClick={() => switchMode("reset")}
                        disabled={busy}
                      >
                        Forgot password?
                      </button>
                    )}
                  </span>

                  <div className="auth-password-wrap">
                    <input
                      type={showPassword ? "text" : "password"}
                      placeholder="Enter your password"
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
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? "Hide" : "Show"}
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
                  <><span className="auth-button-spinner" /> Please wait...</>
                ) : mode === "login" ? "Sign in to workspace →" :
                  mode === "signup" ? "Create account →" :
                  "Send reset link →"}
              </button>
            </form>

            <div className="auth-switch">
              {mode === "login" ? (
                <>Don't have an account?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signup")}
                    disabled={busy}
                  >
                    Create account
                  </button>
                </>
              ) : mode === "signup" ? (
                <>Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    disabled={busy}
                  >
                    Sign in
                  </button>
                </>
              ) : (
                <>Remembered your password?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    disabled={busy}
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>

            <div className="auth-security">
              <span>♧</span>
              Your account is protected by Firebase Authentication.
            </div>
          </div>

          <footer className="auth-panel-footer">
            © 2026 Smart Medical Store <span>Secure workspace</span>
          </footer>
        </section>
      </section>
    </main>
  );
}
