
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import type { User } from "firebase/auth";
import { sendEmailVerification, signOut } from "firebase/auth";
import { doc, onSnapshot, getDoc } from "firebase/firestore";

import { auth, firestore } from "../database/cloud/firebase";
import { stopTenantSyncScheduler } from "../database/cloud/syncScheduler";
import {
  clearServiceAccess,
  setServiceAccess,
} from "../database/local/serviceAccess";
import { acceptStaffInvitation } from "../database/cloud/staffInvitations";
import { readAppLang, t } from "../utils/i18n";
import { ACCESS_GATE_DICT } from "../utils/i18nShellAdmin";
import { translateDict, useModuleT } from "../utils/useAppLang";
import { localizeError } from "../utils/errorLocalization";
import type { StoreRole } from "../types/domain";
import StoreRegistrationForm from "./StoreRegistrationForm";

interface StoreAccess {
  userId: string;
  isSuperAdmin: boolean;
  tenantId: string | null;
  tenantName: string | null;
  role: StoreRole | null;
}

interface AccessContextValue {
  access: StoreAccess;
}

const AccessContext = createContext<AccessContextValue | null>(null);

export function useStoreAccess() {
  const context = useContext(AccessContext);

  if (!context) {
    throw new Error("useStoreAccess must be used inside AccessGate");
  }

  return context;
}

type AccessState =
  | { status: "loading" }
  | { status: "verify_email" }
  | { status: "registration" }
  | { status: "pending" }
  | { status: "suspended" }
  | { status: "rejected" }
  | { status: "error"; message: string }
  | { status: "ready"; access: StoreAccess };

const validRoles: StoreRole[] = [
  "owner",
  "manager",
  "pharmacist",
  "cashier",
  "accountant",
  "staff",
];

