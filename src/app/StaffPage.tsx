
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  Check,
  Copy,
  Mail,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserMinus,
  Users,
  X,
} from "lucide-react";

import { useStoreAccess } from "./storeAccessContext";
import { ConfirmDialog } from "./ConfirmDialog";
import { canAccessPage, canManagePage } from "./permissions";

import {
  createStaffInvitation,
  getStaffInvitations,
  cancelStaffInvitation,
  type InvitationRole,
  type StaffInvitation,
} from "../database/cloud/staffInvitations";

import {
  getStaffMembers,
  updateStaffRole,
  updateStaffStatus,
  type StaffMember,
  type StaffRole,
} from "../database/cloud/staffManagement";

import { addAuditLog } from "../database/local/auditService";
import { useModuleT } from "../utils/useAppLang";
import { logAndLocalizeError } from "../utils/errorLocalization";
import { STAFF_DICT } from "../utils/i18nFinanceAdmin";
import "./StaffPage.css";

const roles: InvitationRole[] = [
  "manager",
  "pharmacist",
  "cashier",
  "accountant",
  "staff",
];

const canonicalRoleLabels: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  pharmacist: "Pharmacist",
  cashier: "Cashier",
  accountant: "Accountant",
  staff: "Staff",
};

const isProtectedOwnerRole = (role: string): boolean => role === "owner";

