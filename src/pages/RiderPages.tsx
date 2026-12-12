import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../app/AuthContext.js';
import { Page } from '../components/Page.js';
import { StepUpDialog } from '../components/StepUpDialog.js';
import { asRecords, formatMaybeDate, pickString } from '../components/OpsUi.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { ConfirmDialog, Metric, SectionCard } from '../components/ui.js';
import { api } from '../core/api.js';
import { criticalRequestMessage, executeCriticalOperation } from '../core/criticalOperation.js';
import { useAsync } from '../core/useAsync.js';
import { AnalyticsCard } from '../components/Analytics.js';
import { BreakdownPieChart, ComparisonBarChart } from '../components/Charts.js';

const PLATFORM = 'rider';

type RiderRow = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  status: string;
  admin: string;
  activity: string;
  vehicleType: string;
  vehicleModel?: string;
  plateNo?: string;
  provisioningStatus: string;
  walletStatus?: string;
  earnings?: string;
  createdAt?: string;
  vendor?: { id: string; vendorId: string; name: string };
  _count: { assignments: number };
};
type RiderList = {
  items: RiderRow[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
};
type RiderDetail = RiderRow & {
  fname?: string;
  lname?: string;
  dob?: string;
  gender?: string;
  homeAddress?: string;
  city?: string;
  state?: string;
  ownersName?: string;
  capacityOverride?: number;
  walletId?: string;
  walletUserId?: string;
  walletAccountNumber?: string;
  walletAccountName?: string;
  walletKycTier?: number;
  walletProvisionedAt?: string;
  walletProvisioning?: {
    status: string;
    attempts: number;
    lastErrorCode?: string;
    updatedAt: string;
  };
  locations: Array<{ latitude: string | number; longitude: string | number; updatedAt: string }>;
  assignments: Array<{
    id: string;
    orderId: string;
    status: string;
    correlationId?: string;
    acceptedAt: string;
    terminalAt?: string;
    updatedAt: string;
  }>;
  performance: {
    totalAssignments: number;
    completed: number;
    active: number;
    completionRate: number;
  };
};

function exportRows(filename: string, headings: string[], rows: Array<Array<string | number>>) {
  const cell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
  const content = [headings, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
  const href = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(href);
}

function MfaButton({ onStepUp }: { onStepUp: () => void }) {
  return (
    <button className="button secondary" type="button" onClick={onStepUp}>
      Verify MFA
    </button>
  );
}

function unwrapRiderList(payload: unknown): RiderList | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  if (Array.isArray(root.items)) return root as unknown as RiderList;
  const nested = root.data;
  if (nested && typeof nested === 'object' && Array.isArray((nested as RiderList).items)) {
    return nested as RiderList;
  }
  return null;
}

export function RidersDirectoryPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const list = useAsync(
    () =>
      api.operation<RiderList>(
        PLATFORM,
        'riders-list',
        `?page=${page}&pageSize=25${search ? `&search=${encodeURIComponent(search)}` : ''}`,
      ),
    [page, search],
  );
  const riders = unwrapRiderList(list.data);

  return (
    <Page
      eyebrow="Rider network"
      title="All riders"
      description="Search the active dispatch workforce, open a profile, or export the current page."
      action={
        riders ? (
          <button
            className="button primary"
            type="button"
            onClick={() =>
              exportRows(
                'pepsa-riders.csv',
                [
                  'Name',
                  'Phone',
                  'Vendor',
                  'Vehicle',
                  'Plate',
                  'Activity',
                  'Assignments',
                  'Provisioning',
                ],
                riders.items.map((row) => [
                  row.name,
                  row.phone ?? '',
                  row.vendor?.name ?? '',
                  row.vehicleType,
                  row.plateNo ?? '',
                  row.activity,
                  row._count.assignments,
                  row.provisioningStatus,
                ]),
              )
            }
          >
            Export riders
          </button>
        ) : null
      }
    >
      <div className="filter-bar">
        <label>
          Search riders
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Name, phone, email, or plate number"
          />
        </label>
      </div>
      {list.loading ? (
        <LoadingState />
      ) : list.error ? (
        <ErrorState error={list.error} retry={list.reload} />
      ) : !riders?.items?.length ? (
        <EmptyState
          title={search.trim() ? 'No riders match your search' : 'No riders yet'}
          description={
            search.trim()
              ? 'Try another name, phone, email, or plate number.'
              : 'Riders appear after onboarding and vendor assignment.'
          }
        />
      ) : (
        <>
          <div className="table-panel">
            <table aria-label="Rider directory">
              <thead>
                <tr>
                  <th>Rider</th>
                  <th>Vendor</th>
                  <th>Fleet</th>
                  <th>Activity</th>
                  <th>Orders</th>
                  <th>Account</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {riders.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.name}</strong>
                      <small>{row.phone ?? row.email ?? 'No contact'}</small>
                    </td>
                    <td>{row.vendor?.name ?? 'Unassigned'}</td>
                    <td>
                      {row.vehicleModel ?? row.vehicleType}
                      <small>{row.plateNo ?? 'No plate'}</small>
                    </td>
                    <td>
                      <StatusBadge value={row.activity} />
                    </td>
                    <td>{row._count.assignments}</td>
                    <td>
                      <StatusBadge value={row.provisioningStatus} />
                    </td>
                    <td>
                      <Link className="text-link" to={`/p/rider/riders/${row.id}`}>
                        View rider
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <button
              className="button secondary"
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((value) => value - 1)}
            >
              Previous
            </button>
            <span>
              Page {riders.page} of {Math.max(riders.pageCount, 1)} · {riders.total} riders
            </span>
            <button
              className="button secondary"
              type="button"
              disabled={page >= riders.pageCount}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </Page>
  );
}

function RiderWalletTransactions({ walletUserId }: { walletUserId: string }) {
  const txs = useAsync(
    () =>
      api.operation<{ data?: Array<Record<string, unknown>> }>(
        'pepsa-payment',
        'finance-account-transactions',
        `?userId=${encodeURIComponent(walletUserId)}&limit=50`,
      ),
    [walletUserId],
  );
  const rows = Array.isArray(txs.data?.data) ? txs.data.data : asRecords(txs.data);
  return (
    <section className="review-section">
      <h2>Recent wallet transactions</h2>
      {txs.loading ? (
        <LoadingState />
      ) : txs.error ? (
        <ErrorState error={txs.error} retry={txs.reload} />
      ) : !rows.length ? (
        <EmptyState
          title="No wallet transactions"
          description="Deposits and withdrawals will appear once this rider’s Pepsa Pay wallet moves funds."
        />
      ) : (
        <div className="table-panel">
          <table aria-label="Rider wallet transactions">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Type</th>
                <th>Direction</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={String(row.transaction_id ?? row.id)}>
                  <td>
                    <strong>{String(row.transaction_id ?? row.provider_reference ?? '—')}</strong>
                  </td>
                  <td>{String(row.type ?? '—')}</td>
                  <td>{String(row.direction ?? '—')}</td>
                  <td>
                    {String(row.currency ?? 'NGN')} {String(row.amount ?? '—')}
                  </td>
                  <td>
                    <StatusBadge value={String(row.status ?? 'unknown')} />
                  </td>
                  <td>{formatMaybeDate(row.created_at ?? row.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function RiderDetailPage() {
  const { riderId = '' } = useParams();
  const detail = useAsync(
    () => api.operation<RiderDetail>(PLATFORM, 'rider-detail', `?riderId=${encodeURIComponent(riderId)}`),
    [riderId],
  );

  if (detail.loading) {
    return (
      <Page eyebrow="Rider 360" title="Rider profile" description="Loading rider record.">
        <LoadingState />
      </Page>
    );
  }
  if (detail.error) {
    return (
      <Page eyebrow="Rider 360" title="Rider profile" description="Operational rider record.">
        <ErrorState error={detail.error} retry={detail.reload} />
      </Page>
    );
  }

  const rider = detail.data!;
  return (
    <Page
      eyebrow="Rider 360"
      title={rider.name}
      description={`${rider.phone ?? 'No phone'} · ${rider.vendor?.name ?? 'Unassigned vendor'}`}
      action={
        <button
          className="button primary"
          type="button"
          onClick={() =>
            exportRows(
              `${rider.name}-orders.csv`,
              ['Order ID', 'Status', 'Correlation ID', 'Accepted', 'Completed'],
              rider.assignments.map((row) => [
                row.orderId,
                row.status,
                row.correlationId ?? '',
                formatMaybeDate(row.acceptedAt),
                row.terminalAt ? formatMaybeDate(row.terminalAt) : '',
              ]),
            )
          }
        >
          Export rider data
        </button>
      }
    >
      <div className="metric-grid">
        <Metric label="Availability" value={rider.activity} note={rider.status} />
        <Metric
          label="Orders"
          value={rider.performance.totalAssignments}
          note={`${rider.performance.active} active`}
        />
        <Metric
          label="Completion rate"
          value={`${rider.performance.completionRate}%`}
          note={`${rider.performance.completed} completed`}
        />
        <Metric
          label="Wallet"
          value={rider.walletStatus ?? 'Not provisioned'}
          note={`KYC tier ${rider.walletKycTier ?? 0}`}
        />
      </div>
      <div className="analytics-grid">
        <AnalyticsCard title="Delivery performance" description="Recent assignment outcomes">
          <ComparisonBarChart
            data={[
              { label: 'Completed', value: rider.performance.completed },
              { label: 'Active', value: rider.performance.active },
              {
                label: 'Other',
                value: Math.max(
                  0,
                  rider.performance.totalAssignments -
                    rider.performance.completed -
                    rider.performance.active,
                ),
              },
            ]}
          />
        </AnalyticsCard>
        <AnalyticsCard title="Assignment mix" description="Secondary outcome breakdown">
          <BreakdownPieChart
            data={[
              { label: 'Completed', value: rider.performance.completed },
              { label: 'Active', value: rider.performance.active },
              {
                label: 'Other',
                value: Math.max(
                  0,
                  rider.performance.totalAssignments -
                    rider.performance.completed -
                    rider.performance.active,
                ),
              },
            ].filter((row) => row.value > 0)}
          />
        </AnalyticsCard>
      </div>
      <div className="detail-grid">
        <article className="panel">
          <h2>Rider information</h2>
          <dl>
            <dt>Email</dt>
            <dd>{rider.email ?? 'Not provided'}</dd>
            <dt>Address</dt>
            <dd>
              {[rider.homeAddress, rider.city, rider.state].filter(Boolean).join(', ') ||
                'Not recorded'}
            </dd>
            <dt>Vendor</dt>
            <dd>{rider.vendor?.name ?? 'Unassigned'}</dd>
            <dt>Last known location</dt>
            <dd>
              {rider.locations[0]
                ? `${rider.locations[0].latitude}, ${rider.locations[0].longitude} · ${formatMaybeDate(rider.locations[0].updatedAt)}`
                : 'No location received'}
            </dd>
          </dl>
        </article>
        <article className="panel">
          <h2>Fleet information</h2>
          <dl>
            <dt>Vehicle</dt>
            <dd>{[rider.vehicleModel, rider.vehicleType].filter(Boolean).join(' ')}</dd>
            <dt>Plate number</dt>
            <dd>{rider.plateNo ?? 'Not recorded'}</dd>
            <dt>Vehicle owner</dt>
            <dd>{rider.ownersName ?? 'Not recorded'}</dd>
            <dt>Provisioning</dt>
            <dd>
              <StatusBadge value={rider.provisioningStatus} />
            </dd>
            <dt>Payment account</dt>
            <dd>{rider.walletAccountNumber ?? 'Not provisioned'}</dd>
          </dl>
          {rider.walletUserId ? (
            <Link className="text-link" to={`/p/pepsa-payment/accounts/${rider.walletUserId}`}>
              Trace wallet transactions
            </Link>
          ) : null}
        </article>
      </div>
      {rider.walletUserId ? <RiderWalletTransactions walletUserId={rider.walletUserId} /> : null}
      <section className="review-section">
        <h2>Order and transaction trace</h2>
        {!rider.assignments.length ? (
          <EmptyState
            title="No rider orders"
            description="Assigned orders will appear here once dispatch assigns this rider."
          />
        ) : (
          <div className="table-panel">
            <table aria-label="Rider assignments">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Status</th>
                  <th>Correlation reference</th>
                  <th>Accepted</th>
                  <th>Completed</th>
                </tr>
              </thead>
              <tbody>
                {rider.assignments.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.orderId}</strong>
                    </td>
                    <td>
                      <StatusBadge value={row.status} />
                    </td>
                    <td>{row.correlationId ?? '—'}</td>
                    <td>{formatMaybeDate(row.acceptedAt)}</td>
                    <td>{row.terminalAt ? formatMaybeDate(row.terminalAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Page>
  );
}

export function RiderOverviewPage() {
  const auth = useAuth();
  const applications = useAsync(
    () =>
      auth.can('rider.applications.read')
        ? api.operation<unknown>(PLATFORM, 'applications-list')
        : Promise.resolve([]),
    [auth.session?.user.id],
  );
  const provisioning = useAsync(
    () =>
      auth.can('rider.provisioning.read')
        ? api.operation<unknown>(PLATFORM, 'wallet-provisioning-list')
        : Promise.resolve([]),
    [auth.session?.user.id],
  );
  const applicationRows = asRecords(applications.data);
  const provisioningRows = asRecords(provisioning.data);
  const applicationCounts = applicationRows.reduce<Record<string, number>>((counts, row) => {
    const status = pickString(row, 'status') ?? 'UNKNOWN';
    counts[status] = (counts[status] ?? 0) + 1;
    return counts;
  }, {});
  const failedJobs = provisioningRows.filter((row) =>
    String(row.status).toUpperCase().includes('FAIL'),
  ).length;
  const pendingJobs = provisioningRows.filter((row) =>
    String(row.status).toUpperCase().includes('PENDING'),
  ).length;
  const error = applications.error || provisioning.error;

  return (
    <Page
      eyebrow="Rider"
      title="Rider operations overview"
      description="Application intake and wallet provisioning workload—counts come from the lists you can access."
    >
      {applications.loading || provisioning.loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState
          error={error}
          retry={() => {
            void applications.reload({ soft: true });
            void provisioning.reload({ soft: true });
          }}
        />
      ) : (
        <>
          <div className="metric-grid">
            <Metric
              label="Applications"
              value={applicationRows.length}
              note="Visible intake records"
            />
            <Metric
              label="Provisioning jobs"
              value={provisioningRows.length}
              note="Wallet workflow records"
            />
            <Metric label="Pending jobs" value={pendingJobs} note="Awaiting completion" />
            <Metric label="Failed jobs" value={failedJobs} note="Need operator attention" />
          </div>
          <div className="analytics-grid">
            <AnalyticsCard title="Provisioning workload" description="Wallet job posture">
              <ComparisonBarChart
                data={[
                  { label: 'Total jobs', value: provisioningRows.length },
                  { label: 'Pending', value: pendingJobs },
                  { label: 'Failed', value: failedJobs },
                ]}
              />
            </AnalyticsCard>
            <AnalyticsCard title="Application pipeline" description="Intake states on loaded applications">
              {Object.keys(applicationCounts).length ? (
                <ComparisonBarChart
                  horizontal
                  data={Object.entries(applicationCounts).map(([label, value]) => ({
                    label: label.replaceAll('_', ' '),
                    value,
                  }))}
                />
              ) : (
                <p className="muted">No applications loaded.</p>
              )}
            </AnalyticsCard>
            <AnalyticsCard title="Application mix" description="Secondary status share">
              <BreakdownPieChart
                data={Object.entries(applicationCounts).map(([label, value]) => ({
                  label: label.replaceAll('_', ' '),
                  value,
                }))}
              />
            </AnalyticsCard>
          </div>
          <div className="content-grid">
            <SectionCard
              eyebrow="Shortcuts"
              title="Where to work next"
              description="Open a queue to review applicants or fix wallet provisioning."
            >
              <div className="attention-list">
                <Link to="/p/rider/riders">
                  <span className="attention-icon warning">→</span>
                  <div>
                    <strong>All riders</strong>
                    <small>Directory search and rider 360 profiles</small>
                  </div>
                </Link>
                <Link to="/p/rider/applications">
                  <span className="attention-icon warning">→</span>
                  <div>
                    <strong>Applications</strong>
                    <small>Public applicant review and vendor placement</small>
                  </div>
                </Link>
                <Link to="/p/rider/wallet-provisioning">
                  <span className="attention-icon warning">→</span>
                  <div>
                    <strong>Wallet provisioning</strong>
                    <small>Retry or reconcile failed wallet jobs</small>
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

export function RiderWalletProvisioningPage() {
  const auth = useAuth();
  const list = useAsync(() => api.operation<unknown>(PLATFORM, 'wallet-provisioning-list'), []);
  const [stepUp, setStepUp] = useState(false);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<{ jobId: string; action: 'RETRY' | 'LINK_VERIFIED' }>();
  const rows = asRecords(list.data);

  const reconcile = async (reason: string) => {
    if (!confirm) return;
    const outcome = await executeCriticalOperation({
      platformKey: PLATFORM,
      operation: 'wallet-provisioning-reconcile',
      reason,
      payload: { jobId: confirm.jobId, action: confirm.action },
      requesterId: auth.session?.user.id,
    });
    setConfirm(undefined);
    setMessage(
      outcome.status === 'requested'
        ? criticalRequestMessage('wallet-provisioning-reconcile')
        : 'Wallet reconciliation completed.',
    );
    if (outcome.status === 'executed') await list.reload({ soft: true });
  };

  return (
    <Page
      eyebrow="Rider"
      title="Wallet provisioning"
      description="Review durable rider wallet jobs and safely reconcile known failures or operator-verified links."
      action={<MfaButton onStepUp={() => setStepUp(true)} />}
    >
      <ConfirmDialog
        open={Boolean(confirm)}
        title="Reconcile wallet provisioning"
        description="Explain why you are retrying or confirming this wallet link. The action is audited and may require approval."
        confirmLabel="Continue"
        onClose={() => setConfirm(undefined)}
        onConfirm={(reason) => reconcile(reason)}
      />
      {message ? <p className="banner success">{message}</p> : null}
      {list.loading ? (
        <LoadingState />
      ) : list.error ? (
        <ErrorState error={list.error} retry={list.reload} />
      ) : !rows.length ? (
        <EmptyState
          title="No provisioning exceptions"
          description="When wallet jobs fail or stall, they will appear here for reconciliation."
        />
      ) : (
        <div className="table-panel">
          <table aria-label="Wallet provisioning jobs">
            <thead>
              <tr>
                <th>Rider</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Updated</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const id = pickString(row, 'id') ?? '';
                return (
                  <tr key={id}>
                    <td>{pickString(row, 'riderId', 'rider_id') ?? '—'}</td>
                    <td>
                      <StatusBadge value={pickString(row, 'status') ?? 'unknown'} />
                    </td>
                    <td>{String(row.attempts ?? '—')}</td>
                    <td>{formatMaybeDate(row.updatedAt ?? row.updated_at)}</td>
                    <td>
                      <div className="inline-actions">
                        <button
                          className="text-link"
                          type="button"
                          disabled={!auth.can('rider.provisioning.manage')}
                          onClick={() => setConfirm({ jobId: id, action: 'RETRY' })}
                        >
                          Retry
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {stepUp ? <StepUpDialog close={() => setStepUp(false)} /> : null}
    </Page>
  );
}

export function RiderInsuranceClaimsPage() {
  const auth = useAuth();
  const list = useAsync(() => api.operation<unknown>(PLATFORM, 'insurance-claims-list'), []);
  const [stepUp, setStepUp] = useState(false);
  const [message, setMessage] = useState('');
  const [reviewTarget, setReviewTarget] = useState<{
    claimId: string;
    decision: 'APPROVED' | 'REJECTED';
  }>();
  const rows = asRecords(list.data);

  const submitReview = async (reason: string) => {
    if (!reviewTarget) return;
    const outcome = await executeCriticalOperation({
      platformKey: PLATFORM,
      operation: 'insurance-claim-review',
      reason,
      payload: {
        claimId: reviewTarget.claimId,
        decision: reviewTarget.decision,
        reason,
      },
      requesterId: auth.session?.user.id,
    });
    setReviewTarget(undefined);
    setMessage(
      outcome.status === 'requested'
        ? criticalRequestMessage('insurance-claim-review')
        : 'Claim review completed. No payout was initiated.',
    );
    if (outcome.status === 'executed') await list.reload({ soft: true });
  };

  return (
    <Page
      eyebrow="Rider"
      title="Insurance claims"
      description="Govern append-only rider claim requests. Approval records a review decision only and never initiates payout."
      action={<MfaButton onStepUp={() => setStepUp(true)} />}
    >
      <ConfirmDialog
        open={Boolean(reviewTarget)}
        title={
          reviewTarget?.decision === 'APPROVED' ? 'Approve insurance claim' : 'Reject insurance claim'
        }
        description="Document why you are recording this review decision. Payout is never triggered from this screen."
        danger={reviewTarget?.decision === 'REJECTED'}
        confirmLabel={reviewTarget?.decision === 'APPROVED' ? 'Approve' : 'Reject'}
        onClose={() => setReviewTarget(undefined)}
        onConfirm={(reason) => submitReview(reason)}
      />
      {message ? <p className="banner success">{message}</p> : null}
      {list.loading ? (
        <LoadingState />
      ) : list.error ? (
        <ErrorState error={list.error} retry={list.reload} />
      ) : !rows.length ? (
        <EmptyState
          title="No insurance claims"
          description="Rider-submitted claims awaiting review will appear here."
        />
      ) : (
        <div className="table-panel">
          <table aria-label="Insurance claims">
            <thead>
              <tr>
                <th>Rider</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Submitted</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const id = pickString(row, 'id') ?? '';
                const rider =
                  row.rider && typeof row.rider === 'object'
                    ? (row.rider as Record<string, unknown>)
                    : {};
                return (
                  <tr key={id}>
                    <td>{pickString(rider, 'name') ?? pickString(row, 'riderId') ?? '—'}</td>
                    <td>{pickString(row, 'reason') ?? '—'}</td>
                    <td>
                      <StatusBadge value={pickString(row, 'status') ?? 'unknown'} />
                    </td>
                    <td>{formatMaybeDate(row.createdAt ?? row.created_at)}</td>
                    <td>
                      <div className="inline-actions">
                        <button
                          className="text-link"
                          type="button"
                          disabled={!auth.can('rider.insurance.manage')}
                          onClick={() => setReviewTarget({ claimId: id, decision: 'APPROVED' })}
                        >
                          Approve
                        </button>
                        <button
                          className="text-link"
                          type="button"
                          disabled={!auth.can('rider.insurance.manage')}
                          onClick={() => setReviewTarget({ claimId: id, decision: 'REJECTED' })}
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {stepUp ? <StepUpDialog close={() => setStepUp(false)} /> : null}
    </Page>
  );
}

export function RiderApplicationsPage() {
  const [search, setSearch] = useState('');
  const list = useAsync(
    () =>
      api.operation<unknown>(
        PLATFORM,
        'applications-list',
        search ? `?search=${encodeURIComponent(search)}` : '',
      ),
    [search],
  );
  const rows = asRecords(list.data);

  return (
    <Page
      eyebrow="Rider intake"
      title="Rider applications"
      description="Review public applicants and connect suitable candidates to an available vendor."
    >
      <div className="filter-bar">
        <label>
          Search applications
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, phone, or reference"
          />
        </label>
      </div>
      {list.loading ? (
        <LoadingState />
      ) : list.error ? (
        <ErrorState error={list.error} retry={list.reload} />
      ) : !rows.length ? (
        <EmptyState
          title={search.trim() ? 'No matching applications' : 'No rider applications'}
          description={
            search.trim()
              ? 'Try another name, phone, or reference code.'
              : 'New public applications will appear here as riders sign up.'
          }
        />
      ) : (
        <div className="table-panel">
          <table aria-label="Rider applications">
            <thead>
              <tr>
                <th>Applicant</th>
                <th>Phone</th>
                <th>Preferred vehicle</th>
                <th>Status</th>
                <th>Submitted</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const id = pickString(row, 'id') ?? '';
                return (
                  <tr key={id}>
                    <td>
                      <strong>{pickString(row, 'fullName') ?? 'Unnamed applicant'}</strong>
                      <br />
                      <small>{pickString(row, 'reference')}</small>
                    </td>
                    <td>{pickString(row, 'phone') ?? '—'}</td>
                    <td>
                      {pickString(row, 'preferredVehicle')?.replaceAll('_', ' ') ?? 'No preference'}
                    </td>
                    <td>
                      <StatusBadge value={pickString(row, 'status') ?? 'unknown'} />
                    </td>
                    <td>{formatMaybeDate(row.createdAt)}</td>
                    <td>
                      <Link className="text-link" to={`/p/rider/applications/${id}`}>
                        Review
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}

export function RiderApplicationDetailPage() {
  const auth = useAuth();
  const { applicationId = '' } = useParams();
  const detail = useAsync(
    () =>
      api.operation<Record<string, unknown>>(
        PLATFORM,
        'application-get',
        `?applicationId=${encodeURIComponent(applicationId)}`,
      ),
    [applicationId],
  );
  const [vendorId, setVendorId] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const vendors =
    detail.data && Array.isArray(detail.data.vendorSuggestions)
      ? (detail.data.vendorSuggestions as Array<Record<string, unknown>>)
      : [];

  const review = async (decision: 'IN_REVIEW' | 'REJECTED' | 'ASSIGNED') => {
    await api.mutate(PLATFORM, 'application-review', note, {
      applicationId,
      decision,
      note,
      ...(decision === 'ASSIGNED' ? { vendorId } : {}),
      actorId: auth.session?.user.id,
    });
    setMessage('Application review saved.');
    await detail.reload({ soft: true });
  };

  return (
    <Page
      eyebrow="Rider application"
      title={pickString(detail.data ?? {}, 'fullName') ?? 'Applicant review'}
      description="Restricted identity summary and vendor placement decision."
    >
      {message ? <p className="banner success">{message}</p> : null}
      {detail.loading ? (
        <LoadingState />
      ) : detail.error ? (
        <ErrorState error={detail.error} retry={detail.reload} />
      ) : detail.data ? (
        <div className="detail-grid">
          <article className="panel">
            <h2>Applicant</h2>
            <dl>
              <dt>Reference</dt>
              <dd>{pickString(detail.data, 'reference')}</dd>
              <dt>Phone</dt>
              <dd>{pickString(detail.data, 'phone')}</dd>
              <dt>Email</dt>
              <dd>{pickString(detail.data, 'email') ?? 'Not provided'}</dd>
              <dt>Date of birth</dt>
              <dd>{formatMaybeDate(detail.data.dateOfBirth)}</dd>
              <dt>Gender</dt>
              <dd>{pickString(detail.data, 'gender')}</dd>
              <dt>NIN</dt>
              <dd>{pickString(detail.data, 'ninMasked')}</dd>
              <dt>Address</dt>
              <dd>{pickString(detail.data, 'residentialAddress')}</dd>
              <dt>Status</dt>
              <dd>
                <StatusBadge value={pickString(detail.data, 'status') ?? 'unknown'} />
              </dd>
              <dt>Provisioned rider</dt>
              <dd>{pickString(detail.data, 'provisionedUserId') ?? 'Not provisioned yet'}</dd>
            </dl>
            {detail.data.profile && typeof detail.data.profile === 'object' ? (
              <>
                <h3>Guarantor / vehicle</h3>
                <pre className="code-block">{JSON.stringify(detail.data.profile, null, 2)}</pre>
              </>
            ) : null}
            {Array.isArray(detail.data.documents) && detail.data.documents.length ? (
              <>
                <h3>Documents</h3>
                <ul>
                  {(detail.data.documents as Array<Record<string, unknown>>).map((doc) => (
                    <li key={String(doc.type)}>
                      {String(doc.type)} · {String(doc.fileName ?? doc.path ?? 'file')}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </article>
          <article className="panel">
            <h2>Review decision</h2>
            <label>
              Vendor
              <select value={vendorId} onChange={(event) => setVendorId(event.target.value)}>
                <option value="">Select an available vendor</option>
                {vendors.map((vendor) => (
                  <option key={String(vendor.id)} value={String(vendor.id)}>
                    {String(vendor.name)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Review note
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Explain the decision"
              />
            </label>
            <div className="inline-actions">
              <button
                className="button secondary"
                type="button"
                disabled={note.trim().length < 5}
                onClick={() => void review('IN_REVIEW')}
              >
                Mark in review
              </button>
              <button
                className="button secondary"
                type="button"
                disabled={note.trim().length < 5}
                onClick={() => void review('REJECTED')}
              >
                Reject
              </button>
              <button
                className="button primary"
                type="button"
                disabled={!vendorId || note.trim().length < 5}
                onClick={() => void review('ASSIGNED')}
              >
                Assign vendor
              </button>
            </div>
          </article>
        </div>
      ) : null}
    </Page>
  );
}