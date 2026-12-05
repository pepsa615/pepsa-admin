import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/AuthContext.js';
import { NotificationsMenu } from './NotificationsMenu.js';
import { api } from '../core/api.js';
import { useAsync } from '../core/useAsync.js';

const globalNavigation = [
  ['/overview', 'Overview', '⌂', ''],
  ['/platforms', 'Platforms', '◇', 'admin.platforms.read'],
  ['/administrators', 'Administrators', '♙', 'admin.users.read'],
  ['/roles', 'Access control', '⌘', 'admin.roles.read'],
  ['/audit', 'Audit trail', '≡', 'admin.audit.read'],
  ['/operations', 'Operations', '↗', 'admin.operations.read'],
  ['/approvals', 'Approvals', '✓', 'admin.approvals.read'],
  ['/access-reviews', 'Access reviews', '◎', 'admin.reviews.read'],
  ['/emergency-access', 'Emergency access', '!', 'admin.emergency.request'],
] as const;
const platformNavigation = [
  ['/p/business-as-a-service/overview', 'BAS overview', 'bas.dashboard.read', 'overview'],
  ['/p/business-as-a-service/businesses', 'Businesses', 'bas.businesses.read', 'businesses'],
  ['/p/business-as-a-service/orders', 'Orders', 'bas.orders.read', 'orders'],
  ['/p/business-as-a-service/finance', 'Finance', 'bas.finance.read', 'finance'],
  ['/p/business-as-a-service/pricing', 'Pricing', 'bas.pricing.read', 'pricing'],
  [
    '/p/business-as-a-service/transactions',
    'Transactions',
    'bas.transactions.read',
    'transactions',
  ],
  ['/p/business-as-a-service/invoices', 'Invoices', 'bas.invoices.read', 'invoices'],
  ['/p/business-as-a-service/integrations', 'API & webhooks', 'bas.webhooks.read', 'webhooks'],
  ['/p/business-as-a-service/audit', 'Platform audit', 'bas.audit.read', 'audit'],
] as const;
const orderNavigation = [
  ['/p/pepsa-order/overview', 'Order overview', 'order.fleet.read', 'fleet-health'],
  ['/p/pepsa-order/partners', 'Partners', 'order.partners.read', 'partners-list'],
  ['/p/pepsa-order/fleet', 'Fleet', 'order.fleet.read', 'fleet-riders'],
  ['/p/pepsa-order/processing', 'Processing', 'order.processing.read', 'processing-pool'],
  ['/p/pepsa-order/dispatch', 'Dispatch', 'order.dispatch.read', 'dispatch-tasks'],
  ['/p/pepsa-order/policies', 'Policies', 'order.operations.policies.read', 'policies-active'],
  ['/p/pepsa-order/events', 'Events', 'order.events.read', 'events-list'],
  ['/p/pepsa-order/integrations', 'Integrations', 'order.integrations.read', 'integrations-list'],
] as const;
const paymentNavigation = [
  [
    '/p/pepsa-payment/overview',
    'Finance overview',
    'payment.finance.read',
    'finance-overview',
  ],
  ['/p/pepsa-payment/accounts', 'Accounts', 'payment.accounts.read', 'finance-accounts'],
  ['/p/pepsa-payment/transactions', 'Transactions', 'payment.transactions.read', 'finance-transactions'],
  ['/p/pepsa-payment/ledger', 'Ledger', 'payment.ledger.read', 'finance-journals'],
  ['/p/pepsa-payment/levies', 'Charges & levies', 'payment.levies.read', 'finance-levies'],
  ['/p/pepsa-payment/settlements', 'Settlements', 'payment.settlements.read', 'finance-settlements'],
  ['/p/pepsa-payment/reconciliation', 'Reconciliation', 'payment.reconciliation.read', 'finance-reconciliation'],
  ['/p/pepsa-payment/provider-events', 'Reports & provider events', 'payment.provider-events.read', 'finance-provider-events'],
  ['/p/pepsa-payment/platforms', 'Payment platforms', 'payment.platforms.read', 'platforms-list'],
  ['/p/pepsa-payment/settings', 'Settings', 'payment.settings.transfer', 'transfer-settings-get'],
  [
    '/p/pepsa-payment/sva',
    'SVA provisioning',
    'payment.sva.provisioning.read',
    'sva-provisioning-list',
  ],
  [
    '/p/pepsa-payment/checkout',
    'Checkout / DVA',
    'payment.checkout.provisioning.read',
    'checkout-provisioning-list',
  ],
  [
    '/p/pepsa-payment/kyc',
    'KYC encryption',
    'payment.kyc.encryption.rotate',
    'kyc-rotate-encryption',
  ],
] as const;
const vendorNavigation = [
  ['/p/vendor/overview', 'Vendor overview', 'vendor.dashboard.read', 'overview-read'],
  ['/p/vendor/vendors', 'Vendors', 'vendor.businesses.read', 'vendors-list'],
  ['/p/vendor/reviews', 'Business reviews', 'vendor.businesses.review', 'vendors-list'],
  ['/p/vendor/dispatchers', 'Dispatcher reviews', 'vendor.dispatchers.review', 'vendors-list'],
  ['/p/vendor/operations', 'Operations', 'vendor.operations.read', 'overview-read'],
  ['/p/vendor/performance', 'Performance', 'vendor.performance.read', 'performance-read'],
  ['/p/vendor/finance', 'Finance', 'vendor.finance.read', 'overview-read'],
  [
    '/p/vendor/provisioning',
    'Payment provisioning',
    'vendor.integrations.payment.read',
    'provisioning-list',
  ],
  ['/p/vendor/fees', 'Fee policies', 'vendor.fees.read', 'fee-policies-list'],
  ['/p/vendor/exceptions', 'Exceptions', 'vendor.exceptions.operate', 'provisioning-list'],
  ['/p/vendor/audit', 'Vendor audit', 'vendor.audit.read', 'overview-read'],
] as const;
const riderNavigation = [
  ['/p/rider/overview', 'Rider overview', 'rider.applications.read', 'applications-list'],
  ['/p/rider/applications', 'Applications', 'rider.applications.read', 'applications-list'],
  ['/p/rider/wallet-provisioning', 'Wallet provisioning', 'rider.provisioning.read', 'wallet-provisioning-list'],
  ['/p/rider/insurance-claims', 'Insurance claims', 'rider.insurance.read', 'insurance-claims-list'],
  ['/p/rider/onboarding-documents', 'Onboarding documents', 'rider.onboarding.read', 'onboarding-documents-list'],
] as const;
const customerNavigation = [
  ['/p/customer/overview', 'Customer overview', 'customer.customers.read', 'customers-list'],
  ['/p/customer/customers', 'Customers', 'customer.customers.read', 'customers-list'],
] as const;

