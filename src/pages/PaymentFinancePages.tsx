import { type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Page } from '../components/Page.js';
import { ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { asRecords, scalar, type JsonRecord } from '../components/OpsUi.js';
import { EmptyTable, Metric, SectionCard, TableToolbar } from '../components/ui.js';
import { api } from '../core/api.js';
import { useAsync } from '../core/useAsync.js';
import { AnalyticsCard } from '../components/Analytics.js';
import { BreakdownPieChart, ComparisonBarChart } from '../components/Charts.js';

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
        <ErrorState error={result.error} retry={() => void result.reload({ soft: true })} />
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
                <Metric label="Settlement pending" value={money(metrics, 'settlement_pending')} />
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
              <ComparisonBarChart
                data={[
                  { label: 'Principal', value: numeric('principal_value') },
                  { label: 'Pending', value: numeric('pending_exposure') },
                  { label: 'Settlement pending', value: numeric('settlement_pending') },
                  { label: 'Available', value: numeric('settlement_available') },
                ]}
              />
            </AnalyticsCard>
            <AnalyticsCard
              title="Throughput & controls"
              description="Transaction volume and reconciliation workload"
            >
              <ComparisonBarChart
                data={[
                  { label: 'Transactions', value: numeric('transaction_count') },
                  { label: 'Open breaks', value: numeric('open_reconciliation_cases') },
                  { label: 'Transfer fees', value: numeric('transfer_fees') },
                ]}
              />
            </AnalyticsCard>
            <AnalyticsCard
              title="Settlement mix"
              description="Secondary breakdown of settlement-related balances"
            >
              <BreakdownPieChart
                data={[
                  { label: 'Pending exposure', value: numeric('pending_exposure') },
                  { label: 'Settlement pending', value: numeric('settlement_pending') },
                  { label: 'Available', value: numeric('settlement_available') },
                ].filter((row) => row.value > 0)}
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
  linkColumn?: string;
  linkTo?: (row: JsonRecord) => string | null;
};

