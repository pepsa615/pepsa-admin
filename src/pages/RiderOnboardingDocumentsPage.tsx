import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { Page } from '../components/Page.js';
import { StepUpDialog } from '../components/StepUpDialog.js';
import { WordDocumentEditor } from '../components/WordDocumentEditor.js';
import { EmptyState, ErrorState, LoadingState } from '../components/States.js';
import { ConfirmDialog, PageTabs, SectionCard } from '../components/ui.js';
import { api } from '../core/api.js';
import { useAsync } from '../core/useAsync.js';
import { INDEMNITY_HTML, INDEMNITY_TITLE } from '../content/indemnity.js';
import { PRIVACY_HTML, PRIVACY_TITLE } from '../content/privacy.js';

const PLATFORM = 'rider';

type DocumentKey = 'PRIVACY' | 'INDEMNITY' | 'TERMS' | 'SLIDDERS';

type OnboardingDocument = {
  key: DocumentKey;
  title: string;
  bodyHtml: string;
  slidesJson?: { list?: Array<{ title: string; message: string; image: string }> } | null;
  updatedBy?: string | null;
  updatedAt?: string;
};

const TABS: Array<{ id: DocumentKey; label: string }> = [
  { id: 'PRIVACY', label: 'Privacy policy' },
  { id: 'INDEMNITY', label: 'Indemnity' },
  { id: 'TERMS', label: 'Terms' },
  { id: 'SLIDDERS', label: 'Welcome slides' },
];

function unwrapDocuments(value: unknown): OnboardingDocument[] {
  if (Array.isArray(value)) return value as OnboardingDocument[];
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data as OnboardingDocument[];
  }
  return [];
}

function unwrapDocument(value: unknown): OnboardingDocument | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const candidate = (
    record.data && typeof record.data === 'object' ? record.data : record
  ) as OnboardingDocument;
  return candidate?.key ? candidate : null;
}

