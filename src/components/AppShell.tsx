import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../app/AuthContext.js';
import { NotificationsMenu } from './NotificationsMenu.js';
import { api } from '../core/api.js';
import { useAsync } from '../core/useAsync.js';

type NavItem = {
  to: string;
  label: string;
  permission?: string;
  operation?: string;
};

type PlatformNav = {
  key: string;
  label: string;
  short: string;
  icon: string;
  items: NavItem[];
};

function PlatformIcon({ name }: { name: string }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };
  switch (name) {
    case 'bas':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <path d="M8 12h8M12 8v8" />
        </svg>
      );
    case 'pay':
      return (
        <svg {...common}>
          <rect x="3" y="6" width="18" height="12" rx="2" />
          <path d="M3 10h18" />
        </svg>
      );
    case 'vendor':
      return (
        <svg {...common}>
          <path d="M4 8h16l-1.5 11h-13L4 8Z" />
          <path d="M9 8V6a3 3 0 0 1 6 0v2" />
        </svg>
      );
    case 'order':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 8v5l3 2" />
        </svg>
      );
    case 'rider':
      return (
        <svg {...common}>
          <circle cx="7" cy="17" r="2.5" />
          <circle cx="17" cy="17" r="2.5" />
          <path d="M9.5 17h5M7 17l2-7h5l2 4" />
        </svg>
      );
    case 'customer':
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 19c1.5-3.5 4-5 7-5s5.5 1.5 7 5" />
        </svg>
      );
    default:
      return <span>{name.slice(0, 1).toUpperCase()}</span>;
  }
}

const LAST_PATH_KEY = 'pepsa.admin.lastPlatformPath';

const homeNav: NavItem[] = [{ to: '/overview', label: 'Home' }];

const teamNav: NavItem[] = [
  { to: '/administrators', label: 'Administrators', permission: 'admin.users.read' },
  { to: '/roles', label: 'Roles & permissions', permission: 'admin.roles.read' },
];

const governanceNav: NavItem[] = [
  { to: '/approvals', label: 'Approvals', permission: 'admin.approvals.read' },
  { to: '/access-reviews', label: 'Access reviews', permission: 'admin.reviews.read' },
  { to: '/emergency-access', label: 'Emergency access', permission: 'admin.emergency.request' },
];

const systemNav: NavItem[] = [
  { to: '/platforms', label: 'Platform registry', permission: 'admin.platforms.read' },
  { to: '/operations', label: 'Async operations', permission: 'admin.operations.read' },
  { to: '/audit', label: 'Audit trail', permission: 'admin.audit.read' },
];

