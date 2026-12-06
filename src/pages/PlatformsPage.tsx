import { useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { Page } from '../components/Page.js';
import { StepUpDialog } from '../components/StepUpDialog.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { Metric } from '../components/ui.js';
import { api, type Platform } from '../core/api.js';
import { useAsync } from '../core/useAsync.js';

const message = (cause: unknown) => (cause instanceof Error ? cause.message : 'The action failed');

function platformMark(key: string) {
  const parts = key.split('-').filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return key.slice(0, 2).toUpperCase();
}

export function PlatformsPage() {
  const auth = useAuth();
  const platforms = useAsync(api.platforms, []);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Platform>();
  const [rotating, setRotating] = useState<Platform>();
  const [stepUp, setStepUp] = useState(false);
  if (platforms.loading) return <LoadingState label="Loading platforms" />;
  if (platforms.error) return <ErrorState error={platforms.error} retry={platforms.reload} />;
  const items = platforms.data ?? [];
  const activeRegistry = items.filter(({ status }) => status === 'ACTIVE').length;
  const productionLive = items.filter(({ environments }) =>
    environments.some(({ key, status }) => key === 'production' && status === 'ACTIVE'),
  ).length;
  const degraded = items.filter(({ status }) => status === 'DEGRADED').length;

  return (
    <Page
      eyebrow="Settings · Registry"
      title="Platforms"
      description="Each Pepsa product connects here through a versioned, signed adapter. Production and staging are isolated by deploy host — enable or disable control-plane access per environment."
      action={
        auth.can('admin.platforms.manage') ? (
          <div className="inline-actions">
            <button className="button secondary" type="button" onClick={() => setStepUp(true)}>
              Verify MFA
            </button>
            <button className="button primary" type="button" onClick={() => setCreating(true)}>
              Register platform
            </button>
          </div>
        ) : undefined
      }
    >
      {items.length ? (
        <div className="registry-summary metric-grid" aria-label="Registry summary">
          <Metric
            label="Registered"
            value={items.length}
            note="Products in this control plane"
          />
          <Metric
            label="Registry active"
            value={activeRegistry}
            note={`${degraded} degraded · ${items.length - activeRegistry - degraded} other`}
          />
          <Metric
            label="Production live"
            value={productionLive}
            note="Host-scoped production lanes"
          />
        </div>
      ) : null}

      {!items.length ? (
        <EmptyState
          title="No platforms registered"
          description="Register a platform to connect a Pepsa product to this control plane. You need the platform key, adapter type, and a documented business reason."
          action={
            auth.can('admin.platforms.manage')
              ? { label: 'Register platform', onClick: () => setCreating(true) }
              : undefined
          }
        />
      ) : (
        <div className="platform-registry">
          <header className="registry-section-heading">
            <h2>Connected products</h2>
            <p>Adapter health, registry status, and environment access for each registered platform.</p>
          </header>
          <div className="platform-registry-grid">
            {items.map((platform) => (
              <PlatformCard
                key={platform.id}
                platform={platform}
                manage={auth.can('admin.platforms.manage')}
                edit={() => setEditing(platform)}
                rotateCredentials={() => setRotating(platform)}
                completed={platforms.reload}
                requestStepUp={() => setStepUp(true)}
              />
            ))}
          </div>
        </div>
      )}
      {creating && <CreatePlatform close={() => setCreating(false)} completed={platforms.reload} />}
      {editing && (
        <EditPlatform
          platform={editing}
          close={() => setEditing(undefined)}
          completed={platforms.reload}
        />
      )}
      {rotating && (
        <RotateCredentials
          platform={rotating}
          close={() => setRotating(undefined)}
          completed={platforms.reload}
        />
      )}
      {stepUp && <StepUpDialog close={() => setStepUp(false)} />}
    </Page>
  );
}

function PlatformCard({
  platform,
  manage,
  edit,
  rotateCredentials,
  completed,
  requestStepUp,
}: {
  platform: Platform;
  manage: boolean;
  edit(): void;
  rotateCredentials(): void;
  completed(): Promise<void>;
  requestStepUp(): void;
}) {
  const production = platform.environments.find(({ key }) => key === 'production');
  const health = useAsync(
    () =>
      production?.status === 'ACTIVE'
        ? api.platformHealth(platform.key)
        : Promise.resolve({ status: 'disabled', checkedAt: new Date().toISOString() }),
    [platform.key, production?.status],
  );
  const [envError, setEnvError] = useState('');
  const setEnv = async (status: 'ACTIVE' | 'DISABLED') => {
    setEnvError('');
    try {
      await api.setPlatformEnvironmentStatus(platform.id, 'production', {
        status,
        reason:
          status === 'ACTIVE'
            ? 'Enable platform UI and control-plane operations for this deploy lane'
            : 'Disable platform control-plane access for this deploy lane',
      });
      await completed();
    } catch (cause) {
      const text = message(cause);
      if (/step.?up|MFA|428/i.test(text)) requestStepUp();
      setEnvError(text);
    }
  };
  return (
    <article className="platform-registry-card">
      <header className="platform-registry-card__header">
        <div className="platform-registry-card__identity">
          <span className="platform-registry-mark" aria-hidden="true">
            {platformMark(platform.key)}
          </span>
          <div>
            <p className="eyebrow">{platform.key}</p>
            <h3>{platform.name}</h3>
          </div>
        </div>
        <StatusBadge value={health.data?.status ?? (health.loading ? 'checking' : 'unavailable')} />
      </header>

      <p className="platform-registry-card__description">
        {platform.description || 'No description provided.'}
      </p>

      <dl className="platform-registry-meta">
        <div>
          <dt>Registry</dt>
          <dd>
            <StatusBadge value={platform.status} />
          </dd>
        </div>
        <div>
          <dt>Adapter</dt>
          <dd>
            <code className="registry-code">bas-http-v1</code>
          </dd>
        </div>
      </dl>

      <div className="platform-env-list">
        <span className="platform-env-list__label">Environments</span>
        {platform.environments.length ? (
          <ul className="platform-env-chips">
            {platform.environments.map(({ key, status }) => (
              <li key={key}>
                <span className="platform-env-chip">
                  <span>{key}</span>
                  <StatusBadge value={status} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="muted">None configured</span>
        )}
        <small className="muted">Access is scoped to the deploy host for each lane.</small>
      </div>

      {envError ? <p className="form-error">{envError}</p> : null}

      {manage ? (
        <footer className="platform-registry-card__actions">
          <button className="button secondary" type="button" onClick={edit}>
            Edit details
          </button>
          <button className="button secondary" type="button" onClick={rotateCredentials}>
            Rotate credentials
          </button>
          {production && production.status !== 'ACTIVE' ? (
            <button className="button primary" type="button" onClick={() => void setEnv('ACTIVE')}>
              Enable production
            </button>
          ) : null}
          {production?.status === 'ACTIVE' &&
          (platform.key === 'pepsa-order' || platform.key === 'pepsa-payment') ? (
            <button className="button danger" type="button" onClick={() => void setEnv('DISABLED')}>
              Disable production
            </button>
          ) : null}
        </footer>
      ) : null}
    </article>
  );
}

function ModalForm({
  title,
  eyebrow,
  description,
  close,
  submit,
  children,
}: {
  title: string;
  eyebrow: string;
  description?: string;
  close(): void;
  submit(event: FormEvent<HTMLFormElement>): void;
  children: ReactNode;
}) {
  return (
    <div className="modal-backdrop" role="presentation" onClick={close}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={submit}
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h2>{title}</h2>
            {description ? <p className="modal-description">{description}</p> : null}
          </div>
          <button type="button" className="icon-control" onClick={close}>
            ×
          </button>
        </header>
        {children}
      </form>
    </div>
  );
}

function CreatePlatform({ close, completed }: { close(): void; completed(): Promise<void> }) {
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    try {
      await api.createPlatform({
        key: String(form.get('key')),
        name: String(form.get('name')),
        description: String(form.get('description') || ''),
        adapterType: String(form.get('adapterType')),
        reason: String(form.get('reason')),
      });
      close();
      await completed();
    } catch (cause) {
      setError(message(cause));
    }
  };
  return (
    <ModalForm
      title="Register platform"
      eyebrow="Platform registry"
      description="Creates a registry entry and staging environment. Production access is enabled separately after credentials are configured."
      close={close}
      submit={submit}
    >
      {error && <div className="form-error">{error}</div>}
      <label>
        Platform key
        <input name="key" pattern="[a-z0-9-]+" placeholder="business-as-a-service" required />
        <small>Lowercase letters, numbers, and hyphens only.</small>
      </label>
      <label>
        Display name
        <input name="name" required />
      </label>
      <label>
        Description
        <textarea name="description" placeholder="What this product does in the admin." />
      </label>
      <label>
        Adapter type
        <input name="adapterType" defaultValue="bas-http-v1" required />
      </label>
      <label>
        Business reason
        <textarea name="reason" minLength={8} required placeholder="Why this platform is being registered." />
      </label>
      <footer>
        <button type="button" className="button secondary" onClick={close}>
          Cancel
        </button>
        <button className="button primary">Register platform</button>
      </footer>
    </ModalForm>
  );
}

function EditPlatform({
  platform,
  close,
  completed,
}: {
  platform: Platform;
  close(): void;
  completed(): Promise<void>;
}) {
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    try {
      await api.updatePlatform(platform.id, {
        name: String(form.get('name')),
        description: String(form.get('description') || ''),
        status: String(form.get('status')),
        reason: String(form.get('reason')),
      });
      close();
      await completed();
    } catch (cause) {
      setError(message(cause));
    }
  };
  return (
    <ModalForm
      title={`Edit ${platform.name}`}
      eyebrow="Platform registry"
      description="Updates display metadata and registry status. Environment toggles stay on the platform card."
      close={close}
      submit={submit}
    >
      {error && <div className="form-error">{error}</div>}
      <label>
        Display name
        <input name="name" defaultValue={platform.name} required />
      </label>
      <label>
        Description
        <textarea name="description" defaultValue={platform.description} />
      </label>
      <label>
        Registry status
        <select name="status" defaultValue={platform.status}>
          <option>ACTIVE</option>
          <option>DEGRADED</option>
          <option>DISABLED</option>
        </select>
      </label>
      <label>
        Business reason
        <textarea name="reason" minLength={8} required />
      </label>
      <footer>
        <button type="button" className="button secondary" onClick={close}>
          Cancel
        </button>
        <button className="button primary">Save changes</button>
      </footer>
    </ModalForm>
  );
}

function RotateCredentials({
  platform,
  close,
  completed,
}: {
  platform: Platform;
  close(): void;
  completed(): Promise<void>;
}) {
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    try {
      await api.rotatePlatformCredentials(platform.id, {
        configurationReference: String(form.get('configurationReference')),
        approvalId: String(form.get('approvalId')),
        reason: String(form.get('reason')),
      });
      close();
      await completed();
    } catch (cause) {
      setError(message(cause));
    }
  };
  return (
    <ModalForm
      title={`Rotate credentials · ${platform.name}`}
      eyebrow="Dual-control operation"
      description="Point the platform at a new secret-manager reference. An approved request is required — raw credentials are never accepted."
      close={close}
      submit={submit}
    >
      {error && <div className="form-error">{error}</div>}
      <p className="muted">
        Create and obtain approval for action <code>platform.credentials.rotate</code> with a payload
        containing this exact secret reference.
      </p>
      <label>
        New secret-manager reference
        <input
          name="configurationReference"
          placeholder="vault://admin/platforms/bas"
          pattern="^(vault|aws-sm|gcp-sm|azure-kv)://.*"
          required
        />
      </label>
      <label>
        Approved request ID
        <input name="approvalId" type="text" required />
      </label>
      <label>
        Business reason
        <textarea name="reason" minLength={8} required />
      </label>
      <footer>
        <button type="button" className="button secondary" onClick={close}>
          Cancel
        </button>
        <button className="button primary">Rotate reference</button>
      </footer>
    </ModalForm>
  );
}