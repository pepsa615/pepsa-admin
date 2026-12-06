import { Link } from 'react-router-dom';
import { api, type BasOverview } from '../core/api.js';
import { formatDate, formatMoney } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';
import { ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { Page } from '../components/Page.js';
import { useAuth } from '../app/AuthContext.js';
import { AnalyticsCard, BarChart, DonutChart } from '../components/Analytics.js';
import { Metric, SectionCard } from '../components/ui.js';
import { asRecords, type JsonRecord } from '../components/OpsUi.js';

function countByStatus(rows: JsonRecord[], keys = ['status']) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const status = String(keys.map((key) => row[key]).find((value) => value != null) ?? 'unknown');
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, value]) => ({ label: label.replaceAll('_', ' '), value }));
}

function numeric(record: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && !Number.isNaN(Number(value))) return Number(value);
  }
  return 0;
}

export function OverviewPage() {
  const auth = useAuth();
  const canBas = auth.can('bas.dashboard.read');
  const canPayment = auth.can('payment.finance.read');
  const canVendor = auth.can('vendor.dashboard.read');
  const canOrder = auth.can('order.fleet.read');
  const canRider = auth.can('rider.applications.read');
  const canCustomer = auth.can('customer.customers.read');
  const canApprovals = auth.can('admin.approvals.read');
  const canOperations = auth.can('admin.operations.read');

  const bas = useAsync(
    () => (canBas ? api.operation<BasOverview>('business-as-a-service', 'overview') : Promise.resolve(undefined)),
    [canBas],
  );
  const payment = useAsync(
    () => (canPayment ? api.operation<JsonRecord>('pepsa-payment', 'finance-overview') : Promise.resolve(undefined)),
    [canPayment],
  );
  const vendor = useAsync(
    () =>
      canVendor
        ? api.operation<{
            asOf: string;
            currency: string;
            vendors: Array<{ status: string; count: number }>;
            orders: Array<{ status: string; count: number }>;
            dispatches: Array<{ status: string; count: number }>;
            manifests: Array<{ status: string; count: number }>;
            finance: { projectedEarningsMinor: number; outstandingFeeMinor: number; classification: string };
          }>('vendor', 'overview-read')
        : Promise.resolve(undefined),
    [canVendor],
  );
  const orderHealth = useAsync(
    () => (canOrder ? api.operation<JsonRecord>('pepsa-order', 'fleet-health') : Promise.resolve(undefined)),
    [canOrder],
  );
  const orderPool = useAsync(
    () => (canOrder ? api.operation<unknown>('pepsa-order', 'processing-pool') : Promise.resolve(undefined)),
    [canOrder],
  );
  const orderTasks = useAsync(
    () => (canOrder ? api.operation<unknown>('pepsa-order', 'dispatch-tasks') : Promise.resolve(undefined)),
    [canOrder],
  );
  const riderApps = useAsync(
    () => (canRider ? api.operation<unknown>('rider', 'applications-list') : Promise.resolve(undefined)),
    [canRider],
  );
  const riderJobs = useAsync(
    () => (canRider ? api.operation<unknown>('rider', 'wallet-provisioning-list') : Promise.resolve(undefined)),
    [canRider],
  );
  const customers = useAsync(
    () => (canCustomer ? api.operation<unknown>('customer', 'customers-list') : Promise.resolve(undefined)),
    [canCustomer],
  );
  const approvals = useAsync(
    () => (canApprovals ? api.approvals() : Promise.resolve([])),
    [canApprovals],
  );
  const operations = useAsync(
    () => (canOperations ? api.operations() : Promise.resolve([])),
    [canOperations],
  );

  const anyPlatform =
    canBas || canPayment || canVendor || canOrder || canRider || canCustomer;
  const loading =
    (canBas && bas.loading) ||
    (canPayment && payment.loading) ||
    (canVendor && vendor.loading) ||
    (canOrder && (orderHealth.loading || orderPool.loading || orderTasks.loading)) ||
    (canRider && (riderApps.loading || riderJobs.loading)) ||
    (canCustomer && customers.loading);

  if (!anyPlatform && !canApprovals && !canOperations) {
    return (
      <Page
        eyebrow="Control plane"
        title="Welcome to Pepsa Admin"
        description="You can sign in, but no product operations are assigned to this account yet."
      >
        <div className="state-card">
          <strong>No product access yet</strong>
          <span>
            Ask an access manager to grant a platform membership and role. Global tools like audit
            and approvals appear here once assigned.
          </span>
          <Link className="button secondary" to="/profile">
            View your permissions
          </Link>
        </div>
      </Page>
    );
  }

  if (loading) {
    return (
      <Page eyebrow="Control plane" title="Home" description="Loading live operational posture across assigned products.">
        <LoadingState label="Loading control-plane overview" />
      </Page>
    );
  }

  const basData = bas.data;
  const paymentData = payment.data;
  const vendorData = vendor.data;
  const customerRows = asRecords(customers.data);
  const riderApplicationRows = asRecords(riderApps.data);
  const riderJobRows = asRecords(riderJobs.data);
  const poolRows = asRecords(orderPool.data);
  const taskRows = asRecords(orderTasks.data);
  const pendingApprovals = (approvals.data ?? []).filter((item) => item.status === 'PENDING').length;
  const runningOps = asRecords(operations.data).filter((row) =>
    ['RUNNING', 'QUEUED', 'PENDING'].includes(String(row.status ?? '').toUpperCase()),
  ).length;

  const customerActive = customerRows.filter((row) => String(row.status ?? '').toLowerCase() === 'active').length;
  const customerOrders = customerRows.reduce((sum, row) => sum + numeric(row, 'orderCount', 'order_count'), 0);
  const vendorTotal = vendorData?.vendors.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const vendorOrders = vendorData?.orders.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const pendingRiderJobs = riderJobRows.filter((row) =>
    /pending|queued|processing/i.test(String(row.status ?? '')),
  ).length;
  const failedRiderJobs = riderJobRows.filter((row) => /fail/i.test(String(row.status ?? ''))).length;

  const attention: Array<{ to: string; title: string; detail: string; count: number; tone: 'warning' | 'danger' }> =
    [];
  if (basData?.businesses.pendingReview) {
    attention.push({
      to: '/p/business-as-a-service/businesses',
      title: 'Business reviews',
      detail: 'BAS applications waiting for an operator decision',
      count: basData.businesses.pendingReview,
      tone: 'warning',
    });
  }
  if (basData?.orders.exceptions) {
    attention.push({
      to: '/p/business-as-a-service/orders',
      title: 'BAS order exceptions',
      detail: 'Failed or blocked orders across tenants',
      count: basData.orders.exceptions,
      tone: 'danger',
    });
  }
  if (numeric(paymentData ?? {}, 'open_reconciliation_cases') > 0) {
    attention.push({
      to: '/p/pepsa-payment/reconciliation',
      title: 'Open reconciliation breaks',
      detail: 'Payment matching exceptions that need investigation',
      count: numeric(paymentData ?? {}, 'open_reconciliation_cases'),
      tone: 'danger',
    });
  }
  if (failedRiderJobs) {
    attention.push({
      to: '/p/rider/wallet-provisioning',
      title: 'Failed wallet provisioning',
      detail: 'Rider wallet jobs requiring operator attention',
      count: failedRiderJobs,
      tone: 'danger',
    });
  }
  if (pendingApprovals) {
    attention.push({
      to: '/approvals',
      title: 'Pending approvals',
      detail: 'Dual-control requests waiting for a decision',
      count: pendingApprovals,
      tone: 'warning',
    });
  }

  const productLinks = [
    canBas
      ? { to: '/p/business-as-a-service/overview', label: 'Business as a Service', detail: basData ? `${basData.businesses.total} businesses` : 'Open BAS' }
      : null,
    canPayment
      ? {
          to: '/p/pepsa-payment/overview',
          label: 'Pepsa Pay',
          detail: paymentData
            ? `${numeric(paymentData, 'transaction_count').toLocaleString()} transactions`
            : 'Open finance',
        }
      : null,
    canVendor
      ? { to: '/p/vendor/overview', label: 'Vendors', detail: `${vendorTotal} vendors · ${vendorOrders} orders` }
      : null,
    canOrder
      ? {
          to: '/p/pepsa-order/overview',
          label: 'Orders & fleet',
          detail: `${taskRows.length} dispatch tasks · ${poolRows.length} processing rows`,
        }
      : null,
    canRider
      ? {
          to: '/p/rider/overview',
          label: 'Riders',
          detail: `${riderApplicationRows.length} applications · ${pendingRiderJobs} pending jobs`,
        }
      : null,
    canCustomer
      ? {
          to: '/p/customer/overview',
          label: 'Customers',
          detail: `${customerRows.length} accounts · ${customerActive} active`,
        }
      : null,
  ].filter(Boolean) as Array<{ to: string; label: string; detail: string }>;

  return (
    <Page
      eyebrow="Control plane"
      title="Home"
      description="Live operational posture across the Pepsa products assigned to you. Metrics come from connected platform APIs — nothing here is fabricated."
    >
      <div className="metric-grid">
        {basData ? (
          <Metric
            label="BAS businesses"
            value={basData.businesses.total}
            note={`${basData.businesses.pendingReview} awaiting review`}
          />
        ) : null}
        {basData ? (
          <Metric
            label="BAS active orders"
            value={basData.orders.active}
            note={`${basData.orders.exceptions} exceptions`}
          />
        ) : null}
        {paymentData ? (
          <Metric
            label="Payment principal"
            value={`₦${numeric(paymentData, 'principal_value').toLocaleString()}`}
            note={`${numeric(paymentData, 'transaction_count').toLocaleString()} transactions`}
          />
        ) : null}
        {vendorData ? (
          <Metric
            label="Vendors"
            value={vendorTotal}
            note={`${vendorOrders} linked orders`}
          />
        ) : null}
        {canCustomer ? (
          <Metric label="Customers" value={customerRows.length} note={`${customerActive} active`} />
        ) : null}
        {canRider ? (
          <Metric
            label="Rider applications"
            value={riderApplicationRows.length}
            note={`${pendingRiderJobs} provisioning pending`}
          />
        ) : null}
        {canOrder ? (
          <Metric
            label="Dispatch tasks"
            value={taskRows.length}
            note={
              <>
                Fleet <StatusBadge value={String(orderHealth.data?.status ?? 'unknown')} />
              </>
            }
          />
        ) : null}
        {canApprovals || canOperations ? (
          <Metric
            label="Control plane queue"
            value={pendingApprovals + runningOps}
            note={`${pendingApprovals} approvals · ${runningOps} async ops`}
          />
        ) : null}
      </div>

      <div className="analytics-grid">
        {basData ? (
          <AnalyticsCard title="BAS workload" description="Business and order posture">
            <BarChart
              data={[
                { label: 'Businesses', value: basData.businesses.total },
                { label: 'Active orders', value: basData.orders.active, color: '#0a2540' },
                { label: 'Reviews', value: basData.businesses.pendingReview, color: '#c48a1a' },
                { label: 'Exceptions', value: basData.orders.exceptions },
              ]}
            />
          </AnalyticsCard>
        ) : null}
        {paymentData ? (
          <AnalyticsCard title="Payment exposure" description="Authoritative Pepsa Pay amounts">
            <BarChart
              valueLabel={(amount) => `₦${amount.toLocaleString()}`}
              data={[
                { label: 'Principal', value: numeric(paymentData, 'principal_value') },
                { label: 'Pending', value: numeric(paymentData, 'pending_exposure'), color: '#c48a1a' },
                { label: 'Settlement pending', value: numeric(paymentData, 'settlement_pending') },
                { label: 'Available', value: numeric(paymentData, 'settlement_available'), color: '#0a2540' },
              ]}
            />
          </AnalyticsCard>
        ) : null}
        {vendorData ? (
          <AnalyticsCard title="Vendor lifecycle" description={`As of ${formatDate(vendorData.asOf)}`}>
            <DonutChart
              centerLabel="vendors"
              centerValue={vendorTotal}
              data={vendorData.vendors.map((row) => ({
                label: row.status.replaceAll('_', ' '),
                value: row.count,
              }))}
            />
          </AnalyticsCard>
        ) : null}
        {canCustomer ? (
          <AnalyticsCard title="Customer accounts" description="Visible production accounts">
            <DonutChart
              centerLabel="customers"
              centerValue={customerRows.length}
              data={[
                { label: 'Active', value: customerActive, color: '#0a2540' },
                { label: 'Other', value: Math.max(0, customerRows.length - customerActive) },
              ]}
            />
          </AnalyticsCard>
        ) : null}
        {canRider ? (
          <AnalyticsCard title="Rider intake" description="Application pipeline">
            <DonutChart
              centerLabel="apps"
              centerValue={riderApplicationRows.length}
              data={countByStatus(riderApplicationRows)}
            />
          </AnalyticsCard>
        ) : null}
        {canOrder ? (
          <AnalyticsCard title="Order operations" description="Live processing and dispatch rows">
            <BarChart
              data={[
                { label: 'Processing pool', value: poolRows.length, color: '#0a2540' },
                { label: 'Dispatch tasks', value: taskRows.length },
              ]}
            />
          </AnalyticsCard>
        ) : null}
      </div>

      <div className="content-grid">
        <SectionCard
          eyebrow="Needs attention"
          title="Operator queue"
          description="Items that typically need a decision or investigation."
          action={
            attention.length ? null : <span className="muted">No urgent items from loaded sources</span>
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
            <p className="muted">All loaded product queues look clear right now.</p>
          )}
        </SectionCard>

        <SectionCard eyebrow="Products" title="Jump to a product" description="Only products you can access are listed.">
          <div className="attention-list">
            {productLinks.map((item) => (
              <Link key={item.to} to={item.to}>
                <span className="attention-icon warning">→</span>
                <div>
                  <strong>{item.label}</strong>
                  <small>{item.detail}</small>
                </div>
              </Link>
            ))}
          </div>
        </SectionCard>
      </div>

      {basData ? (
        <SectionCard
          eyebrow="Business as a Service"
          title="Treasury snapshot"
          description="Wallet balances reported by the BAS overview API."
          action={
            <Link className="text-link" to="/p/business-as-a-service/finance">
              Open finance
            </Link>
          }
        >
          <div className="metric-grid">
            <Metric
              label="Wallet funds"
              value={formatMoney(basData.finance.walletBalance, basData.finance.currency)}
              note={`Updated ${formatDate(basData.generatedAt)}`}
            />
            <Metric
              label="Reserved"
              value={formatMoney(basData.finance.reservedBalance, basData.finance.currency)}
              note="Held against open obligations"
            />
            <Metric label="Orders (all)" value={basData.orders.total} note="Across BAS tenants" />
            <Metric
              label="Customer orders (visible)"
              value={canCustomer ? customerOrders : '—'}
              note={canCustomer ? 'From customer directory rollup' : 'Customer access required'}
            />
          </div>
        </SectionCard>
      ) : null}

      {(bas.error || payment.error || vendor.error || orderHealth.error || customers.error) && (
        <div className="banner danger" role="status">
          Some product sources failed to load. Individual product pages still work — open a product
          overview to retry that source.
          {bas.error ? <ErrorState error={bas.error} retry={bas.reload} /> : null}
        </div>
      )}
    </Page>
  );
}
