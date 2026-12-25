
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import type { User } from "firebase/auth";
import { sendEmailVerification, signOut } from "firebase/auth";
import { doc, onSnapshot, getDoc } from "firebase/firestore";

import { auth, firestore } from "../database/cloud/firebase";
import {
  clearServiceAccess,
  setServiceAccess,
} from "../database/local/serviceAccess";
import { acceptStaffInvitation } from "../database/cloud/staffInvitations";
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

  useEffect(() => {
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
      clearServiceAccess();

      if (!cancelled) {
        setState({
          status: "error",
          message:
            "We could not verify your account permissions. Please check your connection and try again.",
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
        clearServiceAccess();
        setState({ status: "suspended" });
        return;
      }

      if (profile.status === "rejected") {
        clearServiceAccess();
        setState({ status: "rejected" });
        return;
      }

      if (profile.status !== "active") {
        clearServiceAccess();
        setState({ status: "pending" });
        return;
      }

      const tenantId = profile.tenantId;

      if (typeof tenantId !== "string" || !tenantId.trim()) {
        clearServiceAccess();
        setState({ status: "pending" });
        return;
      }

      if (tenantId !== currentTenantId) {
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
              clearServiceAccess();
              setState({ status: "pending" });
              return;
            }

            latestMember = snapshot.data();
            memberReady = true;
            evaluateStoreAccess();
          },
          (error) => {
            console.error("Membership listener failed:", error);
            showError();
          }
        );

        unsubscribeTenant = onSnapshot(
          tenantRef,
          (snapshot) => {
            if (cancelled) return;

            if (!snapshot.exists()) {
              clearServiceAccess();
              setState({ status: "pending" });
              return;
            }

            latestTenant = snapshot.data();
            tenantReady = true;
            evaluateStoreAccess();
          },
          (error) => {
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
        clearServiceAccess();
        setState({ status: "suspended" });
        return;
      }

      if (
        latestMember.status !== "active" ||
        typeof latestMember.role !== "string" ||
        !validRoles.includes(latestMember.role as StoreRole)
      ) {
        clearServiceAccess();
        setState({ status: "pending" });
        return;
      }

      if (latestTenant.status !== "active") {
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
            : "My Store",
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
            console.error("Profile listener failed:", error);
            showError();
          }
        );
      } catch (error) {
        console.error("Account access verification failed:", error);
        showError();
      }
    }

    void verifyPlatformAdmin();

    return () => {
      cancelled = true;
      clearServiceAccess();
      unsubscribeProfile?.();
      stopStoreListeners();
    };
  }, [user.uid, attempt]);

  const handleSignOut = () => {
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
      setJoinError("Please enter both Store ID and Invitation ID.");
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
        error instanceof Error
          ? error.message
          : "Unable to join this store. Please verify your invitation details."
      );
    } finally {
      setJoining(false);
    }
  };

  if (state.status === "loading") {
    return (
      <div className="auth-loading">
        <div className="auth-spinner" />
        <span>Verifying your store access...</span>
      </div>
    );
  }

  if (state.status === "verify_email") {
    const handleResend = async () => {
      setVerifyBusy(true);
      setVerifyNotice("");
      try {
        await sendEmailVerification(user);
        setVerifyNotice("Verification email sent. Please check your inbox and spam folder.");
      } catch {
        setVerifyNotice("Could not send verification email right now. Please try again shortly.");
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
          setVerifyNotice("Email is not verified yet. Open the link from your inbox and try again.");
        }
      } catch {
        setVerifyNotice("Unable to refresh account status. Please try again.");
      } finally {
        setVerifyBusy(false);
      }
    };

    return (
      <div className="auth-loading">
        <div style={{ maxWidth: 440, textAlign: "center", padding: 24 }}>
          <h2>Verify your email address</h2>
          <p>
            Before registering a store or accepting a staff invitation, please
            verify <strong>{user.email}</strong>.
          </p>
          {verifyNotice && (
            <p role="status" style={{ fontSize: 13, opacity: 0.85 }}>
              {verifyNotice}
            </p>
          )}
          <div style={{ display: "grid", gap: 10, marginTop: 18 }}>
            <button
              type="button"
              onClick={() => void handleRefreshVerification()}
              disabled={verifyBusy}
            >
              {verifyBusy ? "Checking..." : "I have verified — continue"}
            </button>
            <button
              type="button"
              onClick={() => void handleResend()}
              disabled={verifyBusy}
            >
              Resend verification email
            </button>
            <button type="button" onClick={handleSignOut} disabled={verifyBusy}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state.status === "registration") {
    if (joinMode) {
      return (
        <div className="auth-loading">
          <div
            style={{
              width: "min(100% - 32px, 440px)",
              padding: 26,
              background: "var(--panel, #fff)",
              border: "1px solid var(--border, #e8eef1)",
              borderRadius: 18,
              textAlign: "left",
              boxSizing: "border-box",
            }}
          >
            <h2>Join an existing store</h2>
            <p style={{ opacity: 0.7, fontSize: 13 }}>
              Enter the Store ID and Invitation ID shared by your Store Owner.
            </p>

            <form
              onSubmit={handleJoinStore}
              style={{ display: "grid", gap: 15, marginTop: 22 }}
            >
              <label style={{ display: "grid", gap: 7, fontSize: 13 }}>
                Store ID
                <input
                  value={storeId}
                  onChange={(event) => setStoreId(event.target.value)}
                  placeholder="Enter Store ID"
                  required
                  disabled={joining}
                  style={{
                    padding: 12,
                    border: "1px solid var(--border, #dfe7eb)",
                    borderRadius: 9,
                    background: "var(--input-bg, #fff)",
                    color: "var(--text, #172b36)",
                  }}
                />
              </label>

              <label style={{ display: "grid", gap: 7, fontSize: 13 }}>
                Invitation ID
                <input
                  value={invitationId}
                  onChange={(event) => setInvitationId(event.target.value)}
                  placeholder="Enter Invitation ID"
                  required
                  disabled={joining}
                  style={{
                    padding: 12,
                    border: "1px solid var(--border, #dfe7eb)",
                    borderRadius: 9,
                    background: "var(--input-bg, #fff)",
                    color: "var(--text, #172b36)",
                  }}
                />
              </label>

              {joinError && (
                <p
                  role="alert"
                  style={{
                    color: "#c0392b",
                    fontSize: 12,
                    overflowWrap: "anywhere",
                  }}
                >
                  {joinError}
                </p>
              )}

              <button type="submit" disabled={joining}>
                {joining ? "Joining store..." : "Accept invitation"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setJoinMode(false);
                  setJoinError("");
                }}
                disabled={joining}
              >
                Back to registration
              </button>
            </form>
          </div>
        </div>
      );
    }

    return (
      <div>
        <StoreRegistrationForm
          user={user}
          onSubmitted={() => setState({ status: "pending" })}
        />

        <div
          style={{
            textAlign: "center",
            padding: "12px 16px 24px",
          }}
        >
          <p style={{ fontSize: 13, opacity: 0.7 }}>
            Already invited by a Store Owner?
          </p>
          <button
            type="button"
            onClick={() => {
              setJoinMode(true);
              setJoinError("");
            }}
          >
            Join an existing store
          </button>
        </div>
      </div>
    );
  }

  if (state.status === "pending") {
    return (
      <div className="auth-loading">
        <div style={{ maxWidth: 440, textAlign: "center", padding: 24 }}>
          <h2>Account awaiting approval</h2>
          <p>
            Your account has been created, but store access has not
            been approved yet.
          </p>
          <p style={{ opacity: 0.7 }}>
            Contact your Store Owner or platform administrator.
          </p>
          <button onClick={() => setAttempt((value) => value + 1)}>
            Check again
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            style={{ marginTop: 16 }}
          >
            Sign out and switch account
          </button>
        </div>
      </div>
    );
  }

  if (state.status === "rejected") {
    return (
      <div className="auth-loading">
        <div style={{ maxWidth: 440, textAlign: "center", padding: 24 }}>
          <h2>Store application rejected</h2>
          <p>
            Your registration request was not approved. Please contact
            platform support for clarification.
          </p>
          <button type="button" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      </div>
    );
  }

  if (state.status === "suspended") {
    return (
      <div className="auth-loading">
        <div style={{ maxWidth: 440, textAlign: "center", padding: 24 }}>
          <h2>Account access suspended</h2>
          <p>
            Your account or store access is currently suspended.
            Please contact the administrator.
          </p>
          <button type="button" onClick={handleSignOut}>
            Sign out and switch account
          </button>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="auth-loading">
        <div style={{ maxWidth: 440, textAlign: "center", padding: 24 }}>
          <h2>Access verification failed</h2>
          <p>{state.message}</p>
          <button onClick={() => setAttempt((value) => value + 1)}>
            Retry
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            style={{ marginLeft: 10 }}
          >
            Sign out
          </button>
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
