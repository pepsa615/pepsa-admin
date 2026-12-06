import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Page } from '../components/Page.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { Metric, SectionCard, TableToolbar } from '../components/ui.js';
import { api } from '../core/api.js';
import { useAsync } from '../core/useAsync.js';

const PLATFORM = 'pepsa-payment';
type Account = {
  user_id: string;
  external_user_id: string;
  owner_name: string;
  phone_number?: string;
  platform_id: string;
  platform_name: string;
  user_type: string;
  status: string;
  kyc_tier: number;
  kyc_tier_completed: number;
  wallet_status?: string;
  balance: string;
  currency: string;
  account_number?: string;
  account_name?: string;
  bank_name?: string;
  account_status?: string;
  settlement_pending: string;
  settlement_available: string;
  created_at: string;
  address?: string;
  date_of_birth?: string;
  nin_present?: boolean;
  bvn_present?: boolean;
  provisioning_last_error?: string | null;
  last_provider_code?: string | null;
  last_provider_message?: string | null;
};

export function PaymentAccountsPage() {
  const [search, setSearch] = useState('');
  const [platformId, setPlatformId] = useState('');
  const query = new URLSearchParams({
    ...(search ? { search } : {}),
    ...(platformId ? { platformId } : {}),
  });
  const result = useAsync(
    () =>
      api.operation<{ data?: Account[] } | Account[]>(
        PLATFORM,
        'finance-accounts',
        `?${query}`,
      ),
    [search, platformId],
  );
  const accounts = Array.isArray(result.data) ? result.data : (result.data?.data ?? []);

  return (
    <Page
      eyebrow="Pepsa Pay"
      title="Payment accounts"
      description="Find wallet owners by name, phone, account number, or external reference. Filter by tenant when you need a single platform."
    >
      <div className="filter-bar">
        <label>
          Search
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, phone, or account number"
          />
        </label>
        <label>
          Tenant ID
          <input
            value={platformId}
            onChange={(event) => setPlatformId(event.target.value)}
            placeholder="All tenants"
          />
        </label>
      </div>
      {result.loading ? (
        <LoadingState />
      ) : result.error ? (
        <ErrorState error={result.error} retry={result.reload} />
      ) : !accounts.length ? (
        <EmptyState
          title="No payment accounts"
          description="Try a different search term or leave the tenant filter empty to search across platforms."
        />
      ) : (
        <div className="table-panel table-panel--toolbar">
          <TableToolbar summary={`${accounts.length} account${accounts.length === 1 ? '' : 's'}`} />
          <table aria-label="Payment accounts">
            <thead>
              <tr>
                <th>Owner</th>
                <th>Tenant</th>
                <th>Account</th>
                <th>Balance</th>
                <th>KYC</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {accounts.map((row) => (
                <tr key={row.user_id}>
                  <td>
                    <strong>{row.owner_name}</strong>
                    <br />
                    <small>{row.phone_number || row.external_user_id}</small>
                  </td>
                  <td>{row.platform_name}</td>
                  <td>
                    {row.account_number || 'Not provisioned'}
                    <br />
                    <small>{row.bank_name}</small>
                  </td>
                  <td>
                    {row.currency} {row.balance}
                  </td>
                  <td>Tier {row.kyc_tier_completed || row.kyc_tier}</td>
                  <td>
                    <StatusBadge value={row.wallet_status || row.status} />
                  </td>
                  <td>
                    <Link className="text-link" to={`/p/pepsa-payment/accounts/${row.user_id}`}>
                      View account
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

export function PaymentAccountDetailPage() {
  const { userId = '' } = useParams();
  const result = useAsync(
    () =>
      api.operation<Account>(
        PLATFORM,
        'finance-account',
        `?userId=${encodeURIComponent(userId)}`,
      ),
    [userId],
  );
  const account = result.data;
  const walletStatus = account?.wallet_status || account?.status || 'unknown';

  return (
    <Page
      eyebrow="Pepsa Pay · Account"
      title={account?.owner_name ?? 'Account details'}
      description="Wallet balance, settlement, KYC signals, virtual account, and links to this owner's finance records."
    >
      {result.loading ? (
        <LoadingState />
      ) : result.error ? (
        <ErrorState error={result.error} retry={result.reload} />
      ) : account ? (
        <>
          <section className="customer-profile-hero">
            <div className="customer-profile-identity">
              <div className="customer-profile-title">
                <h2>{account.owner_name}</h2>
                <StatusBadge value={walletStatus} />
              </div>
              <p>
                {account.phone_number || account.external_user_id}
                <span aria-hidden="true">
                  {' '}
                  ·{' '}
                </span>
                {account.platform_name}
              </p>
              <div className="customer-profile-meta">
                <span>Account opened {account.created_at}</span>
                <span>User type {account.user_type}</span>
              </div>
            </div>
            <div className="customer-profile-actions">
              <Link className="button secondary" to="/p/pepsa-payment/accounts">
                Back to accounts
              </Link>
              <Link
                className="button secondary"
                to={`/p/pepsa-payment/transactions?userId=${userId}`}
              >
                Transactions
              </Link>
              <Link
                className="button secondary"
                to={`/p/pepsa-payment/ledger?userId=${userId}`}
              >
                Ledger
              </Link>
            </div>
          </section>

          <div className="customer-stat-grid">
            <Metric
              label="Wallet balance"
              value={`${account.currency} ${account.balance}`}
              note={account.wallet_status ?? account.status}
            />
            <Metric
              label="Settlement available"
              value={`${account.currency} ${account.settlement_available}`}
              note={`Pending ${account.settlement_pending}`}
            />
            <Metric
              label="KYC tier"
              value={`Tier ${account.kyc_tier_completed}`}
              note={`NIN ${account.nin_present ? 'on file' : 'missing'} · BVN ${account.bvn_present ? 'on file' : 'missing'}`}
            />
          </div>

          <div className="detail-grid">
            <SectionCard title="Owner" description="Identity and tenant context.">
              <dl>
                <dt>Name</dt>
                <dd>{account.owner_name}</dd>
                <dt>Phone</dt>
                <dd>{account.phone_number || '—'}</dd>
                <dt>Address</dt>
                <dd>{account.address || '—'}</dd>
                <dt>Date of birth</dt>
                <dd>{account.date_of_birth || '—'}</dd>
                <dt>Tenant</dt>
                <dd>{account.platform_name}</dd>
                <dt>External reference</dt>
                <dd>{account.external_user_id}</dd>
              </dl>
            </SectionCard>
            <SectionCard title="Virtual account" description="Dedicated collection account when provisioned.">
              <dl>
                <dt>User id</dt>
                <dd>{account.user_id}</dd>
                <dt>Account name</dt>
                <dd>{account.account_name || '—'}</dd>
                <dt>Account number</dt>
                <dd>{account.account_number || '—'}</dd>
                <dt>Bank</dt>
                <dd>{account.bank_name || '—'}</dd>
                <dt>Status</dt>
                <dd>
                  <StatusBadge value={account.account_status || 'not provisioned'} />
                </dd>
                {account.account_status && account.account_status !== 'active' ? (
                  <>
                    <dt>Provider error</dt>
                    <dd>
                      {account.last_provider_code
                        ? `${account.last_provider_code}${account.last_provider_message ? ` · ${account.last_provider_message}` : ''}`
                        : account.provisioning_last_error || 'No provider detail recorded'}
                    </dd>
                  </>
                ) : null}
              </dl>
            </SectionCard>
          </div>
        </>
      ) : null}
    </Page>
  );
}