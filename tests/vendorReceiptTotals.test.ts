import { describe, expect, it } from 'bun:test';
import {
  getVendorReceiptCommission,
  getVendorReceiptDeductionRows,
  getVendorReceiptFinalTotal,
  getVendorReceiptPayableBreakdown,
} from '../src/utils/vendorReceiptTotals';

describe('vendor receipt payable breakdown', () => {
  it('adds included previous balance and current receipt, then subtracts amount received', () => {
    const breakdown = getVendorReceiptPayableBreakdown({
      previousBalance: 250,
      currentReceiptAmount: 1000,
      amountReceived: 300,
      includePreviousBalance: true,
    });

    expect(breakdown).toEqual({
      previousBalance: 250,
      currentReceiptAmount: 1000,
      amountReceived: 300,
      finalPayable: 950,
    });
  });

  it('leaves previous balance out when it is not included', () => {
    const breakdown = getVendorReceiptPayableBreakdown({
      previousBalance: 250,
      currentReceiptAmount: 1000,
      amountReceived: 300,
      includePreviousBalance: false,
    });

    expect(breakdown.finalPayable).toBe(700);
    expect(breakdown.previousBalance).toBe(0);
  });
});

describe('vendor receipt deduction rows', () => {
  it('omits zero (not entered) cooli/rent/padi/loading/commission rows', () => {
    const rows = getVendorReceiptDeductionRows({
      cooli: 0,
      rent: 120,
      padi: 0,
      loadingCharge: 0,
      commissionPercent: 0,
      firstTotal: 1000,
    });

    expect(rows.map(r => r.key)).toEqual(['rent']);
  });

  it('keeps every entered deduction and computes commission from the percent', () => {
    const rows = getVendorReceiptDeductionRows({
      cooli: 50,
      rent: 120,
      padi: 30,
      loadingCharge: 40,
      commissionPercent: 10,
      firstTotal: 1000,
    });

    expect(rows).toEqual([
      { key: 'cooli', label: 'Cooli', amount: 50 },
      { key: 'rent', label: 'Rent', amount: 120 },
      { key: 'padi', label: 'Padi', amount: 30 },
      { key: 'loading', label: 'Loading', amount: 40 },
      { key: 'commission', label: 'Comm', amount: 100 },
    ]);
  });

  it('treats null/undefined/empty inputs as zero rows', () => {
    const rows = getVendorReceiptDeductionRows({
      cooli: null,
      rent: undefined,
      padi: '',
      loadingCharge: null,
      commissionPercent: null,
      firstTotal: 500,
    });

    expect(rows).toEqual([]);
  });

  it('final total subtracts subtotal minus all deductions, rounded to paise', () => {
    const finalTotal = getVendorReceiptFinalTotal({
      firstTotal: 1000,
      cooli: 50.5,
      rent: 120,
      padi: 30,
      loadingCharge: 40,
      commissionPercent: 10,
    });

    // 1000 - 50.5 - 120 - 30 - 40 - 100 (comm) = 659.5
    expect(finalTotal).toBe(659.5);
  });

  it('commission rounds to paise', () => {
    expect(getVendorReceiptCommission({ commissionPercent: 7.5, firstTotal: 333.33 })).toBe(25);
  });
});