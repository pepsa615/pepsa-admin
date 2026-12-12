import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../app/AuthContext.js';
import { StepUpDialog } from '../components/StepUpDialog.js';
import { Page } from '../components/Page.js';
import { BreakdownPieChart, ComparisonBarChart } from '../components/Charts.js';
import { DataTable, type DataTableColumn } from '../components/DataTable.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { ConfirmDialog, Metric, SectionCard } from '../components/ui.js';
import { api, ApiError, type BasOverview } from '../core/api.js';
import { AnalyticsCard } from '../components/Analytics.js';
import { formatDate, formatMoney } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';

function useDebouncedValue<T>(value: T, delayMs = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function businessesQuery(search: string) {
  const trimmed = search.trim();
  if (!trimmed) return '';
  return `?${new URLSearchParams({ q: trimmed })}`;
}

const platformRetryDelayMs = 600;
const platformRetryAttempts = 3;

function isTransientPlatformError(cause: unknown) {
  if (!(cause instanceof ApiError)) return false;
  if (cause.code === 'PLATFORM_UNAVAILABLE' || cause.code === 'PLATFORM_CIRCUIT_OPEN') {
    return true;
  }
  return cause.status >= 500;
}

async function withPlatformUnavailableRetry<T>(loader: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < platformRetryAttempts; attempt += 1) {
    try {
      return await loader();
    } catch (cause) {
      lastError = cause;
      if (!isTransientPlatformError(cause) || attempt + 1 >= platformRetryAttempts) {
        throw cause;
      }
      await new Promise((resolve) =>
        window.setTimeout(resolve, platformRetryDelayMs * (attempt + 1)),
      );
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Platform request failed');
}

const csvCell = (value: string | number) => {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

function exportCsv(filename: string, headings: string[], rows: Array<Array<string | number>>) {
  const content = [headings, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function findBusinessById(businessId: string) {
  const list = await withPlatformUnavailableRetry(() =>
    api.operation<Business[]>('business-as-a-service', 'businesses', '?limit=100'),
  );
  const business = list.find(({ id }) => id === businessId);
  if (!business) {
    throw new Error(
      'This business is not in the latest businesses list (no get-by-id API). Open it from the directory or adjust filters.',
    );
  }
  return business;
}

async function findOrderById(orderId: string) {
  const list = await withPlatformUnavailableRetry(() =>
    api.operation<Order[]>('business-as-a-service', 'orders', '?limit=100'),
  );
  const order = list.find(({ id }) => id === orderId);
  if (!order) {
    throw new Error(
      'This order is not in the latest orders list (no get-by-id API). Lists are capped at 100 rows.',
    );
  }
  return order;
}

async function findTransactionById(transactionId: string) {
  const list = await withPlatformUnavailableRetry(() =>
    api.operation<Transaction[]>('business-as-a-service', 'transactions'),
  );
  const transaction = list.find(({ id }) => id === transactionId);
  if (!transaction) {
    throw new Error(
      'This transaction is not in the latest transactions list (no get-by-id API). Lists are capped at 100 rows.',
    );
  }
  return transaction;
}

function createdInRange(createdAt: string, from: string, to: string) {
  const timestamp = new Date(createdAt).getTime();
  if (Number.isNaN(timestamp)) return false;
  if (from) {
    const start = new Date(from).getTime();
    if (!Number.isNaN(start) && timestamp < start) return false;
  }
  if (to) {
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    const endMs = end.getTime();
    if (!Number.isNaN(endMs) && timestamp > endMs) return false;
  }
  return true;
}

interface Business {
  id: string;
  name: string;
  legalName?: string;
  businessType?: string;
  rcNumber?: string;
  intendedUseCase?: string;
  email: string;
  phone?: string;
  website?: string;
  status: string;
  statusReason?: string;
  reviewedAt?: string;
  environment: string;
  apiAccessStatus: string;
  rateLimitTier: string;
  paymentMethod?: string;
  deliveryType?: string;
  externalAccountUserId?: string;
  createdAt: string;
  updatedAt: string;
  directors: Array<{
    id: string;
    name: string;
    phone: string;
    email: string;
    idNumber: string;
  }>;
  storedAssets: Array<{
    id: string;
    directorId?: string;
    kind: string;
    filename?: string;
    mimeType: string;
    byteSize: number;
    retentionExpiresAt?: string;
    legalHoldAt?: string;
    legalHoldReason?: string;
    createdAt: string;
  }>;
}
interface BusinessDocument {
  id: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  contentBase64: string;
}
interface Order {
  id: string;
  businessId?: string;
  clientReferenceId: string;
  publicTrackingCode: string;
  status: string;
  deliveryType: string;
  quotedAmount: string;
  currency: string;
  createdAt: string;
  updatedAt?: string;
  business: { name: string };
  assets: Array<{
    id: string;
    filename?: string;
    retentionExpiresAt?: string;
    legalHoldAt?: string;
    legalHoldReason?: string;
  }>;
}
interface Wallet {
  id: string;
  businessId?: string;
  status: string;
  environment: string;
  currency: string;
  currentBalance: string;
  reservedBalance: string;
  updatedAt: string;
  business: { name: string; email: string };
}
interface PricingVersion {
  id: string;
  scope: string;
  version: number;
  status: string;
  currency: string;
  minimumDeliveryPrice?: string;
  activatedAt?: string;
  createdAt: string;
  recordType?: 'VERSION' | 'OVERRIDE';
  perKmRate?: string;
  profile?: { name: string; business: { id: string; name: string } };
}
interface PricingWorkbookReport {
  valid: boolean;
  summary: {
    stateCount: number;
    enabledRateCount: number;
    ignoredDisabledRateCount: number;
    discountTierCount: number;
    interstateRouteCount: number;
    interstateWeightBandCount: number;
    ignoredDisabledInterstateBandCount: number;
  };
  issues: Array<{
    severity: 'ERROR' | 'WARNING';
    code: string;
    sheet: string;
    row?: number;
    message: string;
  }>;
}
interface PricingWorkbookExport {
  filename: string;
  fileBase64: string;
  versionId: string;
  version: number;
  status: string;
}
interface Transaction {
  id: string;
  type: string;
  category: string;
  status: string;
  amount: string;
  currency: string;
  referenceId?: string;
  correlationId?: string;
  createdAt: string;
  environment: string;
  business: { id?: string; name: string };
}
interface Invoice {
  id: string;
  periodStart: string;
  periodEnd: string;
  dueAt: string;
  currency: string;
  subtotal: string;
  paidAmount: string;
  status: string;
  billingCycle: string;
  createdAt: string;
  environment: string;
  business: { name: string };
}
interface ApiKeyRecord {
  id: string;
  publicKey: string;
  environment: string;
  status: string;
  expiresAt?: string;
  lastUsedAt?: string;
  scheduledRotationAt?: string;
  createdAt: string;
  business: { name: string };
}
interface WebhookEndpoint {
  id: string;
  environment: string;
  url: string;
  enabled: boolean;
  eventTypes: string[];
  verifiedAt?: string;
  createdAt: string;
  business: { name: string };
}
interface WebhookDelivery {
  id: string;
  correlationId: string;
  status: string;
  attempts: number;
  responseStatus?: number;
  failureReason?: string;
  deliveredAt?: string;
  deadLetteredAt?: string;
  createdAt: string;
  endpoint: {
    id: string;
    url: string;
    enabled: boolean;
    environment: string;
    business: { name: string };
  };
}
interface PlatformAudit {
  id: string;
  action: string;
  entity: string;
  entityId?: string;
  requestId?: string;
  createdAt: string;
}

export function BasOverviewPage() {
  const result = useAsync(
    () => api.operation<BasOverview>('business-as-a-service', 'overview'),
    [],
  );
  const data = result.data;
  const attention: Array<{
    to: string;
    title: string;
    detail: string;
    count: number;
    tone: 'warning' | 'danger';
  }> = [];
  if (data?.businesses.pendingReview) {
    attention.push({
      to: '/p/business-as-a-service/businesses',
      title: 'Pending business reviews',
      detail: 'Applications waiting for an approve, reject, or suspend decision',
      count: data.businesses.pendingReview,
      tone: 'warning',
    });
  }
  if (data?.orders.exceptions) {
    attention.push({
      to: '/p/business-as-a-service/orders',
      title: 'Order exceptions',
      detail: 'Fulfillment rows that need investigation across tenants',
      count: data.orders.exceptions,
      tone: 'danger',
    });
  }

  return (
    <Page
      eyebrow="Business as a Service"
      title="BAS overview"
      description={
        data
          ? `Tenant, fulfillment, and wallet posture. Figures generated ${formatDate(data.generatedAt)}.`
          : 'Tenant, fulfillment, and wallet posture for API businesses on Pepsa.'
      }
    >
      {result.loading ? (
        <LoadingState />
      ) : result.error || !data ? (
        <ErrorState error={result.error ?? new Error('No data')} retry={result.reload} />
      ) : (
        <>
          <div className="metric-grid">
            <Metric
              label="Total businesses"
              value={data.businesses.total}
              note={`${data.businesses.pendingReview} pending review`}
            />
            <Metric
              label="Total orders"
              value={data.orders.total}
              note={`${data.orders.active} active now`}
            />
            <Metric
              label="Order exceptions"
              value={data.orders.exceptions}
              note="Require investigation"
            />
            <Metric
              label="Wallet balance"
              value={formatMoney(data.finance.walletBalance, data.finance.currency)}
              note={`${formatMoney(data.finance.reservedBalance, data.finance.currency)} reserved`}
            />
          </div>
          <div className="analytics-grid">
            <AnalyticsCard title="Order activity" description="Live operational distribution">
              <ComparisonBarChart
                data={[
                  { label: 'Active', value: data.orders.active },
                  { label: 'Exceptions', value: data.orders.exceptions },
                  {
                    label: 'Other',
                    value: Math.max(
                      0,
                      data.orders.total - data.orders.active - data.orders.exceptions,
                    ),
                  },
                ]}
              />
            </AnalyticsCard>
            <AnalyticsCard title="Business review pipeline" description="Share pending vs other states">
              <BreakdownPieChart
                data={[
                  { label: 'Pending review', value: data.businesses.pendingReview },
                  {
                    label: 'Other states',
                    value: Math.max(0, data.businesses.total - data.businesses.pendingReview),
                  },
                ].filter((row) => row.value > 0)}
              />
            </AnalyticsCard>
          </div>
          <div className="content-grid">
            <SectionCard
              eyebrow="Needs attention"
              title="Operator queue"
              description="Open the list to review or investigate."
              action={
                attention.length ? null : (
                  <span className="muted">No pending reviews or exceptions reported</span>
                )
              }
            >
              {attention.length ? (
                <div className="attention-list">
                  {attention.map((item) => (
                    <Link key={item.to + item.title} to={item.to}>
                      <span className={`attention-icon ${item.tone}`}>
                        {item.tone === 'danger' ? '!' : '•'}
                      </span>
                      <div>
                        <strong>{item.title}</strong>
                        <small>{item.detail}</small>
                      </div>
                      <b>{item.count}</b>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="muted">Business and order queues look clear from the latest snapshot.</p>
              )}
            </SectionCard>
            <SectionCard
              eyebrow="Shortcuts"
              title="Common workflows"
              description="Jump to the screens operators use most."
            >
              <div className="attention-list">
                <Link to="/p/business-as-a-service/businesses">
                  <span className="attention-icon warning">→</span>
                  <div>
                    <strong>Businesses</strong>
                    <small>Review tenants, documents, and API access</small>
                  </div>
                </Link>
                <Link to="/p/business-as-a-service/orders">
                  <span className="attention-icon warning">→</span>
                  <div>
                    <strong>Orders</strong>
                    <small>Cross-tenant fulfillment and POD retention</small>
                  </div>
                </Link>
                <Link to="/p/business-as-a-service/finance">
                  <span className="attention-icon warning">→</span>
                  <div>
                    <strong>Finance</strong>
                    <small>Wallet balances and reserved funds</small>
                  </div>
                </Link>
              </div>
            </SectionCard>
          </div>
        </>
      )}
    </Page>
  );
}

export function BusinessesPage() {
  const auth = useAuth();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const result = useAsync(
    () =>
      api.operation<Business[]>(
        'business-as-a-service',
        'businesses',
        businessesQuery(debouncedSearch),
      ),
    [debouncedSearch],
  );
  const [review, setReview] = useState<Business>();
  const [paymentTerms, setPaymentTerms] = useState<Business>();
  const [error, setError] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);
  const [stepUp, setStepUp] = useState(false);
  const submit = async (status: string, reason: string) => {
    if (!review) return;
    try {
      await api.mutate('business-as-a-service', 'businesses-review', reason, {
        businessId: review.id,
        status,
      });
      setReview(undefined);
      await result.reload({ soft: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Review failed');
    }
  };
  const setLegalHold = async (assetId: string, action: 'PLACE' | 'RELEASE', reason: string) => {
    try {
      await api.mutate('business-as-a-service', 'asset-legal-hold', reason, { assetId, action });
      setReview(undefined);
      await result.reload({ soft: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Legal hold operation failed');
    }
  };
  return (
    <Page
      eyebrow="Business as a Service"
      title="Businesses"
      description="Each row is a BAS tenant. Open one to review KYC documents, change status, set payment terms, or manage legal holds on uploads."
      action={
        auth.can('bas.businesses.review') ? (
          <div className="inline-actions">
            <button className="button secondary" onClick={() => setStepUp(true)}>
              Verify MFA
            </button>
            <button
              className="button primary"
              disabled={!selectedIds.size}
              onClick={() => setBulk(true)}
            >
              Review selected ({selectedIds.size})
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="filter-bar">
        <label>
          Search businesses
          <input
            aria-label="Search businesses"
            placeholder="Name, email, phone, or RC number"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      {result.loading ? (
        <LoadingState />
      ) : result.error ? (
        <ErrorState error={result.error} retry={result.reload} />
      ) : !result.data?.length ? (
        <EmptyState
          title={debouncedSearch.trim() ? 'No matching businesses' : 'No businesses'}
          description={
            debouncedSearch.trim()
              ? 'Try another name, email, phone, or RC number.'
              : 'BAS tenants will appear here.'
          }
        />
      ) : (
        <DataTable
          ariaLabel="Businesses"
          rows={result.data}
          rowKey={(business) => business.id}
          emptyTitle={debouncedSearch.trim() ? 'No matching businesses' : 'No businesses'}
          emptyDescription={
            debouncedSearch.trim()
              ? 'Try another name, email, phone, or RC number.'
              : 'BAS tenants will appear here.'
          }
          columns={[
            {
              header: <span className="sr-only">Select</span>,
              key: 'select',
              cell: (business) => (
                <input
                  type="checkbox"
                  aria-label={`Select ${business.name}`}
                  checked={selectedIds.has(business.id)}
                  onChange={(event) =>
                    setSelectedIds((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(business.id);
                      else next.delete(business.id);
                      return next;
                    })
                  }
                />
              ),
            },
            {
              header: 'Business',
              cell: (business) => (
                <>
                  <Link
                    className="text-link"
                    to={`/p/business-as-a-service/businesses/${business.id}`}
                  >
                    <strong>{business.name}</strong>
                  </Link>
                  <small>{business.email}</small>
                </>
              ),
            },
            {
              header: 'Status',
              cell: (business) => <StatusBadge value={business.status} />,
            },
            {
              header: 'Payment',
              cell: (business) => <StatusBadge value={business.paymentMethod ?? 'INSTANT'} />,
            },
            {
              header: 'Active context',
              cell: (business) => business.environment,
            },
            {
              header: 'API access',
              cell: (business) => <StatusBadge value={business.apiAccessStatus} />,
            },
            {
              header: 'Joined',
              cell: (business) => formatDate(business.createdAt),
            },
            {
              header: '',
              key: 'actions',
              cell: (business) => (
                <div className="inline-actions">
                  <Link
                    className="text-link"
                    to={`/p/business-as-a-service/businesses/${business.id}`}
                  >
                    Details
                  </Link>
                  <button className="text-link" type="button" onClick={() => setReview(business)}>
                    Review
                  </button>
                </div>
              ),
            },
          ]}
        />
      )}
      {review && (
        <ReviewDialog
          business={review}
          error={error}
          close={() => {
            setReview(undefined);
            setError('');
          }}
          submit={submit}
          canReview={auth.can('bas.businesses.review')}
          canManageLegalHold={auth.can('bas.assets.legal-hold')}
          setLegalHold={setLegalHold}
          openPaymentTerms={() => {
            setPaymentTerms(review);
            setReview(undefined);
            setError('');
          }}
        />
      )}
      {paymentTerms && (
        <PaymentTermsDialog
          business={paymentTerms}
          close={() => setPaymentTerms(undefined)}
          completed={async () => {
            setPaymentTerms(undefined);
            await result.reload({ soft: true });
          }}
        />
      )}
      {bulk && (
        <BulkReviewDialog
          businesses={result.data?.filter(({ id }) => selectedIds.has(id)) ?? []}
          close={() => setBulk(false)}
          completed={async () => {
            setBulk(false);
            setSelectedIds(new Set());
            await result.reload({ soft: true });
          }}
        />
      )}
      {stepUp && <StepUpDialog close={() => setStepUp(false)} />}
    </Page>
  );
}

function BulkReviewDialog({
  businesses,
  close,
  completed,
}: {
  businesses: Business[];
  close(): void;
  completed(): Promise<void>;
}) {
  const [status, setStatus] = useState('APPROVED');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<{
    canExecute: boolean;
    items: Array<{
      businessId: string;
      name?: string;
      from?: string;
      to: string;
      valid: boolean;
      issue?: string;
    }>;
    compensation: string;
  }>();
  const [error, setError] = useState('');
  const payload = () => ({ items: businesses.map(({ id }) => ({ businessId: id, status })) });
  const loadPreview = async () => {
    try {
      setPreview(
        await api.mutate(
          'business-as-a-service',
          'businesses-bulk-review-preview',
          reason,
          payload(),
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Preview failed');
    }
  };
  const execute = async () => {
    try {
      await api.mutate('business-as-a-service', 'businesses-bulk-review', reason, payload());
      await completed();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Bulk review failed');
    }
  };
  return (
    <div className="modal-backdrop">
      <div
        className="modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label="Bulk business review"
      >
        <header>
          <div>
            <p className="eyebrow">Preview required</p>
            <h2>Review {businesses.length} businesses</h2>
          </div>
          <button className="icon-control" onClick={close}>
            ×
          </button>
        </header>
        {error && <div className="form-error">{error}</div>}
        <label>
          Target status
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPreview(undefined);
            }}
          >
            <option>APPROVED</option>
            <option>UNDER_REVIEW</option>
            <option>REJECTED</option>
            <option>SUSPENDED</option>
          </select>
        </label>
        <label>
          Business reason
          <textarea
            minLength={8}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setPreview(undefined);
            }}
            required
          />
        </label>
        {preview && (
          <div className="bulk-preview">
            <strong>
              {preview.canExecute ? 'Ready to execute' : 'Resolve invalid transitions'}
            </strong>
            {preview.items.map((item) => (
              <p key={item.businessId}>
                <StatusBadge value={item.valid ? 'valid' : 'invalid'} />{' '}
                {item.name ?? item.businessId}: {item.from ?? 'missing'} → {item.to} {item.issue}
              </p>
            ))}
            <small>{preview.compensation}</small>
          </div>
        )}
        <footer>
          {preview?.canExecute ? (
            <button className="button danger" onClick={() => void execute()}>
              Confirm queued review
            </button>
          ) : (
            <button
              className="button primary"
              disabled={reason.trim().length < 8}
              onClick={() => void loadPreview()}
            >
              Preview changes
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

function ReviewDialog({
  business,
  error,
  close,
  submit,
  canReview,
  canManageLegalHold,
  setLegalHold,
  openPaymentTerms,
}: {
  business: Business;
  error: string;
  close(): void;
  submit(status: string, reason: string): Promise<void>;
  canReview: boolean;
  canManageLegalHold: boolean;
  setLegalHold(assetId: string, action: 'PLACE' | 'RELEASE', reason: string): Promise<void>;
  openPaymentTerms(): void;
}) {
  const navigate = useNavigate();
  const transitions: Record<string, string[]> = {
    PENDING: ['UNDER_REVIEW', 'REJECTED'],
    UNDER_REVIEW: ['APPROVED', 'REJECTED'],
    APPROVED: ['SUSPENDED'],
    REJECTED: ['UNDER_REVIEW'],
    SUSPENDED: ['APPROVED'],
  };
  const availableStatuses = transitions[business.status] ?? [];
  const [status, setStatus] = useState(availableStatuses[0] ?? business.status);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [document, setDocument] = useState<BusinessDocument>();
  const [documentError, setDocumentError] = useState('');
  const [loadingDocumentId, setLoadingDocumentId] = useState('');
  const [legalHoldAssetId, setLegalHoldAssetId] = useState('');
  const [legalHoldPrompt, setLegalHoldPrompt] = useState<Business['storedAssets'][number]>();
  const applyLegalHold = async (reason: string) => {
    if (!legalHoldPrompt) return;
    const action = legalHoldPrompt.legalHoldAt ? 'RELEASE' : 'PLACE';
    setLegalHoldAssetId(legalHoldPrompt.id);
    setDocumentError('');
    await setLegalHold(legalHoldPrompt.id, action, reason).finally(() => {
      setLegalHoldAssetId('');
      setLegalHoldPrompt(undefined);
    });
  };
  const openDocument = async (assetId: string) => {
    setLoadingDocumentId(assetId);
    setDocumentError('');
    try {
      setDocument(
        await api.operation<BusinessDocument>(
          'business-as-a-service',
          'business-document',
          `?assetId=${encodeURIComponent(assetId)}`,
        ),
      );
    } catch (cause) {
      setDocumentError(cause instanceof Error ? cause.message : 'Document could not be opened');
    } finally {
      setLoadingDocumentId('');
    }
  };
  const documentSource = document
    ? `data:${document.mimeType};base64,${document.contentBase64}`
    : undefined;
  return (
    <>
    <div className="modal-backdrop">
      <form
        className="modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label="Review business"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          void submit(status, reason).finally(() => setBusy(false));
        }}
      >
        <header>
          <div>
            <p className="eyebrow">Business profile</p>
            <h2>{business.name}</h2>
          </div>
          <button type="button" className="icon-control" onClick={close}>
            ×
          </button>
        </header>
        {error && <div className="form-error">{error}</div>}
        <section className="review-section">
          <div className="review-section-heading">
            <div>
              <p className="eyebrow">Application</p>
              <h3>Company information</h3>
            </div>
            <StatusBadge value={business.status} />
          </div>
          <dl className="review-details">
            <div>
              <dt>Legal name</dt>
              <dd>{business.legalName ?? business.name}</dd>
            </div>
            <div>
              <dt>Business type</dt>
              <dd>{business.businessType?.replaceAll('_', ' ') ?? '—'}</dd>
            </div>
            <div>
              <dt>Registration number</dt>
              <dd>{business.rcNumber ?? '—'}</dd>
            </div>
            <div>
              <dt>Contact</dt>
              <dd>{business.email}</dd>
              <dd>{business.phone ?? '—'}</dd>
            </div>
            <div>
              <dt>User-selected context</dt>
              <dd>{business.environment}</dd>
            </div>
            <div>
              <dt>Payment method</dt>
              <dd>{business.paymentMethod ?? 'INSTANT'} (prepaid default when unset)</dd>
            </div>
            <div>
              <dt>Submitted</dt>
              <dd>{formatDate(business.createdAt)}</dd>
            </div>
          </dl>
          {business.intendedUseCase && <p>{business.intendedUseCase}</p>}
        </section>
        <section className="review-section">
          <p className="eyebrow">Identity</p>
          <h3>Directors</h3>
          <div className="director-list">
            {business.directors.map((director) => (
              <article key={director.id}>
                <strong>{director.name}</strong>
                <span>{director.email}</span>
                <span>{director.phone}</span>
                <small>ID ending {director.idNumber}</small>
              </article>
            ))}
          </div>
        </section>
        <section className="review-section">
          <p className="eyebrow">Evidence</p>
          <h3>Uploaded documents</h3>
          {documentError && <div className="form-error">{documentError}</div>}
          <div className="document-list">
            {business.storedAssets.map((asset) => (
              <article key={asset.id}>
                <div>
                  <strong>{asset.kind.replaceAll('_', ' ')}</strong>
                  <small>
                    {asset.filename ?? 'Uploaded document'} · {Math.ceil(asset.byteSize / 1024)} KB
                  </small>
                  <small>
                    {asset.legalHoldAt
                      ? `Legal hold since ${formatDate(asset.legalHoldAt)}`
                      : asset.retentionExpiresAt
                        ? `Retained until ${formatDate(asset.retentionExpiresAt)}`
                        : 'No automated expiry'}
                  </small>
                </div>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="text-link"
                    disabled={Boolean(loadingDocumentId)}
                    onClick={() => void openDocument(asset.id)}
                  >
                    {loadingDocumentId === asset.id ? 'Opening…' : 'View'}
                  </button>
                  {canManageLegalHold && (
                    <button
                      type="button"
                      className="text-link"
                      disabled={Boolean(legalHoldAssetId)}
                      onClick={() => {
                        setDocumentError('');
                        setLegalHoldPrompt(asset);
                      }}
                    >
                      {legalHoldAssetId === asset.id
                        ? 'Applying…'
                        : asset.legalHoldAt
                          ? 'Release hold'
                          : 'Place hold'}
                    </button>
                  )}
                </div>
              </article>
            ))}
            {!business.storedAssets.length && <p>No uploaded documents were found.</p>}
          </div>
          {document && documentSource && (
            <div className="document-preview">
              <header>
                <strong>{document.filename}</strong>
                <div className="inline-actions">
                  <a className="text-link" href={documentSource} download={document.filename}>
                    Download
                  </a>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setDocument(undefined)}
                  >
                    Close preview
                  </button>
                </div>
              </header>
              {document.mimeType.startsWith('image/') ? (
                <img src={documentSource} alt={document.filename} />
              ) : (
                <iframe
                  title={document.filename}
                  src={documentSource}
                  sandbox="allow-same-origin"
                />
              )}
            </div>
          )}
        </section>
        {canReview && availableStatuses.length > 0 && (
          <>
            <label>
              Decision
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                {availableStatuses.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Decision reason
              <textarea
                minLength={8}
                required
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <p className="risk-note">
              This decision is enforced in BAS and recorded in both audit trails.
            </p>
          </>
        )}
        <footer>
          <button
            type="button"
            className="button secondary"
            onClick={() => navigate(`/p/business-as-a-service/pricing?businessId=${business.id}`)}
          >
            View pricing
          </button>
          {canReview && (
            <button type="button" className="button secondary" onClick={openPaymentTerms}>
              Payment terms
            </button>
          )}
          <button type="button" className="button secondary" onClick={close}>
            Close
          </button>
          {canReview && availableStatuses.length > 0 && (
            <button className="button danger" disabled={busy}>
              {busy ? 'Applying…' : 'Confirm decision'}
            </button>
          )}
        </footer>
      </form>
    </div>
    <ConfirmDialog
      open={Boolean(legalHoldPrompt)}
      title={
        legalHoldPrompt?.legalHoldAt ? 'Release document legal hold' : 'Place document legal hold'
      }
      description={
        legalHoldPrompt?.legalHoldAt
          ? 'Releasing a hold allows normal retention rules to apply again. This is recorded in the audit trail.'
          : 'A legal hold pauses automated deletion for this upload. Provide a clear business reason.'
      }
      danger={!legalHoldPrompt?.legalHoldAt}
      confirmLabel={legalHoldPrompt?.legalHoldAt ? 'Release hold' : 'Place hold'}
      busy={Boolean(legalHoldAssetId)}
      error={documentError}
      onClose={() => setLegalHoldPrompt(undefined)}
      onConfirm={(reason) => applyLegalHold(reason)}
    />
    </>
  );
}

function PaymentTermsDialog({
  business,
  close,
  completed,
}: {
  business: Business;
  close(): void;
  completed(): Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'INSTANT' | 'POSTPAID'>(
    business.paymentMethod === 'POSTPAID' ? 'POSTPAID' : 'INSTANT',
  );
  const [creditLimit, setCreditLimit] = useState('');
  const [billingCycle, setBillingCycle] = useState<'WEEKLY' | 'MONTHLY' | 'CUSTOM'>('MONTHLY');
  const [paymentTermsDays, setPaymentTermsDays] = useState('30');
  const postpaidReady =
    paymentMethod === 'INSTANT' ||
    (creditLimit.trim() !== '' && Number(creditLimit) >= 0 && !Number.isNaN(Number(creditLimit)));
  return (
    <div className="modal-backdrop">
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Set business payment terms"
        onSubmit={(event) => {
          event.preventDefault();
          if (!postpaidReady) {
            setError('creditLimit is required when enabling POSTPAID');
            return;
          }
          setBusy(true);
          setError('');
          const payload: Record<string, unknown> = {
            businessId: business.id,
            paymentMethod,
          };
          if (paymentMethod === 'POSTPAID') {
            payload.creditLimit = Number(creditLimit);
            payload.billingCycle = billingCycle;
            const days = Number(paymentTermsDays);
            if (days > 0) payload.paymentTermsDays = days;
          }
          void api
            .mutate('business-as-a-service', 'businesses-payment-terms', reason, payload)
            .then(completed)
            .catch((cause) =>
              setError(cause instanceof Error ? cause.message : 'Payment terms update failed'),
            )
            .finally(() => setBusy(false));
        }}
      >
        <header>
          <div>
            <p className="eyebrow">Payment terms</p>
            <h2>{business.name}</h2>
          </div>
          <button type="button" className="icon-control" onClick={close}>
            ×
          </button>
        </header>
        {error && <div className="form-error">{error}</div>}
        <p className="risk-note">
          Prepaid (INSTANT) is the default. Postpaid requires admin enablement; order confirm posts
          BAS liability only and skips pepsa-payment debit until invoice settlement.
        </p>
        <label>
          Payment method
          <select
            value={paymentMethod}
            onChange={(event) => setPaymentMethod(event.target.value as 'INSTANT' | 'POSTPAID')}
          >
            <option value="INSTANT">INSTANT (prepaid)</option>
            <option value="POSTPAID">POSTPAID (admin credit)</option>
          </select>
        </label>
        {paymentMethod === 'POSTPAID' && (
          <>
            <label>
              Credit limit (NGN)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={creditLimit}
                onChange={(event) => setCreditLimit(event.target.value)}
              />
            </label>
            <label>
              Billing cycle
              <select
                value={billingCycle}
                onChange={(event) =>
                  setBillingCycle(event.target.value as 'WEEKLY' | 'MONTHLY' | 'CUSTOM')
                }
              >
                <option value="WEEKLY">WEEKLY</option>
                <option value="MONTHLY">MONTHLY</option>
                <option value="CUSTOM">CUSTOM</option>
              </select>
            </label>
            <label>
              Payment terms (days)
              <input
                type="number"
                min="1"
                max="365"
                value={paymentTermsDays}
                onChange={(event) => setPaymentTermsDays(event.target.value)}
              />
            </label>
          </>
        )}
        <label>
          Business reason
          <textarea
            minLength={8}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <footer>
          <button type="button" className="button secondary" onClick={close}>
            Cancel
          </button>
          <button
            className="button danger"
            disabled={busy || reason.trim().length < 8 || !postpaidReady}
          >
            {busy ? 'Saving…' : 'Save payment terms'}
          </button>
        </footer>
      </form>
    </div>
  );
}

export function BusinessDetailPage() {
  const { businessId = '' } = useParams();
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');
  const businessResult = useAsync(
    () => (businessId ? findBusinessById(businessId) : Promise.reject(new Error('Missing business id'))),
    [businessId],
  );
  const relatedResult = useAsync(async () => {
    if (!businessId) {
      return {
        orders: [] as Order[],
        transactions: [] as Transaction[],
        wallet: undefined as Wallet | undefined,
      };
    }
    const [orders, transactions, wallets] = await Promise.all([
      withPlatformUnavailableRetry(() =>
        api.operation<Order[]>('business-as-a-service', 'orders', '?limit=100'),
      ),
      withPlatformUnavailableRetry(() =>
        api.operation<Transaction[]>('business-as-a-service', 'transactions'),
      ),
      withPlatformUnavailableRetry(() =>
        api.operation<Wallet[]>('business-as-a-service', 'finance'),
      ),
    ]);
    return {
      orders: orders.filter((order) => order.businessId === businessId),
      transactions: transactions.filter((item) => item.business.id === businessId),
      wallet: wallets.find((item) => item.businessId === businessId),
    };
  }, [businessId]);

  const business = businessResult.data;
  const related = relatedResult.data;
  const orderRows = related?.orders ?? [];
  const basTransactionRows = related?.transactions ?? [];
  const payTxResult = useAsync(async () => {
    const userId = business?.externalAccountUserId ?? business?.id;
    if (!userId) return [] as Transaction[];
    try {
      const payload = await api.operation<{ data?: Array<Record<string, unknown>> }>(
        'pepsa-payment',
        'finance-account-transactions',
        `?userId=${encodeURIComponent(userId)}&limit=50`,
      );
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      return rows.map((row) => {
        const direction = String(row.direction ?? '').toLowerCase();
        return {
          id: String(row.transaction_id ?? row.id),
          type: direction === 'credit' ? 'CREDIT' : direction === 'debit' ? 'DEBIT' : String(row.type ?? 'WALLET'),
          category:
            direction === 'credit'
              ? 'DEPOSIT'
              : direction === 'debit'
                ? 'WITHDRAWAL'
                : String(row.type ?? 'WALLET'),
          status: String(row.status ?? 'UNKNOWN').toUpperCase(),
          amount: String(row.amount ?? '0'),
          currency: String(row.currency ?? 'NGN'),
          referenceId: String(row.provider_reference ?? row.transaction_id ?? ''),
          correlationId: undefined,
          createdAt: String(row.created_at ?? new Date().toISOString()),
          environment: business?.environment ?? 'production',
          business: { id: businessId, name: business?.name ?? 'Business' },
        } satisfies Transaction;
      });
    } catch {
      return [] as Transaction[];
    }
  }, [business?.externalAccountUserId, business?.id, business?.name, businessId]);
  const transactionRows =
    basTransactionRows.length > 0 ? basTransactionRows : (payTxResult.data ?? []);
  const orderStatusChart = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const order of orderRows) {
      counts[order.status] = (counts[order.status] ?? 0) + 1;
    }
    return Object.entries(counts).map(([label, value]) => ({ label, value }));
  }, [orderRows]);
  const transactionCategoryChart = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of transactionRows) {
      const label = `${item.type} · ${item.category}`;
      counts[label] = (counts[label] ?? 0) + 1;
    }
    return Object.entries(counts).map(([label, value]) => ({ label, value }));
  }, [transactionRows]);

  const exportOrdersCsv = () => {
    if (!business) return;
    const rows = orderRows.filter((order) => createdInRange(order.createdAt, exportFrom, exportTo));
    if (!rows.length) return;
    exportCsv(
      `${business.name}-orders.csv`,
      ['Reference', 'Tracking', 'Status', 'Delivery', 'Amount', 'Created'],
      rows.map((order) => [
        order.clientReferenceId,
        order.publicTrackingCode,
        order.status,
        order.deliveryType,
        formatMoney(Number(order.quotedAmount), order.currency),
        formatDate(order.createdAt),
      ]),
    );
  };

  const exportTransactionsCsv = () => {
    if (!business || !transactionRows.length) return;
    exportCsv(
      `${business.name}-transactions.csv`,
      ['Type', 'Category', 'Status', 'Amount', 'Reference', 'Created'],
      transactionRows.map((item) => [
        item.type,
        item.category,
        item.status,
        formatMoney(Number(item.amount), item.currency),
        item.referenceId ?? '',
        formatDate(item.createdAt),
      ]),
    );
  };

  return (
    <Page
      eyebrow="Business as a Service"
      title={business?.name ?? 'Business details'}
      description="Tenant profile, wallet exposure, and recent fulfillment activity from list operations (no dedicated get-by-id API)."
      action={
        <Link className="button secondary" to="/p/business-as-a-service/businesses">
          Back to businesses
        </Link>
      }
    >
      {businessResult.loading ? (
        <LoadingState />
      ) : businessResult.error || !business ? (
        <ErrorState error={businessResult.error ?? new Error('Business not found')} retry={businessResult.reload} />
      ) : (
        <>
          <div className="metric-grid">
            <Metric label="Recent orders" value={orderRows.length} note="From orders list (max 100 rows)" />
            <Metric label="Recent transactions" value={transactionRows.length} note="From transactions list (max 100 rows)" />
            <Metric
              label="Wallet balance"
              value={
                related?.wallet
                  ? formatMoney(Number(related.wallet.currentBalance), related.wallet.currency)
                  : '—'
              }
              note={
                related?.wallet
                  ? `${formatMoney(Number(related.wallet.reservedBalance), related.wallet.currency)} reserved`
                  : 'No wallet row returned for this tenant'
              }
            />
            <Metric label="API access" value={business.apiAccessStatus} note={business.rateLimitTier} />
          </div>
          {!relatedResult.loading && !relatedResult.error ? (
            <div className="analytics-grid">
              <AnalyticsCard
                title="Orders by status"
                description="Distribution from the loaded orders list"
              >
                {orderStatusChart.length ? (
                  <BreakdownPieChart data={orderStatusChart} />
                ) : (
                  <p className="muted">No orders in the latest fetch.</p>
                )}
              </AnalyticsCard>
              <AnalyticsCard
                title="Transactions by type"
                description="Wallet movements from the loaded transactions list"
              >
                {transactionCategoryChart.length ? (
                  <ComparisonBarChart data={transactionCategoryChart} horizontal />
                ) : (
                  <p className="muted">No transactions in the latest fetch.</p>
                )}
              </AnalyticsCard>
            </div>
          ) : null}
          <div className="filter-bar">
            <label>
              Export from
              <input
                type="date"
                value={exportFrom}
                onChange={(event) => setExportFrom(event.target.value)}
              />
            </label>
            <label>
              Export to
              <input
                type="date"
                value={exportTo}
                onChange={(event) => setExportTo(event.target.value)}
              />
            </label>
            <p className="muted">
              CSV exports include only rows whose created date falls in this range. Leave blank for
              all loaded rows.
            </p>
          </div>
          <div className="content-grid">
            <SectionCard eyebrow="Profile" title="Company" description="Loaded from the businesses list operation.">
              <dl className="review-details">
                <div>
                  <dt>Business name</dt>
                  <dd>{business.legalName ?? business.name}</dd>
                </div>
                {business.businessType ? <div><dt>Business type</dt><dd>{business.businessType.replaceAll('_', ' ')}</dd></div> : null}
                {business.rcNumber ? <div><dt>Registration number</dt><dd>{business.rcNumber}</dd></div> : null}
                <div>
                  <dt>Status</dt>
                  <dd>
                    <StatusBadge value={business.status} />
                  </dd>
                </div>
                <div>
                  <dt>Contact</dt>
                  <dd>{business.email}</dd>
                  <dd>{business.phone ?? '—'}</dd>
                </div>
                <div>
                  <dt>Payment</dt>
                  <dd>{business.paymentMethod ?? 'INSTANT'}</dd>
                </div>
                <div>
                  <dt>Environment</dt>
                  <dd>{business.environment}</dd>
                </div>
                <div>
                  <dt>API access</dt>
                  <dd>{business.apiAccessStatus}</dd>
                </div>
                <div>
                  <dt>Rate limit tier</dt>
                  <dd>{business.rateLimitTier}</dd>
                </div>
                {business.website ? <div><dt>Website</dt><dd>{business.website}</dd></div> : null}
                <div>
                  <dt>Joined</dt>
                  <dd>{formatDate(business.createdAt)}</dd>
                </div>
              </dl>
            </SectionCard>
            <SectionCard
              eyebrow="Shortcuts"
              title="Related screens"
              description="Jump to pricing or fulfillment lists for this tenant."
            >
              <div className="attention-list">
                <Link to={`/p/business-as-a-service/pricing?businessId=${business.id}`}>
                  <span className="attention-icon warning">→</span>
                  <div>
                    <strong>Pricing rules</strong>
                    <small>Business overrides and platform defaults</small>
                  </div>
                </Link>
                <Link to="/p/business-as-a-service/orders">
                  <span className="attention-icon warning">→</span>
                  <div>
                    <strong>All orders</strong>
                    <small>Cross-tenant fulfillment directory</small>
                  </div>
                </Link>
              </div>
            </SectionCard>
          </div>
          {relatedResult.loading ? (
            <LoadingState label="Loading related activity" />
          ) : relatedResult.error ? (
            <ErrorState error={relatedResult.error} retry={relatedResult.reload} />
          ) : (
            <>
              <SectionCard
                eyebrow="Fulfillment"
                title="Recent orders"
                description="Filtered client-side from the orders operation. Per-business query filters are not exposed."
                action={
                  orderRows.length ? (
                    <button className="button secondary" type="button" onClick={exportOrdersCsv}>
                      Export orders CSV
                    </button>
                  ) : null
                }
              >
                <DataTable
                  ariaLabel="Business orders"
                  rows={orderRows}
                  rowKey={(order) => order.id}
                  emptyTitle="No orders in the loaded list"
                  emptyDescription="This tenant has no rows in the latest orders fetch, or the order is outside the 100-row cap."
                  columns={[
                    {
                      header: 'Reference',
                      cell: (order) => (
                        <>
                          <Link
                            className="text-link"
                            to={`/p/business-as-a-service/orders/${order.id}`}
                          >
                            <strong>{order.clientReferenceId}</strong>
                          </Link>
                          <small>{order.publicTrackingCode}</small>
                        </>
                      ),
                    },
                    { header: 'Status', cell: (order) => <StatusBadge value={order.status} /> },
                    { header: 'Delivery', cell: (order) => order.deliveryType },
                    {
                      header: 'Amount',
                      cell: (order) => formatMoney(Number(order.quotedAmount), order.currency),
                    },
                    { header: 'Created', cell: (order) => formatDate(order.createdAt) },
                  ]}
                />
              </SectionCard>
              <SectionCard
                eyebrow="Ledger"
                title="Recent transactions"
                description="Filtered client-side from the transactions operation (max 100 rows per tenant)."
                action={
                  transactionRows.length ? (
                    <button
                      className="button secondary"
                      type="button"
                      onClick={exportTransactionsCsv}
                    >
                      Export transactions CSV
                    </button>
                  ) : null
                }
              >
                <DataTable
                  ariaLabel="Business transactions"
                  rows={transactionRows}
                  rowKey={(item) => item.id}
                  emptyTitle="No transactions in the loaded list"
                  emptyDescription="Wallet movements for this tenant are not present in the latest transactions fetch."
                  columns={[
                    {
                      header: 'Reference',
                      cell: (item) => (
                        <Link
                          className="text-link"
                          to={`/p/business-as-a-service/transactions/${item.id}`}
                        >
                          <code>{item.referenceId ?? item.id.slice(0, 8)}</code>
                        </Link>
                      ),
                    },
                    { header: 'Type', cell: (item) => item.type },
                    { header: 'Category', cell: (item) => item.category },
                    { header: 'Status', cell: (item) => <StatusBadge value={item.status} /> },
                    {
                      header: 'Amount',
                      cell: (item) => formatMoney(Number(item.amount), item.currency),
                    },
                    { header: 'Created', cell: (item) => formatDate(item.createdAt) },
                  ]}
                />
              </SectionCard>
            </>
          )}
        </>
      )}
    </Page>
  );
}

export function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const orderResult = useAsync(
    () => (orderId ? findOrderById(orderId) : Promise.reject(new Error('Missing order id'))),
    [orderId],
  );
  const order = orderResult.data;

  return (
    <Page
      eyebrow="Business as a Service"
      title={order ? order.clientReferenceId : 'Order details'}
      description="Single order fields from the orders list operation. Dispatch assignment is not included in this API."
      action={
        <Link className="button secondary" to="/p/business-as-a-service/orders">
          Back to orders
        </Link>
      }
    >
      {orderResult.loading ? (
        <LoadingState />
      ) : orderResult.error || !order ? (
        <ErrorState error={orderResult.error ?? new Error('Order not found')} retry={orderResult.reload} />
      ) : (
        <>
          <div className="metric-grid">
            <Metric label="Status" value={order.status} note={order.deliveryType} />
            <Metric
              label="Quoted amount"
              value={formatMoney(Number(order.quotedAmount), order.currency)}
              note={order.publicTrackingCode}
            />
            <Metric label="Created" value={formatDate(order.createdAt)} note={order.updatedAt ? `Updated ${formatDate(order.updatedAt)}` : 'No updated timestamp'} />
            <Metric label="Business" value={order.business.name} note={order.businessId ?? 'Business id not returned'} />
          </div>
          <div className="content-grid">
            <SectionCard eyebrow="Identifiers" title="References">
              <dl className="review-details">
                <div>
                  <dt>Order id</dt>
                  <dd>
                    <code>{order.id}</code>
                  </dd>
                </div>
                <div>
                  <dt>Client reference</dt>
                  <dd>{order.clientReferenceId}</dd>
                </div>
                <div>
                  <dt>Public tracking</dt>
                  <dd>{order.publicTrackingCode}</dd>
                </div>
              </dl>
            </SectionCard>
            <SectionCard eyebrow="Fulfillment" title="Assignment">
              <EmptyState
                title="Dispatch assignment not available"
                description="The internal-admin orders operation does not return rider or dispatch assignment fields. Use Pepsa Order operations for live assignment data."
              />
            </SectionCard>
          </div>
          <SectionCard eyebrow="Evidence" title="Proof of delivery">
            {order.assets.length ? (
              <DataTable
                ariaLabel="Order POD assets"
                rows={order.assets}
                rowKey={(asset) => asset.id}
                pageSize={15}
                emptyTitle="No POD assets"
                emptyDescription="No proof-of-delivery uploads on this order."
                columns={[
                  { header: 'Asset', cell: (asset) => asset.filename ?? asset.id.slice(0, 8) },
                  {
                    header: 'Retention',
                    cell: (asset) =>
                      asset.legalHoldAt
                        ? `Legal hold since ${formatDate(asset.legalHoldAt)}`
                        : asset.retentionExpiresAt
                          ? `Until ${formatDate(asset.retentionExpiresAt)}`
                          : 'No automated expiry',
                  },
                ]}
              />
            ) : (
              <EmptyState
                title="No POD evidence"
                description="This order has no proof-of-delivery assets in the orders list payload."
              />
            )}
          </SectionCard>
        </>
      )}
    </Page>
  );
}

export function TransactionDetailPage() {
  const { transactionId = '' } = useParams();
  const result = useAsync(
    () =>
      transactionId
        ? findTransactionById(transactionId)
        : Promise.reject(new Error('Missing transaction id')),
    [transactionId],
  );
  const transaction = result.data;

  return (
    <Page
      eyebrow="Business as a Service"
      title={transaction ? transaction.referenceId ?? transaction.id.slice(0, 8) : 'Transaction details'}
      description="Single wallet movement from the transactions list operation."
      action={
        <Link className="button secondary" to="/p/business-as-a-service/transactions">
          Back to transactions
        </Link>
      }
    >
      {result.loading ? (
        <LoadingState />
      ) : result.error || !transaction ? (
        <ErrorState
          error={result.error ?? new Error('Transaction not found')}
          retry={result.reload}
        />
      ) : (
        <>
          <div className="metric-grid">
            <Metric label="Status" value={transaction.status} note={transaction.environment} />
            <Metric
              label="Amount"
              value={formatMoney(Number(transaction.amount), transaction.currency)}
              note={transaction.type}
            />
            <Metric label="Category" value={transaction.category} note={transaction.business.name} />
            <Metric label="Created" value={formatDate(transaction.createdAt)} />
          </div>
          <SectionCard eyebrow="Identifiers" title="Ledger references">
            <dl className="review-details">
              <div>
                <dt>Transaction id</dt>
                <dd>
                  <code>{transaction.id}</code>
                </dd>
              </div>
              <div>
                <dt>Reference</dt>
                <dd>{transaction.referenceId ?? '—'}</dd>
              </div>
              <div>
                <dt>Correlation</dt>
                <dd>{transaction.correlationId ?? '—'}</dd>
              </div>
              <div>
                <dt>Business</dt>
                <dd>
                  {transaction.business.id ? (
                    <Link
                      className="text-link"
                      to={`/p/business-as-a-service/businesses/${transaction.business.id}`}
                    >
                      {transaction.business.name}
                    </Link>
                  ) : (
                    transaction.business.name
                  )}
                </dd>
              </div>
            </dl>
          </SectionCard>
          <SectionCard eyebrow="Transaction" title="Complete movement information">
            <dl className="review-details">
              <div><dt>Direction / type</dt><dd>{transaction.type}</dd></div>
              <div><dt>Category</dt><dd>{transaction.category}</dd></div>
              <div><dt>Status</dt><dd><StatusBadge value={transaction.status} /></dd></div>
              <div><dt>Amount</dt><dd>{formatMoney(Number(transaction.amount), transaction.currency)}</dd></div>
              <div><dt>Currency</dt><dd>{transaction.currency}</dd></div>
              <div><dt>Environment</dt><dd>{transaction.environment}</dd></div>
              <div><dt>Business</dt><dd>{transaction.business.name}</dd></div>
              <div><dt>Created</dt><dd>{formatDate(transaction.createdAt)}</dd></div>
            </dl>
          </SectionCard>
        </>
      )}
    </Page>
  );
}

export function OrdersPage() {
  const auth = useAuth();
  const result = useAsync(() => api.operation<Order[]>('business-as-a-service', 'orders'), []);
  const [holdError, setHoldError] = useState('');
  const [busyAssetId, setBusyAssetId] = useState('');
  const [holdPrompt, setHoldPrompt] = useState<Order['assets'][number]>();
  const applyPodLegalHold = async (reason: string) => {
    if (!holdPrompt) return;
    const action = holdPrompt.legalHoldAt ? 'RELEASE' : 'PLACE';
    setBusyAssetId(holdPrompt.id);
    setHoldError('');
    try {
      await api.mutate('business-as-a-service', 'asset-legal-hold', reason, {
        assetId: holdPrompt.id,
        action,
      });
      setHoldPrompt(undefined);
      await result.reload({ soft: true });
    } catch (cause) {
      setHoldError(cause instanceof Error ? cause.message : 'Legal hold operation failed');
    } finally {
      setBusyAssetId('');
    }
  };
  return (
    <>
      {holdError && !holdPrompt ? <div className="form-error">{holdError}</div> : null}
      <ConfirmDialog
        open={Boolean(holdPrompt)}
        title={holdPrompt?.legalHoldAt ? 'Release POD legal hold' : 'Place POD legal hold'}
        description={
          holdPrompt?.legalHoldAt
            ? 'Proof-of-delivery evidence will follow normal retention after release.'
            : 'Prevent automated expiry on this proof-of-delivery asset until the hold is released.'
        }
        danger={!holdPrompt?.legalHoldAt}
        confirmLabel={holdPrompt?.legalHoldAt ? 'Release hold' : 'Place hold'}
        busy={Boolean(busyAssetId)}
        error={holdError}
        onClose={() => {
          setHoldPrompt(undefined);
          setHoldError('');
        }}
        onConfirm={(reason) => applyPodLegalHold(reason)}
      />
      <DataPage
        title="Orders"
        description="Every BAS fulfillment in one list. Use status and POD columns to spot exceptions; legal holds block automated evidence deletion."
        emptyDescription="Orders appear when businesses create shipments through the BAS API."
        result={result}
        columns={[
          {
            header: 'Reference',
            cell: (order) => (
              <>
                <Link
                  className="text-link"
                  to={`/p/business-as-a-service/orders/${order.id}`}
                >
                  <strong>{order.clientReferenceId}</strong>
                </Link>
                <small>{order.publicTrackingCode}</small>
              </>
            ),
          },
          { header: 'Business', cell: (order) => order.business.name },
          { header: 'Status', cell: (order) => <StatusBadge value={order.status} /> },
          { header: 'Delivery', cell: (order) => order.deliveryType },
          {
            header: 'Amount',
            cell: (order) => formatMoney(Number(order.quotedAmount), order.currency),
          },
          {
            header: 'POD evidence',
            cell: (order) => (
              <>
                {!order.assets.length && <small>None</small>}
                {order.assets.map((asset) => (
                  <div key={asset.id} className="inline-actions">
                    <small>
                      {asset.legalHoldAt
                        ? `Held since ${formatDate(asset.legalHoldAt)}`
                        : asset.retentionExpiresAt
                          ? `Until ${formatDate(asset.retentionExpiresAt)}`
                          : 'No automated expiry'}
                    </small>
                    {auth.can('bas.assets.legal-hold') ? (
                      <button
                        type="button"
                        className="text-link"
                        disabled={Boolean(busyAssetId)}
                        onClick={() => {
                          setHoldError('');
                          setHoldPrompt(asset);
                        }}
                      >
                        {busyAssetId === asset.id
                          ? 'Applying…'
                          : asset.legalHoldAt
                            ? 'Release hold'
                            : 'Place hold'}
                      </button>
                    ) : null}
                  </div>
                ))}
              </>
            ),
          },
          { header: 'Created', cell: (order) => formatDate(order.createdAt) },
        ]}
      />
    </>
  );
}
export function FinancePage() {
  const result = useAsync(() => api.operation<Wallet[]>('business-as-a-service', 'finance'), []);
  return (
    <DataPage
      title="Finance"
      description="Wallet exposure across BAS tenants. Balances are read-only here; wallet adjustments use a separate critical-risk workflow."
      emptyDescription="Wallets are created when a business is approved and funds their account."
      result={result}
      columns={[
        {
          header: 'Business',
          cell: (wallet) => (
            <>
              <strong>{wallet.business.name}</strong>
              <small>{wallet.business.email}</small>
            </>
          ),
        },
        { header: 'Environment', cell: (wallet) => wallet.environment },
        { header: 'Status', cell: (wallet) => <StatusBadge value={wallet.status} /> },
        {
          header: 'Balance',
          cell: (wallet) => formatMoney(Number(wallet.currentBalance), wallet.currency),
        },
        {
          header: 'Reserved',
          cell: (wallet) => formatMoney(Number(wallet.reservedBalance), wallet.currency),
        },
        { header: 'Updated', cell: (wallet) => formatDate(wallet.updatedAt) },
      ]}
    />
  );
}

export function PricingPage() {
  const auth = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);
  const [selectedBusiness, setSelectedBusiness] = useState<Business>();
  const businesses = useAsync(
    () =>
      api.operation<Business[]>(
        'business-as-a-service',
        'businesses',
        businessesQuery(debouncedSearch),
      ),
    [debouncedSearch],
  );
  const result = useAsync(
    () => api.operation<PricingVersion[]>('business-as-a-service', 'pricing'),
    [],
  );
  const [editing, setEditing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [versionChange, setVersionChange] = useState<{
    version: PricingVersion;
    operation: 'activate' | 'rollback';
  }>();
  const [error, setError] = useState('');
  const businessId = searchParams.get('businessId') ?? '';
  const business =
    selectedBusiness?.id === businessId
      ? selectedBusiness
      : businesses.data?.find(({ id }) => id === businessId);
  const businessOptions = [
    ...(business && !businesses.data?.some(({ id }) => id === business.id) ? [business] : []),
    ...(businesses.data ?? []),
  ];
  return (
    <Page
      eyebrow="Business as a Service"
      title="Pricing"
      description="Inspect the platform price book and create audited business-specific rules."
      action={
        auth.can('bas.pricing.manage') ? (
          <div className="button-row">
            <button
              className="button secondary"
              disabled={exporting}
              onClick={() => {
                setExporting(true);
                setError('');
                void api
                  .operation<PricingWorkbookExport>('business-as-a-service', 'pricing-export')
                  .then((exported) => downloadBase64Workbook(exported))
                  .catch((cause) =>
                    setError(cause instanceof Error ? cause.message : 'Pricing export failed'),
                  )
                  .finally(() => setExporting(false));
              }}
            >
              {exporting ? 'Preparing…' : 'Download active price book'}
            </button>
            <button className="button secondary" onClick={() => setImporting(true)}>
              Import price book
            </button>
            <button
              className="button primary"
              disabled={!businessId}
              onClick={() => setEditing(true)}
            >
              Add pricing rule
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="filter-bar">
        <label>
          Search businesses
          <input
            aria-label="Search businesses"
            placeholder="Name, email, phone, or RC number"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label>
          Business account
          <select
            value={businessId}
            onChange={(event) => {
              const next = new URLSearchParams(searchParams);
              const nextId = event.target.value;
              if (nextId) {
                next.set('businessId', nextId);
                setSelectedBusiness(
                  businessOptions.find(({ id }) => id === nextId) ?? selectedBusiness,
                );
              } else {
                next.delete('businessId');
                setSelectedBusiness(undefined);
              }
              setSearchParams(next);
            }}
          >
            <option value="">All businesses</option>
            {businessOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        {business && <span className="filter-summary">Viewing rules for {business.name}</span>}
      </div>
      {error && <div className="form-error">{error}</div>}
      {result.loading || businesses.loading ? (
        <LoadingState />
      ) : result.error || businesses.error ? (
        <ErrorState error={result.error ?? businesses.error!} retry={result.reload} />
      ) : !result.data?.length ? (
        <EmptyState
          title="No pricing versions"
          description="Select a business and add a rule, or configure a platform price book."
        />
      ) : (
        <div className="table-panel">
          <table aria-label="Pricing records">
            <thead>
              <tr>
                {['Scope', 'Profile', 'Version', 'Status', 'Minimum', 'Activated', 'Actions'].map(
                  (header) => (
                    <th key={header}>{header}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {result.data
                .filter(
                  (item) =>
                    !businessId || item.profile?.business.id === businessId || !item.profile,
                )
                .map((item) => (
                  <tr key={item.id}>
                    <td>{item.scope}</td>
                    <td>
                      {item.profile
                        ? `${item.profile.business.name} · ${item.profile.name}`
                        : 'Platform default'}
                    </td>
                    <td>{item.recordType === 'OVERRIDE' ? 'Override' : `v${item.version}`}</td>
                    <td>
                      <StatusBadge value={item.status} />
                    </td>
                    <td>
                      {item.minimumDeliveryPrice
                        ? formatMoney(Number(item.minimumDeliveryPrice), item.currency)
                        : item.perKmRate
                          ? `${formatMoney(Number(item.perKmRate), item.currency)} / km`
                          : '—'}
                    </td>
                    <td>{item.activatedAt ? formatDate(item.activatedAt) : 'Not active'}</td>
                    <td>
                      {auth.can('bas.pricing.manage') &&
                      item.recordType !== 'OVERRIDE' &&
                      item.status === 'DRAFT' ? (
                        <button
                          className="button secondary small"
                          onClick={() => setVersionChange({ version: item, operation: 'activate' })}
                        >
                          Activate
                        </button>
                      ) : auth.can('bas.pricing.manage') &&
                        item.recordType !== 'OVERRIDE' &&
                        item.status === 'RETIRED' ? (
                        <button
                          className="button secondary small"
                          onClick={() => setVersionChange({ version: item, operation: 'rollback' })}
                        >
                          Roll back
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && business && (
        <PricingRuleDialog
          business={business}
          close={() => setEditing(false)}
          completed={async () => {
            setEditing(false);
            setError('');
            await result.reload({ soft: true });
          }}
          failed={setError}
        />
      )}
      {importing && (
        <PricingImportDialog
          close={() => setImporting(false)}
          completed={async () => {
            setImporting(false);
            setError('');
            await result.reload({ soft: true });
          }}
          failed={setError}
        />
      )}
      {versionChange && (
        <PricingVersionDialog
          version={versionChange.version}
          operation={versionChange.operation}
          close={() => setVersionChange(undefined)}
          completed={async () => {
            setVersionChange(undefined);
            setError('');
            await result.reload({ soft: true });
          }}
          failed={setError}
        />
      )}
    </Page>
  );
}

function downloadBase64Workbook(exported: PricingWorkbookExport) {
  const binary = window.atob(exported.fileBase64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = exported.filename;
  link.click();
  URL.revokeObjectURL(url);
}

function fileBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the workbook'));
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.readAsDataURL(file);
  });
}

function PricingImportDialog({
  close,
  completed,
  failed,
}: {
  close(): void;
  completed(): Promise<void>;
  failed(message: string): void;
}) {
  const [file, setFile] = useState<File>();
  const [report, setReport] = useState<PricingWorkbookReport>();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = async () => {
    if (!file) return;
    setBusy(true);
    try {
      setReport(
        await api.mutate<PricingWorkbookReport>(
          'business-as-a-service',
          'pricing-import-preview',
          'Validate pricing workbook before import',
          { fileBase64: await fileBase64(file) },
        ),
      );
    } catch (cause) {
      failed(cause instanceof Error ? cause.message : 'Workbook validation failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop">
      <form
        className="modal modal--wide"
        role="dialog"
        aria-modal="true"
        aria-label="Import platform price book"
        onSubmit={(event) => {
          event.preventDefault();
          if (!file || !report?.valid) return;
          setBusy(true);
          void fileBase64(file)
            .then((fileBase64Value) =>
              api.mutate('business-as-a-service', 'pricing-import', reason, {
                fileBase64: fileBase64Value,
              }),
            )
            .then(completed)
            .catch((cause) => failed(cause instanceof Error ? cause.message : 'Import failed'))
            .finally(() => setBusy(false));
        }}
      >
        <header>
          <div>
            <p className="eyebrow">Platform pricing</p>
            <h2>Import XLSX price book</h2>
          </div>
          <button type="button" className="icon-control" onClick={close}>
            ×
          </button>
        </header>
        <label>
          Workbook
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            required
            onChange={(event) => {
              setFile(event.target.files?.[0]);
              setReport(undefined);
            }}
          />
        </label>
        <button
          type="button"
          className="button secondary"
          disabled={!file || busy}
          onClick={() => void preview()}
        >
          {busy ? 'Checking…' : 'Validate workbook'}
        </button>
        {report && (
          <div className={report.valid ? 'state-card' : 'state-card state-card--error'}>
            <strong>
              {report.valid ? 'Workbook is ready for draft import' : 'Workbook cannot be imported'}
            </strong>
            <span>
              {report.summary.stateCount} states · {report.summary.enabledRateCount} enabled rates ·{' '}
              {report.summary.discountTierCount} tiers · {report.summary.ignoredDisabledRateCount}{' '}
              disabled rates ignored
              {report.summary.interstateRouteCount
                ? ` · ${report.summary.interstateRouteCount} interstate routes · ${report.summary.interstateWeightBandCount} weight bands`
                : ''}
            </span>
            {report.issues.slice(0, 20).map((issue, index) => (
              <span key={`${issue.code}-${issue.row ?? index}`}>
                {issue.severity}: {issue.sheet}
                {issue.row ? ` row ${issue.row}` : ''} — {issue.message}
              </span>
            ))}
            {report.issues.length > 20 && (
              <span>{report.issues.length - 20} more issues omitted.</span>
            )}
          </div>
        )}
        <label>
          Business reason
          <textarea
            minLength={8}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <p className="risk-note">
          Import creates an immutable draft. It does not affect quotes until separately activated.
        </p>
        <footer>
          <button type="button" className="button secondary" onClick={close}>
            Cancel
          </button>
          <button
            className="button danger"
            disabled={busy || !report?.valid || reason.trim().length < 8}
          >
            {busy ? 'Importing…' : 'Import draft'}
          </button>
        </footer>
      </form>
    </div>
  );
}

function PricingVersionDialog({
  version,
  operation,
  close,
  completed,
  failed,
}: {
  version: PricingVersion;
  operation: 'activate' | 'rollback';
  close(): void;
  completed(): Promise<void>;
  failed(message: string): void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="modal-backdrop">
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${operation} pricing version`}
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          void api
            .mutate('business-as-a-service', `pricing-version-${operation}`, reason, {
              versionId: version.id,
            })
            .then(completed)
            .catch((cause) =>
              failed(cause instanceof Error ? cause.message : `Pricing ${operation} failed`),
            )
            .finally(() => setBusy(false));
        }}
      >
        <header>
          <div>
            <p className="eyebrow">Platform pricing</p>
            <h2>
              {operation === 'activate' ? 'Activate' : 'Roll back to'} version {version.version}
            </h2>
          </div>
          <button type="button" className="icon-control" onClick={close}>
            ×
          </button>
        </header>
        <label>
          Business reason
          <textarea
            minLength={8}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <p className="risk-note">
          This retires the currently active platform version. Existing quotes and orders retain
          their original snapshots.
        </p>
        <footer>
          <button type="button" className="button secondary" onClick={close}>
            Cancel
          </button>
          <button className="button danger" disabled={busy || reason.trim().length < 8}>
            {busy
              ? 'Applying…'
              : operation === 'activate'
                ? 'Activate version'
                : 'Confirm rollback'}
          </button>
        </footer>
      </form>
    </div>
  );
}

function PricingRuleDialog({
  business,
  close,
  completed,
  failed,
}: {
  business: Business;
  close(): void;
  completed(): Promise<void>;
  failed(message: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <div className="modal-backdrop">
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Add business pricing rule"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setBusy(true);
          void api
            .mutate('business-as-a-service', 'pricing-override', reason, {
              businessId: business.id,
              state: String(data.get('state') || '') || undefined,
              mobilityMethod: String(data.get('mobilityMethod') || '') || undefined,
              perKmRate: data.get('perKmRate') ? Number(data.get('perKmRate')) : undefined,
              minimumDeliveryPrice: data.get('minimumDeliveryPrice')
                ? Number(data.get('minimumDeliveryPrice'))
                : undefined,
              cappedPrice: data.get('cappedPrice') ? Number(data.get('cappedPrice')) : undefined,
            })
            .then(completed)
            .catch((cause) =>
              failed(cause instanceof Error ? cause.message : 'Pricing update failed'),
            )
            .finally(() => setBusy(false));
        }}
      >
        <header>
          <div>
            <p className="eyebrow">Business override</p>
            <h2>{business.name}</h2>
          </div>
          <button type="button" className="icon-control" onClick={close}>
            ×
          </button>
        </header>
        <label>
          State (optional)
          <input name="state" placeholder="Oyo" />
        </label>
        <label>
          Mobility method (optional)
          <select name="mobilityMethod">
            <option value="">All methods</option>
            <option value="bicycle">Bicycle</option>
            <option value="motorcycle">Motorcycle</option>
            <option value="tricycle">Tricycle</option>
            <option value="car">Car</option>
            <option value="van">Van</option>
            <option value="truck">Truck</option>
            <option value="large_truck">Large truck</option>
          </select>
        </label>
        <label>
          Per-kilometre rate
          <input name="perKmRate" type="number" min="0" step="0.001" />
        </label>
        <label>
          Minimum delivery price
          <input name="minimumDeliveryPrice" type="number" min="0" step="0.01" required />
        </label>
        <label>
          Capped price (optional)
          <input name="cappedPrice" type="number" min="0" step="0.01" />
        </label>
        <label>
          Business reason
          <textarea
            minLength={8}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <p className="risk-note">
          This creates a new active override; existing quotes and pricing history remain unchanged.
        </p>
        <footer>
          <button type="button" className="button secondary" onClick={close}>
            Cancel
          </button>
          <button className="button danger" disabled={busy || reason.trim().length < 8}>
            {busy ? 'Saving…' : 'Create rule'}
          </button>
        </footer>
      </form>
    </div>
  );
}

export function TransactionsPage() {
  const result = useAsync(
    () => api.operation<Transaction[]>('business-as-a-service', 'transactions'),
    [],
  );
  return (
    <DataPage
      title="Transactions"
      description="Read-only ledger of wallet movements. Use correlation references when tracing a dispute."
      emptyDescription="Transactions appear as businesses fund wallets and pay for deliveries."
      result={result}
      columns={[
        {
          header: 'Reference',
          cell: (item) => (
            <Link
              className="text-link"
              to={`/p/business-as-a-service/transactions/${item.id}`}
            >
              <code>{item.referenceId ?? item.id.slice(0, 8)}</code>
            </Link>
          ),
        },
        { header: 'Business', cell: (item) => item.business.name },
        { header: 'Environment', cell: (item) => <StatusBadge value={item.environment} /> },
        { header: 'Type', cell: (item) => item.type },
        { header: 'Category', cell: (item) => item.category },
        { header: 'Status', cell: (item) => <StatusBadge value={item.status} /> },
        {
          header: 'Amount',
          cell: (item) => formatMoney(Number(item.amount), item.currency),
        },
        { header: 'Created', cell: (item) => formatDate(item.createdAt) },
      ]}
    />
  );
}

export function InvoicesPage() {
  const result = useAsync(() => api.operation<Invoice[]>('business-as-a-service', 'invoices'), []);
  return (
    <DataPage
      title="Invoices"
      description="Billing periods and payment status for postpaid tenants."
      emptyDescription="Invoices are generated on each tenant billing cycle."
      result={result}
      columns={[
        { header: 'Business', cell: (item) => item.business.name },
        { header: 'Environment', cell: (item) => <StatusBadge value={item.environment} /> },
        { header: 'Cycle', cell: (item) => item.billingCycle },
        { header: 'Status', cell: (item) => <StatusBadge value={item.status} /> },
        {
          header: 'Subtotal',
          cell: (item) => formatMoney(Number(item.subtotal), item.currency),
        },
        {
          header: 'Paid',
          cell: (item) => formatMoney(Number(item.paidAmount), item.currency),
        },
        { header: 'Due', cell: (item) => formatDate(item.dueAt) },
      ]}
    />
  );
}

type IntegrationLoadState<T> = {
  data?: T;
  error?: Error;
  loading: boolean;
};

function emptyIntegrationState<T>(): IntegrationLoadState<T> {
  return { loading: true };
}

export function IntegrationsPage() {
  const auth = useAuth();
  const [keys, setKeys] = useState<IntegrationLoadState<ApiKeyRecord[]>>(emptyIntegrationState);
  const [endpoints, setEndpoints] = useState<IntegrationLoadState<WebhookEndpoint[]>>(
    emptyIntegrationState,
  );
  const [webhooks, setWebhooks] = useState<IntegrationLoadState<WebhookDelivery[]>>(
    emptyIntegrationState,
  );

  const reloadIntegrations = async () => {
    setKeys({ loading: true });
    setEndpoints({ loading: true });
    setWebhooks({ loading: true });
    const toError = (cause: unknown) =>
      cause instanceof Error ? cause : new Error('Integrations failed to load');
    try {
      const keyRows = await withPlatformUnavailableRetry(() =>
        api.operation<ApiKeyRecord[]>('business-as-a-service', 'api-keys'),
      );
      setKeys({ data: keyRows, loading: false });
    } catch (cause) {
      const error = toError(cause);
      setKeys({ error, loading: false });
      setEndpoints({ loading: false });
      setWebhooks({ loading: false });
      return;
    }
    try {
      const endpointRows = await withPlatformUnavailableRetry(() =>
        api.operation<WebhookEndpoint[]>('business-as-a-service', 'webhook-endpoints'),
      );
      setEndpoints({ data: endpointRows, loading: false });
    } catch (cause) {
      const error = toError(cause);
      setEndpoints({ error, loading: false });
      setWebhooks({ loading: false });
      return;
    }
    try {
      const webhookRows = await withPlatformUnavailableRetry(() =>
        api.operation<WebhookDelivery[]>('business-as-a-service', 'webhooks'),
      );
      setWebhooks({ data: webhookRows, loading: false });
    } catch (cause) {
      setWebhooks({ error: toError(cause), loading: false });
    }
  };

  useEffect(() => {
    void reloadIntegrations();
  }, []);
  const [selected, setSelected] = useState<WebhookDelivery>();
  const [credentialAction, setCredentialAction] = useState<{
    operation: 'api-keys-revoke' | 'webhooks-disable';
    id: string;
    title: string;
    description: string;
  }>();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const replay = async () => {
    if (!selected) return;
    try {
      await api.mutate('business-as-a-service', 'webhooks-replay', reason, {
        deliveryId: selected.id,
      });
      setSelected(undefined);
      setReason('');
      await reloadIntegrations();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Replay failed');
    }
  };
  const applyCredentialAction = async () => {
    if (!credentialAction) return;
    try {
      await api.mutate('business-as-a-service', credentialAction.operation, reason, {
        [credentialAction.operation === 'api-keys-revoke' ? 'apiKeyId' : 'endpointId']:
          credentialAction.id,
      });
      setCredentialAction(undefined);
      setReason('');
      await reloadIntegrations();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Credential action failed');
    }
  };
  return (
    <Page
      eyebrow="Business as a Service"
      title="API keys and webhooks"
      description="Credential lifecycle metadata and webhook delivery support. Secret material is never returned."
    >
      <h2>API keys</h2>
      {keys.loading ? (
        <LoadingState />
      ) : keys.error ? (
        <ErrorState error={keys.error} retry={() => void reloadIntegrations()} />
      ) : (
        <div className="table-panel">
          <table>
            <thead>
              <tr>
                <th>Business</th>
                <th>Key</th>
                <th>Environment</th>
                <th>Status</th>
                <th>Last used</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {keys.data?.map((item) => (
                <tr key={item.id}>
                  <td>{item.business.name}</td>
                  <td>
                    <code>{item.publicKey}</code>
                  </td>
                  <td>{item.environment}</td>
                  <td>
                    <StatusBadge value={item.status} />
                  </td>
                  <td>{item.lastUsedAt ? formatDate(item.lastUsedAt) : 'Never'}</td>
                  <td>
                    {item.status === 'ACTIVE' && auth.can('bas.api-keys.revoke') && (
                      <button
                        className="text-link danger-link"
                        onClick={() => {
                          setError('');
                          setReason('');
                          setCredentialAction({
                            operation: 'api-keys-revoke',
                            id: item.id,
                            title: 'Revoke API key',
                            description: `Immediately revoke ${item.publicKey} for ${item.business.name}.`,
                          });
                        }}
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2 className="section-title">Webhook endpoints</h2>
      {keys.loading ? null : endpoints.loading ? (
        <LoadingState label="Loading webhook endpoints" />
      ) : endpoints.error ? (
        <ErrorState error={endpoints.error} retry={() => void reloadIntegrations()} />
      ) : !endpoints.data?.length ? (
        <EmptyState
          title="No webhook endpoints"
          description="No endpoints exist in the selected environment."
        />
      ) : (
        <div className="table-panel">
          <table aria-label="Webhook endpoints">
            <thead>
              <tr>
                <th>Business</th>
                <th>Endpoint</th>
                <th>Environment</th>
                <th>Status</th>
                <th>Events</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {endpoints.data.map((item) => (
                <tr key={item.id}>
                  <td>{item.business.name}</td>
                  <td>
                    <code>{new URL(item.url).host}</code>
                  </td>
                  <td>{item.environment}</td>
                  <td>
                    <StatusBadge value={item.enabled ? 'ACTIVE' : 'DISABLED'} />
                  </td>
                  <td>{Array.isArray(item.eventTypes) ? item.eventTypes.length : 0}</td>
                  <td>
                    {item.enabled && auth.can('bas.webhooks.manage') && (
                      <button
                        className="text-link danger-link"
                        onClick={() => {
                          setError('');
                          setReason('');
                          setCredentialAction({
                            operation: 'webhooks-disable',
                            id: item.id,
                            title: 'Disable webhook endpoint',
                            description: `Stop deliveries to ${new URL(item.url).host} for ${item.business.name}.`,
                          });
                        }}
                      >
                        Disable
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2 className="section-title">Webhook deliveries</h2>
      {keys.loading || endpoints.loading ? null : webhooks.loading ? (
        <LoadingState label="Loading webhook deliveries" />
      ) : webhooks.error ? (
        <ErrorState error={webhooks.error} retry={() => void reloadIntegrations()} />
      ) : (
        <div className="table-panel">
          <table>
            <thead>
              <tr>
                <th>Business</th>
                <th>Endpoint</th>
                <th>Status</th>
                <th>Environment</th>
                <th>Attempts</th>
                <th>Created</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {webhooks.data?.map((item) => (
                <tr key={item.id}>
                  <td>{item.endpoint.business.name}</td>
                  <td>
                    <code>{new URL(item.endpoint.url).host}</code>
                  </td>
                  <td>
                    <StatusBadge value={item.status} />
                  </td>
                  <td>{item.endpoint.environment}</td>
                  <td>{item.attempts}</td>
                  <td>{formatDate(item.createdAt)}</td>
                  <td>
                    <div className="inline-actions">
                      {['COMPLETED', 'DEAD'].includes(item.status) &&
                        auth.can('bas.webhooks.replay') && (
                          <button className="text-link" onClick={() => setSelected(item)}>
                            Replay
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
      {selected && (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Replay webhook delivery"
          >
            <header>
              <div>
                <p className="eyebrow">High-risk support action</p>
                <h2>Replay webhook delivery</h2>
              </div>
              <button className="icon-control" onClick={() => setSelected(undefined)}>
                ×
              </button>
            </header>
            {error && <div className="form-error">{error}</div>}
            <p>
              This requeues delivery <code>{selected.id}</code> for{' '}
              {selected.endpoint.business.name}. Recent MFA verification is required.
            </p>
            <label>
              Business reason
              <textarea
                minLength={8}
                required
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <footer>
              <button
                className="button danger"
                disabled={reason.trim().length < 8}
                onClick={() => void replay()}
              >
                Confirm replay
              </button>
            </footer>
          </div>
        </div>
      )}
      {credentialAction && (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={credentialAction.title}
          >
            <header>
              <div>
                <p className="eyebrow">Credential lifecycle</p>
                <h2>{credentialAction.title}</h2>
              </div>
              <button className="icon-control" onClick={() => setCredentialAction(undefined)}>
                ×
              </button>
            </header>
            {error && <div className="form-error">{error}</div>}
            <p>{credentialAction.description}</p>
            <label>
              Business reason
              <textarea
                minLength={8}
                required
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <p className="risk-note">
              This action is scoped to the environment selected in the header and is written to both
              audit trails.
            </p>
            <footer>
              <button className="button secondary" onClick={() => setCredentialAction(undefined)}>
                Cancel
              </button>
              <button
                className="button danger"
                disabled={reason.trim().length < 8}
                onClick={() => void applyCredentialAction()}
              >
                Confirm
              </button>
            </footer>
          </div>
        </div>
      )}
    </Page>
  );
}

export function PlatformAuditPage() {
  const result = useAsync(
    () => api.operation<PlatformAudit[]>('business-as-a-service', 'audit'),
    [],
  );
  return (
    <DataPage
      title="Platform audit"
      description="Privileged BAS actions with entity and request identifiers for control-plane correlation."
      emptyDescription="Audit events are recorded as operators and systems change BAS state."
      result={result}
      columns={[
        {
          header: 'Action',
          cell: (item) => <strong>{item.action}</strong>,
        },
        { header: 'Entity', cell: (item) => item.entity },
        {
          header: 'Entity ID',
          cell: (item) => <code>{item.entityId?.slice(0, 12) ?? '—'}</code>,
        },
        {
          header: 'Request ID',
          cell: (item) => <code>{item.requestId?.slice(0, 12) ?? '—'}</code>,
        },
        { header: 'Occurred', cell: (item) => formatDate(item.createdAt) },
      ]}
    />
  );
}

function DataPage<T extends { id: string }>({
  title,
  description,
  result,
  columns,
  emptyTitle,
  emptyDescription,
  pageSize,
}: {
  title: string;
  description: string;
  result: ReturnType<typeof useAsync<T[]>>;
  columns: DataTableColumn<T>[];
  emptyTitle?: string;
  emptyDescription?: string;
  pageSize?: number;
}) {
  return (
    <Page eyebrow="Business as a Service" title={title} description={description}>
      {result.loading ? (
        <LoadingState />
      ) : result.error ? (
        <ErrorState error={result.error} retry={result.reload} />
      ) : (
        <DataTable
          ariaLabel={`${title} records`}
          columns={columns}
          rows={result.data ?? []}
          rowKey={(value) => value.id}
          pageSize={pageSize ?? 15}
          emptyTitle={emptyTitle ?? `No ${title.toLowerCase()} yet`}
          emptyDescription={
            emptyDescription ??
            `When ${title.toLowerCase()} exist for your tenants, they will appear in this table.`
          }
        />
      )}
    </Page>
  );
}