export default function StaffPage() {
  const { lang, tx } = useModuleT(STAFF_DICT);
  const { access } = useStoreAccess();
  const tenantId = access.tenantId;
  const userId = access.userId;
  const canView = canAccessPage(access.role, "Staff & Permissions");
  const canManage = canManagePage(access.role, "Staff & Permissions");

  const roleLabels: Record<string, string> = {
    owner: tx("roleOwner"),
    manager: tx("roleManager"),
    pharmacist: tx("rolePharmacist"),
    cashier: tx("roleCashier"),
    accountant: tx("roleAccountant"),
    staff: tx("roleStaff"),
  };

  const roleGuide: Array<{
    role: string;
    badge: "owner" | "manager" | "pharmacist" | "cashier" | "accountant" | "staff";
    manage: string;
    viewOnly: string;
    restrictions: string;
  }> = [
    {
      role: tx("roleOwner"),
      badge: "owner",
      manage: tx("guideOwnerManage"),
      viewOnly: tx("guideOwnerView"),
      restrictions: tx("guideOwnerRestr"),
    },
    {
      role: tx("roleManager"),
      badge: "manager",
      manage: tx("guideManagerManage"),
      viewOnly: tx("guideManagerView"),
      restrictions: tx("guideManagerRestr"),
    },
    {
      role: tx("rolePharmacist"),
      badge: "pharmacist",
      manage: tx("guidePharmacistManage"),
      viewOnly: tx("guidePharmacistView"),
      restrictions: tx("guidePharmacistRestr"),
    },
    {
      role: tx("roleCashier"),
      badge: "cashier",
      manage: tx("guideCashierManage"),
      viewOnly: tx("guideCashierView"),
      restrictions: tx("guideCashierRestr"),
    },
    {
      role: tx("roleAccountant"),
      badge: "accountant",
      manage: tx("guideAccountantManage"),
      viewOnly: tx("guideAccountantView"),
      restrictions: tx("guideAccountantRestr"),
    },
    {
      role: tx("roleStaff"),
      badge: "staff",
      manage: tx("guideStaffManage"),
      viewOnly: tx("guideStaffView"),
      restrictions: tx("guideStaffRestr"),
    },
  ];

  const [members, setMembers] = useState<StaffMember[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitation[]>([]);
  const [email, setEmail] = useState("");
  const [selectedRole, setSelectedRole] =
    useState<InvitationRole>("cashier");
  const [staffSearch, setStaffSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | StaffRole>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "suspended">("all");
  const [pendingSuspendMember, setPendingSuspendMember] =
    useState<StaffMember | null>(null);

  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [pendingCancelInvitation, setPendingCancelInvitation] =
    useState<StaffInvitation | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const writeAudit = async (
    entityId: string,
    action: "create" | "status_change" | "role_change" | "suspend" | "activate",
    description: string,
    metadata?: Record<string, unknown>,
  ) => {
    if (!tenantId || !userId) {
      throw new Error("Store access is unavailable for audit logging.");
    }

    await addAuditLog({
      tenantId,
      entity: "staff",
      entityId,
      action,
      description,
      performedBy: userId,
      performedByName: userId,
      metadata,
    });
  };

  const loadData = useCallback(async () => {
    if (!tenantId || !canView) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const [staffData, invitationData] = await Promise.all([
        getStaffMembers(tenantId),
        getStaffInvitations(tenantId),
      ]);

      setMembers(staffData);
      setInvitations(invitationData);
    } catch (err) {
      setError(
        logAndLocalizeError("StaffPage.load", err, lang, tx("errLoad"))
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, canView, lang, tx]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadData();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  async function handleCreateInvitation(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!tenantId || !userId || !canManage || creating) {
      if (!tenantId || !userId) {
        setError(tx("errStoreUnavailable"));
      }
      return;
    }

    setCreating(true);
    setError("");
    setMessage("");

    try {
      const normalizedEmail = email.trim().toLowerCase();

      const invitationId = await createStaffInvitation(
        tenantId,
        normalizedEmail,
        selectedRole
      );

      let auditFailed = false;

      try {
        await writeAudit(
          invitationId,
          "create",
          `Created staff invitation for ${normalizedEmail}`,
          {
            email: normalizedEmail,
            role: selectedRole,
            invitationId,
          }
        );
      } catch {
        auditFailed = true;
      }

      setEmail("");
      setMessage(
        auditFailed
          ? tx("msgInviteCreatedNoAudit", { id: invitationId })
          : tx("msgInviteCreated", { id: invitationId })
      );

      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("StaffPage.createInvite", err, lang, tx("errCreateInvite"))
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleCancelInvitation(invitation: StaffInvitation) {
    if (!tenantId || !canManage || busyAction) return;

    setBusyAction(invitation.id);
    setError("");
    setMessage("");

    try {
      await cancelStaffInvitation(tenantId, invitation.id);

      let auditFailed = false;

      try {
        await writeAudit(
          invitation.id,
          "status_change",
          `Cancelled staff invitation for ${invitation.email}`,
          {
            email: invitation.email,
            role: invitation.role,
            previousStatus: "pending",
            newStatus: "cancelled",
          }
        );
      } catch {
        auditFailed = true;
      }

      setMessage(
        auditFailed
          ? tx("msgInviteCancelledNoAudit")
          : tx("msgInviteCancelled")
      );

      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("StaffPage.cancelInvite", err, lang, tx("errCancelInvite"))
      );
    } finally {
      setBusyAction("");
      setPendingCancelInvitation(null);
    }
  }

  async function handleRoleChange(
    member: StaffMember,
    role: StaffRole
  ) {
    if (
      !tenantId ||
      !canManage ||
      busyAction ||
      member.role === role ||
      isProtectedOwnerRole(member.role) ||
      member.userId === userId
    ) {
      return;
    }

    setBusyAction(member.userId);
    setError("");
    setMessage("");

    try {
      await updateStaffRole(tenantId, member.userId, role);

      let auditFailed = false;

      try {
        await writeAudit(
          member.userId,
          "role_change",
          `Changed ${member.name || member.email}'s role from ${canonicalRoleLabels[member.role] ?? member.role} to ${canonicalRoleLabels[role] ?? role}`,
          {
            employeeName: member.name,
            employeeEmail: member.email,
            previousRole: member.role,
            newRole: role,
          }
        );
      } catch {
        auditFailed = true;
      }

      setMessage(
        auditFailed
          ? tx("msgRoleUpdatedNoAudit")
          : tx("msgRoleUpdated")
      );

      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("StaffPage.updateRole", err, lang, tx("errUpdateRole"))
      );
    } finally {
      setBusyAction("");
    }
  }

  async function handleStatusChange(member: StaffMember) {
    if (
      !tenantId ||
      !canManage ||
      busyAction ||
      isProtectedOwnerRole(member.role) ||
      member.userId === userId
    ) {
      return;
    }

    const nextStatus =
      member.status === "active" ? "suspended" : "active";

    setBusyAction(member.userId);
    setError("");
    setMessage("");

    try {
      await updateStaffStatus(
        tenantId,
        member.userId,
        nextStatus
      );

      let auditFailed = false;

      try {
        await writeAudit(
          member.userId,
          nextStatus === "active" ? "activate" : "suspend",
          `${nextStatus === "active" ? "Activated" : "Suspended"} staff member ${member.name || member.email}`,
          {
            employeeName: member.name,
            employeeEmail: member.email,
            previousStatus: member.status,
            newStatus: nextStatus,
            role: member.role,
          }
        );
      } catch {
        auditFailed = true;
      }

      setMessage(
        auditFailed
          ? tx("msgStatusNoAudit", {
              status: nextStatus === "active" ? tx("statusActive") : tx("statusSuspended"),
            })
          : nextStatus === "active"
            ? tx("msgStatusActivated")
            : tx("msgStatusSuspended")
      );

      await loadData();
    } catch (err) {
      setError(
        logAndLocalizeError("StaffPage.updateStatus", err, lang, tx("errUpdateStatus"))
      );
    } finally {
      setBusyAction("");
    }
  }

  async function copyInvitation(invitation: StaffInvitation) {
    const shareText =
      `${tx("shareHeader")}\n` +
      `${tx("shareStoreId")}: ${invitation.tenantId}\n` +
      `${tx("shareInviteId")}: ${invitation.id}\n` +
      `${tx("shareEmail")}: ${invitation.email}\n` +
      `${tx("shareRole")}: ${roleLabels[invitation.role]}`;

    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedId(invitation.id);
      window.setTimeout(() => setCopiedId(""), 2000);
    } catch {
      setError(tx("errCopy"));
    }
  }

  const hasStaffFilters = Boolean(
    staffSearch.trim() || roleFilter !== "all" || statusFilter !== "all",
  );

  function clearStaffFilters() {
    setStaffSearch("");
    setRoleFilter("all");
    setStatusFilter("all");
  }

  const filteredMembers = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    return members.filter((member) => {
      if (roleFilter !== "all" && member.role !== roleFilter) return false;
      if (statusFilter !== "all" && member.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (member.name || "").toLowerCase().includes(q) ||
        (member.email || "").toLowerCase().includes(q) ||
        member.role.toLowerCase().includes(q)
      );
    });
  }, [members, staffSearch, roleFilter, statusFilter]);

  if (!canView) {
    return (
      <section className="panel staff-access-denied">
        <ShieldCheck size={32} />
        <h2>{tx("restrictedTitle")}</h2>
        <p>{tx("restrictedDesc")}</p>
      </section>
    );
  }

  return (
    <section className="staff-page">
      <div className="staff-heading">
        <div>
          <div className="eyebrow">{tx("eyebrow")}</div>
          <h1>{tx("title")}</h1>
          <p>{tx("subtitle")}</p>
        </div>

        <button
          type="button"
          className="staff-refresh"
          onClick={() => void loadData()}
          disabled={loading || Boolean(busyAction)}
        >
          <RefreshCw size={16} />
          {tx("refresh")}
        </button>
      </div>

      {error && (
        <div className="staff-alert error sms-banner-row" role="alert">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <X size={17} />
            {error}
          </span>
          <button
            type="button"
            className="sms-inline-dismiss"
            onClick={() => setError("")}
            aria-label={tx("dismissMessage")}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {message && (
        <div className="staff-alert success sms-banner-row" role="status">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Check size={17} />
            {message}
          </span>
          <button
            type="button"
            className="sms-inline-dismiss"
            onClick={() => setMessage("")}
            aria-label={tx("dismissMessage")}
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div className="staff-summary">
        <article className="staff-stat">
          <div className="staff-stat-icon">
            <Users size={20} />
          </div>
          <span>{tx("statTotal")}</span>
          <strong>{members.length}</strong>
        </article>

        <article className="staff-stat">
          <div className="staff-stat-icon">
            <ShieldCheck size={20} />
          </div>
          <span>{tx("statActive")}</span>
          <strong>
            {members.filter((item) => item.status === "active").length}
          </strong>
        </article>

        <article className="staff-stat">
          <div className="staff-stat-icon">
            <Mail size={20} />
          </div>
          <span>{tx("statPendingInvites")}</span>
          <strong>{invitations.length}</strong>
        </article>
      </div>

      {canManage && (
        <div className="staff-card">
          <div className="staff-card-heading">
            <div>
              <h2>{tx("inviteTitle")}</h2>
              <p>{tx("inviteSub")}</p>
            </div>
            <div className="staff-heading-icon">
              <Plus size={20} />
            </div>
          </div>

          <form
            className="staff-invite-form"
            onSubmit={handleCreateInvitation}
          >
            <label>
              {tx("labelEmail")}
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder={tx("phEmail")}
                required
              />
            </label>

            <label>
              {tx("labelAssignRole")}
              <select
                value={selectedRole}
                onChange={(event) =>
                  setSelectedRole(event.target.value as InvitationRole)
                }
              >
                {roles.map((role) => (
                  <option value={role} key={role}>
                    {roleLabels[role]}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="submit"
              disabled={creating || !email.trim()}
            >
              <Plus size={17} />
              {creating ? tx("creating") : tx("createInvitation")}
            </button>
          </form>

          <p className="staff-form-note">{tx("inviteNote")}</p>
        </div>
      )}

      <div className="staff-card">
        <div className="staff-card-heading">
          <div>
            <h2>{tx("pendingTitle")}</h2>
            <p>{tx("pendingSub")}</p>
          </div>
          <span className="staff-count">{invitations.length}</span>
        </div>

        {loading ? (
          <div className="staff-empty">{tx("loadingInvites")}</div>
        ) : invitations.length === 0 ? (
          <div className="staff-empty">
            <Mail size={26} />
            <b>{tx("noPendingInvites")}</b>
            <span>{tx("newInvitesHint")}</span>
          </div>
        ) : (
          <div className="staff-table-wrap">
            <table className="staff-table">
              <thead>
                <tr>
                  <th>{tx("colEmail")}</th>
                  <th>{tx("colRole")}</th>
                  <th>{tx("colInviteId")}</th>
                  <th>{tx("colActions")}</th>
                </tr>
              </thead>

              <tbody>
                {invitations.map((invitation) => (
                  <tr key={invitation.id}>
                    <td>{invitation.email}</td>
                    <td>{roleLabels[invitation.role]}</td>
                    <td>
                      <span className="staff-id">{invitation.id}</span>
                    </td>
                    <td>
                      <div className="staff-actions">
                        <button
                          type="button"
                          title={tx("copyInvitation")}
                          aria-label={tx("copyInvitation")}
                          onClick={() => void copyInvitation(invitation)}
                        >
                          {copiedId === invitation.id ? (
                            <Check size={16} />
                          ) : (
                            <Copy size={16} />
                          )}
                        </button>

                        {canManage && (
                          <button
                            type="button"
                            title={tx("cancelInvitation")}
                            aria-label={tx("cancelInvitation")}
                            className="danger"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              setPendingCancelInvitation(invitation)
                            }
                          >
                            <X size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="staff-card">
        <div className="staff-card-heading">
          <div>
            <h2>{tx("teamTitle")}</h2>
            <p>{tx("teamSub")}</p>
          </div>
          <span className="staff-count">{filteredMembers.length}</span>
        </div>

        <div className="sms-filter-bar">
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flex: "1 1 200px" }}>
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label={tx("searchStaffPlaceholder")}
              value={staffSearch}
              onChange={(e) => setStaffSearch(e.target.value)}
              placeholder={tx("searchStaffPlaceholder")}
              style={{ width: "100%" }}
            />
          </div>

          <select
            aria-label={tx("filterAllRoles")}
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as "all" | StaffRole)}
          >
            <option value="all">{tx("filterAllRoles")}</option>
            {(["owner", ...roles] as StaffRole[]).map((r) => (
              <option key={r} value={r}>
                {roleLabels[r] ?? r}
              </option>
            ))}
          </select>

          <select
            aria-label={tx("filterAllStatuses")}
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | "active" | "suspended")
            }
          >
            <option value="all">{tx("filterAllStatuses")}</option>
            <option value="active">{tx("statusActive")}</option>
            <option value="suspended">{tx("statusSuspended")}</option>
          </select>

          {hasStaffFilters && (
            <button
              type="button"
              className="sms-filter-clear"
              onClick={clearStaffFilters}
            >
              {tx("clearFilters")}
            </button>
          )}

          <span className="sms-filter-meta">
            {tx("filteredCount", {
              shown: filteredMembers.length,
              total: members.length,
            })}
          </span>
        </div>

        {loading ? (
          <div className="staff-empty">{tx("loadingStaff")}</div>
        ) : filteredMembers.length === 0 ? (
          <div className="staff-empty">
            <Users size={26} />
            <b>{hasStaffFilters ? tx("noMatchingStaff") : tx("noStaff")}</b>
            <span>
              {hasStaffFilters
                ? tx("adjustStaffFiltersHint")
                : tx("inviteFirstHint")}
            </span>
            {hasStaffFilters && (
              <button
                type="button"
                className="sms-filter-clear"
                onClick={clearStaffFilters}
              >
                {tx("clearFilters")}
              </button>
            )}
          </div>
        ) : (
          <div className="staff-table-wrap">
            <table className="staff-table">
              <thead>
                <tr>
                  <th>{tx("colEmployee")}</th>
                  <th>{tx("colRole")}</th>
                  <th>{tx("colStatus")}</th>
                  {canManage && <th>{tx("colManage")}</th>}
                </tr>
              </thead>

              <tbody>
                {filteredMembers.map((member) => (
                  <tr key={member.userId}>
                    <td>
                      <div className="staff-identity">
                        <div className="staff-avatar">
                          {(member.name || member.email || "?")
                            .charAt(0)
                            .toUpperCase()}
                        </div>
                        <div>
                          <b>{member.name || tx("staffMemberFallback")}</b>
                          <small>{member.email}</small>
                        </div>
                      </div>
                    </td>

                    <td>
                      {canManage && !isProtectedOwnerRole(member.role) ? (
                        <select
                          aria-label={tx("roleForAria", {
                            name: member.name || member.email,
                          })}
                          value={member.role}
                          disabled={Boolean(busyAction) || member.userId === userId}
                          onChange={(event) =>
                            void handleRoleChange(
                              member,
                              event.target.value as StaffRole
                            )
                          }
                        >
                          {roles.map((role) => (
                            <option value={role} key={role}>
                              {roleLabels[role]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={isProtectedOwnerRole(member.role) ? "staff-role-pill owner" : undefined}>
                          {roleLabels[member.role] ?? member.role}
                        </span>
                      )}
                    </td>

                    <td>
                      <span className={`staff-status ${member.status}`}>
                        {member.status === "active" ? tx("statusActive") : tx("statusSuspended")}
                      </span>
                    </td>

                    {canManage && (
                      <td>
                        <button
                          type="button"
                          className={`staff-status-button ${
                            member.status === "active" ? "suspend" : "activate"
                          }`}
                          disabled={
                            Boolean(busyAction) ||
                            member.userId === userId ||
                            isProtectedOwnerRole(member.role)
                          }
                          title={
                            isProtectedOwnerRole(member.role)
                              ? tx("ownerProtectedTitle")
                              : member.userId === userId
                                ? tx("cannotSuspendSelfTitle")
                                : undefined
                          }
                          onClick={() => {
                            if (member.status === "active") {
                              setPendingSuspendMember(member);
                            } else {
                              void handleStatusChange(member);
                            }
                          }}
                        >
                          <UserMinus size={15} />
                          {member.status === "active"
                            ? tx("suspend")
                            : tx("activate")}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="staff-card">
        <div className="staff-card-heading">
          <div>
            <h2>{tx("guideTitle")}</h2>
            <p>{tx("guideSub")}</p>
          </div>
          <div className="staff-heading-icon">
            <ShieldCheck size={20} />
          </div>
        </div>

        <div className="staff-role-guide-grid">
          {roleGuide.map((entry) => (
            <article className="staff-role-guide-item" key={entry.badge}>
              <div className="staff-role-guide-head">
                <span className={`staff-role-pill ${entry.badge}`}>
                  {entry.role}
                </span>
              </div>
              <dl>
                <div>
                  <dt>{tx("guideCanManage")}</dt>
                  <dd>{entry.manage}</dd>
                </div>
                <div>
                  <dt>{tx("guideViewOnly")}</dt>
                  <dd>{entry.viewOnly}</dd>
                </div>
                <div>
                  <dt>{tx("guideRestrictions")}</dt>
                  <dd>{entry.restrictions}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingCancelInvitation)}
        title={tx("confirmCancelTitle")}
        message={
          pendingCancelInvitation
            ? tx("confirmCancelMessage", {
                email: pendingCancelInvitation.email,
              })
            : ""
        }
        confirmLabel={tx("cancelInvitation")}
        cancelLabel={tx("confirmKeepLabel")}
        tone="danger"
        busy={Boolean(busyAction)}
        onCancel={() => {
          if (!busyAction) setPendingCancelInvitation(null);
        }}
        onConfirm={() => {
          if (pendingCancelInvitation) {
            void handleCancelInvitation(pendingCancelInvitation);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingSuspendMember)}
        title={tx("confirmSuspendTitle")}
        message={
          pendingSuspendMember
            ? tx("confirmSuspendMessage", {
                name:
                  pendingSuspendMember.name ||
                  pendingSuspendMember.email ||
                  tx("staffMemberFallback"),
              })
            : ""
        }
        confirmLabel={tx("suspend")}
        tone="danger"
        busy={Boolean(busyAction)}
        onCancel={() => {
          if (!busyAction) setPendingSuspendMember(null);
        }}
        onConfirm={() => {
          const target = pendingSuspendMember;
          setPendingSuspendMember(null);
          if (target) {
            void handleStatusChange(target);
          }
        }}
      />
    </section>
  );
}
