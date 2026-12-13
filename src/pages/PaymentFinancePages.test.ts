import { describe, expect, it } from 'vitest';
import { rowsAtRoot } from './PaymentFinancePages.js';

const transaction = {
  transaction_id: '8b0bf0c8-a505-4976-949a-b9a76ab78810',
  platform_name: 'Vendor Production',
  account_name: 'Pepsa Logistics Lagos Hub',
  direction: 'credit',
  type: 'reversal',
  status: 'successful',
  amount: '5000.00',
};

describe('Pepsa Pay finance response rows', () => {
  it('renders the production transaction response shape', () => {
    expect(rowsAtRoot({ data: [transaction] })).toEqual([transaction]);
  });

  it('accepts an already unwrapped operation response', () => {
    expect(rowsAtRoot([transaction])).toEqual([transaction]);
  });

  it('accepts nested platform response envelopes', () => {
    expect(rowsAtRoot({ data: { result: { data: [transaction] } } })).toEqual([transaction]);
  });
});
