import { Link } from 'react-router-dom';
import { api, type BasOverview } from '../core/api.js';
import { formatDate, formatMoney } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';
import { LoadingState, StatusBadge } from '../components/States.js';
import { Page } from '../components/Page.js';
import { useAuth } from '../app/AuthContext.js';
import { AnalyticsCard } from '../components/Analytics.js';
import {
  BreakdownPieChart,
  ComparisonBarChart,
  type SeriesPoint,
} from '../components/Charts.js';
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

function SourceError(props: { title: string; error: Error; retry?: () => void }) {
  return (
    <div className="state-card state-card--error" role="alert">
      <strong>{props.title}</strong>
      <span>{props.error.message}</span>
      {props.retry ? (
        <button className="button secondary" type="button" onClick={props.retry}>
          Retry
        </button>
      ) : null}
    </div>
  );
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

  const overviewPoll = { pollMs: 60_000 };
  const bas = useAsync(
    () => (canBas ? api.operation<BasOverview>('business-as-a-service', 'overview') : Promise.resolve(undefined)),
    [canBas],
    overviewPoll,
  );
  const payment = useAsync(
    () => (canPayment ? api.operation<JsonRecord>('pepsa-payment', 'finance-overview') : Promise.resolve(undefined)),
    [canPayment],
    overviewPoll,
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
    overviewPoll,
  );
  const orderHealth = useAsync(
    () => (canOrder ? api.operation<JsonRecord>('pepsa-order', 'fleet-health') : Promise.resolve(undefined)),
    [canOrder],
    overviewPoll,
  );
  const orderPool = useAsync(
    () => (canOrder ? api.operation<unknown>('pepsa-order', 'processing-pool') : Promise.resolve(undefined)),
    [canOrder],
    overviewPoll,
  );
  const orderTasks = useAsync(
    () => (canOrder ? api.operation<unknown>('pepsa-order', 'dispatch-tasks') : Promise.resolve(undefined)),
    [canOrder],
    overviewPoll,
  );
  const riderApps = useAsync(
    () => (canRider ? api.operation<unknown>('rider', 'applications-list') : Promise.resolve(undefined)),
    [canRider],
    overviewPoll,
  );
  const riderJobs = useAsync(
    () => (canRider ? api.operation<unknown>('rider', 'wallet-provisioning-list') : Promise.resolve(undefined)),
    [canRider],
    overviewPoll,
  );
  const customers = useAsync(
    () => (canCustomer ? api.operation<unknown>('customer', 'customers-list') : Promise.resolve(undefined)),
    [canCustomer],
    overviewPoll,
  );
  const approvals = useAsync(
    () => (canApprovals ? api.approvals() : Promise.resolve([])),
    [canApprovals],
    overviewPoll,
  );
  const operations = useAsync(
    () => (canOperations ? api.operations() : Promise.resolve([])),
    [canOperations],
    overviewPoll,
  );

  const anyPlatform =
    canBas || canPayment || canVendor || canOrder || canRider || canCustomer;

  const initialLoadPending = [
    canBas && bas.loading && bas.data === undefined,
    canPayment && payment.loading && payment.data === undefined,
    canVendor && vendor.loading && vendor.data === undefined,
    canOrder &&
      (orderHealth.loading && orderHealth.data === undefined) &&
      (orderPool.loading && orderPool.data === undefined) &&
      (orderTasks.loading && orderTasks.data === undefined),
    canRider &&
      (riderApps.loading && riderApps.data === undefined) &&
      (riderJobs.loading && riderJobs.data === undefined),
    canCustomer && customers.loading && customers.data === undefined,
  ].some(Boolean);

  const anySourceHasData =
    Boolean(bas.data) ||
    Boolean(payment.data) ||
    Boolean(vendor.data) ||
    Boolean(orderHealth.data) ||
    Boolean(orderPool.data) ||
    Boolean(orderTasks.data) ||
    Boolean(riderApps.data) ||
    Boolean(riderJobs.data) ||
    Boolean(customers.data) ||
    Boolean(approvals.data?.length) ||
    Boolean(operations.data?.length);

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

  if (initialLoadPending && !anySourceHasData) {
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
        {canBas && bas.loading && !basData ? (
          <AnalyticsCard title="BAS workload" description="Business and order posture">
            <LoadingState label="Loading BAS" />
          </AnalyticsCard>
        ) : bas.error && !basData ? (
          <AnalyticsCard title="BAS workload" description="Business and order posture">
            <SourceError title="BAS overview unavailable" error={bas.error} retry={bas.reload} />
          </AnalyticsCard>
        ) : basData ? (
          <AnalyticsCard title="BAS workload" description="Business and order posture">
            <ComparisonBarChart
              data={[
                { label: 'Businesses', value: basData.businesses.total },
                { label: 'Active orders', value: basData.orders.active },
                { label: 'Reviews', value: basData.businesses.pendingReview },
                { label: 'Exceptions', value: basData.orders.exceptions },
              ]}
            />
          </AnalyticsCard>
        ) : null}
        {canPayment && payment.loading && !paymentData ? (
          <AnalyticsCard title="Payment exposure" description="Authoritative Pepsa Pay amounts">
            <LoadingState label="Loading Pepsa Pay" />
          </AnalyticsCard>
        ) : payment.error && !paymentData ? (
          <AnalyticsCard title="Payment exposure" description="Authoritative Pepsa Pay amounts">
            <SourceError
              title="Payment overview unavailable"
              error={payment.error}
              retry={() => void payment.reload({ soft: true })}
            />
          </AnalyticsCard>
        ) : paymentData ? (
          <>
            <AnalyticsCard title="Payment exposure" description="Authoritative Pepsa Pay amounts (NGN)">
              <ComparisonBarChart
                data={[
                  { label: 'Principal', value: numeric(paymentData, 'principal_value') },
                  { label: 'Pending', value: numeric(paymentData, 'pending_exposure') },
                  { label: 'Settlement pending', value: numeric(paymentData, 'settlement_pending') },
                  { label: 'Available', value: numeric(paymentData, 'settlement_available') },
                ]}
              />
            </AnalyticsCard>
            <AnalyticsCard
              title="Settlement mix"
              description="Share of reported pending vs available settlement balances"
            >
              <BreakdownPieChart
                data={[
                  { label: 'Pending exposure', value: numeric(paymentData, 'pending_exposure') },
                  { label: 'Settlement pending', value: numeric(paymentData, 'settlement_pending') },
                  { label: 'Available', value: numeric(paymentData, 'settlement_available') },
                ].filter((row) => row.value > 0)}
              />
            </AnalyticsCard>
          </>
        ) : null}
        {canVendor && vendor.loading && !vendorData ? (
          <AnalyticsCard title="Vendor volume" description="Lifecycle and delivery counts">
            <LoadingState label="Loading vendors" />
          </AnalyticsCard>
        ) : vendor.error && !vendorData ? (
          <AnalyticsCard title="Vendor volume" description="Lifecycle and delivery counts">
            <SourceError
              title="Vendor overview unavailable"
              error={vendor.error}
              retry={() => void vendor.reload({ soft: true })}
            />
          </AnalyticsCard>
        ) : vendorData ? (
          <>
            <AnalyticsCard title="Vendor volume" description={`As of ${formatDate(vendorData.asOf)}`}>
              <ComparisonBarChart
                data={[
                  { label: 'Orders', value: vendorOrders },
                  {
                    label: 'Dispatches',
                    value: vendorData.dispatches.reduce((sum, row) => sum + row.count, 0),
                  },
                  {
                    label: 'Manifests',
                    value: vendorData.manifests.reduce((sum, row) => sum + row.count, 0),
                  },
                ]}
              />
            </AnalyticsCard>
            <AnalyticsCard title="Vendor lifecycle" description="Status breakdown (secondary)">
              <BreakdownPieChart
                data={vendorData.vendors.map((row) => ({
                  label: row.status.replaceAll('_', ' '),
                  value: row.count,
                }))}
              />
            </AnalyticsCard>
          </>
        ) : null}
        {canCustomer && customers.loading && customers.data === undefined ? (
          <AnalyticsCard title="Customer accounts" description="Visible production accounts">
            <LoadingState label="Loading customers" />
          </AnalyticsCard>
        ) : customers.error && customers.data === undefined ? (
          <AnalyticsCard title="Customer accounts" description="Visible production accounts">
            <SourceError
              title="Customer directory unavailable"
              error={customers.error}
              retry={() => void customers.reload({ soft: true })}
            />
          </AnalyticsCard>
        ) : canCustomer ? (
          <>
            <AnalyticsCard title="Customer accounts" description="Access and order volume">
              <ComparisonBarChart
                data={[
                  { label: 'Active', value: customerActive },
                  { label: 'Other', value: Math.max(0, customerRows.length - customerActive) },
                  { label: 'Orders', value: customerOrders },
                ]}
              />
            </AnalyticsCard>
            <AnalyticsCard title="Account status" description="Active vs inactive (secondary)">
              <BreakdownPieChart
                data={[
                  { label: 'Active', value: customerActive },
                  { label: 'Inactive', value: Math.max(0, customerRows.length - customerActive) },
                ].filter((row) => row.value > 0)}
              />
            </AnalyticsCard>
          </>
        ) : null}
        {canRider &&
        riderApps.loading &&
        riderApps.data === undefined &&
        riderJobs.loading &&
        riderJobs.data === undefined ? (
          <AnalyticsCard title="Rider intake" description="Application pipeline">
            <LoadingState label="Loading rider sources" />
          </AnalyticsCard>
        ) : canRider && (riderApps.error || riderJobs.error) && !riderApps.data && !riderJobs.data ? (
          <AnalyticsCard title="Rider intake" description="Application pipeline">
            <SourceError
              title="Rider lists unavailable"
              error={riderApps.error ?? riderJobs.error ?? new Error('Request failed')}
              retry={() => {
                void riderApps.reload({ soft: true });
                void riderJobs.reload({ soft: true });
              }}
            />
          </AnalyticsCard>
        ) : canRider ? (
          <>
            <AnalyticsCard title="Rider provisioning" description="Wallet job posture">
              <ComparisonBarChart
                data={[
                  { label: 'Total jobs', value: riderJobRows.length },
                  { label: 'Pending', value: pendingRiderJobs },
                  { label: 'Failed', value: failedRiderJobs },
                ]}
              />
            </AnalyticsCard>
            <AnalyticsCard title="Application pipeline" description="Intake by status">
              {(() => {
                const pipeline = countByStatus(riderApplicationRows);
                return pipeline.length ? (
                  <ComparisonBarChart data={pipeline as SeriesPoint[]} horizontal />
                ) : (
                  <p className="muted">No applications loaded.</p>
                );
              })()}
            </AnalyticsCard>
          </>
        ) : null}
        {canOrder &&
        orderHealth.loading &&
        orderHealth.data === undefined &&
        orderPool.loading &&
        orderPool.data === undefined &&
        orderTasks.loading &&
        orderTasks.data === undefined ? (
          <AnalyticsCard title="Order operations" description="Processing pool and dispatch">
            <LoadingState label="Loading order operations" />
          </AnalyticsCard>
        ) : canOrder &&
          (orderHealth.error || orderPool.error || orderTasks.error) &&
          !orderPool.data &&
          !orderTasks.data &&
          !orderHealth.data ? (
          <AnalyticsCard title="Order operations" description="Processing pool and dispatch">
            <SourceError
              title="Order operations unavailable"
              error={orderHealth.error ?? orderPool.error ?? orderTasks.error ?? new Error('Request failed')}
              retry={() => {
                void orderHealth.reload({ soft: true });
                void orderPool.reload({ soft: true });
                void orderTasks.reload({ soft: true });
              }}
            />
          </AnalyticsCard>
        ) : canOrder ? (
          <AnalyticsCard title="Order operations" description="Loaded processing pool vs dispatch tasks">
            <ComparisonBarChart
              data={[
                { label: 'Processing pool', value: poolRows.length },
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

    </Page>
  );
}
