import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../app/AuthContext.js';
import { Page } from '../components/Page.js';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/States.js';
import { api } from '../core/api.js';
import { criticalRequestMessage, executeCriticalOperation } from '../core/criticalOperation.js';
import { useAsync } from '../core/useAsync.js';

const PLATFORM = 'customer';
type CustomerSummary = { id: string; fullName: string; email: string; phone: string; isActive: boolean; kycStatus: string; onboardingStatus: string; orderCount: number; walletStatus?: string; createdAt: string };
type CustomerDetail = CustomerSummary & { dob: string; gender: string; emailVerified: boolean; phoneVerified: boolean; deactivatedAt?: string; lastLoginAt?: string; walletAccountNumber?: string; walletAccountName?: string; walletBankName?: string; walletCurrency?: string; customerWallet?: { currency: string; availableBalanceMinor: string; ledgerBalanceMinor: string }; refreshTokens: Array<{ id: string; deviceName?: string; platform?: string; ip?: string; revoked: boolean; lastUsedAt: string; expiresAt: string }>; orders: Array<{ id: string; clientReferenceId: string; deliveryType: string; orderStatus: string; paymentStatus: string; pickupAddress: string; deliveryAddress: string; amount: string; currency: string; createdAt: string }>; walletOperations: Array<{ id: string; type: string; status: string; amountMinor: string; currency: string; reference: string; createdAt: string }>; adminAuditEvents: Array<{ id: string; action: string; reason?: string; createdAt: string }> };

const money = (minor?: string, currency = 'NGN') => `${currency} ${(Number(minor ?? 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

export function CustomerDirectoryPage() {
  const [search, setSearch] = useState('');
  const list = useAsync(() => api.operation<{ items: CustomerSummary[] }>(PLATFORM, 'customers-list', search ? `?search=${encodeURIComponent(search)}` : ''), [search]);
  return <Page eyebrow="Customer operations" title="Customers" description="Search by customer name, email, or phone. Internal references are kept secondary.">
    <div className="filter-bar"><label>Search customers<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, or phone"/></label></div>
    {list.loading ? <LoadingState/> : list.error ? <ErrorState error={list.error} retry={list.reload}/> : !list.data?.items.length ? <EmptyState title="No customers found" description="Try another name, phone number, or email address."/> : <div className="table-panel"><table><thead><tr><th>Customer</th><th>Phone</th><th>KYC</th><th>Orders</th><th>Account</th><th>Joined</th><th/></tr></thead><tbody>{list.data.items.map((customer) => <tr key={customer.id}><td><strong>{customer.fullName}</strong><br/><small>{customer.email}</small></td><td>{customer.phone}</td><td><StatusBadge value={customer.kycStatus}/></td><td>{customer.orderCount}</td><td><StatusBadge value={customer.isActive ? 'active' : 'deactivated'}/></td><td>{new Date(customer.createdAt).toLocaleDateString()}</td><td><Link className="text-link" to={`/p/customer/customers/${customer.id}`}>View customer</Link></td></tr>)}</tbody></table></div>}
  </Page>;
}

export function CustomerDetailPage() {
  const auth = useAuth();
  const { userId = '' } = useParams();
  const detail = useAsync(() => api.operation<CustomerDetail>(PLATFORM, 'customer-detail', `?userId=${encodeURIComponent(userId)}`), [userId]);
  const [message, setMessage] = useState('');
  const changeStatus = async () => {
    if (!detail.data) return;
    const reason = window.prompt(`Reason for ${detail.data.isActive ? 'deactivating' : 'reactivating'} this customer`);
    if (!reason || reason.trim().length < 5) return;
    const outcome = await executeCriticalOperation({ platformKey: PLATFORM, operation: 'customer-status', reason, payload: { userId, active: !detail.data.isActive }, requesterId: auth.session?.user.id });
    setMessage(outcome.status === 'requested' ? criticalRequestMessage('customer-status') : 'Customer status updated.');
    if (outcome.status === 'executed') await detail.reload();
  };
  const customer = detail.data;
  return <Page eyebrow="Customer profile" title={customer?.fullName ?? 'Customer details'} description="Identity, sessions, orders, wallet activity, and administrative history in one readable view.">
    {message ? <p className="banner success">{message}</p> : null}
    {detail.loading ? <LoadingState/> : detail.error ? <ErrorState error={detail.error} retry={detail.reload}/> : customer ? <><div className="metric-grid"><article className="metric"><span>Account</span><strong>{customer.isActive ? 'Active' : 'Deactivated'}</strong><small>{customer.email}</small></article><article className="metric"><span>Wallet balance</span><strong>{money(customer.customerWallet?.availableBalanceMinor, customer.customerWallet?.currency)}</strong><small>{customer.walletBankName ?? 'No bank account'}</small></article><article className="metric"><span>KYC</span><strong>{customer.kycStatus.replaceAll('_', ' ')}</strong><small>Email {customer.emailVerified ? 'verified' : 'unverified'} · Phone {customer.phoneVerified ? 'verified' : 'unverified'}</small></article></div><div className="detail-grid"><article className="panel"><h2>Profile</h2><dl><dt>Phone</dt><dd>{customer.phone}</dd><dt>Date of birth</dt><dd>{new Date(customer.dob).toLocaleDateString()}</dd><dt>Gender</dt><dd>{customer.gender}</dd><dt>Last login</dt><dd>{customer.lastLoginAt ? new Date(customer.lastLoginAt).toLocaleString() : 'Never'}</dd><dt>Customer reference</dt><dd><small>{customer.id}</small></dd></dl><button className="button secondary" disabled={!auth.can('customer.customers.manage')} onClick={() => void changeStatus()}>{customer.isActive ? 'Deactivate customer' : 'Reactivate customer'}</button></article><article className="panel"><h2>Pay account</h2><dl><dt>Account name</dt><dd>{customer.walletAccountName ?? 'Not provisioned'}</dd><dt>Account number</dt><dd>{customer.walletAccountNumber ?? '—'}</dd><dt>Bank</dt><dd>{customer.walletBankName ?? '—'}</dd><dt>Ledger balance</dt><dd>{money(customer.customerWallet?.ledgerBalanceMinor, customer.customerWallet?.currency)}</dd></dl></article></div><section className="table-panel"><h2>Recent orders</h2>{!customer.orders.length ? <EmptyState title="No orders" description="This customer has not created an order."/> : <table><thead><tr><th>Reference</th><th>Route</th><th>Type</th><th>Total</th><th>Status</th></tr></thead><tbody>{customer.orders.map((order) => <tr key={order.id}><td>{order.clientReferenceId}</td><td>{order.pickupAddress}<br/><small>to {order.deliveryAddress}</small></td><td>{order.deliveryType.replaceAll('_', ' ')}</td><td>{order.currency} {Number(order.amount).toLocaleString()}</td><td><StatusBadge value={order.orderStatus}/></td></tr>)}</tbody></table>}</section><section className="table-panel"><h2>Active sessions</h2><table><thead><tr><th>Device</th><th>IP</th><th>Last used</th><th>Status</th></tr></thead><tbody>{customer.refreshTokens.map((session) => <tr key={session.id}><td>{session.deviceName ?? session.platform ?? 'Unknown device'}</td><td>{session.ip ?? '—'}</td><td>{new Date(session.lastUsedAt).toLocaleString()}</td><td><StatusBadge value={session.revoked ? 'revoked' : 'active'}/></td></tr>)}</tbody></table></section></> : null}
  </Page>;
}
