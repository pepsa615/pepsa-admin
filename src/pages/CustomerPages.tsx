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
  // Nullable in CustomerBackendNode (ADMIN_CREATED customers have no
  // dob/gender/wallet until activation/KYC/provisioning).
  dob?: string;
  gender?: string;
  source?: string;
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

const money = (minor?: string | number | null, currency?: string | null) => {
  const amount = Number(minor ?? 0);
  return `${currency || 'NGN'} ${(Number.isFinite(amount) ? amount / 100 : 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
};
const humanize = (value?: string | null) =>
  typeof value === 'string' && value ? value.replaceAll('_', ' ').toLowerCase() : '—';
const date = (value?: string | null, withTime = false) => {
  if (!value || typeof value !== 'string') return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return withTime ? parsed.toLocaleString() : parsed.toLocaleDateString();
};
const initials = (name?: string | null) =>
  (typeof name === 'string' && name.trim() ? name : 'Customer')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');


// The customer backend detail payload is the source of truth and it does
// not match the shape this page originally assumed: audit history arrives
// as `adminAudits` (not `adminAuditEvents`), there is no `orderCount`,
// and dob/gender/wallet fields are null for ADMIN_CREATED / sparse
// customers. Reading `customer.adminAuditEvents.length` therefore threw
// for every customer and, with no error boundary, blanked the whole app
// (2026-12-28 Sandbox). Normalize at the boundary so rendering only ever
// sees complete, non-null collections; one bad field degrades to a
// placeholder instead of crashing the profile.
const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
const asArray = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? value.map(asRecord) : [];
const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : value == null ? fallback : String(value);
const asOptString = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

export function normalizeCustomerDetail(raw: unknown): CustomerDetail | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const customer = asRecord(raw);
  const orders = asArray(customer.orders).map((order) => ({
    id: asString(order.id),
    clientReferenceId: asString(order.clientReferenceId, asString(order.id)),
    deliveryType: asString(order.deliveryType, 'unknown'),
    orderStatus: asString(order.orderStatus, 'unknown'),
    paymentStatus: asString(order.paymentStatus, 'unknown'),
    pickupAddress: asString(order.pickupAddress, '—'),
    deliveryAddress: asString(order.deliveryAddress, '—'),
    amount: asString(order.amount, '0'),
    currency: asString(order.currency, 'NGN'),
    createdAt: asString(order.createdAt),
  }));
  const wallet = customer.customerWallet ? asRecord(customer.customerWallet) : undefined;
  const auditEvents = customer.adminAuditEvents ?? customer.adminAudits;
  return {
    id: asString(customer.id),
    fullName: asString(customer.fullName, 'Customer'),
    email: asString(customer.email),
    phone: asString(customer.phone),
    isActive: customer.isActive !== false,
    kycStatus: asString(customer.kycStatus, 'unknown'),
    onboardingStatus: asString(customer.onboardingStatus, 'unknown'),
    orderCount:
      typeof customer.orderCount === 'number' ? customer.orderCount : orders.length,
    walletStatus: asOptString(customer.walletStatus),
    createdAt: asString(customer.createdAt),
    dob: asOptString(customer.dob),
    gender: asOptString(customer.gender),
    source: asOptString(customer.source),
    emailVerified: customer.emailVerified === true,
    phoneVerified: customer.phoneVerified === true,
    deactivatedAt: asOptString(customer.deactivatedAt),
    lastLoginAt: asOptString(customer.lastLoginAt),
    walletAccountNumber: asOptString(customer.walletAccountNumber),
    walletAccountName: asOptString(customer.walletAccountName),
    walletBankName: asOptString(customer.walletBankName),
    walletCurrency: asOptString(customer.walletCurrency),
    customerWallet: wallet
      ? {
          currency: asString(wallet.currency, 'NGN'),
          availableBalanceMinor: asString(wallet.availableBalanceMinor, '0'),
          ledgerBalanceMinor: asString(wallet.ledgerBalanceMinor, '0'),
        }
      : undefined,
    refreshTokens: asArray(customer.refreshTokens).map((session) => ({
      id: asString(session.id),
      deviceName: asOptString(session.deviceName),
      platform: asOptString(session.platform),
      ip: asOptString(session.ip),
      revoked: session.revoked === true,
      lastUsedAt: asString(session.lastUsedAt),
      expiresAt: asString(session.expiresAt),
    })),
    orders,
    walletOperations: asArray(customer.walletOperations).map((operation) => ({
      id: asString(operation.id),
      type: asString(operation.type, 'unknown'),
      status: asString(operation.status, 'unknown'),
      amountMinor: asString(operation.amountMinor, '0'),
      currency: asString(operation.currency, 'NGN'),
      reference: asString(operation.reference, asString(operation.id)),
      createdAt: asString(operation.createdAt),
    })),
    adminAuditEvents: asArray(auditEvents).map((event) => ({
      id: asString(event.id),
      action: asString(event.action, 'unknown'),
      reason: asOptString(event.reason),
      createdAt: asString(event.createdAt),
    })),
  };
}

// Admin-created customer order + dynamic virtual account (DVA) payment link.
// Mirrors the customer backend internal contract; amount is major units.
type PaymentLinkResult = {
  orderId: string;
  amount?: string | number;
  currency?: string;
  paymentUrl?: string;
  checkout?: {
    accountNumber?: string;
    bankName?: string;
    accountName?: string;
    expiresAt?: string;
    status?: string;
  };
  orderStatus?: string;
  paymentStatus?: string;
};

const orderAmount = (result: PaymentLinkResult) =>
  result.amount === undefined
    ? '—'
    : `${result.currency ?? 'NGN'} ${Number(result.amount).toLocaleString(undefined, {
        minimumFractionDigits: 2,
      })}`;

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="button secondary"
      type="button"
      onClick={() => {
        void navigator.clipboard
          .writeText(value)
          .then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2_000);
          })
          .catch(() => setCopied(false));
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

function PaymentLinkPanel({ result }: { result: PaymentLinkResult }) {
  const checkout = result.checkout;
  return (
    <section className="customer-card" aria-label="Order payment link">
      <header className="customer-card-heading">
        <div>
          <p className="eyebrow">Payment link</p>
          <h2>Order {result.orderId}</h2>
        </div>
        <StatusBadge value={result.paymentStatus ?? checkout?.status ?? 'pending'} />
      </header>
      <p className="banner danger">
        The customer must transfer the exact amount ({orderAmount(result)}) to the account below. A
        different amount will not confirm this order automatically.
      </p>
      <dl className="customer-details-list">
        <div>
          <dt>Amount due</dt>
          <dd>
            <strong>{orderAmount(result)}</strong>
          </dd>
        </div>
        <div>
          <dt>Order status</dt>
          <dd>{humanize(result.orderStatus)}</dd>
        </div>
        <div>
          <dt>Payment status</dt>
          <dd>{humanize(result.paymentStatus ?? checkout?.status)}</dd>
        </div>
        {checkout?.bankName ? (
          <div>
            <dt>Bank</dt>
            <dd>{checkout.bankName}</dd>
          </div>
        ) : null}
        {checkout?.accountNumber ? (
          <div>
            <dt>Account number</dt>
            <dd>
              <strong className="customer-account-number">{checkout.accountNumber}</strong>{' '}
              <CopyButton value={checkout.accountNumber} label="Copy account number" />
            </dd>
          </div>
        ) : null}
        {checkout?.accountName ? (
          <div>
            <dt>Account name</dt>
            <dd>{checkout.accountName}</dd>
          </div>
        ) : null}
        {checkout?.expiresAt ? (
          <div>
            <dt>Link / account expires</dt>
            <dd>{date(checkout.expiresAt, true)}</dd>
          </div>
        ) : null}
      </dl>
      {result.paymentUrl ? (
        <p>
          <a className="text-link" href={result.paymentUrl} target="_blank" rel="noreferrer">
            {result.paymentUrl}
          </a>{' '}
          <CopyButton value={result.paymentUrl} label="Copy payment link" />
        </p>
      ) : (
        <p className="muted">No payment URL was returned for this order.</p>
      )}
    </section>
  );
}

export function CustomerOverviewPage() {
  const list = useAsync(
    () => api.operation<{ items: CustomerSummary[] }>(PLATFORM, 'customers-list'),
    [],
  );
  const customers = (list.data?.items ?? []).filter(Boolean);
  const active = customers.filter((customer) => customer.isActive).length;
  const approved = customers.filter((customer) => customer.kycStatus === 'APPROVED').length;
  const pending = customers.filter((customer) => customer.kycStatus === 'PENDING').length;
  const orders = customers.reduce((sum, customer) => sum + (customer.orderCount ?? 0), 0);
  const kycCounts = customers.reduce<Record<string, number>>((counts, customer) => {
    const kyc = customer.kycStatus || 'unknown';
    counts[kyc] = (counts[kyc] ?? 0) + 1;
    return counts;
  }, {});
  return (
    <Page
      eyebrow="Customer"
      title="Customer overview"
      description="Headline counts from the customer directory API—active accounts, KYC posture, and order volume."
    >
      {list.loading ? (
        <LoadingState />
      ) : list.error ? (
        <ErrorState error={list.error} retry={list.reload} />
      ) : (
        <>
          <div className="metric-grid">
            <article className="metric">
              <span>Customers</span>
              <strong>{customers.length}</strong>
              <small>Visible production accounts</small>
            </article>
            <article className="metric">
              <span>Active accounts</span>
              <strong>{active}</strong>
              <small>{customers.length - active} deactivated</small>
            </article>
            <article className="metric">
              <span>KYC approved</span>
              <strong>{approved}</strong>
              <small>{pending} pending</small>
            </article>
            <article className="metric">
              <span>Orders</span>
              <strong>{orders}</strong>
              <small>Across visible customers</small>
            </article>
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
            <AnalyticsCard
              title="KYC distribution"
              description="Verification posture on visible customers"
            >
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
        </>
      )}
    </Page>
  );
}

export function CustomerDirectoryPage() {
  const auth = useAuth();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [createMessage, setCreateMessage] = useState('');
  const [createdId, setCreatedId] = useState('');
  const [draft, setDraft] = useState({ fullName: '', email: '', phone: '' });
  const list = useAsync(
    () =>
      api.operation<{ items: CustomerSummary[] }>(
        PLATFORM,
        'customers-list',
        search ? `?search=${encodeURIComponent(search)}` : '',
      ),
    [search],
  );
  const createCustomer = async (reason: string) => {
    if (!draft.fullName.trim() || !draft.email.trim() || !draft.phone.trim()) {
      setCreateError('Full name, email and phone are all required.');
      return;
    }
    setCreateError('');
    try {
      const result = await api.mutate<{
        id?: string;
        userId?: string;
        customer?: { id?: string; userId?: string };
      }>(PLATFORM, 'customer-create', reason, {
        fullName: draft.fullName.trim(),
        email: draft.email.trim(),
        phone: draft.phone.trim(),
      });
      const id =
        result?.id ?? result?.userId ?? result?.customer?.id ?? result?.customer?.userId ?? '';
      setCreatedId(id);
      setCreateMessage(
        'Customer created. They activate the account by password reset, then complete KYC.',
      );
      setCreateOpen(false);
      setDraft({ fullName: '', email: '', phone: '' });
      await list.reload({ soft: true });
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : 'Customer creation failed');
    }
  };
  return (
    <Page
      eyebrow="Customer operations"
      title="Customers"
      description="Find a customer by name, email, or phone, then open their profile for deliveries, wallet activity, and sessions."
    >
      {createMessage ? (
        <p className="banner success">
          {createMessage}{' '}
          {createdId ? (
            <Link className="text-link" to={`/p/customer/customers/${createdId}`}>
              Open the new customer
            </Link>
          ) : null}
        </p>
      ) : null}
      <div className="filter-bar">
        <label>
          Search customers
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, email, or phone"
          />
        </label>
        <button
          className="button primary"
          type="button"
          disabled={!auth.can('customer.customers.manage')}
          onClick={() => {
            setCreateError('');
            setCreateOpen(true);
          }}
        >
          Create customer
        </button>
      </div>
      <ConfirmDialog
        open={createOpen}
        title="Create customer"
        description="Create a customer account on their behalf. They activate it by password reset and must complete KYC before transacting."
        confirmLabel="Create customer"
        error={createError}
        onClose={() => setCreateOpen(false)}
        onConfirm={(reason) => void createCustomer(reason)}
      >
        <label>
          Full name
          <input
            value={draft.fullName}
            onChange={(event) => setDraft((value) => ({ ...value, fullName: event.target.value }))}
            placeholder="Adaeze Okafor"
            required
          />
        </label>
        <label>
          Email
          <input
            type="email"
            value={draft.email}
            onChange={(event) => setDraft((value) => ({ ...value, email: event.target.value }))}
            placeholder="adaeze@example.com"
            required
          />
        </label>
        <label>
          Phone
          <input
            value={draft.phone}
            onChange={(event) => setDraft((value) => ({ ...value, phone: event.target.value }))}
            placeholder="08030000000"
            required
          />
        </label>
      </ConfirmDialog>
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
                  <td>{customer.orderCount ?? 0}</td>
                  <td>
                    <StatusBadge value={customer.isActive ? 'active' : 'deactivated'} />
                  </td>
                  <td>{date(customer.createdAt)}</td>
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

const DELIVERY_TYPES = [
  { value: 'last_mile', label: 'Last mile (same city)' },
  { value: 'interstate', label: 'Interstate' },
];
const MOBILITY_METHODS = [
  'motorcycle',
  'bicycle',
  'tricycle',
  'car',
  'van',
  'truck',
  'large_truck',
];
const INTERSTATE_SERVICE_TYPES = [
  { value: 'standard_package', label: 'Standard Package (2–4 days, collection spot)' },
  { value: 'standard_express', label: 'Standard Express (12 working hours, collection spot)' },
  { value: 'prime_package', label: 'Prime Package (2–4 days, doorstep)' },
  { value: 'prime_express', label: 'Prime Express (12 working hours, doorstep)' },
];
const PARCEL_CATEGORIES = [
  'Food and essentials',
  'Pharmaceutical item',
  'Mail and small parcel',
  'Laundry and clothing',
  'Electronics and gadgets',
  'Large item and others',
];
const HANDLING_MODES = ['GENERAL', 'FRAGILE', 'PERISHABLE', 'HAZARDOUS', 'SENSITIVE', 'OVERSIZE'];

type OrderFormState = {
  deliveryType: string;
  mobilityMethod: string;
  interstateServiceType: string;
  pickupAddress: string;
  pickupCity: string;
  pickupState: string;
  pickupLandmark: string;
  senderName: string;
  senderPhone: string;
  senderEmail: string;
  deliveryAddress: string;
  deliveryCity: string;
  deliveryState: string;
  deliveryLandmark: string;
  receiverName: string;
  receiverPhone: string;
  receiverEmail: string;
  category: string;
  description: string;
  weightKg: string;
  quantity: string;
  handling: string;
  declaredValue: string;
  insuranceConsent: boolean;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  reason: string;
};

// Builds the customer backend CreateOrderDto, omitting blank optionals.
// Returns an error string instead when the form cannot produce a valid order.
export function buildAdminOrderPayload(form: OrderFormState): {
  order?: Record<string, unknown>;
  error?: string;
} {
  const required: Array<[string, string]> = [
    [form.pickupAddress, 'Pickup address'],
    [form.pickupCity, 'Pickup city'],
    [form.pickupState, 'Pickup state'],
    [form.senderName, 'Sender name'],
    [form.senderPhone, 'Sender phone'],
    [form.deliveryAddress, 'Delivery address'],
    [form.deliveryCity, 'Delivery city'],
    [form.deliveryState, 'Delivery state'],
    [form.receiverName, 'Receiver name'],
    [form.receiverPhone, 'Receiver phone'],
  ];
  const missing = required.filter(([value]) => !value.trim()).map(([, label]) => label);
  if (missing.length) return { error: `Required: ${missing.join(', ')}.` };
  const normalizePhone = (value: string) => value.replace(/\D/g, '').replace(/^234/, '0');
  if (normalizePhone(form.senderPhone) === normalizePhone(form.receiverPhone))
    return { error: 'Pickup and delivery phone numbers must be different.' };
  const interstate = form.deliveryType !== 'last_mile';
  const weightKg = form.weightKg.trim() ? Number(form.weightKg) : undefined;
  const dimensions = [form.lengthCm, form.widthCm, form.heightCm].map((value) =>
    value.trim() ? Number(value) : undefined,
  );
  if (interstate && (!weightKg || weightKg <= 0))
    return { error: 'Parcel weight (kg) is required for interstate orders.' };
  if (interstate && dimensions.some((value) => !value || value <= 0))
    return { error: 'Parcel length, width and height (cm) are required for interstate orders.' };
  const location = (
    address: string,
    city: string,
    state: string,
    landmark: string,
    name: string,
    phone: string,
    email: string,
  ) => ({
    address: address.trim(),
    city: city.trim(),
    state: state.trim(),
    country: 'Nigeria',
    ...(landmark.trim() ? { landmark: landmark.trim() } : {}),
    contact: {
      name: name.trim(),
      phone: phone.trim(),
      ...(email.trim() ? { email: email.trim() } : {}),
    },
  });
  return {
    order: {
      deliveryType: form.deliveryType,
      ...(interstate
        ? { interstateServiceType: form.interstateServiceType }
        : { mobilityMethod: form.mobilityMethod }),
      pickup: location(
        form.pickupAddress,
        form.pickupCity,
        form.pickupState,
        form.pickupLandmark,
        form.senderName,
        form.senderPhone,
        form.senderEmail,
      ),
      delivery: location(
        form.deliveryAddress,
        form.deliveryCity,
        form.deliveryState,
        form.deliveryLandmark,
        form.receiverName,
        form.receiverPhone,
        form.receiverEmail,
      ),
      termsAccepted: true,
      parcel: {
        category: form.category,
        handling: form.handling,
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        ...(weightKg ? { weightKg } : {}),
        ...(form.quantity.trim() ? { quantity: Number(form.quantity) } : {}),
        ...(dimensions.every((value) => value)
          ? { dimensionsCm: { length: dimensions[0], width: dimensions[1], height: dimensions[2] } }
          : {}),
        ...(form.declaredValue.trim() ? { declaredValue: Number(form.declaredValue) } : {}),
        ...(form.insuranceConsent ? { insuranceConsent: true } : {}),
      },
    },
  };
}

export function CustomerDetailPage() {
  const auth = useAuth();
  const { userId = '' } = useParams();
  const detail = useAsync(
    async () =>
      normalizeCustomerDetail(
        await api.operation<unknown>(
          PLATFORM,
          'customer-detail',
          `?userId=${encodeURIComponent(userId)}`,
        ),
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
      setMessage(
        outcome.status === 'requested'
          ? criticalRequestMessage('customer-wallet-provision')
          : 'Customer payment account provisioned.',
      );
      setProvisionDialogOpen(false);
      if (outcome.status === 'executed') await detail.reload({ soft: true });
    } catch (cause) {
      setStatusError(cause instanceof Error ? cause.message : 'Provisioning failed');
    }
  };
  const [orderFormOpen, setOrderFormOpen] = useState(false);
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [paymentLink, setPaymentLink] = useState<PaymentLinkResult>();
  const [linkAction, setLinkAction] = useState<'regenerate' | 'cancel'>();
  const [linkError, setLinkError] = useState('');
  const [orderForm, setOrderForm] = useState<OrderFormState>({
    deliveryType: 'last_mile',
    mobilityMethod: 'motorcycle',
    interstateServiceType: 'standard_package',
    pickupAddress: '',
    pickupCity: '',
    pickupState: '',
    pickupLandmark: '',
    senderName: '',
    senderPhone: '',
    senderEmail: '',
    deliveryAddress: '',
    deliveryCity: '',
    deliveryState: '',
    deliveryLandmark: '',
    receiverName: '',
    receiverPhone: '',
    receiverEmail: '',
    category: PARCEL_CATEGORIES[2]!,
    description: '',
    weightKg: '',
    quantity: '',
    handling: 'GENERAL',
    declaredValue: '',
    insuranceConsent: false,
    lengthCm: '',
    widthCm: '',
    heightCm: '',
    reason: '',
  });
  const setOrderField = <K extends keyof OrderFormState>(key: K, value: OrderFormState[K]) =>
    setOrderForm((form) => ({ ...form, [key]: value }));
  const openOrderForm = () => {
    if (detail.data && !orderForm.senderName)
      setOrderForm((form) => ({
        ...form,
        senderName: detail.data!.fullName,
        senderPhone: detail.data!.phone,
        senderEmail: detail.data!.email,
      }));
    setOrderError('');
    setOrderFormOpen(true);
  };
  const createOrder = async () => {
    if (orderForm.reason.trim().length < 8) {
      setOrderError('Give a business reason of at least 8 characters.');
      return;
    }
    const { order, error } = buildAdminOrderPayload(orderForm);
    if (error || !order) {
      setOrderError(error ?? 'Order form is incomplete.');
      return;
    }
    setOrderBusy(true);
    setOrderError('');
    try {
      const result = await api.mutate<PaymentLinkResult>(
        PLATFORM,
        'customer-order-create',
        orderForm.reason.trim(),
        { userId, order },
      );
      setPaymentLink(result);
      setOrderFormOpen(false);
      setMessage('Order created. Send the customer the payment link / account details below.');
      await detail.reload({ soft: true });
    } catch (cause) {
      setOrderError(cause instanceof Error ? cause.message : 'Order creation failed');
    } finally {
      setOrderBusy(false);
    }
  };
  const loadPaymentLink = async (orderId: string) => {
    setLinkError('');
    try {
      setPaymentLink(
        await api.operation<PaymentLinkResult>(
          PLATFORM,
          'customer-order-payment-link-get',
          `?orderId=${encodeURIComponent(orderId)}`,
        ),
      );
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : 'Payment link lookup failed');
    }
  };
  const runLinkAction = async (reason: string) => {
    if (!paymentLink || !linkAction) return;
    setLinkError('');
    try {
      const result = await api.mutate<PaymentLinkResult>(
        PLATFORM,
        linkAction === 'regenerate'
          ? 'customer-order-payment-link-regenerate'
          : 'customer-order-payment-link-cancel',
        reason,
        { orderId: paymentLink.orderId },
      );
      setPaymentLink(
        result?.orderId
          ? result
          : {
              ...paymentLink,
              paymentStatus: linkAction === 'cancel' ? 'CANCELLED' : paymentLink.paymentStatus,
            },
      );
      setLinkAction(undefined);
      setMessage(
        linkAction === 'regenerate'
          ? 'Payment link regenerated. The previous link / account no longer applies.'
          : 'Payment link cancelled.',
      );
      await detail.reload({ soft: true });
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : 'Payment link action failed');
    }
  };
  const customer = detail.data;
  const completedOrders =
    (customer?.orders ?? []).filter((order) => order.orderStatus?.toLowerCase() === 'completed').length ?? 0;
  const activeSessions = (customer?.refreshTokens ?? []).filter((session) => !session.revoked).length ?? 0;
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
              <button
                className="button primary"
                disabled={!auth.can('customer.customers.manage')}
                onClick={openOrderForm}
              >
                Create order &amp; payment link
              </button>
              {!customer.walletAccountNumber ? (
                <button
                  className="button secondary"
                  disabled={!auth.can('customer.customers.manage')}
                  onClick={() => {
                    setStatusError('');
                    setProvisionDialogOpen(true);
                  }}
                >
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

          {orderFormOpen ? (
            <section className="customer-card" aria-label="Create order for customer">
              <header className="customer-card-heading">
                <div>
                  <p className="eyebrow">Admin-created order</p>
                  <h2>Create order &amp; payment link</h2>
                </div>
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => setOrderFormOpen(false)}
                >
                  Close
                </button>
              </header>
              <p className="muted">
                The order is created on this customer&apos;s account and priced by BAS. The customer
                pays by transferring the exact amount to the dynamic account / payment link
                returned.
              </p>
              <div className="filter-bar">
                <label>
                  Delivery type
                  <select
                    value={orderForm.deliveryType}
                    onChange={(e) => setOrderField('deliveryType', e.target.value)}
                  >
                    {DELIVERY_TYPES.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                {orderForm.deliveryType === 'last_mile' ? (
                  <label>
                    Mobility method
                    <select
                      value={orderForm.mobilityMethod}
                      onChange={(e) => setOrderField('mobilityMethod', e.target.value)}
                    >
                      {MOBILITY_METHODS.map((value) => (
                        <option key={value} value={value}>
                          {humanize(value)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    Interstate service type
                    <select
                      value={orderForm.interstateServiceType}
                      onChange={(e) => setOrderField('interstateServiceType', e.target.value)}
                    >
                      {INTERSTATE_SERVICE_TYPES.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <h3>Pickup (sender)</h3>
              <div className="filter-bar">
                <label>
                  Pickup address
                  <input
                    value={orderForm.pickupAddress}
                    onChange={(e) => setOrderField('pickupAddress', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Pickup city
                  <input
                    value={orderForm.pickupCity}
                    onChange={(e) => setOrderField('pickupCity', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Pickup state
                  <input
                    value={orderForm.pickupState}
                    onChange={(e) => setOrderField('pickupState', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Pickup landmark (optional)
                  <input
                    value={orderForm.pickupLandmark}
                    onChange={(e) => setOrderField('pickupLandmark', e.target.value)}
                  />
                </label>
                <label>
                  Sender name
                  <input
                    value={orderForm.senderName}
                    onChange={(e) => setOrderField('senderName', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Sender phone
                  <input
                    value={orderForm.senderPhone}
                    onChange={(e) => setOrderField('senderPhone', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Sender email (optional)
                  <input
                    type="email"
                    value={orderForm.senderEmail}
                    onChange={(e) => setOrderField('senderEmail', e.target.value)}
                  />
                </label>
              </div>
              <h3>Delivery (receiver)</h3>
              <div className="filter-bar">
                <label>
                  Delivery address
                  <input
                    value={orderForm.deliveryAddress}
                    onChange={(e) => setOrderField('deliveryAddress', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Delivery city
                  <input
                    value={orderForm.deliveryCity}
                    onChange={(e) => setOrderField('deliveryCity', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Delivery state
                  <input
                    value={orderForm.deliveryState}
                    onChange={(e) => setOrderField('deliveryState', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Delivery landmark (optional)
                  <input
                    value={orderForm.deliveryLandmark}
                    onChange={(e) => setOrderField('deliveryLandmark', e.target.value)}
                  />
                </label>
                <label>
                  Receiver name
                  <input
                    value={orderForm.receiverName}
                    onChange={(e) => setOrderField('receiverName', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Receiver phone
                  <input
                    value={orderForm.receiverPhone}
                    onChange={(e) => setOrderField('receiverPhone', e.target.value)}
                    required
                  />
                </label>
                <label>
                  Receiver email (optional)
                  <input
                    type="email"
                    value={orderForm.receiverEmail}
                    onChange={(e) => setOrderField('receiverEmail', e.target.value)}
                  />
                </label>
              </div>
              <h3>Parcel</h3>
              <div className="filter-bar">
                <label>
                  Category
                  <select
                    value={orderForm.category}
                    onChange={(e) => setOrderField('category', e.target.value)}
                  >
                    {PARCEL_CATEGORIES.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Handling
                  <select
                    value={orderForm.handling}
                    onChange={(e) => setOrderField('handling', e.target.value)}
                  >
                    {HANDLING_MODES.map((value) => (
                      <option key={value} value={value}>
                        {humanize(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Description (optional)
                  <input
                    value={orderForm.description}
                    onChange={(e) => setOrderField('description', e.target.value)}
                  />
                </label>
                <label>
                  Weight kg{orderForm.deliveryType !== 'last_mile' ? ' (required)' : ''}
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={orderForm.weightKg}
                    onChange={(e) => setOrderField('weightKg', e.target.value)}
                  />
                </label>
                <label>
                  Quantity (optional)
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={orderForm.quantity}
                    onChange={(e) => setOrderField('quantity', e.target.value)}
                  />
                </label>
                <label>
                  Length cm
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={orderForm.lengthCm}
                    onChange={(e) => setOrderField('lengthCm', e.target.value)}
                  />
                </label>
                <label>
                  Width cm
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={orderForm.widthCm}
                    onChange={(e) => setOrderField('widthCm', e.target.value)}
                  />
                </label>
                <label>
                  Height cm
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={orderForm.heightCm}
                    onChange={(e) => setOrderField('heightCm', e.target.value)}
                  />
                </label>
                <label>
                  Declared value ₦ (optional)
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={orderForm.declaredValue}
                    onChange={(e) => setOrderField('declaredValue', e.target.value)}
                  />
                </label>
                <label>
                  Insurance consent
                  <input
                    type="checkbox"
                    checked={orderForm.insuranceConsent}
                    onChange={(e) => setOrderField('insuranceConsent', e.target.checked)}
                  />
                </label>
              </div>
              <label>
                Business reason
                <textarea
                  value={orderForm.reason}
                  onChange={(e) => setOrderField('reason', e.target.value)}
                  rows={2}
                  placeholder="Why is this order being created for the customer?"
                />
              </label>
              {orderError ? <p className="form-error">{orderError}</p> : null}
              <button
                className="button primary"
                type="button"
                disabled={orderBusy}
                onClick={() => void createOrder()}
              >
                {orderBusy ? 'Creating order…' : 'Create order & payment link'}
              </button>
            </section>
          ) : null}

          {linkError && !linkAction ? <p className="banner danger">{linkError}</p> : null}
          {paymentLink ? (
            <>
              <PaymentLinkPanel result={paymentLink} />
              <div className="filter-bar">
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => void loadPaymentLink(paymentLink.orderId)}
                >
                  Refresh payment status
                </button>
                <button
                  className="button secondary"
                  type="button"
                  disabled={!auth.can('customer.customers.manage')}
                  onClick={() => {
                    setLinkError('');
                    setLinkAction('regenerate');
                  }}
                >
                  Regenerate payment link
                </button>
                <button
                  className="button danger"
                  type="button"
                  disabled={!auth.can('customer.customers.manage')}
                  onClick={() => {
                    setLinkError('');
                    setLinkAction('cancel');
                  }}
                >
                  Cancel payment link
                </button>
              </div>
              <ConfirmDialog
                open={Boolean(linkAction)}
                title={linkAction === 'cancel' ? 'Cancel payment link' : 'Regenerate payment link'}
                description={
                  linkAction === 'cancel'
                    ? 'The customer will no longer be able to pay this order through the current link / account.'
                    : 'A new payment link / account replaces the current one; the old details stop applying.'
                }
                confirmLabel={linkAction === 'cancel' ? 'Cancel link' : 'Regenerate link'}
                danger={linkAction === 'cancel'}
                error={linkError}
                onClose={() => setLinkAction(undefined)}
                onConfirm={(reason) => void runLinkAction(reason)}
              />
            </>
          ) : null}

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
                          <th />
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
                            <td>
                              <button
                                className="button secondary"
                                type="button"
                                onClick={() => void loadPaymentLink(order.id)}
                              >
                                Payment link
                              </button>
                            </td>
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
  const program = useAsync(
    () => api.operation<ReferralProgram>(PLATFORM, 'referral-program-get'),
    [],
  );
  const campaigns = useAsync(
    () => api.operation<{ items: ReferralCampaign[] }>(PLATFORM, 'referral-campaigns-list'),
    [],
  );
  const stats = useAsync(
    () =>
      api.operation<{
        byStatus: Record<string, number>;
        bySource: Array<{ source: string; count: number; points: number }>;
        programSpentNgn: number;
        programCapNgn: number | null;
        campaignCount: number;
      }>(PLATFORM, 'referral-stats'),
    [],
  );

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
        setCampaignForm({
          code: '',
          name: '',
          bonusAmount: '500',
          budgetNgn: '',
          maxRedemptions: '',
        });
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
                <button
                  className="button primary"
                  type="button"
                  disabled={saving}
                  onClick={() => void saveProgram()}
                >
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
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, rewardPoints: Number(e.target.value) }))
                    }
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
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, thresholdNgn: Number(e.target.value) }))
                    }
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
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, pointsToNgnRate: Number(e.target.value) }))
                    }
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
                Status counts: {JSON.stringify(stats.data.byStatus)} · Campaigns:{' '}
                {stats.data.campaignCount}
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
                  onChange={(e) =>
                    setCampaignForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                  }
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
                <button
                  className="button primary"
                  type="button"
                  disabled={saving}
                  onClick={() => void createCampaign()}
                >
                  Create
                </button>
              </div>
            ) : null}
            {!campaigns.data?.items.length ? (
              <EmptyState
                title="No campaigns"
                description="Create a company promo code to grant signup credits."
              />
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
                            <button
                              className="button secondary"
                              type="button"
                              onClick={() => void toggleCampaign(c)}
                            >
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