const platformsNav: PlatformNav[] = [
  {
    key: 'business-as-a-service',
    label: 'Business as a Service',
    short: 'BAS',
    icon: 'bas',
    items: [
      { to: '/p/business-as-a-service/overview', label: 'Overview', permission: 'bas.dashboard.read', operation: 'overview' },
      { to: '/p/business-as-a-service/businesses', label: 'Businesses', permission: 'bas.businesses.read', operation: 'businesses' },
      { to: '/p/business-as-a-service/orders', label: 'Orders', permission: 'bas.orders.read', operation: 'orders' },
      { to: '/p/business-as-a-service/finance', label: 'Finance', permission: 'bas.finance.read', operation: 'finance' },
      { to: '/p/business-as-a-service/pricing', label: 'Pricing', permission: 'bas.pricing.read', operation: 'pricing' },
      { to: '/p/business-as-a-service/transactions', label: 'Transactions', permission: 'bas.transactions.read', operation: 'transactions' },
      { to: '/p/business-as-a-service/invoices', label: 'Invoices', permission: 'bas.invoices.read', operation: 'invoices' },
      { to: '/p/business-as-a-service/integrations', label: 'API & webhooks', permission: 'bas.webhooks.read', operation: 'webhooks' },
      { to: '/p/business-as-a-service/audit', label: 'Platform audit', permission: 'bas.audit.read', operation: 'audit' },
    ],
  },
  {
    key: 'pepsa-payment',
    label: 'Pepsa Pay',
    short: 'Pay',
    icon: 'pay',
    items: [
      { to: '/p/pepsa-payment/overview', label: 'Overview', permission: 'payment.finance.read', operation: 'finance-overview' },
      { to: '/p/pepsa-payment/accounts', label: 'Accounts', permission: 'payment.accounts.read', operation: 'finance-accounts' },
      { to: '/p/pepsa-payment/transactions', label: 'Transactions', permission: 'payment.transactions.read', operation: 'finance-transactions' },
      { to: '/p/pepsa-payment/ledger', label: 'Ledger', permission: 'payment.ledger.read', operation: 'finance-journals' },
      { to: '/p/pepsa-payment/levies', label: 'Charges & levies', permission: 'payment.levies.read', operation: 'finance-levies' },
      { to: '/p/pepsa-payment/settlements', label: 'Settlements', permission: 'payment.settlements.read', operation: 'finance-settlements' },
      { to: '/p/pepsa-payment/reconciliation', label: 'Reconciliation', permission: 'payment.reconciliation.read', operation: 'finance-reconciliation' },
      { to: '/p/pepsa-payment/provider-events', label: 'Provider events', permission: 'payment.provider-events.read', operation: 'finance-provider-events' },
      { to: '/p/pepsa-payment/platforms', label: 'Payment platforms', permission: 'payment.platforms.read', operation: 'platforms-list' },
      { to: '/p/pepsa-payment/settings', label: 'Settings', permission: 'payment.settings.transfer', operation: 'transfer-settings-get' },
      { to: '/p/pepsa-payment/sva', label: 'SVA provisioning', permission: 'payment.sva.provisioning.read', operation: 'sva-provisioning-list' },
      { to: '/p/pepsa-payment/checkout', label: 'Checkout / DVA', permission: 'payment.checkout.provisioning.read', operation: 'checkout-provisioning-list' },
      { to: '/p/pepsa-payment/kyc', label: 'KYC encryption', permission: 'payment.kyc.encryption.rotate', operation: 'kyc-rotate-encryption' },
    ],
  },
  {
    key: 'vendor',
    label: 'Vendors',
    short: 'Vendors',
    icon: 'vendor',
    items: [
      { to: '/p/vendor/overview', label: 'Overview', permission: 'vendor.dashboard.read', operation: 'overview-read' },
      { to: '/p/vendor/vendors', label: 'Directory', permission: 'vendor.businesses.read', operation: 'vendors-list' },
      { to: '/p/vendor/reviews', label: 'Business reviews', permission: 'vendor.businesses.review', operation: 'reviews-read' },
      { to: '/p/vendor/dispatchers', label: 'Dispatcher reviews', permission: 'vendor.dispatchers.review', operation: 'dispatchers-read' },
      { to: '/p/vendor/operations', label: 'Operations', permission: 'vendor.operations.read', operation: 'operations-read' },
      { to: '/p/vendor/performance', label: 'Performance', permission: 'vendor.performance.read', operation: 'performance-read' },
      { to: '/p/vendor/finance', label: 'Finance', permission: 'vendor.finance.read', operation: 'finance-read' },
      { to: '/p/vendor/provisioning', label: 'Payment provisioning', permission: 'vendor.integrations.payment.read', operation: 'provisioning-list' },
      { to: '/p/vendor/fees', label: 'Fee policies', permission: 'vendor.fees.read', operation: 'fee-policies-list' },
      { to: '/p/vendor/exceptions', label: 'Exceptions', permission: 'vendor.exceptions.operate', operation: 'exceptions-read' },
      { to: '/p/vendor/external-orders', label: 'External orders', permission: 'vendor.external-orders.read', operation: 'external-batches-list' },
      { to: '/p/vendor/external-settlements', label: 'External settlements', permission: 'vendor.external-settlements.read', operation: 'external-settlements-list' },
      { to: '/p/vendor/audit', label: 'Audit', permission: 'vendor.audit.read', operation: 'audit-read' },
    ],
  },
  {
    key: 'pepsa-order',
    label: 'Orders & fleet',
    short: 'Orders',
    icon: 'order',
    items: [
      { to: '/p/pepsa-order/overview', label: 'Overview', permission: 'order.fleet.read', operation: 'fleet-health' },
      { to: '/p/pepsa-order/partners', label: 'Partners', permission: 'order.partners.read', operation: 'partners-list' },
      { to: '/p/pepsa-order/fleet', label: 'Fleet', permission: 'order.fleet.read', operation: 'fleet-riders' },
      { to: '/p/pepsa-order/processing', label: 'Processing', permission: 'order.processing.read', operation: 'processing-pool' },
      { to: '/p/pepsa-order/dispatch', label: 'Dispatch', permission: 'order.dispatch.read', operation: 'dispatch-tasks' },
      { to: '/p/pepsa-order/policies', label: 'Policies', permission: 'order.operations.policies.read', operation: 'policies-active' },
      { to: '/p/pepsa-order/events', label: 'Events', permission: 'order.events.read', operation: 'events-list' },
      { to: '/p/pepsa-order/integrations', label: 'Integrations', permission: 'order.integrations.read', operation: 'integrations-list' },
    ],
  },
  {
    key: 'rider',
    label: 'Riders',
    short: 'Riders',
    icon: 'rider',
    items: [
      { to: '/p/rider/overview', label: 'Overview', permission: 'rider.applications.read', operation: 'applications-list' },
      { to: '/p/rider/riders', label: 'Directory', permission: 'rider.applications.read', operation: 'riders-list' },
      { to: '/p/rider/applications', label: 'Applications', permission: 'rider.applications.read', operation: 'applications-list' },
      { to: '/p/rider/wallet-provisioning', label: 'Wallet provisioning', permission: 'rider.provisioning.read', operation: 'wallet-provisioning-list' },
      { to: '/p/rider/insurance-claims', label: 'Insurance claims', permission: 'rider.insurance.read', operation: 'insurance-claims-list' },
      { to: '/p/rider/onboarding-documents', label: 'Onboarding documents', permission: 'rider.onboarding.read', operation: 'onboarding-documents-list' },
    ],
  },
  {
    key: 'customer',
    label: 'Customers',
    short: 'Customers',
    icon: 'customer',
    items: [
      { to: '/p/customer/overview', label: 'Overview', permission: 'customer.customers.read', operation: 'customers-list' },
      { to: '/p/customer/customers', label: 'Directory', permission: 'customer.customers.read', operation: 'customers-list' },
      { to: '/p/customer/referrals', label: 'Referrals & credits', permission: 'customer.referral.read', operation: 'referral-program-get' },
    ],
  },
];

