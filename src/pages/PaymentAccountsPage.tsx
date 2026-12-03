import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Page } from '../components/Page.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { api } from '../core/api.js';
import { useAsync } from '../core/useAsync.js';

const PLATFORM = 'pepsa-payment';
type Account = {
  user_id: string; external_user_id: string; owner_name: string; phone_number?: string;
  platform_id: string; platform_name: string; user_type: string; status: string;
  kyc_tier: number; kyc_tier_completed: number; wallet_status?: string; balance: string;
  currency: string; account_number?: string; account_name?: string; bank_name?: string;
  account_status?: string; settlement_pending: string; settlement_available: string;
  created_at: string; address?: string; date_of_birth?: string; nin_present?: boolean;
  bvn_present?: boolean;
};

export function PaymentAccountsPage() {
  const [search, setSearch] = useState('');
  const [platformId, setPlatformId] = useState('');
  const query = new URLSearchParams({ ...(search ? { search } : {}), ...(platformId ? { platformId } : {}) });
  const result = useAsync(() => api.operation<{ data?: Account[] } | Account[]>(PLATFORM, 'finance-accounts', `?${query}`), [search, platformId]);
  const accounts = Array.isArray(result.data) ? result.data : result.data?.data ?? [];
  return <Page eyebrow="Pepsa Pay" title="Accounts" description="Search wallet owners by name, phone, account number, or customer reference and filter them by tenant.">
    <div className="filter-bar"><label>Search<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, phone or account number"/></label><label>Tenant<input value={platformId} onChange={(event) => setPlatformId(event.target.value)} placeholder="All tenants"/></label></div>
    {result.loading ? <LoadingState/> : result.error ? <ErrorState error={result.error} retry={result.reload}/> : !accounts.length ? <EmptyState title="No payment accounts" description="Try a different search or tenant filter."/> : <div className="table-panel"><table><thead><tr><th>Owner</th><th>Tenant</th><th>Account</th><th>Balance</th><th>KYC</th><th>Status</th><th/></tr></thead><tbody>{accounts.map((row) => <tr key={row.user_id}><td><strong>{row.owner_name}</strong><br/><small>{row.phone_number || row.external_user_id}</small></td><td>{row.platform_name}</td><td>{row.account_number || 'Not provisioned'}<br/><small>{row.bank_name}</small></td><td>{row.currency} {row.balance}</td><td>Tier {row.kyc_tier_completed || row.kyc_tier}</td><td><StatusBadge value={row.wallet_status || row.status}/></td><td><Link className="text-link" to={`/p/pepsa-payment/accounts/${row.user_id}`}>View account</Link></td></tr>)}</tbody></table></div>}
  </Page>;
}

export function PaymentAccountDetailPage() {
  const { userId = '' } = useParams();
  const result = useAsync(() => api.operation<Account>(PLATFORM, 'finance-account', `?userId=${encodeURIComponent(userId)}`), [userId]);
  return <Page eyebrow="Pepsa Pay · Account" title={result.data?.owner_name ?? 'Account details'} description="Identity, wallet, virtual account, settlement, and linked financial records.">
    {result.loading ? <LoadingState/> : result.error ? <ErrorState error={result.error} retry={result.reload}/> : result.data ? <><div className="metric-grid"><article className="metric"><span>Wallet balance</span><strong>{result.data.currency} {result.data.balance}</strong><small>{result.data.wallet_status}</small></article><article className="metric"><span>Settlement available</span><strong>{result.data.currency} {result.data.settlement_available}</strong><small>Pending {result.data.settlement_pending}</small></article><article className="metric"><span>KYC</span><strong>Tier {result.data.kyc_tier_completed}</strong><small>NIN {result.data.nin_present ? 'provided' : 'missing'} · BVN {result.data.bvn_present ? 'provided' : 'missing'}</small></article></div><div className="detail-grid"><article className="panel"><h2>Owner</h2><dl><dt>Name</dt><dd>{result.data.owner_name}</dd><dt>Phone</dt><dd>{result.data.phone_number || '—'}</dd><dt>Address</dt><dd>{result.data.address || '—'}</dd><dt>Tenant</dt><dd>{result.data.platform_name}</dd></dl></article><article className="panel"><h2>Virtual account</h2><dl><dt>Account name</dt><dd>{result.data.account_name || '—'}</dd><dt>Account number</dt><dd>{result.data.account_number || '—'}</dd><dt>Bank</dt><dd>{result.data.bank_name || '—'}</dd><dt>Status</dt><dd><StatusBadge value={result.data.account_status || 'not provisioned'}/></dd></dl></article></div><div className="inline-actions"><Link className="button secondary" to={`/p/pepsa-payment/transactions?userId=${userId}`}>View transactions</Link><Link className="button secondary" to={`/p/pepsa-payment/ledger?userId=${userId}`}>View ledger</Link></div></> : null}
  </Page>;
}
