import { describe, expect, it } from 'vitest';
import {
  formatAge,
  gpsAgeSeconds,
  healthFields,
  holdReason,
  isZeroState,
  poolGroups,
  riderView,
  rowsOf,
  runRepeatCount,
  totalOf,
  unallocatedItems,
} from './matching.js';

const now = Date.parse('2026-12-27T21:00:00.000Z');

describe('matching defensive parsing', () => {
  it('unwraps rows from any plausible envelope and ignores junk', () => {
    expect(rowsOf({ runs: [{ id: 'r1' }] }, 'runs')).toEqual([{ id: 'r1' }]);
    expect(rowsOf({ batches: [{ id: 'b1' }, 'junk', null] })).toEqual([{ id: 'b1' }]);
    expect(rowsOf(undefined)).toEqual([]);
    expect(rowsOf({ unexpected: true })).toEqual([]);
    expect(totalOf({ total: 42, items: [{}] }, 1)).toBe(42);
    expect(totalOf({ count: 1 }, 5)).toBe(5);
  });

  it('explains the GPS freshness hold in plain language', () => {
    const reason = holdReason('FLEET_STALE');
    expect(reason.label).toContain('300s');
    expect(reason.nextAction).toContain('re-run');
    expect(holdReason('SOMETHING_NEW').label).toBe('something new');
    expect(holdReason(undefined, 'Custom server text').label).toBe('Custom server text');
  });

  it('derives pool groups state → partner → mobility from rows', () => {
    const rows = [
      {
        shipmentId: 's1',
        state: 'Lagos',
        partnerId: 'p1',
        partnerName: 'BAS',
        mobility: 'MOTORCYCLE',
        status: 'HELD',
        holdCode: 'FLEET_STALE',
        eligibleAt: '2026-12-27T20:50:00.000Z',
      },
      {
        shipmentId: 's2',
        state: 'Lagos',
        partnerId: 'p1',
        partnerName: 'BAS',
        mobility: 'MOTORCYCLE',
        status: 'PENDING',
        eligibleAt: '2026-12-27T20:55:00.000Z',
      },
      {
        shipmentId: 's3',
        state: 'Oyo',
        partnerId: 'p2',
        mobilityType: 'VAN',
        status: 'PENDING',
        eligibleAt: '2026-12-27T20:59:00.000Z',
      },
    ];
    const groups = poolGroups({ items: rows, total: 3 }, rows, now);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      state: 'Lagos',
      partner: 'BAS',
      mobility: 'MOTORCYCLE',
      count: 2,
    });
    expect(groups[0]?.oldestAgeSeconds).toBe(600);
    expect(groups[0]?.shipmentIds).toEqual(['s1', 's2']);
    expect(groups[0]?.holdReasons[0]?.label).toContain('GPS is stale');
    expect(groups[0]?.holdReasons[0]?.count).toBe(1);
  });

  it('prefers server aggregates and merges loaded rows into them', () => {
    const payload = {
      total: 120,
      items: [
        {
          shipmentId: 's1',
          state: 'Lagos',
          partnerId: 'p1',
          partnerName: 'BAS',
          mobility: 'MOTORCYCLE',
          eligibleAt: '2026-12-27T20:00:00.000Z',
        },
      ],
      aggregates: [
        {
          state: 'Lagos',
          partners: [
            {
              partnerId: 'p1',
              partnerName: 'BAS',
              mobilities: [
                {
                  mobility: 'MOTORCYCLE',
                  count: 120,
                  oldestAgeSeconds: 3600,
                  holdReasons: [{ code: 'FLEET_STALE', count: 90 }],
                },
              ],
            },
          ],
        },
      ],
    };
    const groups = poolGroups(payload, payload.items, now);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ count: 120, aggregated: true, oldestAgeSeconds: 3600 });
    expect(groups[0]?.rows).toHaveLength(1);
    expect(groups[0]?.shipmentIds).toEqual(['s1']);
    expect(groups[0]?.holdReasons[0]).toMatchObject({ code: 'FLEET_STALE', count: 90 });
  });

  it('accepts flat aggregates with hold-reason maps', () => {
    const groups = poolGroups(
      {
        aggregates: [
          {
            state: 'Lagos',
            partnerId: 'p1',
            mobility: 'CAR',
            count: 4,
            holdReasons: { CAPACITY_EXCEEDED: 4 },
          },
        ],
      },
      [],
      now,
    );
    expect(groups[0]?.count).toBe(4);
    expect(groups[0]?.holdReasons[0]?.label).toContain('capacity');
  });

  it('collapses repeated no-op runs as ×N only when reported above one', () => {
    expect(runRepeatCount({ repeatCount: 17 })).toBe(17);
    expect(runRepeatCount({ collapsedCount: 3 })).toBe(3);
    expect(runRepeatCount({ repeatCount: 1 })).toBeUndefined();
    expect(runRepeatCount({})).toBeUndefined();
  });

  it('collects unallocated reasons from runs and batches without duplicates', () => {
    const items = unallocatedItems([
      {
        id: 'run-1',
        unallocated: [
          { shipmentId: 's1', code: 'FLEET_STALE', nextAction: 'Refresh fleet' },
          { shipmentId: 's1', code: 'FLEET_STALE' },
        ],
      },
      { batchId: 'b1', unallocatedShipmentIds: ['s2'] },
    ]);
    expect(items).toHaveLength(2);
    expect(items[0]?.label).toContain('GPS is stale');
    expect(items[0]?.nextAction).toBe('Refresh fleet');
    expect(items[1]?.shipmentId).toBe('s2');
  });

  it('reads nested health wiring and worker fields', () => {
    const health = healthFields({
      status: 'ok',
      target: 'https://order.example',
      environment: 'production',
      worker: { status: 'running', heartbeatAt: '2026-12-27T20:59:30.000Z' },
      lastFleetSyncAt: '2026-12-27T20:58:00.000Z',
      counts: { runs: 0, batches: 0, assignments: 0 },
      zeroState: true,
    });
    expect(health).toMatchObject({
      target: 'https://order.example',
      environment: 'production',
      workerStatus: 'running',
      workerHeartbeatAt: '2026-12-27T20:59:30.000Z',
      runCount: 0,
      zeroState: true,
    });
    expect(healthFields(undefined)).toEqual({});
  });

  it('claims the honest zero-state only for an unfiltered empty pool and runs', () => {
    const health = healthFields({ counts: { runs: 0, batches: 0 } });
    expect(isZeroState({ poolTotal: 0, runsTotal: 0, filtersActive: false, health })).toBe(true);
    expect(isZeroState({ poolTotal: 0, runsTotal: 0, filtersActive: true, health })).toBe(false);
    expect(isZeroState({ poolTotal: 1, runsTotal: 0, filtersActive: false, health })).toBe(false);
    expect(
      isZeroState({
        poolTotal: 0,
        runsTotal: 0,
        filtersActive: false,
        health: healthFields({ counts: { runs: 5 } }),
      }),
    ).toBe(false);
  });

  it('judges rider GPS against the 300s freshness limit', () => {
    expect(gpsAgeSeconds({ locationObservedAt: '2026-12-27T20:54:00.000Z' }, now)).toBe(360);
    const stale = riderView(
      {
        riderId: 'r1',
        name: 'Ada Rider',
        online: true,
        eligible: false,
        reasonCode: 'FLEET_STALE',
        gpsAgeSeconds: 900,
        mobilityType: 'MOTORCYCLE',
        state: 'Lagos',
        vendorName: 'Vendor A',
      },
      now,
    );
    expect(stale.gpsFresh).toBe(false);
    expect(stale.reason).toContain('GPS is stale');
    const fresh = riderView(
      {
        rider: { id: 'r2', firstName: 'Bola', lastName: 'Rider' },
        eligible: true,
        gpsAgeSeconds: 42,
      },
      now,
    );
    expect(fresh).toMatchObject({ name: 'Bola Rider', gpsFresh: true, reason: 'Eligible now' });
    expect(formatAge(3661)).toBe('1h 1m');
  });
});