function readLastPaths(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem(LAST_PATH_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function writeLastPath(platformKey: string, path: string) {
  const next = { ...readLastPaths(), [platformKey]: path };
  sessionStorage.setItem(LAST_PATH_KEY, JSON.stringify(next));
}

function breadcrumbParts(pathname: string, platformName?: string) {
  const segments = pathname.split('/').filter(Boolean);
  if (!segments.length) return [{ label: 'Home' }];
  if (segments[0] === 'overview') return [{ label: 'Home' }];
  if (segments[0] === 'p' && segments[1]) {
    const rest = segments.slice(2).map((part) => part.replaceAll('-', ' '));
    return [
      { label: platformName ?? segments[1].replaceAll('-', ' ') },
      ...rest.map((label) => ({ label })),
    ];
  }
  return segments.map((part) => ({ label: part.replaceAll('-', ' ') }));
}

function NavSection({
  label,
  items,
  canShow,
}: {
  label: string;
  items: NavItem[];
  canShow: (item: NavItem) => boolean;
}) {
  const visible = items.filter(canShow);
  if (!visible.length) return null;
  return (
    <div className="nav-section">
      <p className="nav-label">{label}</p>
      {visible.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.to === '/overview'}>
          {item.label}
        </NavLink>
      ))}
    </div>
  );
}

