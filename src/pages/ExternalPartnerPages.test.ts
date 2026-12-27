import { describe, expect, it } from 'vitest';
import {
  batchSettledLabel,
  groupUnsettledOrders,
  isExternalPartnerEligible,
  minorToNairaInput,
  parseNairaToMinor,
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
    });
    expect(groups[1]).toMatchObject({ batchId: 'b2', count: 1, totalMinor: 5_000 });
  });
});