export function RiderOnboardingDocumentsPage() {
  const auth = useAuth();
  const canManage = auth.can('rider.onboarding.manage');
  const list = useAsync(
    () => api.operation<unknown>(PLATFORM, 'onboarding-documents-list'),
    [],
  );
  const documents = useMemo(() => unwrapDocuments(list.data), [list.data]);
  const [activeKey, setActiveKey] = useState<DocumentKey>('PRIVACY');
  const [title, setTitle] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');
  const [slidesText, setSlidesText] = useState('[]');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [stepUp, setStepUp] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);

  const selected = documents.find((doc) => doc.key === activeKey) ?? null;

  useEffect(() => {
    if (!selected) return;
    setTitle(selected.title ?? '');
    setBodyHtml(selected.bodyHtml ?? '');
    setSlidesText(JSON.stringify(selected.slidesJson?.list ?? [], null, 2));
    setMessage('');
    setError('');
  }, [selected?.key, selected?.updatedAt]);

  const save = async (reason: string) => {
    if (!canManage) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      let slidesJson: OnboardingDocument['slidesJson'] | undefined;
      if (activeKey === 'SLIDDERS') {
        const parsed = JSON.parse(slidesText) as unknown;
        if (!Array.isArray(parsed)) throw new Error('Slides must be a JSON array');
        slidesJson = {
          list: parsed as Array<{ title: string; message: string; image: string }>,
        };
      }

      const saved = await api.mutate<unknown>(PLATFORM, 'onboarding-document-save', reason.trim(), {
        documentKey: activeKey,
        title: title.trim(),
        bodyHtml: activeKey === 'SLIDDERS' ? '' : bodyHtml,
        slidesJson,
      });
      const doc = unwrapDocument(saved);
      setMessage(
        doc
          ? `“${doc.title}” is live in the Rider onboarding flow.`
          : 'Document saved and published to Rider onboarding.',
      );
      setConfirmSave(false);
      await list.reload({ soft: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save document');
      throw err;
    } finally {
      setSaving(false);
    }
  };

  const applyTemplate = () => {
    if (activeKey === 'SLIDDERS') {
      setSlidesText(
        JSON.stringify(
          [
            {
              title: 'Welcome to Pepsa Dispatch',
              message: 'Accept deliveries, navigate efficiently, and get paid securely.',
              image: 'https://pepsabas.pepsa.co/logo.png',
            },
            {
              title: 'Stay in control',
              message: 'Go online when ready, manage orders, and track your earnings.',
              image: 'https://pepsabas.pepsa.co/logo.png',
            },
            {
              title: 'Secure onboarding',
              message: 'Confirm your details, set your PIN, and complete verification.',
              image: 'https://pepsabas.pepsa.co/logo.png',
            },
          ],
          null,
          2,
        ),
      );
      setTitle('Welcome slides');
      return;
    }
    if (activeKey === 'PRIVACY') {
      setTitle(PRIVACY_TITLE);
      setBodyHtml(PRIVACY_HTML);
      return;
    }
    if (activeKey === 'INDEMNITY') {
      setTitle(INDEMNITY_TITLE);
      setBodyHtml(INDEMNITY_HTML);
      return;
    }
    setTitle('Terms and Condition');
    setBodyHtml(
      '<h2>Pepsa Rider Terms of Operation</h2><p><strong>Effective Date:</strong> Update this template.</p><ol><li>Keep credentials confidential.</li><li>Follow traffic and safety laws.</li></ol>',
    );
  };

  const activeTab = TABS.find((tab) => tab.id === activeKey);

  return (
    <Page
      eyebrow="Rider · Onboarding"
      title="Onboarding documents"
      description="Legal copy and welcome slides shown in the Rider app during signup. Saving publishes immediately — riders see changes on their next onboarding screen."
      action={
        <button className="button secondary" type="button" onClick={() => setStepUp(true)}>
          Verify MFA
        </button>
      }
    >
      {message ? (
        <p className="banner success" role="status">
          {message}
        </p>
      ) : null}
      {error && !confirmSave ? <p className="banner danger">{error}</p> : null}

      {list.loading ? (
        <LoadingState label="Loading documents" />
      ) : list.error ? (
        <ErrorState error={list.error} retry={list.reload} />
      ) : !documents.length ? (
        <EmptyState
          title="No onboarding documents"
          description="The Rider backend has not seeded onboarding templates yet. Once seeded, you can edit content here."
        />
      ) : (
        <SectionCard
          title={activeTab?.label ?? 'Document'}
          description="Switch tabs to edit each document. Use Load template for starter legal copy."
          action={
            selected?.updatedAt ? (
              <small className="muted">
                Updated {new Date(selected.updatedAt).toLocaleString()}
                {selected.updatedBy ? ` · ${selected.updatedBy}` : ''}
              </small>
            ) : null
          }
        >
          <PageTabs
            items={TABS.map((tab) => ({
              ...tab,
              active: tab.id === activeKey,
              onSelect: () => setActiveKey(tab.id),
            }))}
          />

          <label className="stack-field">
            <span>Title</span>
            <input
              value={title}
              disabled={!canManage || saving}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          {activeKey === 'SLIDDERS' ? (
            <label className="stack-field">
              <span>Slides (JSON)</span>
              <textarea
                className="word-slides-json"
                value={slidesText}
                disabled={!canManage || saving}
                onChange={(event) => setSlidesText(event.target.value)}
                rows={16}
              />
            </label>
          ) : (
            <WordDocumentEditor
              value={bodyHtml}
              onChange={setBodyHtml}
              disabled={!canManage || saving}
            />
          )}

          <div className="inline-actions" style={{ marginTop: 16 }}>
            <button
              type="button"
              className="button secondary"
              disabled={!canManage || saving}
              onClick={applyTemplate}
            >
              Load template
            </button>
            <button
              type="button"
              className="button primary"
              disabled={!canManage || saving || !title.trim()}
              onClick={() => setConfirmSave(true)}
            >
              {saving ? 'Saving…' : 'Save & publish'}
            </button>
          </div>
        </SectionCard>
      )}

      {confirmSave ? (
        <ConfirmDialog
          open
          title="Save & publish"
          description={`Publish changes to “${title.trim()}” in the Rider app. This is immediate and audited.`}
          confirmLabel="Save & publish"
          busy={saving}
          error={error}
          onClose={() => {
            setConfirmSave(false);
            setError('');
          }}
          onConfirm={(reason) => save(reason)}
        />
      ) : null}

      {stepUp ? <StepUpDialog close={() => setStepUp(false)} /> : null}
    </Page>
  );
}