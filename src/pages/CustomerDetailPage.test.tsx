import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CustomerDetailPage } from './CustomerPages.js';

const operations: Record<string, unknown> = {};

vi.mock('../app/AuthContext.js', () => ({
  useAuth: () => ({
    can: () => true,
    session: { user: { id: 'admin-1' } },
  }),
}));

vi.mock('../core/api.js', () => ({
  api: {
    operation: (_platform: string, operation: string) =>
      operations[operation] instanceof Error
        ? Promise.reject(operations[operation])
        : Promise.resolve(operations[operation] ?? {}),
    mutate: () => Promise.resolve({}),
  },
}));

// Exactly the shape CustomerBackendNode GET /internal/admin/v1/customers/:userId
// returns for an ADMIN_CREATED customer (2026-12-28 Sandbox click-through):
// `adminAudits` (not `adminAuditEvents`), no `orderCount`, nullable
// dob/gender/wallet fields, `customerWallet: null`.
const adminCreatedPayload = {
  id: '46d75a0b-e6f5-4793-addb-01dbfb28139e',
  fullName: 'Adaeze Okafor',
  email: 'adaeze@example.com',
  phone: '08030000000',
  dob: null,
  gender: null,
  source: 'ADMIN_CREATED',
  emailVerified: false,
  phoneVerified: false,
  onboardingStatus: 'EMAIL_PENDING',
  kycStatus: 'PENDING',
  isActive: true,
  deactivatedAt: null,
  createdAt: '2026-12-27T20:00:00.000Z',
  updatedAt: '2026-12-27T20:00:00.000Z',
  lastLoginAt: null,
  lastLoginIp: null,
  walletAccountNumber: null,
  walletAccountName: null,
  walletBankName: null,
  walletCurrency: null,
  walletKycTier: null,
  walletStatus: null,
  customerWallet: null,
  refreshTokens: [],
  orders: [],
  walletOperations: [],
  adminAudits: [
    {
      id: 'audit-1',
      actorId: 'admin-1',
      action: 'CUSTOMER_CREATED',
      reason: 'Walk-in customer',
      requestId: 'req-1',
      createdAt: '2026-12-27T20:00:00.000Z',
    },
  ],
};

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={['/p/customer/customers/46d75a0b-e6f5-4793-addb-01dbfb28139e']}>
      <Routes>
        <Route path="/p/customer/customers/:userId" element={<CustomerDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('CustomerDetailPage', () => {
  afterEach(() => {
    cleanup();
    for (const key of Object.keys(operations)) delete operations[key];
  });

  it('renders an ADMIN_CREATED sparse customer from the real backend payload', async () => {
    operations['customer-detail'] = adminCreatedPayload;
    renderDetail();
    expect((await screen.findAllByRole('heading', { name: 'Adaeze Okafor' })).length).toBeGreaterThan(0);
    expect(screen.getByText(/customer created/i)).toBeInTheDocument();
    expect(screen.getByText('No orders')).toBeInTheDocument();
    expect(screen.getByText('Not provisioned')).toBeInTheDocument();
  });

  it('create order & payment link form is reachable from the profile', async () => {
    operations['customer-detail'] = adminCreatedPayload;
    renderDetail();
    const button = await screen.findByRole('button', {
      name: 'Create order & payment link',
    });
    fireEvent.click(button);
    expect(
      await screen.findByRole('heading', { name: 'Create order & payment link' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Pickup address/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Business reason/)).toBeInTheDocument();
  });

  it('renders a full customer with orders, wallet, sessions and null-ish fields', async () => {
    operations['customer-detail'] = {
      ...adminCreatedPayload,
      dob: '1990-01-01T00:00:00.000Z',
      gender: 'FEMALE',
      emailVerified: true,
      kycStatus: 'APPROVED',
      onboardingStatus: 'COMPLETED',
      walletAccountNumber: '0123456789',
      walletAccountName: 'Adaeze Okafor',
      walletBankName: 'Test Bank',
      walletStatus: 'ACTIVE',
      customerWallet: {
        currency: 'NGN',
        availableBalanceMinor: '150000',
        ledgerBalanceMinor: '150000',
        updatedAt: '2026-12-27T20:00:00.000Z',
      },
      refreshTokens: [
        {
          id: 'tok-1',
          deviceName: null,
          platform: null,
          ip: null,
          revoked: false,
          lastUsedAt: '2026-12-27T20:00:00.000Z',
          expiresAt: '2027-01-27T20:00:00.000Z',
        },
      ],
      orders: [
        {
          id: 'order-1',
          clientReferenceId: 'REF-1',
          deliveryType: 'last_mile',
          orderStatus: 'COMPLETED',
          paymentStatus: 'PAID',
          pickupAddress: '1 Allen Avenue',
          deliveryAddress: '2 Ring Road',
          amount: '5400.00',
          currency: 'NGN',
          createdAt: '2026-12-27T20:00:00.000Z',
        },
      ],
      walletOperations: [
        {
          id: 'wop-1',
          type: 'CREDIT',
          status: 'COMPLETED',
          amountMinor: '150000',
          feeMinor: '0',
          currency: 'NGN',
          reference: 'WREF-1',
          narration: null,
          createdAt: '2026-12-27T20:00:00.000Z',
        },
      ],
    };
    renderDetail();
    expect((await screen.findAllByRole('heading', { name: 'Adaeze Okafor' })).length).toBeGreaterThan(0);
    expect(screen.getByText('REF-1')).toBeInTheDocument();
    expect(screen.getByText('WREF-1')).toBeInTheDocument();
  });

  it('never blanks on a malformed/sparse payload (missing arrays and fields)', async () => {
    operations['customer-detail'] = { id: 'x', fullName: 'Sparse Customer' };
    renderDetail();
    expect((await screen.findAllByRole('heading', { name: 'Sparse Customer' })).length).toBeGreaterThan(0);
    expect(
      screen.getByRole('button', { name: 'Create order & payment link' }),
    ).toBeInTheDocument();
  });
});