export default function AccessGate({
  user,
  children,
}: {
  user: User;
  children: ReactNode;
}) {
  const [state, setState] = useState<AccessState>({
    status: "loading",
  });

  const [attempt, setAttempt] = useState(0);
  const [joinMode, setJoinMode] = useState(false);
  const [storeId, setStoreId] = useState("");
  const [invitationId, setInvitationId] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [verifyNotice, setVerifyNotice] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const { lang, tx } = useModuleT(ACCESS_GATE_DICT);

  const activeCleanupRef = useRef<(() => void) | null>(null);
  const signingOutRef = useRef(false);

  useEffect(() => {
    signingOutRef.current = false;
    clearServiceAccess();

    let cancelled = false;

    let unsubscribeProfile: (() => void) | undefined;
    let unsubscribeMember: (() => void) | undefined;
    let unsubscribeTenant: (() => void) | undefined;

    let currentTenantId = "";

    let latestProfile: Record<string, unknown> | null = null;
    let latestMember: Record<string, unknown> | null = null;
    let latestTenant: Record<string, unknown> | null = null;

    let memberReady = false;
    let tenantReady = false;

    const showError = () => {
      stopTenantSyncScheduler();
      clearServiceAccess();

      if (!cancelled) {
        setState({
          status: "error",
          message: t("gateErrVerifyPermissions", readAppLang()),
        });
      }
    };

    const stopStoreListeners = () => {
      unsubscribeMember?.();
      unsubscribeTenant?.();

      unsubscribeMember = undefined;
      unsubscribeTenant = undefined;

      latestMember = null;
      latestTenant = null;
      memberReady = false;
      tenantReady = false;
    };

    const evaluateStoreAccess = () => {
      if (cancelled || !latestProfile) return;

      const profile = latestProfile;

      if (profile.status === "suspended") {
        stopTenantSyncScheduler();
        clearServiceAccess();
        setState({ status: "suspended" });
        return;
      }

      if (profile.status === "rejected") {
        stopTenantSyncScheduler();
        clearServiceAccess();
        setState({ status: "rejected" });
        return;
      }

      if (profile.status !== "active") {
        stopTenantSyncScheduler();
        clearServiceAccess();
        setState({ status: "pending" });
        return;
      }

      const tenantId = profile.tenantId;

      if (typeof tenantId !== "string" || !tenantId.trim()) {
        stopTenantSyncScheduler();
        clearServiceAccess();
        setState({ status: "pending" });
        return;
      }

      if (tenantId !== currentTenantId) {
        stopTenantSyncScheduler();
        clearServiceAccess();
        currentTenantId = tenantId;
        stopStoreListeners();

        const tenantRef = doc(firestore!, "tenants", tenantId);
        const memberRef = doc(
          firestore!,
          "tenants",
          tenantId,
          "members",
          user.uid
        );

        unsubscribeMember = onSnapshot(
          memberRef,
          (snapshot) => {
            if (cancelled) return;

            if (!snapshot.exists()) {
              stopTenantSyncScheduler();
              clearServiceAccess();
              setState({ status: "pending" });
              return;
            }

            latestMember = snapshot.data();
            memberReady = true;
            evaluateStoreAccess();
          },
          (error) => {
            if (cancelled || signingOutRef.current || !auth?.currentUser) return;
            console.error("Membership listener failed:", error);
            showError();
          }
        );

        unsubscribeTenant = onSnapshot(
          tenantRef,
          (snapshot) => {
            if (cancelled) return;

            if (!snapshot.exists()) {
              stopTenantSyncScheduler();
              clearServiceAccess();
              setState({ status: "pending" });
              return;
            }

            latestTenant = snapshot.data();
            tenantReady = true;
            evaluateStoreAccess();
          },
          (error) => {
            if (cancelled || signingOutRef.current || !auth?.currentUser) return;
            console.error("Store listener failed:", error);
            showError();
          }
        );

        return;
      }

      if (!memberReady || !tenantReady) return;
      if (!latestMember || !latestTenant) return;

      if (
        latestMember.status === "suspended" ||
        latestTenant.status === "suspended"
      ) {
        stopTenantSyncScheduler();
        clearServiceAccess();
        setState({ status: "suspended" });
        return;
      }

      if (
        latestMember.status !== "active" ||
        typeof latestMember.role !== "string" ||
        !validRoles.includes(latestMember.role as StoreRole)
      ) {
        stopTenantSyncScheduler();
        clearServiceAccess();
        setState({ status: "pending" });
        return;
      }

      if (latestTenant.status !== "active") {
        stopTenantSyncScheduler();
        clearServiceAccess();
        setState({ status: "suspended" });
        return;
      }

      const verifiedAccess = {
        userId: user.uid,
        isSuperAdmin: false,
        tenantId,
        tenantName:
          typeof latestTenant.name === "string"
            ? latestTenant.name
            : translateDict(
                ACCESS_GATE_DICT,
                "fallbackStoreName",
                readAppLang(),
              ),
        role: latestMember.role as StoreRole,
      };

      setServiceAccess({
        userId: verifiedAccess.userId,
        tenantId: verifiedAccess.tenantId,
        role: verifiedAccess.role,
      });

      setState({
        status: "ready",
        access: verifiedAccess,
      });
    };

    async function verifyPlatformAdmin() {
      setState({ status: "loading" });

      try {
        if (!firestore) {
          throw new Error("Firebase database is unavailable.");
        }

        const adminSnapshot = await getDoc(
          doc(firestore, "platformAdmins", user.uid)
        );

        if (cancelled) return;

        if (
          adminSnapshot.exists() &&
          adminSnapshot.data().status === "active"
        ) {
          stopTenantSyncScheduler();
          clearServiceAccess();

          setState({
            status: "ready",
            access: {
              userId: user.uid,
              isSuperAdmin: true,
              tenantId: null,
              tenantName: null,
              role: "super_admin",
            },
          });

          return;
        }

        unsubscribeProfile = onSnapshot(
          doc(firestore, "users", user.uid),
          (snapshot) => {
            if (cancelled) return;

            if (!snapshot.exists()) {
              stopTenantSyncScheduler();
              clearServiceAccess();
              stopStoreListeners();
              latestProfile = null;
              currentTenantId = "";
              setState({
                status: user.emailVerified ? "registration" : "verify_email",
              });
              return;
            }

            latestProfile = snapshot.data();
            evaluateStoreAccess();
          },
          (error) => {
            if (cancelled || signingOutRef.current || !auth?.currentUser) return;
            console.error("Profile listener failed:", error);
            showError();
          }
        );
      } catch (error) {
        if (cancelled || signingOutRef.current || !auth?.currentUser) return;
        console.error("Account access verification failed:", error);
        showError();
      }
    }

    void verifyPlatformAdmin();

    const cleanup = () => {
      cancelled = true;
      stopTenantSyncScheduler();
      clearServiceAccess();
      unsubscribeProfile?.();
      unsubscribeProfile = undefined;
      stopStoreListeners();
    };
    activeCleanupRef.current = cleanup;

    return () => {
      cleanup();
      if (activeCleanupRef.current === cleanup) {
        activeCleanupRef.current = null;
      }
    };
  }, [user.uid, attempt]);

  const handleSignOut = () => {
    signingOutRef.current = true;
    activeCleanupRef.current?.();
    activeCleanupRef.current = null;
    stopTenantSyncScheduler();
    clearServiceAccess();

    if (auth) {
      void signOut(auth);
    }
  };

  const handleJoinStore = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const cleanStoreId = storeId.trim();
    const cleanInvitationId = invitationId.trim();

    if (!cleanStoreId || !cleanInvitationId) {
      setJoinError(t("gateErrMissingInviteFields", lang));
      return;
    }

    setJoining(true);
    setJoinError("");

    try {
      await acceptStaffInvitation(cleanStoreId, cleanInvitationId);

      setJoinMode(false);
      setStoreId("");
      setInvitationId("");
      setAttempt((value) => value + 1);
    } catch (error) {
      console.error("Store invitation acceptance failed:", error);

      setJoinError(
        localizeError(error, lang, t("gateErrJoinFailed", lang))
      );
    } finally {
      setJoining(false);
    }
  };

  if (state.status === "loading") {
    return (
      <div className="auth-loading">
        <div className="auth-spinner" />
        <span>{t("gateVerifyingAccess", lang)}</span>
      </div>
    );
  }

  if (state.status === "verify_email") {
    const handleResend = async () => {
      setVerifyBusy(true);
      setVerifyNotice("");
      try {
        await sendEmailVerification(user);
        setVerifyNotice(t("gateVerifyEmailSent", lang));
      } catch {
        setVerifyNotice(t("gateVerifyEmailSendFailed", lang));
      } finally {
        setVerifyBusy(false);
      }
    };

    const handleRefreshVerification = async () => {
      setVerifyBusy(true);
      setVerifyNotice("");
      try {
        await user.reload();
        if (auth?.currentUser?.emailVerified) {
          setAttempt((value) => value + 1);
        } else {
          setVerifyNotice(t("gateVerifyEmailNotYet", lang));
        }
      } catch {
        setVerifyNotice(t("gateVerifyEmailRefreshFailed", lang));
      } finally {
        setVerifyBusy(false);
      }
    };

    return (
      <div className="sms-gate-page">
        <div className="sms-gate-card is-narrow">
          <div className="sms-gate-topbar">
            <button
              type="button"
              className="sms-gate-back-btn"
              onClick={handleSignOut}
              disabled={verifyBusy}
            >
              <span aria-hidden="true">←</span> {t("backToSignIn", lang)}
            </button>
          </div>
          <h2>{t("gateVerifyEmailTitle", lang)}</h2>
          <p>
            {tx("verifyEmailBody", { email: user.email ?? "" })}
          </p>
          {verifyNotice && (
            <div className="sms-banner tone-info" role="status">
              <div className="sms-banner-body">
                <div className="sms-banner-text">{verifyNotice}</div>
              </div>
            </div>
          )}
          <div style={{ display: "grid", gap: 10, marginTop: 18 }}>
            <button
              type="button"
              className="sms-btn-primary"
              onClick={() => void handleRefreshVerification()}
              disabled={verifyBusy}
            >
              {verifyBusy ? tx("checking") : tx("verifiedContinue")}
            </button>
            <button
              type="button"
              className="sms-btn-secondary"
              onClick={() => void handleResend()}
              disabled={verifyBusy}
            >
              {tx("resendVerification")}
            </button>
            <button
              type="button"
              className="sms-btn-secondary"
              onClick={handleSignOut}
              disabled={verifyBusy}
            >
              {t("switchAccount", lang)}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state.status === "registration") {
    if (joinMode) {
      return (
        <div className="sms-gate-page">
          <div className="sms-gate-card is-narrow" style={{ textAlign: "left" }}>
            <div className="sms-gate-topbar">
              <button
                type="button"
                className="sms-gate-back-btn"
                onClick={() => {
                  setJoinMode(false);
                  setJoinError("");
                }}
                disabled={joining}
              >
                <span aria-hidden="true">←</span> {tx("backToRegistration")}
              </button>
            </div>
            <h2>{tx("joinTitle")}</h2>
            <p>{tx("joinSubtitle")}</p>

            <form
              onSubmit={handleJoinStore}
              style={{ display: "grid", gap: 15, marginTop: 18 }}
            >
              <label className="sms-gate-label">
                {tx("storeIdLabel")}
                <input
                  value={storeId}
                  onChange={(event) => setStoreId(event.target.value)}
                  placeholder={tx("storeIdPlaceholder")}
                  required
                  disabled={joining}
                  className="sms-gate-input"
                />
              </label>

              <label className="sms-gate-label">
                {tx("invitationIdLabel")}
                <input
                  value={invitationId}
                  onChange={(event) => setInvitationId(event.target.value)}
                  placeholder={tx("invitationIdPlaceholder")}
                  required
                  disabled={joining}
                  className="sms-gate-input"
                />
              </label>

              {joinError && (
                <div className="sms-banner tone-error" role="alert">
                  <div className="sms-banner-body">
                    <div className="sms-banner-text">{joinError}</div>
                  </div>
                </div>
              )}

              <button type="submit" className="sms-btn-primary" disabled={joining}>
                {joining ? tx("joiningStore") : tx("acceptInvitation")}
              </button>

              <button
                type="button"
                className="sms-btn-secondary"
                onClick={() => {
                  setJoinMode(false);
                  setJoinError("");
                }}
                disabled={joining}
              >
                {tx("backToRegistration")}
              </button>
            </form>

            <div className="sms-gate-footer-actions">
              <button
                type="button"
                className="sms-gate-back-link"
                onClick={handleSignOut}
                disabled={joining}
              >
                ← {t("backToSignIn", lang)}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <StoreRegistrationForm
        user={user}
        onSubmitted={() => setState({ status: "pending" })}
        onBack={handleSignOut}
        onJoinExisting={() => {
          setJoinMode(true);
          setJoinError("");
        }}
      />
    );
  }

  if (state.status === "pending") {
    return (
      <div className="sms-gate-page">
        <div className="sms-gate-card is-narrow">
          <div className="sms-gate-topbar">
            <button
              type="button"
              className="sms-gate-back-btn"
              onClick={handleSignOut}
            >
              <span aria-hidden="true">←</span> {t("backToSignIn", lang)}
            </button>
          </div>
          <h2>{t("gatePendingTitle", lang)}</h2>
          <p>{tx("pendingBody")}</p>
          <div style={{ display: "grid", gap: 10 }}>
            <button
              type="button"
              className="sms-btn-primary"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t("gateCheckAgain", lang)}
            </button>
            <button
              type="button"
              className="sms-btn-secondary"
              onClick={handleSignOut}
            >
              {t("switchAccount", lang)}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state.status === "rejected") {
    return (
      <div className="sms-gate-page">
        <div className="sms-gate-card is-narrow">
          <div className="sms-gate-topbar">
            <button
              type="button"
              className="sms-gate-back-btn"
              onClick={handleSignOut}
            >
              <span aria-hidden="true">←</span> {t("backToSignIn", lang)}
            </button>
          </div>
          <h2>{t("gateRejectedTitle", lang)}</h2>
          <p>{tx("rejectedBody")}</p>
          <button
            type="button"
            className="sms-btn-secondary"
            onClick={handleSignOut}
          >
            {t("switchAccount", lang)}
          </button>
        </div>
      </div>
    );
  }

  if (state.status === "suspended") {
    return (
      <div className="sms-gate-page">
        <div className="sms-gate-card is-narrow">
          <div className="sms-gate-topbar">
            <button
              type="button"
              className="sms-gate-back-btn"
              onClick={handleSignOut}
            >
              <span aria-hidden="true">←</span> {t("backToSignIn", lang)}
            </button>
          </div>
          <h2>{t("gateSuspendedTitle", lang)}</h2>
          <p>{tx("suspendedBody")}</p>
          <button
            type="button"
            className="sms-btn-secondary"
            onClick={handleSignOut}
          >
            {t("switchAccount", lang)}
          </button>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="sms-gate-page">
        <div className="sms-gate-card is-narrow">
          <div className="sms-gate-topbar">
            <button
              type="button"
              className="sms-gate-back-btn"
              onClick={handleSignOut}
            >
              <span aria-hidden="true">←</span> {t("backToSignIn", lang)}
            </button>
          </div>
          <h2>{t("gateErrorTitle", lang)}</h2>
          <p>{state.message}</p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="sms-btn-primary"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t("retry", lang)}
            </button>
            <button
              type="button"
              className="sms-btn-secondary"
              onClick={handleSignOut}
            >
              {t("switchAccount", lang)}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AccessContext.Provider value={{ access: state.access }}>
      {children}
    </AccessContext.Provider>
  );
}
