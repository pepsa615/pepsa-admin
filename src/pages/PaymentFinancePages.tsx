import { type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Page } from '../components/Page.js';
import { ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { asRecords, scalar, type JsonRecord } from '../components/OpsUi.js';
import { EmptyTable, Metric, SectionCard, TableToolbar } from '../components/ui.js';
import { api } from '../core/api.js';
import { useAsync } from '../core/useAsync.js';
import { AnalyticsCard, BarChart, DonutChart } from '../components/Analytics.js';

const PLATFORM = 'pepsa-payment';

function value(row: JsonRecord, keys: string[]) {
  for (const key of keys) if (row[key] !== undefined && row[key] !== null) return scalar(row[key]);
  return '—';
}

function money(metrics: JsonRecord, key: string) {
  return `₦${scalar(metrics[key])}`;
}

export function PaymentFinanceOverviewPage() {
  const result = useAsync(() => api.operation<JsonRecord>(PLATFORM, 'finance-overview'), []);
  const metrics = result.data ?? {};
  const numeric = (key: string) => Number(metrics[key] ?? 0) || 0;
  const generatedAt = scalar(metrics.generated_at);

  return (
    <Page
      eyebrow="Pepsa Pay"
      title="Pepsa Pay overview"
      description="Authoritative payment volume, settlement exposure, and reconciliation controls from the finance-overview contract."
    >
      {result.loading ? (
        <LoadingState />
      ) : result.error ? (
        <ErrorState error={result.error} retry={() => void result.reload()} />
      ) : (
        <>
          {generatedAt !== '—' ? (
            <p className="muted" role="status">
              Figures as at {generatedAt}
            </p>
          ) : null}

          <div className="content-grid two-column">
            <SectionCard
              eyebrow="Volume"
              title="Money movement"
              description="Principal throughput, fees, and statutory levy liability in naira."
            >
              <div className="metric-grid">
                <Metric label="Principal value" value={money(metrics, 'principal_value')} />
                <Metric label="Transactions" value={scalar(metrics.transaction_count)} />
                <Metric label="Transfer fees" value={money(metrics, 'transfer_fees')} />
                <Metric label="EMTL payable" value={money(metrics, 'levy_payable')} />
              </div>
            </SectionCard>

            <SectionCard
              eyebrow="Exposure"
              title="Settlement posture"
              description="Pending balances and amounts available for payout."
            >
              <div className="metric-grid">
                <Metric label="Pending exposure" value={money(metrics, 'pending_exposure')} />
                <Metric
                  label="Settlement pending"
                  value={money(metrics, 'settlement_pending')}
                />
                <Metric
                  label="Settlement available"
                  value={money(metrics, 'settlement_available')}
                />
              </div>
            </SectionCard>

            <SectionCard
              className="panel--wide"
              eyebrow="Controls"
              title="Reconciliation"
              description="Open breaks that may need operator review."
            >
              <div className="metric-grid">
                <Metric
                  label="Open breaks"
                  value={scalar(metrics.open_reconciliation_cases)}
                  note="Unresolved reconciliation cases"
                />
              </div>
            </SectionCard>
          </div>

          <div className="analytics-grid">
            <AnalyticsCard
              title="Financial exposure"
              description="Principal, pending, and settlement balances (NGN)"
            >
              <BarChart
                valueLabel={(amount) => `₦${amount.toLocaleString()}`}
                data={[
                  { label: 'Principal', value: numeric('principal_value') },
                  { label: 'Pending', value: numeric('pending_exposure'), color: '#d59b31' },
                  { label: 'Settlement pending', value: numeric('settlement_pending') },
                  {
                    label: 'Available',
                    value: numeric('settlement_available'),
                    color: '#355e4a',
                  },
                ]}
              />
            </AnalyticsCard>
            <AnalyticsCard
              title="Activity vs breaks"
              description="Transaction volume compared with open reconciliation cases"
            >
              <DonutChart
                centerLabel="transactions"
                centerValue={numeric('transaction_count')}
                data={[
                  {
                    label: 'Transactions',
                    value: numeric('transaction_count'),
                    color: '#355e4a',
                  },
                  { label: 'Open breaks', value: numeric('open_reconciliation_cases') },
                ]}
              />
            </AnalyticsCard>
          </div>
        </>
      )}
    </Page>
  );
}

type DataPageProps = {
  title: string;
  description: string;
  operation: string;
  root?: string;
  columns: Array<[string, string[]]>;
};

function FinanceDataPage({ title, description, operation, root, columns }: DataPageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const result = useAsync(
    () => api.operation<unknown>(PLATFORM, operation, location.search),
    [operation, location.search],
  );
  const payload = result.data as JsonRecord | undefined;
  const rows = root && payload ? asRecords(payload[root]) : asRecords(result.data);
  const hasStatus = columns.some(([label]) => label === 'Status');
  const qDefault = searchParams.get('q') ?? searchParams.get('search') ?? '';
  const statusDefault = searchParams.get('status') ?? '';

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const [key, val] of searchParams) {
      if (key !== 'q' && key !== 'search' && key !== 'status') next.set(key, val);
    }
    const q = String(form.get('q') ?? '').trim();
    const status = String(form.get('status') ?? '').trim();
    if (q) next.set('q', q);
    if (status) next.set('status', status);
    navigate({ pathname: location.pathname, search: next.toString() ? `?${next}` : '' });
  };

  const clearFilters = () => {
    const next = new URLSearchParams();
    for (const [key, val] of searchParams) {
      if (key !== 'q' && key !== 'search' && key !== 'status') next.set(key, val);
    }
    navigate({ pathname: location.pathname, search: next.toString() ? `?${next}` : '' });
  };

  return (
    <Page eyebrow="Pepsa Pay · Finance" title={title} description={description}>
      <div className="table-panel">
        <TableToolbar
          summary={rows.length ? `${rows.length} row${rows.length === 1 ? '' : 's'}` : 'No rows'}
          actions={
            qDefault || statusDefault ? (
              <button className="text-link" type="button" onClick={clearFilters}>
                Clear filters
              </button>
            ) : null
          }
        >
          <form className="filter-bar" onSubmit={applyFilters}>
            <label>
              Search
              <input
                name="q"
                aria-label="Search records"
                placeholder="Reference, ID, or keyword"
                defaultValue={qDefault}
              />
            </label>
            {hasStatus ? (
              <label>
                Status
                <input
                  name="status"
                  aria-label="Filter by status"
                  placeholder="Any status"
                  defaultValue={statusDefault}
                />
              </label>
            ) : null}
            <button className="button secondary" type="submit">
              Apply
            </button>
          </form>
        </TableToolbar>
        {result.loading ? (
          <LoadingState />
        ) : result.error ? (
          <ErrorState error={result.error} retry={() => void result.reload()} />
        ) : (
          <table aria-label={title}>
            <thead>
              <tr>
                {columns.map(([label]) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((row, index) => (
                  <tr
                    key={
                      value(row, [
                        'transaction_id',
                        'journal_id',
                        'run_id',
                        'policy_id',
                        'webhook_event_id',
                        'settlement_wallet_id',
                      ]) + index
                    }
                  >
                    {columns.map(([label, keys]) => (
                      <td key={label}>
                        {label === 'Status' ? (
                          <StatusBadge value={value(row, keys)} />
                        ) : (
                          value(row, keys)
                        )}
                      </td>
                    ))}
                  </tr>
                ))
              ) : (
                <EmptyTable
                  colSpan={columns.length}
                  title="No records"
                  description="Nothing matched this view. Adjust filters or try a different date range if the API supports it."
                />
              )}
            </tbody>
          </table>
        )}
      </div>
    </Page>
  );
}

