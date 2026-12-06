import { useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { Page } from '../components/Page.js';
import { EmptyState, ErrorState, LoadingState } from '../components/States.js';
import { SectionCard, TableToolbar } from '../components/ui.js';
import { api } from '../core/api.js';
import { titleCase } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';

function isGlobalRole(key: string) {
  return (
    key.startsWith('admin') || ['super-admin', 'access-manager', 'security-auditor'].includes(key)
  );
}

export function RolesPage() {
  const auth = useAuth();
  const data = useAsync(async () => {
    const platforms = await api.platforms();
    const groups = await Promise.all([
      api.roles(),
      ...platforms.map((platform) => api.roles(platform.id)),
    ]);
    return { platforms, roles: groups.flat() };
  }, []);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'global' | 'platform'>('all');

  const filteredRoles = useMemo(() => {
    const roles = data.data?.roles ?? [];
    const q = query.trim().toLowerCase();
    return roles.filter((role) => {
      if (scope === 'global' && !isGlobalRole(role.key)) return false;
      if (scope === 'platform' && isGlobalRole(role.key)) return false;
      if (!q) return true;
      const haystack = [
        role.name,
        role.key,
        role.description ?? '',
        ...role.permissions.map(({ permission }) => permission.key),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [data.data?.roles, query, scope]);

  return (
    <Page
      eyebrow="Settings · Access control"
      title="Roles"
      description="Named bundles of permissions enforced by the control plane and each destination platform. System roles ship with Pepsa; you can define custom roles where policy allows."
      action={
        auth.can('admin.roles.manage') ? (
          <button className="button primary" type="button" onClick={() => setCreating(true)}>
            Create custom role
          </button>
        ) : undefined
      }
    >
      {data.loading ? (
        <LoadingState label="Loading roles" />
      ) : data.error ? (
        <ErrorState error={data.error} retry={data.reload} />
      ) : !data.data?.roles.length ? (
        <EmptyState
          title="No roles available"
          description="The policy catalogue has not been loaded, or your account cannot list roles."
        />
      ) : (
        <>
          <TableToolbar
            summary={`${filteredRoles.length} of ${data.data.roles.length} roles`}
            actions={
              query || scope !== 'all' ? (
                <button
                  className="text-link"
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setScope('all');
                  }}
                >
                  Clear filters
                </button>
              ) : null
            }
          >
            <form
              className="filter-bar"
              onSubmit={(event) => {
                event.preventDefault();
              }}
            >
              <label>
                Search
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Name, key, or permission"
                  aria-label="Search roles"
                />
              </label>
              <label>
                Scope
                <select
                  value={scope}
                  onChange={(event) => setScope(event.target.value as typeof scope)}
                  aria-label="Filter by scope"
                >
                  <option value="all">All roles</option>
                  <option value="global">Global control plane</option>
                  <option value="platform">Platform-scoped</option>
                </select>
              </label>
            </form>
          </TableToolbar>
          {!filteredRoles.length ? (
            <EmptyState
              title="No roles match"
              description="Try a different search term or scope filter."
              action={{ label: 'Clear filters', onClick: () => { setQuery(''); setScope('all'); } }}
            />
          ) : (
            <div className="role-grid">
              {filteredRoles.map((role) => (
                <SectionCard
                  key={role.id}
                  eyebrow={isGlobalRole(role.key) ? 'Global role' : 'Platform role'}
                  title={role.name}
                  description={role.description ?? 'System-managed role with fixed permissions.'}
                >
                  <div className="permission-list">
                    {role.permissions.length ? (
                      role.permissions.map(({ permission }) => (
                        <span key={permission.key}>
                          <b>{titleCase(permission.key)}</b>
                          <small>{permission.riskLevel} risk</small>
                        </span>
                      ))
                    ) : (
                      <p className="muted">No permissions assigned.</p>
                    )}
                  </div>
                </SectionCard>
              ))}
            </div>
          )}
        </>
      )}
      {creating && data.data && (
        <CreateRole
          platforms={data.data.platforms}
          close={() => setCreating(false)}
          completed={data.reload}
        />
      )}
    </Page>
  );
}

function CreateRole({
  platforms,
  close,
  completed,
}: {
  platforms: Awaited<ReturnType<typeof api.platforms>>;
  close(): void;
  completed(): Promise<void>;
}) {
  const permissions = useAsync(api.permissions, []);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    try {
      await api.createRole({
        platformId: String(form.get('platformId') || '') || undefined,
        key: String(form.get('key')),
        name: String(form.get('name')),
        description: String(form.get('description') || ''),
        permissionIds: form.getAll('permissionIds').map(String),
        approvalId: String(form.get('approvalId') || '') || undefined,
        reason: String(form.get('reason')),
      });
      close();
      await completed();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The action failed');
    }
  };
  return (
    <div className="modal-backdrop" role="presentation" onClick={close}>
      <form
        className="modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label="Create custom role"
        onSubmit={submit}
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <p className="eyebrow">Least privilege</p>
            <h2>Create custom role</h2>
            <p className="modal-description">
              Grant only the permissions operators need. Critical permissions may require an
              approved request before creation.
            </p>
          </div>
          <button type="button" className="icon-control" onClick={close}>
            ×
          </button>
        </header>
        {error && <div className="form-error">{error}</div>}
        <label>
          Scope
          <select name="platformId">
            <option value="">Global control plane</option>
            {platforms.map((platform) => (
              <option key={platform.id} value={platform.id}>
                {platform.name}
              </option>
            ))}
          </select>
          <small>Platform roles apply only within that product&apos;s admin views.</small>
        </label>
        <label>
          Role key
          <input name="key" pattern="[a-z0-9.-]+" required />
        </label>
        <label>
          Display name
          <input name="name" required />
        </label>
        <label>
          Description
          <textarea name="description" placeholder="What this role is for." />
        </label>
        <fieldset>
          <legend>Permissions</legend>
          <div className="permission-picker">
            {permissions.loading ? (
              <LoadingState />
            ) : (
              permissions.data?.map((permission) => (
                <label key={permission.id}>
                  <input type="checkbox" name="permissionIds" value={permission.id} />{' '}
                  <span>
                    {permission.key}
                    <small>
                      {permission.riskLevel} risk ·{' '}
                      {permission.delegatable ? 'delegatable' : 'restricted'}
                    </small>
                  </span>
                </label>
              ))
            )}
          </div>
        </fieldset>
        <label>
          Approval reference <small>Required when any selected permission is critical.</small>
          <input name="approvalId" />
        </label>
        <label>
          Business reason
          <textarea name="reason" minLength={8} required />
        </label>
        <footer>
          <button type="button" className="button secondary" onClick={close}>
            Cancel
          </button>
          <button className="button primary">Create role</button>
        </footer>
      </form>
    </div>
  );
}