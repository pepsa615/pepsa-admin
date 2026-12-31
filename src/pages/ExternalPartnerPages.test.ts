import { describe, expect, it } from 'vitest';
import {
  batchAvailableCount,
  batchClaimedUnsettledCount,
  batchSettledLabel,
  canRetrySettlement,
  fetchAllPages,
  formatLagosDateTime,
  groupUnsettledOrders,
  lagosDateTimeLocalToIso,
  moneyMinor,
  toLagosDateTimeLocal,
  isExternalPartnerEligible,
  minorToNairaInput,
  parseNairaToMinor,
  parseDistanceKmToMetres,
  formatDistanceMetres,
} from './ExternalPartnerPages.js';

describe('external partner helpers', () => {
  it('parses naira input into minor units and rejects junk', () => {
    expect(parseNairaToMinor('100')).toBe(10_000);
    expect(parseNairaToMinor('1,250.50')).toBe(125_050);
    expect(parseNairaToMinor('0')).toBeNull();
    expect(parseNairaToMinor('-5')).toBeNull();
    expect(parseNairaToMinor('10.999')).toBeNull();
    expect(parseNairaToMinor('')).toBeNull();
    expect(minorToNairaInput(10_000)).toBe('100');
    expect(minorToNairaInput(null)).toBe('');
  });

  it('only active + enabled partners are eligible for generation', () => {
    expect(isExternalPartnerEligible({ active: true, externalOrdersEnabled: true })).toBe(true);
    expect(isExternalPartnerEligible({ active: true, externalOrdersEnabled: false })).toBe(false);
    expect(isExternalPartnerEligible({ active: false, externalOrdersEnabled: true })).toBe(false);
    expect(isExternalPartnerEligible({})).toBe(false);
  });

  it('labels batch settled state from status and counts', () => {
    expect(batchSettledLabel({ status: 'GENERATED', count: 100, settledCount: 0 })).toBe(
      'Unsettled (0/100)',
    );
    expect(batchSettledLabel({ status: 'PARTIALLY_SETTLED', count: 100, settledCount: 60 })).toBe(
      'Partially settled (60/100)',
    );
    expect(batchSettledLabel({ status: 'SETTLED', count: 100, settledCount: 100 })).toBe(
      'Settled (100/100)',
    );
    expect(batchSettledLabel({ status: 'VOID', count: 5 })).toBe('Void');
  });

  it('converts Lagos wall time to UTC and back, and formats for display', () => {
    // 09:15 in Lagos (UTC+1) is 08:15 UTC.
    expect(lagosDateTimeLocalToIso('2026-12-28T09:15')).toBe('2026-12-28T08:15:00.000Z');
    expect(toLagosDateTimeLocal(new Date('2026-12-28T08:15:00.000Z'))).toBe('2026-12-28T09:15');
    expect(lagosDateTimeLocalToIso('28/12/2026')).toBeNull();
    expect(lagosDateTimeLocalToIso('')).toBeNull();
    const shown = formatLagosDateTime('2026-12-28T08:15:00.000Z');
    expect(shown).toContain('28 Dec 2026');
    expect(shown).toContain('WAT');
    expect(formatLagosDateTime(undefined)).toBe('—');
    expect(formatLagosDateTime('junk')).toBe('—');
  });

  it('groups unsettled orders by batch with totals, skipping settled rows', () => {
    const groups = groupUnsettledOrders([
      {
        id: '1',
        generationBatchId: 'b1',
        vendorId: 'v1',
        partnerId: 'p1',
        partnerName: 'GIG',
        amountMinor: 10_000,
        settled: false,
        occurredAt: '2026-12-28T08:15:00.000Z',
      },
      {
        id: '2',
        generationBatchId: 'b1',
        vendorId: 'v1',
        partnerId: 'p1',
        partnerName: 'GIG',
        amountMinor: 10_000,
        settled: false,
      },
      {
        id: '3',
        generationBatchId: 'b1',
        vendorId: 'v1',
        partnerId: 'p1',
        amountMinor: 10_000,
        settled: true,
      },
      { id: '4', batchId: 'b2', vendorId: 'v2', partnerId: 'p2', amountPerOrderMinor: 5_000 },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      batchId: 'b1',
      count: 2,
      totalMinor: 20_000,
      partnerName: 'GIG',
      occurredAt: '2026-12-28T08:15:00.000Z',
    });
    expect(groups[1]).toMatchObject({ batchId: 'b2', count: 1, totalMinor: 5_000 });
  });

  it('shows external money to 2dp, never rounded to whole naira', () => {
    expect(moneyMinor(55_050)).toContain('550.50');
    expect(moneyMinor(31 * 55_000)).toContain('17,050.00');
    expect(moneyMinor(1)).toContain('0.01');
  });

  it('FAILED and PENDING settlements are retryable, COMPLETED is not', () => {
    expect(canRetrySettlement('PENDING')).toBe(true);
    expect(canRetrySettlement('FAILED')).toBe(true);
    expect(canRetrySettlement('COMPLETED')).toBe(false);
    expect(canRetrySettlement(undefined)).toBe(false);
  });

  it('keeps claimed pending/failed distinct from available in grouping and batch labels', () => {
    const order = (id: string, claim: string | null) => ({
      id,
      generationBatchId: 'b1',
      vendorId: 'v1',
      partnerId: 'p1',
      amountMinor: 55_000,
      settlementClaimStatus: claim,
      settlementStatus: claim ? 'PENDING_SETTLEMENT' : 'UNSETTLED',
    });
    const groups = groupUnsettledOrders([
      order('1', null),
      order('2', null),
      order('3', 'PENDING'),
      order('4', 'FAILED'),
      order('5', 'FAILED'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      count: 2,
      totalMinor: 110_000,
      claimedPendingCount: 1,
      claimedPendingTotalMinor: 55_000,
      claimedFailedCount: 2,
      claimedFailedTotalMinor: 110_000,
    });
    const batch = {
      status: 'GENERATED',
      count: 31,
      settledCount: 0,
      claimedCount: 31,
      availableCount: 0,
      claimedUnsettledCount: 31,
    };
    expect(batchAvailableCount(batch)).toBe(0);
    expect(batchClaimedUnsettledCount(batch)).toBe(31);
    expect(batchSettledLabel(batch)).toBe(
      'Unsettled (0/31) · 31 claimed pending/failed · 0 available',
    );
  });

  it('fetches all pages so grouping/preview totals match the server beyond 100 orders', async () => {
    // 250 available orders at ₦550 in one batch, server pageSize cap 100.
    const all = Array.from({ length: 250 }, (_, index) => ({
      id: `order-${index}`,
      generationBatchId: 'b-big',
      vendorId: 'v1',
      partnerId: 'p1',
      partnerName: 'GIG',
      amountMinor: 55_000,
      settlementClaimStatus: null,
      settlementStatus: 'UNSETTLED',
    }));
    const serverTotalAmountMinor = 250 * 55_000;
    const pagesFetched: number[] = [];
    const result = await fetchAllPages(async (page, pageSize) => {
      pagesFetched.push(page);
      return {
        items: all.slice((page - 1) * pageSize, page * pageSize),
        total: all.length,
        totalAmountMinor: serverTotalAmountMinor,
        page,
        pageSize,
      };
    });
    expect(pagesFetched).toEqual([1, 2, 3]);
    expect(result.items).toHaveLength(250);
    expect(result.total).toBe(250);
    expect(result.totalAmountMinor).toBe(serverTotalAmountMinor);
    const groups = groupUnsettledOrders(result.items);
    expect(groups).toHaveLength(1);
    // Preview total for the full quantity equals the server unsettled total.
    expect(groups[0].count).toBe(250);
    expect(groups[0].totalMinor).toBe(serverTotalAmountMinor);
    expect(groups[0].amountPerOrderMinor * groups[0].count).toBe(result.totalAmountMinor);
  });

  it('fetchAllPages dedupes rows that shift between pages and stops on empty', async () => {
    const pageRows = [[{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }], []];
    const result = await fetchAllPages(
      async (page) => ({ items: pageRows[page - 1] ?? [], total: 4 }),
      2,
    );
    expect(result.items.map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('distance per order', () => {
  it('parses optional km to metres with 2000km cap; unknown displays —', () => {
    expect(parseDistanceKmToMetres('')).toBeUndefined();
    expect(parseDistanceKmToMetres('12.5')).toBe(12_500);
    expect(parseDistanceKmToMetres('0')).toBe(0);
    expect(parseDistanceKmToMetres('2000')).toBe(2_000_000);
    expect(parseDistanceKmToMetres('2000.1')).toBeNull();
    expect(parseDistanceKmToMetres('-1')).toBeNull();
    expect(formatDistanceMetres(12_500)).toBe('12.5 km');
    expect(formatDistanceMetres(null)).toBe('—');
    expect(formatDistanceMetres(undefined)).toBe('—');
  });
});
