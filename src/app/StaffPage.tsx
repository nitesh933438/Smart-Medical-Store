
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Check,
  Copy,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserMinus,
  Users,
  X,
} from "lucide-react";

import { useStoreAccess } from "./AccessGate";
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

const roles: InvitationRole[] = [
  "manager",
  "pharmacist",
  "cashier",
  "accountant",
  "staff",
];

const roleLabels: Record<string, string> = {
  manager: "Manager",
  pharmacist: "Pharmacist",
  cashier: "Cashier",
  accountant: "Accountant",
  staff: "Staff",
};

export default function StaffPage() {
  const { access } = useStoreAccess();
  const tenantId = access.tenantId;
  const userId = access.userId;
  const canView = canAccessPage(access.role, "Staff & Permissions");
  const canManage = canManagePage(access.role, "Staff & Permissions");

  const [members, setMembers] = useState<StaffMember[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitation[]>([]);
  const [email, setEmail] = useState("");
  const [selectedRole, setSelectedRole] =
    useState<InvitationRole>("cashier");

  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busyAction, setBusyAction] = useState("");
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
        err instanceof Error
          ? err.message
          : "Unable to load staff information."
      );
    } finally {
      setLoading(false);
    }
  }, [tenantId, canView]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateInvitation(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!tenantId || !userId || !canManage || creating) {
      if (!tenantId || !userId) {
        setError("Store information is unavailable.");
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
          ? `Invitation created, but audit logging failed. ID: ${invitationId}`
          : `Invitation created successfully. ID: ${invitationId}`
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to create invitation."
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleCancelInvitation(invitation: StaffInvitation) {
    if (!tenantId || !canManage || busyAction) return;

    const confirmed = window.confirm(
      "Are you sure you want to cancel this invitation?"
    );

    if (!confirmed) return;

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
          ? "Invitation cancelled, but audit logging failed."
          : "Invitation cancelled."
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to cancel invitation."
      );
    } finally {
      setBusyAction("");
    }
  }

  async function handleRoleChange(
    member: StaffMember,
    role: StaffRole
  ) {
    if (!tenantId || !canManage || busyAction || member.role === role) return;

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
          `Changed ${member.name || member.email}'s role from ${roleLabels[member.role]} to ${roleLabels[role]}`,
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
          ? "Staff role updated, but audit logging failed."
          : "Staff role updated."
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update staff role."
      );
    } finally {
      setBusyAction("");
    }
  }

  async function handleStatusChange(member: StaffMember) {
    if (!tenantId || !canManage || busyAction) return;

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
          ? `Staff member ${nextStatus}, but audit logging failed.`
          : nextStatus === "active"
            ? "Staff member activated."
            : "Staff member suspended."
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update staff status."
      );
    } finally {
      setBusyAction("");
    }
  }

  async function copyInvitation(invitation: StaffInvitation) {
    const shareText =
      `Smart Medical Store staff invitation\n` +
      `Store ID: ${invitation.tenantId}\n` +
      `Invitation ID: ${invitation.id}\n` +
      `Email: ${invitation.email}\n` +
      `Role: ${roleLabels[invitation.role]}`;

    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedId(invitation.id);
      window.setTimeout(() => setCopiedId(""), 2000);
    } catch {
      setError("Unable to copy invitation details.");
    }
  }

  if (!canView) {
    return (
      <section className="panel staff-access-denied">
        <ShieldCheck size={32} />
        <h2>Restricted access</h2>
        <p>
          Only the store owner and manager can view staff information.
        </p>
      </section>
    );
  }

  return (
    <section className="staff-page">
      <div className="staff-heading">
        <div>
          <div className="eyebrow">TEAM MANAGEMENT</div>
          <h1>Staff & Permissions</h1>
          <p>Invite employees and manage your store team.</p>
        </div>

        <button
          type="button"
          className="staff-refresh"
          onClick={() => void loadData()}
          disabled={loading || Boolean(busyAction)}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="staff-alert error">
          <X size={17} />
          {error}
        </div>
      )}

      {message && (
        <div className="staff-alert success">
          <Check size={17} />
          {message}
        </div>
      )}

      <div className="staff-summary">
        <article className="staff-stat">
          <div className="staff-stat-icon">
            <Users size={20} />
          </div>
          <span>Total staff</span>
          <strong>{members.length}</strong>
        </article>

        <article className="staff-stat">
          <div className="staff-stat-icon">
            <ShieldCheck size={20} />
          </div>
          <span>Active staff</span>
          <strong>
            {members.filter((item) => item.status === "active").length}
          </strong>
        </article>

        <article className="staff-stat">
          <div className="staff-stat-icon">
            <Mail size={20} />
          </div>
          <span>Pending invitations</span>
          <strong>{invitations.length}</strong>
        </article>
      </div>

      {canManage && (
        <div className="staff-card">
          <div className="staff-card-heading">
            <div>
              <h2>Invite a team member</h2>
              <p>
                Create an invitation for an employee's email address.
              </p>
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
              Employee email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="employee@example.com"
                required
              />
            </label>

            <label>
              Assign role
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
              {creating ? "Creating..." : "Create invitation"}
            </button>
          </form>

          <p className="staff-form-note">
            Share the Store ID and Invitation ID with the employee
            manually. Automatic email delivery will be added separately.
          </p>
        </div>
      )}

      <div className="staff-card">
        <div className="staff-card-heading">
          <div>
            <h2>Pending invitations</h2>
            <p>Employees who have not accepted their invitations.</p>
          </div>
          <span className="staff-count">{invitations.length}</span>
        </div>

        {loading ? (
          <div className="staff-empty">Loading invitations...</div>
        ) : invitations.length === 0 ? (
          <div className="staff-empty">
            <Mail size={26} />
            <b>No pending invitations</b>
            <span>New invitations will appear here.</span>
          </div>
        ) : (
          <div className="staff-table-wrap">
            <table className="staff-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Invitation ID</th>
                  <th>Actions</th>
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
                          title="Copy invitation"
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
                            title="Cancel invitation"
                            className="danger"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void handleCancelInvitation(invitation)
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
            <h2>Store team</h2>
            <p>Manage employee roles and account access.</p>
          </div>
          <span className="staff-count">{members.length}</span>
        </div>

        {loading ? (
          <div className="staff-empty">Loading staff members...</div>
        ) : members.length === 0 ? (
          <div className="staff-empty">
            <Users size={26} />
            <b>No staff members yet</b>
            <span>Invite your first employee to get started.</span>
          </div>
        ) : (
          <div className="staff-table-wrap">
            <table className="staff-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Role</th>
                  <th>Status</th>
                  {canManage && <th>Manage</th>}
                </tr>
              </thead>

              <tbody>
                {members.map((member) => (
                  <tr key={member.userId}>
                    <td>
                      <div className="staff-identity">
                        <div className="staff-avatar">
                          {(member.name || member.email || "?")
                            .charAt(0)
                            .toUpperCase()}
                        </div>
                        <div>
                          <b>{member.name || "Staff member"}</b>
                          <small>{member.email}</small>
                        </div>
                      </div>
                    </td>

                    <td>
                      {canManage ? (
                        <select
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
                        <span>{roleLabels[member.role]}</span>
                      )}
                    </td>

                    <td>
                      <span className={`staff-status ${member.status}`}>
                        {member.status}
                      </span>
                    </td>

                    {canManage && (
                      <td>
                        <button
                          type="button"
                          className={`staff-status-button ${
                            member.status === "active" ? "suspend" : "activate"
                          }`}
                          disabled={Boolean(busyAction) || member.userId === userId}
                          onClick={() => void handleStatusChange(member)}
                        >
                          <UserMinus size={15} />
                          {member.status === "active"
                            ? "Suspend"
                            : "Activate"}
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
    </section>
  );
}
