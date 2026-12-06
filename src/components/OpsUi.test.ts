import { describe, expect, it } from 'vitest';
import { asRecords } from './OpsUi.js';

describe('asRecords', () => {
  it('unwraps paginated processing pool payloads', () => {
    const payload = {
      page: 1,
      pageSize: 25,
      total: 2,
      items: [
        { shipmentId: 'shipment-1', status: 'PENDING', holdCode: null },
        { shipmentId: 'shipment-2', status: 'HELD', holdCode: 'CAPACITY' },
      ],
    };
    expect(asRecords(payload)).toEqual(payload.items);
  });

  it('returns arrays unchanged', () => {
    const rows = [{ id: 'task-1' }];
    expect(asRecords(rows)).toBe(rows);
  });
});