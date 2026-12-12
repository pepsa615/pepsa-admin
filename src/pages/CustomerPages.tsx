import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../app/AuthContext.js';
import { Page } from '../components/Page.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { api } from '../core/api.js';
import { criticalRequestMessage, executeCriticalOperation } from '../core/criticalOperation.js';
import { useAsync } from '../core/useAsync.js';
import { AnalyticsCard } from '../components/Analytics.js';
import { BreakdownPieChart, ComparisonBarChart } from '../components/Charts.js';
import { ConfirmDialog } from '../components/ui.js';

const PLATFORM = 'customer';
type CustomerSummary = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  isActive: boolean;
  kycStatus: string;
  onboardingStatus: string;
  orderCount: number;
  walletStatus?: string;
  createdAt: string;
};
type CustomerDetail = CustomerSummary & {
  dob: string;
  gender: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  deactivatedAt?: string;
  lastLoginAt?: string;
  walletAccountNumber?: string;
  walletAccountName?: string;
  walletBankName?: string;
  walletCurrency?: string;
  customerWallet?: { currency: string; availableBalanceMinor: string; ledgerBalanceMinor: string };
  refreshTokens: Array<{
    id: string;
    deviceName?: string;
    platform?: string;
    ip?: string;
    revoked: boolean;
    lastUsedAt: string;
    expiresAt: string;
  }>;
  orders: Array<{
    id: string;
    clientReferenceId: string;
    deliveryType: string;
    orderStatus: string;
    paymentStatus: string;
    pickupAddress: string;
    deliveryAddress: string;
    amount: string;
    currency: string;
    createdAt: string;
  }>;
  walletOperations: Array<{
    id: string;
    type: string;
    status: string;
    amountMinor: string;
    currency: string;
    reference: string;
    createdAt: string;
  }>;
  adminAuditEvents: Array<{ id: string; action: string; reason?: string; createdAt: string }>;
};

