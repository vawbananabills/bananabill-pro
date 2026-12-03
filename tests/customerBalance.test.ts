import { describe, expect, it } from 'bun:test';
import {
  adjustmentBalanceEffect,
  computeCustomerBalance,
  computeInvoiceStatus,
  sumPaymentCredits,
} from '../src/utils/customerBalance';

describe('sumPaymentCredits', () => {
  it('includes the payment discount (less amount) in the credit', () => {
    expect(
      sumPaymentCredits([
        { amount: 800, discount: 50 },
        { amount: 200, discount: 0 },
        { amount: 100 },
      ])
    ).toBe(1150);
  });
});

describe('adjustmentBalanceEffect', () => {
  it('discount reduces and additional increases the balance', () => {
    expect(
      adjustmentBalanceEffect([
        { amount: 30, type: 'discount' },
        { amount: 20, type: 'additional' },
      ])
    ).toBe(-10);
  });
});

describe('computeCustomerBalance', () => {
  it('opening + invoices - payments(amount+discount) + adjustment effect', () => {
    const balance = computeCustomerBalance({
      openingBalance: 100,
      invoices: [{ total: 1000 }, { total: 500 }],
      payments: [{ amount: 800, discount: 50 }, { amount: 200, discount: 0 }],
      adjustments: [{ amount: 30, type: 'discount' }, { amount: 20, type: 'additional' }],
    });

    // 100 + 1500 - 1050 + (-30 + 20) = 540
    expect(balance).toBe(540);
  });

  it('matches the printed-invoice previous balance formula (no double count)', () => {
    // One invoice of 1000 fully paid via an auto-created payment of 1000.
    // Gross invoice totals + payments (not total - received, then payments
    // again) must not count the money twice.
    const balance = computeCustomerBalance({
      openingBalance: 0,
      invoices: [{ total: 1000 }],
      payments: [{ amount: 1000, discount: 0 }],
      adjustments: [],
    });

    expect(balance).toBe(0);
  });

  it('returns 0 for empty inputs', () => {
    expect(computeCustomerBalance({})).toBe(0);
  });
});

describe('computeInvoiceStatus', () => {
  it('derives status from received vs total', () => {
    expect(computeInvoiceStatus(0, 1000)).toBe('pending');
    expect(computeInvoiceStatus(500, 1000)).toBe('partial');
    expect(computeInvoiceStatus(1000, 1000)).toBe('paid');
    expect(computeInvoiceStatus(1200, 1000)).toBe('paid');
  });
});