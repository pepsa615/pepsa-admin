import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrderMatchingPage } from './MatchingPage.js';

const operations: Record<string, unknown> = {};

vi.mock('../app/AuthContext.js', () => ({
  useAuth: () => ({
    can: (permission: string) =>
      [
        'order.processing.read',
        'order.processing.run',
        'order.processing.manual',
        'order.dispatch.read',
      ].includes(permission),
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

function setOperations(next: Record<string, unknown>) {
  for (const key of Object.keys(operations)) delete operations[key];
  Object.assign(operations, next);
}

describe('OrderMatchingPage', () => {
  afterEach(() => cleanup());
  it('shows the honest zero-state when pool and runs are empty', async () => {
    setOperations({
      'processing-health': {
        status: 'ok',
        zeroState: true,
        counts: { runs: 0, batches: 0, assignments: 0 },
      },
      'processing-fleet-eligibility': { items: [] },
      'processing-pool': { items: [], total: 0 },
      'processing-runs': { items: [], total: 0 },
      'processing-batches': { items: [], total: 0 },
      'dispatch-tasks': { items: [], total: 0 },
    });
    render(<OrderMatchingPage />);
    expect(
      await screen.findByText(/No orders have entered order inflow yet/),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Matching' })).toBeInTheDocument();
  });

  it('renders grouped pool, collapsed runs, batches and stale-GPS holds', async () => {
    setOperations({
      'processing-health': {
        status: 'ok',
        target: 'https://order.example',
        worker: { status: 'running', heartbeatAt: new Date().toISOString() },
        lastFleetSyncAt: new Date().toISOString(),
      },
      'processing-fleet-eligibility': {
        items: [
          {
            riderId: 'r1',
            name: 'Ada Rider',
            online: true,
            eligible: false,
            reasonCode: 'FLEET_STALE',
            gpsAgeSeconds: 900,
            state: 'Lagos',
            mobilityType: 'MOTORCYCLE',
            vendorName: 'Vendor A',
          },
        ],
      },
      'processing-pool': {
        total: 2,
        items: [
          {
            shipmentId: '11111111-1111-4111-8111-111111111111',
            externalReference: 'WB-1',
            state: 'Lagos',
            partnerId: 'p1',
            partnerName: 'BAS',
            mobility: 'MOTORCYCLE',
            status: 'HELD',
            holdCode: 'FLEET_STALE',
            eligibleAt: new Date(Date.now() - 600_000).toISOString(),
          },
        ],
        aggregates: [
          {
            state: 'Lagos',
            partnerId: 'p1',
            partnerName: 'BAS',
            mobility: 'MOTORCYCLE',
            count: 2,
            oldestAgeSeconds: 600,
            holdReasons: [{ code: 'FLEET_STALE', count: 2 }],
          },
        ],
      },
      'processing-runs': {
        total: 1,
        items: [
          {
            id: 'run-1',
            mode: 'AUTOMATIC',
            status: 'COMPLETED',
            repeatCount: 17,
            allocatedCount: 0,
            unallocated: [
              { shipmentId: '11111111-1111-4111-8111-111111111111', code: 'FLEET_STALE' },
            ],
          },
        ],
      },
      'processing-batches': {
        total: 1,
        items: [
          {
            id: 'batch-1',
            status: 'OFFERED',
            rider: { id: 'r2', name: 'Bola Rider', phone: '0800', mobilityType: 'VAN' },
            vendorName: 'Vendor B',
            gpsAgeSeconds: 30,
            shipmentIds: ['22222222-2222-4222-8222-222222222222'],
            stops: [{ type: 'PICKUP', label: 'Ikeja' }],
            dispatch: { status: 'OFFERED', wave: 2, expiresAt: new Date(Date.now() + 120_000).toISOString() },
          },
        ],
      },
      'dispatch-tasks': {
        total: 1,
        items: [
          {
            id: 'task-1',
            batchId: 'batch-1',
            status: 'OFFERED',
            wave: 2,
            expiresAt: new Date(Date.now() + 120_000).toISOString(),
          },
        ],
      },
    });
    render(<OrderMatchingPage />);
    expect(await screen.findByText(/Lagos · BAS · MOTORCYCLE/)).toBeInTheDocument();
    expect(screen.getAllByText(/GPS is stale/).length).toBeGreaterThan(0);
    expect(screen.getByText('×17')).toBeInTheDocument();
    expect(screen.getAllByText(/Bola Rider/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/wave 2/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/No orders have entered order inflow yet/)).not.toBeInTheDocument();
  });

  it('keeps rendering other sections when a new operation is not deployed yet', async () => {
    setOperations({
      'processing-health': new Error('Unknown order operation processing-health'),
      'processing-pool': { items: [], total: 0 },
      'processing-runs': { items: [], total: 0 },
      'processing-batches': { items: [], total: 0 },
      'processing-fleet-eligibility': { items: [] },
      'dispatch-tasks': { items: [], total: 0 },
    });
    render(<OrderMatchingPage />);
    expect(await screen.findByRole('heading', { name: 'Matching' })).toBeInTheDocument();
    expect(await screen.findByText(/No orders have entered order inflow yet/)).toBeInTheDocument();
  });
});