const money = (minor?: string, currency = 'NGN') =>
  `${currency} ${(Number(minor ?? 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
const humanize = (value?: string) => value?.replaceAll('_', ' ').toLowerCase() ?? '—';
const date = (value?: string, withTime = false) => {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return withTime ? parsed.toLocaleString() : parsed.toLocaleDateString();
};
const initials = (name?: string) =>
  (name ?? 'Customer')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

export function CustomerOverviewPage() {
  const list = useAsync(
    () => api.operation<{ items: CustomerSummary[] }>(PLATFORM, 'customers-list'),
    [],
  );
  const customers = list.data?.items ?? [];
  const active = customers.filter((customer) => customer.isActive).length;
  const approved = customers.filter((customer) => customer.kycStatus === 'APPROVED').length;
  const pending = customers.filter((customer) => customer.kycStatus === 'PENDING').length;
  const orders = customers.reduce((sum, customer) => sum + customer.orderCount, 0);
  const kycCounts = customers.reduce<Record<string, number>>((counts, customer) => {
    counts[customer.kycStatus] = (counts[customer.kycStatus] ?? 0) + 1;
    return counts;
  }, {});
  return (
    <Page
      eyebrow="Customer"
      title="Customer overview"
      description="Headline counts from the customer directory API—active accounts, KYC posture, and order volume."
    >
      {list.loading ? <LoadingState /> : list.error ? <ErrorState error={list.error} retry={list.reload} /> : <>
        <div className="metric-grid">
          <article className="metric"><span>Customers</span><strong>{customers.length}</strong><small>Visible production accounts</small></article>
          <article className="metric"><span>Active accounts</span><strong>{active}</strong><small>{customers.length - active} deactivated</small></article>
          <article className="metric"><span>KYC approved</span><strong>{approved}</strong><small>{pending} pending</small></article>
          <article className="metric"><span>Orders</span><strong>{orders}</strong><small>Across visible customers</small></article>
        </div>
        <div className="analytics-grid">
          <AnalyticsCard title="Account activity" description="Access and delivery volume">
            <ComparisonBarChart
              data={[
                { label: 'Active accounts', value: active },
                { label: 'Inactive accounts', value: customers.length - active },
                { label: 'Orders', value: orders },
              ]}
            />
          </AnalyticsCard>
          <AnalyticsCard title="KYC distribution" description="Verification posture on visible customers">
            {Object.keys(kycCounts).length ? (
              <ComparisonBarChart
                horizontal
                data={Object.entries(kycCounts).map(([label, value]) => ({
                  label: label.replaceAll('_', ' '),
                  value,
                }))}
              />
            ) : (
              <p className="muted">No KYC states reported.</p>
            )}
          </AnalyticsCard>
          <AnalyticsCard title="KYC mix" description="Secondary share by status">
            <BreakdownPieChart
              data={Object.entries(kycCounts).map(([label, value]) => ({
                label: label.replaceAll('_', ' '),
                value,
              }))}
            />
          </AnalyticsCard>
        </div>
      </>}
    </Page>
  );
}

export function CustomerDirectoryPage() {
  const [search, setSearch] = useState('');
  const list = useAsync(
    () =>
      api.operation<{ items: CustomerSummary[] }>(
        PLATFORM,
        'customers-list',
        search ? `?search=${encodeURIComponent(search)}` : '',
      ),
    [search],
  );
  return (
    <Page
      eyebrow="Customer operations"
      title="Customers"
      description="Find a customer by name, email, or phone, then open their profile for deliveries, wallet activity, and sessions."
    >
      <div className="filter-bar">
        <label>
          Search customers
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, email, or phone"
          />
        </label>
      </div>
      {list.loading ? (
        <LoadingState />
      ) : list.error ? (
        <ErrorState error={list.error} retry={list.reload} />
      ) : !list.data?.items.length ? (
        <EmptyState
          title={search.trim() ? 'No customers match your search' : 'No customers yet'}
          description={
            search.trim()
              ? 'Try another name, phone number, or email address.'
              : 'Customer accounts appear here after people register on the consumer app.'
          }
        />
      ) : (
        <div className="table-panel">
          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Phone</th>
                <th>KYC</th>
                <th>Orders</th>
                <th>Account</th>
                <th>Joined</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((customer) => (
                <tr key={customer.id}>
                  <td>
                    <strong>{customer.fullName}</strong>
                    <br />
                    <small>{customer.email}</small>
                  </td>
                  <td>{customer.phone}</td>
                  <td>
                    <StatusBadge value={customer.kycStatus} />
                  </td>
                  <td>{customer.orderCount}</td>
                  <td>
                    <StatusBadge value={customer.isActive ? 'active' : 'deactivated'} />
                  </td>
                  <td>{new Date(customer.createdAt).toLocaleDateString()}</td>
                  <td>
                    <Link className="text-link" to={`/p/customer/customers/${customer.id}`}>
                      View customer
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}

export function CustomerDetailPage() {
  const auth = useAuth();
  const { userId = '' } = useParams();
  const detail = useAsync(
    () =>
      api.operation<CustomerDetail>(
        PLATFORM,
        'customer-detail',
        `?userId=${encodeURIComponent(userId)}`,
      ),
    [userId],
  );
  const [message, setMessage] = useState('');
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [provisionDialogOpen, setProvisionDialogOpen] = useState(false);
  const [statusError, setStatusError] = useState('');
  const changeStatus = async (reason: string) => {
    if (!detail.data) return;
    setStatusError('');
    try {
      const outcome = await executeCriticalOperation({
        platformKey: PLATFORM,
        operation: 'customer-status',
        reason,
        payload: { userId, active: !detail.data.isActive },
        requesterId: auth.session?.user.id,
      });
      setMessage(
        outcome.status === 'requested'
          ? criticalRequestMessage('customer-status')
          : 'Customer status updated.',
      );
      setStatusDialogOpen(false);
      if (outcome.status === 'executed') await detail.reload({ soft: true });
    } catch (cause) {
      setStatusError(cause instanceof Error ? cause.message : 'Status change failed');
    }
  };
  const provisionWallet = async (reason: string) => {
    setStatusError('');
    try {
      const outcome = await executeCriticalOperation({
        platformKey: PLATFORM,
        operation: 'customer-wallet-provision',
        reason,
        payload: { userId },
        requesterId: auth.session?.user.id,
      });
      setMessage(outcome.status === 'requested' ? criticalRequestMessage('customer-wallet-provision') : 'Customer payment account provisioned.');
      setProvisionDialogOpen(false);
      if (outcome.status === 'executed') await detail.reload({ soft: true });
    } catch (cause) {
      setStatusError(cause instanceof Error ? cause.message : 'Provisioning failed');
    }
  };
  const customer = detail.data;
  const completedOrders =
    customer?.orders.filter((order) => order.orderStatus.toLowerCase() === 'completed').length ?? 0;
  const activeSessions = customer?.refreshTokens.filter((session) => !session.revoked).length ?? 0;
  return (
    <Page
      eyebrow="Customer operations"
      title={customer?.fullName ?? 'Customer details'}
      description="Identity, verification, deliveries, Pepsa Pay wallet, active sessions, and admin audit history."
    >
      {message ? <p className="banner success">{message}</p> : null}
      {detail.loading ? (
        <LoadingState />
      ) : detail.error ? (
        <ErrorState error={detail.error} retry={detail.reload} />
      ) : customer ? (
        <div className="customer-profile">
          <section className="customer-profile-hero">
            <div className="customer-profile-avatar" aria-hidden="true">
              {initials(customer.fullName)}
            </div>
            <div className="customer-profile-identity">
              <div className="customer-profile-title">
                <h2>{customer.fullName}</h2>
                <StatusBadge value={customer.isActive ? 'active' : 'deactivated'} />
              </div>
              <p>
                {customer.email}
                <span aria-hidden="true">·</span>
                {customer.phone}
              </p>
              <div className="customer-profile-meta">
                <span>Customer since {date(customer.createdAt)}</span>
                <span>
                  Last login {customer.lastLoginAt ? date(customer.lastLoginAt, true) : 'never'}
                </span>
              </div>
            </div>
            <div className="customer-profile-actions">
              <Link className="button secondary" to="/p/customer/customers">
                Back to customers
              </Link>
              {!customer.walletAccountNumber ? (
                <button className="button secondary" disabled={!auth.can('customer.customers.manage')} onClick={() => { setStatusError(''); setProvisionDialogOpen(true); }}>
                  Provision payment account
                </button>
              ) : null}
              <button
                className={customer.isActive ? 'button danger' : 'button primary'}
                disabled={!auth.can('customer.customers.manage')}
                onClick={() => {
                  setStatusError('');
                  setStatusDialogOpen(true);
                }}
              >
                {customer.isActive ? 'Deactivate customer' : 'Reactivate customer'}
              </button>
            </div>
          </section>
          <ConfirmDialog
            open={statusDialogOpen}
            title={customer.isActive ? 'Deactivate customer' : 'Reactivate customer'}
            description={
              customer.isActive
                ? 'This blocks the customer from signing in until an administrator reactivates the account.'
                : 'This restores sign-in access for the customer account.'
            }
            confirmLabel={customer.isActive ? 'Deactivate' : 'Reactivate'}
            danger={customer.isActive}
            minReasonLength={5}
            error={statusError}
            onClose={() => setStatusDialogOpen(false)}
            onConfirm={(reason) => void changeStatus(reason)}
          />
          <ConfirmDialog
            open={provisionDialogOpen}
            title="Provision customer payment account"
            description="Retry the idempotent Pepsa Pay account provisioning flow for this customer."
            confirmLabel="Provision account"
            minReasonLength={5}
            error={statusError}
            onClose={() => setProvisionDialogOpen(false)}
            onConfirm={(reason) => void provisionWallet(reason)}
          />

          <div className="customer-stat-grid">
            <article className="customer-stat">
              <span>Available balance</span>
              <strong>
                {money(
                  customer.customerWallet?.availableBalanceMinor,
                  customer.customerWallet?.currency,
                )}
              </strong>
              <small>{customer.walletBankName ?? 'Wallet account not provisioned'}</small>
            </article>
            <article className="customer-stat">
              <span>Total orders</span>
              <strong>{customer.orderCount}</strong>
              <small>{completedOrders} completed in recent history</small>
            </article>
            <article className="customer-stat">
              <span>Wallet activity</span>
              <strong>{customer.walletOperations.length}</strong>
              <small>Recent recorded operations</small>
            </article>
            <article className="customer-stat">
              <span>Active sessions</span>
              <strong>{activeSessions}</strong>
              <small>{customer.refreshTokens.length} session records</small>
            </article>
          </div>

          <div className="customer-profile-grid">
            <div className="customer-profile-main">
              <section className="customer-card">
                <header className="customer-card-heading">
                  <div>
                    <p className="eyebrow">Deliveries</p>
                    <h2>Recent orders</h2>
                  </div>
                  <span>{customer.orders.length} shown</span>
                </header>
                {!customer.orders.length ? (
                  <EmptyState
                    title="No orders"
                    description="This customer has not created an order."
                  />
                ) : (
                  <div className="customer-table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Order</th>
                          <th>Route</th>
                          <th>Delivery</th>
                          <th>Amount</th>
                          <th>Status</th>
                          <th>Created</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customer.orders.map((order) => (
                          <tr key={order.id}>
                            <td>
                              <strong>{order.clientReferenceId}</strong>
                              <small>{order.id}</small>
                            </td>
                            <td>
                              <span className="customer-route">
                                <b>{order.pickupAddress}</b>
                                <i aria-hidden="true" />
                                <b>{order.deliveryAddress}</b>
                              </span>
                            </td>
                            <td>{humanize(order.deliveryType)}</td>
                            <td>
                              <strong>
                                {order.currency} {Number(order.amount).toLocaleString()}
                              </strong>
                              <small>{humanize(order.paymentStatus)}</small>
                            </td>
                            <td>
                              <StatusBadge value={order.orderStatus} />
                            </td>
                            <td>{date(order.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="customer-card">
                <header className="customer-card-heading">
                  <div>
                    <p className="eyebrow">Pepsa Pay</p>
                    <h2>Wallet activity</h2>
                  </div>
                  <span>{customer.walletOperations.length} shown</span>
                </header>
                {!customer.walletOperations.length ? (
                  <EmptyState
                    title="No wallet activity"
                    description="No recent wallet operation is recorded for this customer."
                  />
                ) : (
                  <div className="customer-table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Transaction</th>
                          <th>Type</th>
                          <th>Amount</th>
                          <th>Status</th>
                          <th>Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customer.walletOperations.map((operation) => (
                          <tr key={operation.id}>
                            <td>
                              <strong>{operation.reference}</strong>
                              <small>{operation.id}</small>
                            </td>
                            <td>{humanize(operation.type)}</td>
                            <td>
                              <strong>{money(operation.amountMinor, operation.currency)}</strong>
                            </td>
                            <td>
                              <StatusBadge value={operation.status} />
                            </td>
                            <td>{date(operation.createdAt, true)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="customer-card">
                <header className="customer-card-heading">
                  <div>
                    <p className="eyebrow">Security</p>
                    <h2>Sessions and devices</h2>
                  </div>
                  <span>{activeSessions} active</span>
                </header>
                {!customer.refreshTokens.length ? (
                  <EmptyState
                    title="No sessions"
                    description="This customer has no recorded sessions."
                  />
                ) : (
                  <div className="customer-session-list">
                    {customer.refreshTokens.map((session) => (
                      <article key={session.id}>
                        <div className="customer-session-icon" aria-hidden="true">
                          {session.platform?.toLowerCase().includes('mobile') ? 'M' : 'W'}
                        </div>
                        <div>
                          <strong>
                            {session.deviceName ?? session.platform ?? 'Unknown device'}
                          </strong>
                          <span>
                            {session.ip ?? 'IP unavailable'} · Last used{' '}
                            {date(session.lastUsedAt, true)}
                          </span>
                          <small>Expires {date(session.expiresAt, true)}</small>
                        </div>
                        <StatusBadge value={session.revoked ? 'revoked' : 'active'} />
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <aside className="customer-profile-side">
              <section className="customer-card">
                <header className="customer-card-heading">
                  <div>
                    <p className="eyebrow">Identity</p>
                    <h2>Personal information</h2>
                  </div>
                </header>
                <dl className="customer-details-list">
                  <div>
                    <dt>Full name</dt>
                    <dd>{customer.fullName}</dd>
                  </div>
                  <div>
                    <dt>Email address</dt>
                    <dd>{customer.email}</dd>
                  </div>
                  <div>
                    <dt>Phone number</dt>
                    <dd>{customer.phone}</dd>
                  </div>
                  <div>
                    <dt>Date of birth</dt>
                    <dd>{date(customer.dob)}</dd>
                  </div>
                  <div>
                    <dt>Gender</dt>
                    <dd>{humanize(customer.gender)}</dd>
                  </div>
                  <div>
                    <dt>Internal user ID</dt>
                    <dd className="customer-reference">{customer.id}</dd>
                  </div>
                </dl>
              </section>

              <section className="customer-card">
                <header className="customer-card-heading">
                  <div>
                    <p className="eyebrow">Verification</p>
                    <h2>Account health</h2>
                  </div>
                </header>
                <div className="customer-health-list">
                  <div>
                    <span>Email verification</span>
                    <StatusBadge value={customer.emailVerified ? 'verified' : 'unverified'} />
                  </div>
                  <div>
                    <span>Phone verification</span>
                    <StatusBadge value={customer.phoneVerified ? 'verified' : 'unverified'} />
                  </div>
                  <div>
                    <span>KYC status</span>
                    <StatusBadge value={customer.kycStatus} />
                  </div>
                  <div>
                    <span>Onboarding</span>
                    <StatusBadge value={customer.onboardingStatus} />
                  </div>
                  <div>
                    <span>Wallet</span>
                    <StatusBadge
                      value={
                        customer.walletStatus ??
                        (customer.walletAccountNumber ? 'active' : 'not provisioned')
                      }
                    />
                  </div>
                </div>
              </section>

              <section className="customer-card customer-pay-card">
                <header className="customer-card-heading">
                  <div>
                    <p className="eyebrow">Payment account</p>
                    <h2>{customer.walletBankName ?? 'Not provisioned'}</h2>
                  </div>
                </header>
                <strong className="customer-account-number">
                  {customer.walletAccountNumber ?? 'No account number'}
                </strong>
                <span>{customer.walletAccountName ?? customer.fullName}</span>
                <dl className="customer-balance-list">
                  <div>
                    <dt>Available</dt>
                    <dd>
                      {money(
                        customer.customerWallet?.availableBalanceMinor,
                        customer.customerWallet?.currency,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Ledger</dt>
                    <dd>
                      {money(
                        customer.customerWallet?.ledgerBalanceMinor,
                        customer.customerWallet?.currency,
                      )}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="customer-card">
                <header className="customer-card-heading">
                  <div>
                    <p className="eyebrow">Administration</p>
                    <h2>Activity history</h2>
                  </div>
                </header>
                {!customer.adminAuditEvents.length ? (
                  <p className="customer-empty-note">No administrative actions recorded.</p>
                ) : (
                  <div className="customer-audit-list">
                    {customer.adminAuditEvents.map((event) => (
                      <article key={event.id}>
                        <i aria-hidden="true" />
                        <div>
                          <strong>{humanize(event.action)}</strong>
                          <span>{event.reason ?? 'No reason supplied'}</span>
                          <small>{date(event.createdAt, true)}</small>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </aside>
          </div>
        </div>
      ) : null}
    </Page>
  );
}

type ReferralProgram = {
  enabled: boolean;
  rewardPoints: number;
  thresholdNgn: number;
  pointsToNgnRate: number;
  spendCapNgn: number | null;
  spentNgn: number;
  startsAt?: string | null;
  endsAt?: string | null;
};

type ReferralCampaign = {
  id: string;
  code: string;
  name: string;
  bonusAmount: number;
  isActive: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  maxRedemptions: number | null;
  redeemedCount: number;
  budgetNgn: number | null;
  spentNgn: number;
};

export function CustomerReferralPage() {
  const auth = useAuth();
  const canManage = auth.can('customer.referral.manage');
  const program = useAsync(() => api.operation<ReferralProgram>(PLATFORM, 'referral-program-get'), []);
  const campaigns = useAsync(
    () => api.operation<{ items: ReferralCampaign[] }>(PLATFORM, 'referral-campaigns-list'),
    [],
  );
  const stats = useAsync(() => api.operation<{
    byStatus: Record<string, number>;
    bySource: Array<{ source: string; count: number; points: number }>;
    programSpentNgn: number;
    programCapNgn: number | null;
    campaignCount: number;
  }>(PLATFORM, 'referral-stats'), []);

  const [draft, setDraft] = useState<Partial<ReferralProgram>>({});
  const [saving, setSaving] = useState(false);
  const [campaignForm, setCampaignForm] = useState({
    code: '',
    name: '',
    bonusAmount: '500',
    budgetNgn: '',
    maxRedemptions: '',
  });
  const [message, setMessage] = useState<string | null>(null);

  const current = { ...program.data, ...draft } as ReferralProgram;

  const saveProgram = async () => {
    if (!canManage || !program.data) return;
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        enabled: current.enabled,
        rewardPoints: Number(current.rewardPoints),
        thresholdNgn: Number(current.thresholdNgn),
        pointsToNgnRate: Number(current.pointsToNgnRate),
        spendCapNgn: current.spendCapNgn,
        startsAt: current.startsAt ?? null,
        endsAt: current.endsAt ?? null,
      };
      const outcome = await executeCriticalOperation({
        platformKey: PLATFORM,
        operation: 'referral-program-update',
        reason: 'Update customer referral program settings',
        payload,
        requesterId: auth.session?.user.id,
      });
      setMessage(
        outcome.status === 'requested'
          ? criticalRequestMessage('referral-program-update')
          : 'Program saved',
      );
      if (outcome.status === 'executed') {
        setDraft({});
        await program.reload({ soft: true });
        await stats.reload({ soft: true });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const createCampaign = async () => {
    if (!canManage) return;
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        code: campaignForm.code,
        name: campaignForm.name,
        bonusAmount: Number(campaignForm.bonusAmount),
        budgetNgn: campaignForm.budgetNgn ? Number(campaignForm.budgetNgn) : null,
        maxRedemptions: campaignForm.maxRedemptions ? Number(campaignForm.maxRedemptions) : null,
      };
      const outcome = await executeCriticalOperation({
        platformKey: PLATFORM,
        operation: 'referral-campaign-create',
        reason: 'Create referral campaign',
        payload,
        requesterId: auth.session?.user.id,
      });
      setMessage(
        outcome.status === 'requested'
          ? criticalRequestMessage('referral-campaign-create')
          : 'Campaign created',
      );
      if (outcome.status === 'executed') {
        setCampaignForm({ code: '', name: '', bonusAmount: '500', budgetNgn: '', maxRedemptions: '' });
        await campaigns.reload({ soft: true });
        await stats.reload({ soft: true });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Create failed');
    } finally {
      setSaving(false);
    }
  };

  const toggleCampaign = async (campaign: ReferralCampaign) => {
    if (!canManage) return;
    setSaving(true);
    setMessage(null);
    try {
      const outcome = await executeCriticalOperation({
        platformKey: PLATFORM,
        operation: 'referral-campaign-update',
        reason: campaign.isActive ? 'Disable referral campaign' : 'Enable referral campaign',
        payload: { campaignId: campaign.id, isActive: !campaign.isActive },
        requesterId: auth.session?.user.id,
      });
      setMessage(
        outcome.status === 'requested'
          ? criticalRequestMessage('referral-campaign-update')
          : `Campaign ${campaign.isActive ? 'disabled' : 'enabled'}`,
      );
      if (outcome.status === 'executed') await campaigns.reload({ soft: true });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page
      eyebrow="Customer"
      title="Referrals & credits"
      description="Program kill switch, issuance cap, point rate, and company campaigns. Credits redeem against the promo float on Pepsa Pay."
    >
      {message ? <p className="customer-empty-note">{message}</p> : null}
      {program.loading || campaigns.loading ? (
        <LoadingState />
      ) : program.error ? (
        <ErrorState error={program.error} retry={program.reload} />
      ) : (
        <div className="customer-detail-grid">
          <section className="customer-card">
            <header className="customer-card-heading">
              <div>
                <p className="eyebrow">Universal program</p>
                <h2>Invite rewards</h2>
              </div>
              {canManage ? (
                <button className="button primary" type="button" disabled={saving} onClick={() => void saveProgram()}>
                  {saving ? 'Saving…' : 'Save program'}
                </button>
              ) : null}
            </header>
            <dl className="customer-meta-grid">
              <div>
                <dt>Enabled</dt>
                <dd>
                  <label>
                    <input
                      type="checkbox"
                      checked={Boolean(current.enabled)}
                      disabled={!canManage}
                      onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
                    />{' '}
                    {current.enabled ? 'On' : 'Off'}
                  </label>
                </dd>
              </div>
              <div>
                <dt>Reward points</dt>
                <dd>
                  <input
                    type="number"
                    value={current.rewardPoints ?? 0}
                    disabled={!canManage}
                    onChange={(e) => setDraft((d) => ({ ...d, rewardPoints: Number(e.target.value) }))}
                  />
                </dd>
              </div>
              <div>
                <dt>Threshold (NGN spend)</dt>
                <dd>
                  <input
                    type="number"
                    value={current.thresholdNgn ?? 0}
                    disabled={!canManage}
                    onChange={(e) => setDraft((d) => ({ ...d, thresholdNgn: Number(e.target.value) }))}
                  />
                </dd>
              </div>
              <div>
                <dt>Points → NGN rate</dt>
                <dd>
                  <input
                    type="number"
                    step="0.01"
                    value={current.pointsToNgnRate ?? 1}
                    disabled={!canManage}
                    onChange={(e) => setDraft((d) => ({ ...d, pointsToNgnRate: Number(e.target.value) }))}
                  />
                </dd>
              </div>
              <div>
                <dt>Spend cap (NGN issued)</dt>
                <dd>
                  <input
                    type="number"
                    placeholder="Unlimited"
                    value={current.spendCapNgn ?? ''}
                    disabled={!canManage}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        spendCapNgn: e.target.value === '' ? null : Number(e.target.value),
                      }))
                    }
                  />
                </dd>
              </div>
              <div>
                <dt>Issued so far</dt>
                <dd>₦{(current.spentNgn ?? 0).toLocaleString()}</dd>
              </div>
              <div>
                <dt>Ends at (blank = infinite)</dt>
                <dd>
                  <input
                    type="datetime-local"
                    value={current.endsAt ? current.endsAt.slice(0, 16) : ''}
                    disabled={!canManage}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        endsAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                      }))
                    }
                  />
                </dd>
              </div>
            </dl>
            {stats.data ? (
              <p className="customer-empty-note">
                Status counts: {JSON.stringify(stats.data.byStatus)} · Campaigns: {stats.data.campaignCount}
              </p>
            ) : null}
          </section>

          <section className="customer-card">
            <header className="customer-card-heading">
              <div>
                <p className="eyebrow">Campaigns</p>
                <h2>Company promo codes</h2>
              </div>
            </header>
            {canManage ? (
              <div className="filter-bar" style={{ marginBottom: '1rem' }}>
                <input
                  placeholder="CODE"
                  value={campaignForm.code}
                  onChange={(e) => setCampaignForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                />
                <input
                  placeholder="Name"
                  value={campaignForm.name}
                  onChange={(e) => setCampaignForm((f) => ({ ...f, name: e.target.value }))}
                />
                <input
                  placeholder="Bonus points"
                  value={campaignForm.bonusAmount}
                  onChange={(e) => setCampaignForm((f) => ({ ...f, bonusAmount: e.target.value }))}
                />
                <input
                  placeholder="Budget NGN (optional)"
                  value={campaignForm.budgetNgn}
                  onChange={(e) => setCampaignForm((f) => ({ ...f, budgetNgn: e.target.value }))}
                />
                <button className="button primary" type="button" disabled={saving} onClick={() => void createCampaign()}>
                  Create
                </button>
              </div>
            ) : null}
            {!campaigns.data?.items.length ? (
              <EmptyState title="No campaigns" description="Create a company promo code to grant signup credits." />
            ) : (
              <div className="table-panel">
                <table>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Bonus pts</th>
                      <th>Redeemed</th>
                      <th>Budget</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {campaigns.data.items.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <strong>{c.code}</strong>
                          <small>{c.name}</small>
                        </td>
                        <td>{c.bonusAmount}</td>
                        <td>
                          {c.redeemedCount}
                          {c.maxRedemptions != null ? ` / ${c.maxRedemptions}` : ''}
                        </td>
                        <td>
                          ₦{c.spentNgn.toLocaleString()}
                          {c.budgetNgn != null ? ` / ₦${c.budgetNgn.toLocaleString()}` : ''}
                        </td>
                        <td>
                          <StatusBadge value={c.isActive ? 'ACTIVE' : 'OFF'} />
                        </td>
                        <td>
                          {canManage ? (
                            <button className="button secondary" type="button" onClick={() => void toggleCampaign(c)}>
                              {c.isActive ? 'Disable' : 'Enable'}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}
