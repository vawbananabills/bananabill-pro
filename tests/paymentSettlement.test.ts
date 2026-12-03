import { describe, expect, it } from 'bun:test';
import {
  invoiceOutstandingBalance,
  planInvoiceSettlement,
  roundOffLessAmount,
} from '../src/utils/paymentSettlement';

describe('invoiceOutstandingBalance', () => {
  it('is total minus received, never negative', () => {
    expect(invoiceOutstandingBalance({ id: 'a', total: 100, received_amount: 30 })).toBe(70);
    expect(invoiceOutstandingBalance({ id: 'b', total: 100, received_amount: 150 })).toBe(0);
  });
});

describe('roundOffLessAmount', () => {
  it('rounds the balance down to the nearest 10', () => {
    expect(roundOffLessAmount(1003)).toBe(3);
    expect(roundOffLessAmount(1000)).toBe(0);
    expect(roundOffLessAmount(999.9)).toBe(9.9);
    expect(roundOffLessAmount(0)).toBe(0);
  });
});

describe('planInvoiceSettlement', () => {
  it('applies the less amount on top of cash so the bill clears exactly', () => {
    const plan = planInvoiceSettlement({
      cashAmount: 1000,
      lessAmount: 3,
      allocations: { inv1: 1000 },
      invoices: [{ id: 'inv1', total: 1003, received_amount: 0 }],
    });

    expect(plan.drafts).toEqual([{ invoice_id: 'inv1', amount: 1000, discount: 3 }]);
    expect(plan.unallocatedCash).toBe(0);
    expect(plan.unusedLess).toBe(0);
  });

  it('caps the less amount at the invoice remaining room and reports the unused part', () => {
    const plan = planInvoiceSettlement({
      cashAmount: 500,
      lessAmount: 900,
      allocations: { inv1: 500 },
      invoices: [{ id: 'inv1', total: 1003, received_amount: 0 }],
    });

    // room = 1003 - 500 = 503 → only 503 of the 900 less amount applies
    expect(plan.drafts).toEqual([{ invoice_id: 'inv1', amount: 500, discount: 503 }]);
    expect(plan.unusedLess).toBe(397);
  });

  it('sends unallocated cash to an advance payment row', () => {
    const plan = planInvoiceSettlement({
      cashAmount: 1200,
      lessAmount: 0,
      allocations: { inv1: 1000 },
      invoices: [{ id: 'inv1', total: 1000, received_amount: 0 }],
    });

    expect(plan.drafts).toEqual([{ invoice_id: 'inv1', amount: 1000, discount: 0 }]);
    expect(plan.unallocatedCash).toBe(200);
  });

  it('never allocates more cash than entered', () => {
    const plan = planInvoiceSettlement({
      cashAmount: 100,
      lessAmount: 0,
      allocations: { inv1: 500, inv2: 500 },
      invoices: [
        { id: 'inv1', total: 1000, received_amount: 0 },
        { id: 'inv2', total: 1000, received_amount: 0 },
      ],
    });

    const totalAllocated = plan.drafts.reduce((sum, d) => sum + d.amount, 0);
    expect(totalAllocated).toBeLessThanOrEqual(100);
  });

  it('handles negatives and NaN safely', () => {
    const plan = planInvoiceSettlement({
      cashAmount: -50,
      lessAmount: NaN,
      allocations: { inv1: -10 },
      invoices: [{ id: 'inv1', total: 100, received_amount: 0 }],
    });

    expect(plan.drafts).toEqual([]);
    expect(plan.unallocatedCash).toBe(0);
    expect(plan.unusedLess).toBe(0);
  });
});