export function AppShell() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [navOpen, setNavOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const platforms = useAsync(api.platforms, []);
  const activePlatformKey = location.pathname.match(/^\/p\/([^/]+)/)?.[1];

  const assignedKeys = useMemo(
    () => new Set((platforms.data ?? []).map((platform) => platform.key)),
    [platforms.data],
  );

  const capabilitiesByPlatform = useAsync(async () => {
    const list = platforms.data ?? [];
    const entries = await Promise.all(
      list.map(async (platform) => {
        try {
          const capabilities = await api.platformCapabilities(platform.key);
          return [
            platform.key,
            { ok: true as const, operations: new Set(capabilities.operations.map((op) => op.key)) },
          ] as const;
        } catch {
          return [platform.key, { ok: false as const, operations: new Set<string>() }] as const;
        }
      }),
    );
    return Object.fromEntries(entries);
  }, [platforms.data?.map((p) => p.key).join('|')]);

  useEffect(() => {
    const assigned = platforms.data;
    if (!assigned?.length) return;
    setExpanded((prev) => {
      const next = { ...prev };
      for (const platform of assigned) {
        if (next[platform.key] === undefined) next[platform.key] = true;
      }
      return next;
    });
  }, [platforms.data]);

  useEffect(() => {
    if (activePlatformKey) {
      writeLastPath(activePlatformKey, location.pathname + location.search);
      setExpanded((prev) => ({ ...prev, [activePlatformKey]: true }));
    }
  }, [activePlatformKey, location.pathname, location.search]);

  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  const canShowGlobal = (item: NavItem) => !item.permission || auth.can(item.permission);

  const canShowPlatformItem = (platformKey: string, item: NavItem) => {
    if (item.permission && !auth.can(item.permission)) return false;
    // Wait for destination capabilities so unsupported operations stay hidden.
    if (capabilitiesByPlatform.loading && !capabilitiesByPlatform.data) return false;
    const caps = capabilitiesByPlatform.data?.[platformKey];
    if (!caps) return Boolean(item.permission && auth.can(item.permission));
    // If the adapter is unreachable, still show permitted links so operators can see errors.
    if (!caps.ok) return true;
    if (!item.operation) return true;
    return caps.operations.has(item.operation);
  };

  const visiblePlatforms = platformsNav.filter(
    (platform) =>
      assignedKeys.has(platform.key) &&
      platform.items.some((item) => canShowPlatformItem(platform.key, item)),
  );

  const activePlatform = platforms.data?.find((platform) => platform.key === activePlatformKey);
  const crumbs = breadcrumbParts(location.pathname, activePlatform?.name);

  const openPlatform = (platformKey: string, fallback: string) => {
    const remembered = readLastPaths()[platformKey];
    navigate(remembered?.startsWith(`/p/${platformKey}`) ? remembered : fallback);
  };

  return (
    <div className={`shell ${navOpen ? 'shell--nav-open' : ''}`}>
      <button
        type="button"
        className="nav-scrim"
        aria-label="Close navigation"
        onClick={() => setNavOpen(false)}
      />
      <aside className="sidebar" aria-label="Admin navigation">
        <div className="sidebar-brand">
          <img src="/pepsa-mark.svg" alt="" />
          <div>
            <strong>Pepsa Admin</strong>
            <span>Operations control plane</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          <NavSection label="Workspace" items={homeNav} canShow={canShowGlobal} />

          {visiblePlatforms.length ? (
            <div className="nav-section">
              <p className="nav-label">Products</p>
              {visiblePlatforms.map((platform) => {
                const isOpen = expanded[platform.key] ?? platform.key === activePlatformKey;
                const items = platform.items.filter((item) =>
                  canShowPlatformItem(platform.key, item),
                );
                const caps = capabilitiesByPlatform.data?.[platform.key];
                return (
                  <div
                    key={platform.key}
                    className={`platform-nav ${platform.key === activePlatformKey ? 'is-active' : ''}`}
                  >
                    <button
                      type="button"
                      className="platform-nav-toggle"
                      aria-expanded={isOpen}
                      onClick={() => {
                        setExpanded((prev) => ({ ...prev, [platform.key]: !isOpen }));
                        if (!isOpen) openPlatform(platform.key, platform.items[0].to);
                      }}
                    >
                      <span className="platform-nav-mark">
                        <PlatformIcon name={platform.icon} />
                      </span>
                      <span className="platform-nav-copy">
                        <strong>{platform.label}</strong>
                        <small>
                          {caps && !caps.ok ? 'API unavailable' : `${items.length} areas`}
                        </small>
                      </span>
                      <span className="platform-nav-chevron" aria-hidden="true">
                        {isOpen ? '▾' : '▸'}
                      </span>
                    </button>
                    {isOpen
                      ? items.map((item) => (
                          <NavLink key={item.to} to={item.to} className="platform-nav-link">
                            {item.label}
                          </NavLink>
                        ))
                      : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          <NavSection label="Team" items={teamNav} canShow={canShowGlobal} />
          <NavSection label="Governance" items={governanceNav} canShow={canShowGlobal} />
          <NavSection label="System" items={systemNav} canShow={canShowGlobal} />
        </nav>

        <div className="sidebar-user">
          <span className="avatar">{auth.session?.user.name.slice(0, 2).toUpperCase()}</span>
          <div>
            <strong>{auth.session?.user.name}</strong>
            <span>{auth.session?.user.email}</span>
          </div>
          <NavLink className="profile-link" to="/profile" title="Profile and sessions">
            Profile
          </NavLink>
          <button type="button" className="text-button sidebar-signout" onClick={() => void auth.logout()}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-start">
            <button
              type="button"
              className="icon-control nav-toggle"
              aria-label="Open navigation"
              onClick={() => setNavOpen(true)}
            >
              ☰
            </button>
            <nav className="breadcrumb" aria-label="Breadcrumb">
              {crumbs.map((crumb, index) => (
                <span key={`${crumb.label}-${index}`} className="breadcrumb-item">
                  {index > 0 ? <b>/</b> : null}
                  <strong className={index === crumbs.length - 1 ? 'is-current' : undefined}>
                    {crumb.label}
                  </strong>
                </span>
              ))}
            </nav>
          </div>
          <div className="topbar-actions">
            <span className="environment" title="Isolation is by deploy host, not an in-app switch">
              {activePlatform?.name ?? 'Control plane'}
            </span>
            <NotificationsMenu />
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