function FinanceDataPage({
  title,
  description,
  operation,
  root,
  columns,
  linkColumn,
  linkTo,
}: DataPageProps) {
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
      <div className="table-panel table-panel--toolbar">
        <TableToolbar
          summary={
            result.loading
              ? 'Loading…'
              : rows.length
                ? `${rows.length} row${rows.length === 1 ? '' : 's'}`
                : 'No rows'
          }
          actions={
            qDefault || statusDefault ? (
              <button className="text-link" type="button" onClick={clearFilters}>
                Clear filters
              </button>
            ) : null
          }
        >
          <form className="filter-bar filter-bar--actions" onSubmit={applyFilters}>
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
            <div className="filter-actions">
              <button className="button primary" type="submit">
                Apply
              </button>
              {qDefault || statusDefault ? (
                <button className="button secondary" type="button" onClick={clearFilters}>
                  Clear
                </button>
              ) : null}
            </div>
          </form>
        </TableToolbar>
        {result.loading ? (
          <LoadingState />
        ) : result.error ? (
          <ErrorState error={result.error} retry={() => void result.reload({ soft: true })} />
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
                    {columns.map(([label, keys]) => {
                      const cell = value(row, keys);
                      const href = linkColumn === label && linkTo ? linkTo(row) : null;
                      return (
                        <td key={label}>
                          {label === 'Status' ? (
                            <StatusBadge value={cell} />
                          ) : href && cell !== '—' ? (
                            <Link className="text-link" to={href}>
                              {cell}
                            </Link>
                          ) : (
                            cell
                          )}
                        </td>
                      );
                    })}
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
    linkColumn="Reference"
    linkTo={(row) => {
      const id = value(row, ['transaction_id']);
      return id !== '—' ? `/p/pepsa-payment/transactions/${id}` : null;
    }}
    columns={[
      ['Reference', ['transaction_id']],
      ['Platform', ['platform_name']],
      ['Type', ['type']],
      ['Scope', ['transfer_scope']],
      ['Recipient / sender', ['destination_account_name', 'destination_account_number']],
      ['Bank', ['destination_bank_name']],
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
      ['Tenant', ['platform_name']],
      ['Pending', ['pending_balance']],
      ['Available', ['settled_balance']],
      ['Created', ['created_at']],
    ]}
  />
);

type TransactionDetail = JsonRecord & {
  journals?: JsonRecord[];
  related_transactions?: JsonRecord[];
  levy_assessment?: JsonRecord | null;
};

export function PaymentTransactionDetailPage() {
  const { transactionId = '' } = useParams();
  const result = useAsync(
    () =>
      api.operation<TransactionDetail>(
        PLATFORM,
        'finance-transaction',
        `?transactionId=${encodeURIComponent(transactionId)}`,
      ),
    [transactionId],
  );
  const tx = result.data;

  return (
    <Page
      eyebrow="Pepsa Pay · Transaction"
      title={tx ? `Transaction ${value(tx, ['transaction_id'])}` : 'Transaction details'}
      description="Ledger movement, levy attribution, provider references, and related journal entries."
    >
      {result.loading ? (
        <LoadingState />
      ) : result.error ? (
        <ErrorState error={result.error} retry={() => void result.reload()} />
      ) : tx ? (
        <>
          <div className="customer-profile-actions" style={{ marginBottom: 'var(--space-4)' }}>
            <Link className="button secondary" to="/p/pepsa-payment/transactions">
              Back to transactions
            </Link>
          </div>
          <div className="customer-stat-grid">
            <Metric label="Principal" value={value(tx, ['amount'])} note={value(tx, ['type'])} />
            <Metric
              label="Total debit"
              value={value(tx, ['total_debit'])}
              note="Principal, fee, and levy"
            />
            <Metric label="Transfer fee" value={value(tx, ['transfer_fee'])} />
            <Metric label="EMTL" value={value(tx, ['statutory_levy'])} />
          </div>
          <div className="detail-grid">
            <SectionCard title="Movement" description="Status and routing metadata.">
              <dl>
                <dt>Status</dt>
                <dd>
                  <StatusBadge value={value(tx, ['status'])} />
                </dd>
                <dt>Platform</dt>
                <dd>{value(tx, ['platform_name'])}</dd>
                <dt>Direction</dt>
                <dd>{value(tx, ['direction'])}</dd>
                <dt>Scope</dt>
                <dd>{value(tx, ['transfer_scope'])}</dd>
                <dt>Created</dt>
                <dd>{value(tx, ['created_at'])}</dd>
                <dt>Executed</dt>
                <dd>{value(tx, ['executed_at'])}</dd>
                <dt>Narration</dt>
                <dd>{value(tx, ['narration'])}</dd>
              </dl>
            </SectionCard>
            <SectionCard title="Provider" description="Masked destination and provider references.">
              <dl>
                <dt>Provider reference</dt>
                <dd>{value(tx, ['provider_reference'])}</dd>
                <dt>Response code</dt>
                <dd>{value(tx, ['provider_response_code'])}</dd>
                <dt>Provider response</dt>
                <dd>{value(tx, ['provider_response_message'])}</dd>
                <dt>Destination account</dt>
                <dd>{value(tx, ['destination_account_number'])}</dd>
                <dt>Recipient / sender</dt>
                <dd>{value(tx, ['destination_account_name'])}</dd>
                <dt>Destination bank</dt>
                <dd>{value(tx, ['destination_bank_name'])}</dd>
                <dt>Balance before</dt>
                <dd>{value(tx, ['balance_before'])}</dd>
                <dt>Balance after</dt>
                <dd>{value(tx, ['balance_after'])}</dd>
              </dl>
            </SectionCard>
          </div>
          {Array.isArray(tx.journals) && tx.journals.length ? (
            <div className="table-panel" style={{ marginTop: 'var(--space-4)' }}>
              <TableToolbar
                summary={`${tx.journals.length} journal${tx.journals.length === 1 ? '' : 's'}`}
              />
              <table aria-label="Transaction journals">
                <thead>
                  <tr>
                    <th>Journal</th>
                    <th>Type</th>
                    <th>Reference</th>
                    <th>Posted</th>
                  </tr>
                </thead>
                <tbody>
                  {(tx.journals as JsonRecord[]).map((journal) => (
                    <tr key={value(journal, ['journal_id'])}>
                      <td>{value(journal, ['journal_id'])}</td>
                      <td>{value(journal, ['journal_type'])}</td>
                      <td>{value(journal, ['reference'])}</td>
                      <td>{value(journal, ['posted_at'])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {Array.isArray(tx.related_transactions) && tx.related_transactions.length ? (
            <div className="table-panel" style={{ marginTop: 'var(--space-4)' }}>
              <TableToolbar summary="Related transactions" />
              <table aria-label="Related transactions">
                <thead>
                  <tr>
                    <th>Transaction</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Amount</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {(tx.related_transactions as JsonRecord[]).map((related) => (
                    <tr key={value(related, ['transaction_id'])}>
                      <td>
                        <Link
                          className="text-link"
                          to={`/p/pepsa-payment/transactions/${value(related, ['transaction_id'])}`}
                        >
                          {value(related, ['transaction_id'])}
                        </Link>
                      </td>
                      <td>{value(related, ['type'])}</td>
                      <td>
                        <StatusBadge value={value(related, ['status'])} />
                      </td>
                      <td>{value(related, ['amount'])}</td>
                      <td>{value(related, ['created_at'])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

export const PaymentProviderEventsPage = () => (
  <FinanceDataPage
    title="Provider events"
    description="Sanitized provider webhook evidence, retry posture, and investigation references."
    operation="finance-provider-events"
    columns={[
      ['Event', ['webhook_id']],
      ['Type', ['event_type']],
      ['Reference', ['reference']],
      ['Status', ['status']],
      ['Attempts', ['attempts']],
      ['Error', ['last_error_code']],
      ['Received', ['received_at']],
    ]}
  />
);