export const PaymentTransactionsPage = () => (
  <FinanceDataPage
    title="Transactions"
    description="Search masked payment transactions with references, fees, levy attribution, and status."
    operation="finance-transactions"
    root="data"
    columns={[
      ['Reference', ['transaction_id']],
      ['Platform', ['platform_name']],
      ['Type', ['type']],
      ['Scope', ['transfer_scope']],
      ['Principal', ['amount']],
      ['Fee', ['transfer_fee']],
      ['EMTL', ['statutory_levy']],
      ['Status', ['status']],
      ['Created', ['created_at']],
    ]}
  />
);

export const PaymentLedgerPage = () => (
  <FinanceDataPage
    title="Ledger journals"
    description="Append-only journals and balanced entries. Corrections require compensating journals."
    operation="finance-journals"
    columns={[
      ['Journal', ['journal_id']],
      ['Reference', ['reference']],
      ['Type', ['journal_type']],
      ['Description', ['description']],
      ['Posted', ['posted_at']],
    ]}
  />
);

export const PaymentLeviesPage = () => (
  <FinanceDataPage
    title="Charges and levies"
    description="Effective-dated EMTL_NG policy versions. Activation changes require maker-checker approval."
    operation="finance-levies"
    root="policies"
    columns={[
      ['Code', ['code']],
      ['Version', ['version']],
      ['Amount', ['amount']],
      ['Threshold', ['threshold']],
      ['Payer', ['payer']],
      ['Status', ['status']],
      ['Effective', ['effective_from']],
    ]}
  />
);

export const PaymentReconciliationPage = () => (
  <FinanceDataPage
    title="Reconciliation runs"
    description="Provider matching runs, exceptions, and stale transfer exposure."
    operation="finance-reconciliation"
    root="runs"
    columns={[
      ['Run', ['run_id']],
      ['Source', ['source']],
      ['Period from', ['period_from']],
      ['Period to', ['period_to']],
      ['Status', ['status']],
      ['Created', ['created_at']],
    ]}
  />
);

export const PaymentSettlementsPage = () => (
  <FinanceDataPage
    title="Settlement wallets"
    description="Pending and settled balances per settlement wallet."
    operation="finance-settlements"
    columns={[
      ['Wallet', ['settlement_wallet_id']],
      ['Pending', ['pending_balance']],
      ['Available', ['settled_balance']],
      ['Created', ['created_at']],
    ]}
  />
);

export const PaymentProviderEventsPage = () => (
  <FinanceDataPage
    title="Provider events"
    description="Sanitized provider webhook evidence, retry posture, and investigation references."
    operation="finance-provider-events"
    columns={[
      ['Event', ['webhook_event_id']],
      ['Type', ['event_type']],
      ['Reference', ['reference']],
      ['Status', ['processing_status']],
      ['Attempts', ['attempts']],
      ['Error', ['last_error_code']],
      ['Received', ['received_at']],
    ]}
  />
);