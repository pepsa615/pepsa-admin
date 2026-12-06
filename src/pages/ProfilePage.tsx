import { useMemo, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { Page } from '../components/Page.js';
import { StepUpDialog } from '../components/StepUpDialog.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { ConfirmDialog, Metric, SectionCard } from '../components/ui.js';
import { api, type AdminSession } from '../core/api.js';
import { formatDate } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';

function groupPermissions(permissions: string[]) {
  const groups = new Map<string, string[]>();
  for (const permission of permissions) {
    const prefix = permission.includes('.') ? permission.split('.')[0]! : 'other';
    const list = groups.get(prefix) ?? [];
    list.push(permission);
    groups.set(prefix, list);
  }
  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
}

function parseUserAgent(userAgent?: string | null) {
  if (!userAgent) return { label: 'Unknown client', detail: 'User agent not recorded' };
  const trimmed = userAgent.trim();
  if (trimmed.length <= 72) return { label: trimmed, detail: trimmed };
  return { label: `${trimmed.slice(0, 72)}…`, detail: trimmed };
}

export function ProfilePage() {
  const auth = useAuth();
  const sessions = useAsync(() => api.sessions(), []);
  const [selected, setSelected] = useState<AdminSession>();
  const [error, setError] = useState('');
  const [stepUp, setStepUp] = useState(false);
  const permissionGroups = useMemo(
    () => groupPermissions(auth.session!.permissions),
    [auth.session!.permissions],
  );

  const revoke = async (reason: string) => {
    if (!selected) return;
    setError('');
    try {
      await api.revokeSession(selected.id, reason);
      setSelected(undefined);
      await sessions.reload({ soft: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Revocation failed');
      throw cause;
    }
  };

  return (
    <Page
      eyebrow="Account"
      title={auth.session!.user.name}
      description={`Signed in as ${auth.session!.user.email}. Review active sessions and the permissions effective on this account.`}
      action={
        <button className="button secondary" type="button" onClick={() => setStepUp(true)}>
          Verify MFA
        </button>
      }
    >
      <div className="content-grid">
        <SectionCard
          className="panel--wide"
          eyebrow="Security"
          title="Active sessions"
          description="Each row is a browser or device that has an admin session. Revoke anything you do not recognize."
        >
          {sessions.loading ? (
            <LoadingState label="Loading sessions" />
          ) : sessions.error ? (
            <ErrorState error={sessions.error} retry={sessions.reload} />
          ) : !sessions.data?.length ? (
            <EmptyState
              title="No sessions listed"
              description="Session history could not be loaded or is empty."
            />
          ) : (
            <div className="session-list">
              {sessions.data.map((session, index) => {
                const client = parseUserAgent(session.userAgent);
                const status = session.revokedAt
                  ? 'revoked'
                  : new Date(session.expiresAt) > new Date()
                    ? 'active'
                    : 'expired';
                return (
                  <article key={session.id}>
                    <div>
                      <strong>{index === 0 ? 'This device' : 'Other device'}</strong>
                      <span title={client.detail}>{client.label}</span>
                      <small>
                        Last active {formatDate(session.lastSeenAt)} · Session expires{' '}
                        {formatDate(session.expiresAt)}
                      </small>
                    </div>
                    <StatusBadge value={status} />
                    {!session.revokedAt && status === 'active' ? (
                      <button className="text-link" type="button" onClick={() => setSelected(session)}>
                        Revoke
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </SectionCard>

        <SectionCard
          eyebrow="Access"
          title="Effective permissions"
          description="Union of all permissions granted by your roles. Grouped by product or control-plane prefix."
        >
          <div className="metric-grid" style={{ marginBottom: 12 }}>
            <Metric
              label="Permission count"
              value={auth.session!.permissions.length}
              note="Enforced on every API call"
            />
          </div>
          {permissionGroups.map(([prefix, items]) => (
            <div key={prefix} className="access-section">
              <strong>{prefix}</strong>
              <div className="permission-summary">
                {items.map((permission) => (
                  <code key={permission}>{permission}</code>
                ))}
              </div>
            </div>
          ))}
        </SectionCard>
      </div>

      {selected ? (
        <ConfirmDialog
          open
          title="Revoke session"
          description="This signs the device out immediately. Use when you suspect compromise or left a session open on a shared machine."
          confirmLabel="Revoke session"
          danger
          error={error}
          onClose={() => {
            setSelected(undefined);
            setError('');
          }}
          onConfirm={(reason) => revoke(reason)}
        />
      ) : null}
      {stepUp && <StepUpDialog close={() => setStepUp(false)} />}
    </Page>
  );
}