export function AppShell() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const platforms = useAsync(api.platforms, []);
  const platformKey = location.pathname.match(/^\/p\/([^/]+)/)?.[1] ?? platforms.data?.[0]?.key;
  const selectedPlatform = platforms.data?.find(({ key }) => key === platformKey);
  const capabilities = useAsync(
    () =>
      selectedPlatform
        ? api.platformCapabilities(selectedPlatform.key)
        : Promise.resolve({ version: '', operations: [] }),
    [selectedPlatform?.key],
  );
  const supportedOperations = new Set(capabilities.data?.operations.map(({ key }) => key) ?? []);
  const navVisible = (permission: string, operation: string) => {
    if (!auth.can(permission)) return false;
    // If destination capabilities errored (e.g. env disabled or adapter unreachable),
    // still show links so operators can open pages / see enablement errors.
    if (capabilities.error) return true;
    if (capabilities.loading && !capabilities.data) return false;
    return supportedOperations.has(operation);
  };
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <img src="/pepsa-mark.svg" alt="" />
          <div>
            <strong>Pepsa Admin</strong>
            <span>Control plane</span>
          </div>
        </div>
        <nav aria-label="Primary navigation">
          <p className="nav-label">Global</p>
          {globalNavigation
            .filter(([, , , permission]) => !permission || auth.can(permission))
            .map(([to, label, icon]) => (
              <NavLink key={to} to={to}>
                <span aria-hidden="true">{icon}</span>
                {label}
              </NavLink>
            ))}
          {platforms.data?.length ? (
            <>
              <p className="nav-label">Assigned platform</p>
              <select
                className="platform-switcher"
                value={platformKey}
                onChange={(event) => navigate(`/p/${event.target.value}/overview`)}
              >
                {platforms.data.map((platform) => (
                  <option key={platform.id} value={platform.key}>
                    {platform.name}
                  </option>
                ))}
              </select>
            </>
          ) : null}
          {selectedPlatform && capabilities.error ? (
            <p className="nav-label" title={capabilities.error.message}>
              Platform API unavailable — check env ACTIVE + service URLs
            </p>
          ) : null}
          {selectedPlatform?.key === 'business-as-a-service' &&
            platformNavigation
              .filter(([, , permission, operation]) => navVisible(permission, operation))
              .map(([to, label]) => (
                <NavLink key={to} to={to}>
                  {label}
                </NavLink>
              ))}
          {selectedPlatform?.key === 'pepsa-order' &&
            orderNavigation
              .filter(([, , permission, operation]) => navVisible(permission, operation))
              .map(([to, label]) => (
                <NavLink key={to} to={to}>
                  {label}
                </NavLink>
              ))}
          {selectedPlatform?.key === 'pepsa-payment' &&
            paymentNavigation
              .filter(([, , permission, operation]) => navVisible(permission, operation))
              .map(([to, label]) => (
                <NavLink key={to} to={to}>
                  {label}
                </NavLink>
              ))}
          {selectedPlatform?.key === 'vendor' &&
            vendorNavigation
              .filter(([, , permission, operation]) => navVisible(permission, operation))
              .map(([to, label]) => (
                <NavLink key={to} to={to}>
                  {label}
                </NavLink>
              ))}
          {selectedPlatform?.key === 'rider' && riderNavigation
            .filter(([, , permission, operation]) => navVisible(permission, operation))
            .map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
          {selectedPlatform?.key === 'customer' && customerNavigation
            .filter(([, , permission, operation]) => navVisible(permission, operation))
            .map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
        </nav>
        <div className="sidebar-user">
          <span className="avatar">{auth.session?.user.name.slice(0, 2).toUpperCase()}</span>
          <div>
            <strong>{auth.session?.user.name}</strong>
            <span>{auth.session?.user.email}</span>
          </div>
          <NavLink className="profile-link" to="/profile" title="Profile">
            ⚙
          </NavLink>
          <button title="Sign out" onClick={() => void auth.logout()}>
            ↪
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Pepsa</span>
            <b>/</b>
            <strong>
              {location.pathname.split('/').filter(Boolean).at(-1)?.replaceAll('-', ' ') ??
                'Overview'}
            </strong>
          </div>
          <div className="topbar-actions">
            <span
              className="environment"
              title="Staging vs production isolation is by deploy host, not an in-app switch"
            >
              {selectedPlatform ? selectedPlatform.name : 'Control plane'}
            </span>
            <NotificationsMenu />
          </div>
        </header>
        <Outlet key={selectedPlatform?.key ?? 'global'} />
      </main>
    </div>
  );
}
