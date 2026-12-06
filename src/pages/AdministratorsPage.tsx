import { useState, type FormEvent } from 'react';
import { Page } from '../components/Page.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { api, type Administrator } from '../core/api.js';
import { formatDate } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';
import { useAuth } from '../app/AuthContext.js';
import { StepUpDialog } from '../components/StepUpDialog.js';
import { DataTable } from '../components/DataTable.js';
import { ConfirmDialog, SectionCard, TableToolbar } from '../components/ui.js';

export function AdministratorsPage() {
  const auth = useAuth();
  const administrators = useAsync(api.administrators, []);
  const [inviting, setInviting] = useState(false);
  const [managing, setManaging] = useState<Administrator>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [developmentToken, setDevelopmentToken] = useState('');
  const [resendingId, setResendingId] = useState('');
  const [stepUp, setStepUp] = useState(false);
  const [resendTarget, setResendTarget] = useState<Administrator>();
  const resend = async (reason: string) => {
    if (!resendTarget) return;
    setError('');
    setNotice('');
    setResendingId(resendTarget.id);
    try {
      const result = await api.resendInvitation(resendTarget.id, reason);
      setDevelopmentToken(result.developmentToken ?? '');
      setNotice(`A new invitation was sent to ${resendTarget.email}.`);
      setResendTarget(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not resend invitation');
    } finally {
      setResendingId('');
    }
  };
  const invite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      const invited = await api.invite({
        name: String(form.get('name')),
        email: String(form.get('email')),
        reason: String(form.get('reason')),
      });
      setDevelopmentToken(invited.developmentToken ?? '');
      setInviting(false);
      await administrators.reload({ soft: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Invitation failed');
    }
  };
  return (
    <Page
      eyebrow="Settings · Team"
      title="Administrators"
      description="People who can sign in to Pepsa Admin. Access is always explicit — platform memberships, roles, and optional expiry dates are assigned per person."
      action={
        <div className="inline-actions">
          {auth.can('admin.access.manage') && (
            <button className="button secondary" onClick={() => setStepUp(true)}>
              Verify MFA
            </button>
          )}
          {auth.can('admin.users.manage') && (
            <button className="button primary" onClick={() => setInviting(true)}>
              Invite administrator
            </button>
          )}
        </div>
      }
    >
      {developmentToken ? (
        <SectionCard
          eyebrow="Development only"
          title="Invitation token"
          description="Production delivers this token through your configured verified email service. Copy it only in non-production environments."
        >
          <code>{developmentToken}</code>
        </SectionCard>
      ) : null}
      {notice ? (
        <p className="banner success" role="status">
          {notice}
        </p>
      ) : null}
      {error && !inviting && <div className="form-error">{error}</div>}
      {administrators.loading ? (
        <LoadingState />
      ) : administrators.error ? (
        <ErrorState error={administrators.error} retry={administrators.reload} />
      ) : !administrators.data?.length ? (
        <EmptyState
          title="No administrators yet"
          description="Invite colleagues who need control-plane or product access. Each person receives a secure invitation and must enroll MFA before sensitive actions."
          action={
            auth.can('admin.users.manage')
              ? { label: 'Invite administrator', onClick: () => setInviting(true) }
              : undefined
          }
        />
      ) : (
        <div className="table-panel">
          <TableToolbar
            summary={`${administrators.data.length} administrator${administrators.data.length === 1 ? '' : 's'}`}
          />
          <DataTable
            ariaLabel="Administrator directory"
            rows={administrators.data}
            rowKey={(admin) => admin.id}
            columns={[
              {
                header: 'Name',
                cell: (admin) => (
                  <>
                    <strong>{admin.name}</strong>
                    <small>{admin.email}</small>
                  </>
                ),
              },
              {
                header: 'Status',
                cell: (admin) => (
                  <>
                    <StatusBadge value={admin.status} />
                    <small>MFA {admin.mfaStatus.toLowerCase()}</small>
                  </>
                ),
              },
              {
                header: 'Platform access',
                cell: (admin) =>
                  admin.memberships.map(({ platform }) => platform.name).join(', ') || 'None',
              },
              {
                header: 'Roles',
                cell: (admin) =>
                  admin.assignments.map(({ role }) => role.name).join(', ') || 'None',
              },
              {
                header: 'Last sign-in',
                cell: (admin) => formatDate(admin.lastLoginAt),
              },
              {
                header: '',
                key: 'actions',
                cell: (admin) => (
                  <>
                    {admin.mfaStatus !== 'ENABLED' &&
                      !admin.lastLoginAt &&
                      auth.can('admin.users.manage') && (
                        <button
                          className="text-link"
                          disabled={resendingId === admin.id}
                          onClick={() => setResendTarget(admin)}
                        >
                          {resendingId === admin.id ? 'Reinviting…' : 'Reinvite'}
                        </button>
                      )}
                    {auth.can('admin.access.manage') && (
                      <button className="text-link" onClick={() => setManaging(admin)}>
                        Manage
                      </button>
                    )}
                  </>
                ),
              },
            ]}
          />
        </div>
      )}
      {inviting && (
        <div className="modal-backdrop" role="presentation">
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Invite administrator"
            onSubmit={invite}
          >
            <header>
              <div>
                <p className="eyebrow">New administrator</p>
                <h2>Invite to Pepsa Admin</h2>
                <p className="modal-description">
                  They will receive an email invitation. Assign platforms and roles after they accept.
                </p>
              </div>
              <button type="button" className="icon-control" onClick={() => setInviting(false)}>
                ×
              </button>
            </header>
            {error && <div className="form-error">{error}</div>}
            <label>
              Full name
              <input name="name" required minLength={2} />
            </label>
            <label>
              Work email
              <input name="email" type="email" required />
            </label>
            <label>
              Business reason
              <textarea name="reason" minLength={8} required />
            </label>
            <footer>
              <button type="button" className="button secondary" onClick={() => setInviting(false)}>
                Cancel
              </button>
              <button className="button primary">Send invitation</button>
            </footer>
          </form>
        </div>
      )}
      {managing && (
        <ManageAccessDialog
          administrator={managing}
          close={() => setManaging(undefined)}
          completed={async () => {
            setManaging(undefined);
            await administrators.reload({ soft: true });
          }}
        />
      )}
      {resendTarget ? (
        <ConfirmDialog
          open
          title="Resend invitation"
          description={`Send a new invitation email to ${resendTarget.email}. The previous link may stop working.`}
          confirmLabel="Resend invitation"
          busy={resendingId === resendTarget.id}
          error={error && !inviting ? error : undefined}
          onClose={() => setResendTarget(undefined)}
          onConfirm={(reason) => resend(reason)}
        />
      ) : null}
      {stepUp && <StepUpDialog close={() => setStepUp(false)} />}
    </Page>
  );
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

function ManageAccessDialog({
  administrator,
  close,
  completed,
}: {
  administrator: Administrator;
  close(): void;
  completed(): Promise<void>;
}) {
  const auth = useAuth();
  const platforms = useAsync(api.platforms, []);
  const approvals = useAsync(api.approvals, []);
  const [platformId, setPlatformId] = useState('');
  const roles = useAsync(() => api.roles(platformId || undefined), [platformId]);
  const [roleId, setRoleId] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [membershipExpiresAt, setMembershipExpiresAt] = useState('');
  const [resourceScope, setResourceScope] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [approvalNotice, setApprovalNotice] = useState('');
  const selectedRole = roles.data?.find(({ id }) => id === roleId);
  const selectedRoleIsCritical = selectedRole?.permissions.some(
    ({ permission }) => permission.riskLevel === 'CRITICAL',
  );
  let assignmentPayload: Record<string, unknown> | undefined;
  try {
    assignmentPayload = {
      userId: administrator.id,
      roleId,
      platformId: platformId || null,
      environmentId: null,
      resourceScope: resourceScope ? (JSON.parse(resourceScope) as Record<string, unknown>) : null,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    };
  } catch {
    assignmentPayload = undefined;
  }
  const matchingApproval = approvals.data?.find(
    (approval) =>
      approval.action === 'role.assign' &&
      approval.status === 'APPROVED' &&
      approval.requester.id === auth.session?.user.id &&
      (approval.platform?.id ?? null) === (platformId || null) &&
      new Date(approval.expiresAt) > new Date() &&
      assignmentPayload !== undefined &&
      canonicalJson(approval.payload) === canonicalJson(assignmentPayload),
  );
  const requestAssignmentApproval = async () => {
    if (reason.trim().length < 8)
      return setError('Enter a business reason of at least 8 characters.');
    if (!assignmentPayload) return setError('Resource scope must contain valid JSON.');
    setError('');
    setApprovalNotice('');
    try {
      await api.requestApproval({
        platformId: platformId || undefined,
        action: 'role.assign',
        riskLevel: 'CRITICAL',
        reason,
        payload: assignmentPayload,
        approvalsRequired: 1,
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      });
      setApprovalNotice('Approval requested. Another administrator must approve it.');
      await approvals.reload({ soft: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not request approval');
    }
  };
  const act = async (operation: () => Promise<unknown>) => {
    if (reason.trim().length < 8)
      return setError('Enter a business reason of at least 8 characters.');
    setError('');
    try {
      await operation();
      await completed();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Access change failed');
    }
  };
  return (
    <div className="modal-backdrop">
      <div
        className="modal access-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Manage administrator access"
      >
        <header>
          <div>
            <p className="eyebrow">Access lifecycle</p>
            <h2>Manage {administrator.name}</h2>
            <p className="modal-description">
              Changes are audited. Use one business reason for all actions in this session.
            </p>
          </div>
          <button type="button" className="icon-control" onClick={close}>
            ×
          </button>
        </header>
        {error && <div className="form-error">{error}</div>}
        <label>
          Required reason for every change
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            minLength={8}
          />
        </label>
        <section className="access-section">
          <strong>Account status</strong>
          <div className="inline-actions">
            <button
              className="button secondary"
              onClick={() =>
                void act(() => api.updateAdministratorStatus(administrator.id, 'ACTIVE', reason))
              }
            >
              Activate
            </button>
            <button
              className="button danger"
              onClick={() =>
                void act(() => api.updateAdministratorStatus(administrator.id, 'SUSPENDED', reason))
              }
            >
              Suspend
            </button>
          </div>
        </section>
        <section className="access-section">
          <strong>Role scope, platform membership and role</strong>
          <small>
            Super admin is a global role. Choose a platform only for platform-scoped roles.
          </small>
          <select
            value={platformId}
            onChange={(event) => {
              setPlatformId(event.target.value);
              setRoleId('');
            }}
          >
            <option value="">Global (Super admin and control-plane roles)</option>
            {platforms.data?.map((platform) => (
              <option key={platform.id} value={platform.id}>
                {platform.name}
              </option>
            ))}
          </select>
          <div className="inline-actions">
            <button
              className="button secondary"
              disabled={!platformId}
              onClick={() =>
                void act(() =>
                  api.setMembership(
                    administrator.id,
                    platformId,
                    'ACTIVE',
                    reason,
                    membershipExpiresAt ? new Date(membershipExpiresAt).toISOString() : undefined,
                  ),
                )
              }
            >
              Grant membership
            </button>
            <button
              className="button danger"
              disabled={!platformId}
              onClick={() =>
                void act(() => api.setMembership(administrator.id, platformId, 'REVOKED', reason))
              }
            >
              Revoke membership
            </button>
          </div>
          <label>
            Membership expires <small>Leave blank for no expiry.</small>
            <input
              type="datetime-local"
              value={membershipExpiresAt}
              onChange={(event) => setMembershipExpiresAt(event.target.value)}
            />
          </label>
          <label>
            Assignment expires <small>Leave blank for no expiry.</small>
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
            />
          </label>
          <label>
            Resource scope (JSON) <small>Optional destination-owned constraint.</small>
            <textarea
              value={resourceScope}
              onChange={(event) => setResourceScope(event.target.value)}
              placeholder={'{"businessId":"…"}'}
            />
          </label>
          <select value={roleId} onChange={(event) => setRoleId(event.target.value)}>
            <option value="">Select role</option>
            {roles.data?.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
          {selectedRoleIsCritical && (
            <div className="state-card" role="status">
              {matchingApproval ? (
                <>
                  <strong>Approved request matched automatically</strong>
                  <span>{matchingApproval.reason}</span>
                </>
              ) : (
                <>
                  <strong>Independent approval required</strong>
                  <span>
                    Request approval for this exact assignment, then have another administrator
                    approve it. It will be matched here automatically.
                  </span>
                  {approvalNotice && <span>{approvalNotice}</span>}
                  {auth.can('admin.approvals.request') && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => void requestAssignmentApproval()}
                    >
                      Request approval
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          <button
            className="button primary"
            disabled={!roleId}
            onClick={() => {
              if (selectedRoleIsCritical && !matchingApproval) {
                setError(
                  'This critical role assignment does not have a matching approved request.',
                );
                return;
              }
              void act(() =>
                api.assignRole(administrator.id, {
                  roleId,
                  platformId: platformId || undefined,
                  environmentId: undefined,
                  resourceScope: resourceScope
                    ? (JSON.parse(resourceScope) as Record<string, unknown>)
                    : undefined,
                  expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
                  approvalId: matchingApproval?.id,
                  reason,
                }),
              );
            }}
          >
            Assign role
          </button>
        </section>
        {administrator.assignments.length > 0 && (
          <section className="access-section">
            <strong>Active assignments</strong>
            {administrator.assignments.map((assignment) => (
              <div className="assignment-row" key={assignment.id}>
                <span>
                  {assignment.role.name}
                  <small>{assignment.platform?.name ?? 'Global'}</small>
                </span>
                <button
                  className="text-link"
                  onClick={() => void act(() => api.revokeAssignment(assignment.id, reason))}
                >
                  Revoke
                </button>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
