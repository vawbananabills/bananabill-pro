import { round2, sumMoney } from './money';

export interface VendorReceiptPayableBreakdown {
  previousBalance: number;
  currentReceiptAmount: number;
  amountReceived: number;
  finalPayable: number;
}

export interface VendorReceiptDeductionRow {
  key: 'cooli' | 'rent' | 'padi' | 'loading' | 'commission';
  label: string;
  amount: number;
}

export function getVendorReceiptPayableBreakdown({
  previousBalance,
  currentReceiptAmount,
  amountReceived,
  includePreviousBalance,
}: {
  previousBalance: number;
  currentReceiptAmount: number;
  amountReceived: number;
  includePreviousBalance: boolean;
}): VendorReceiptPayableBreakdown {
  const includedPreviousBalance = includePreviousBalance ? previousBalance : 0;

  return {
    previousBalance: includedPreviousBalance,
    currentReceiptAmount,
    amountReceived,
    finalPayable: includedPreviousBalance + currentReceiptAmount - amountReceived,
  };
}

/**
 * Deduction rows (Cooli, Rent, Padi, Loading, Commission) for a vendor
 * receipt. Rows whose amount is zero are omitted so the printed receipt
 * only lists deductions the vendor actually entered.
 */
export function getVendorReceiptDeductionRows({
  cooli,
  rent,
  padi,
  loadingCharge,
  commissionPercent,
  firstTotal,
}: {
  cooli: number | string | null | undefined;
  rent: number | string | null | undefined;
  padi: number | string | null | undefined;
  loadingCharge: number | string | null | undefined;
  commissionPercent: number | string | null | undefined;
  firstTotal: number | string | null | undefined;
}): VendorReceiptDeductionRow[] {
  const commission = round2(((Number(firstTotal) || 0) * (Number(commissionPercent) || 0)) / 100);

  const rows: VendorReceiptDeductionRow[] = [
    { key: 'cooli', label: 'Cooli', amount: round2(Number(cooli) || 0) },
    { key: 'rent', label: 'Rent', amount: round2(Number(rent) || 0) },
    { key: 'padi', label: 'Padi', amount: round2(Number(padi) || 0) },
    { key: 'loading', label: 'Loading', amount: round2(Number(loadingCharge) || 0) },
    { key: 'commission', label: 'Comm', amount: commission },
  ];

  return rows.filter((row) => row.amount !== 0);
}

/**
 * Commission amount for a receipt (percent of the first/subtotal total).
 */
export function getVendorReceiptCommission({
  commissionPercent,
  firstTotal,
}: {
  commissionPercent: number | string | null | undefined;
  firstTotal: number | string | null | undefined;
}): number {
  return round2(((Number(firstTotal) || 0) * (Number(commissionPercent) || 0)) / 100);
}

/**
 * Final payable for the current receipt: subtotal minus all deductions
 * (cooli, rent, padi, loading charge and commission).
 */
export function getVendorReceiptFinalTotal({
  firstTotal,
  cooli,
  rent,
  padi,
  loadingCharge,
  commissionPercent,
}: {
  firstTotal: number | string | null | undefined;
  cooli: number | string | null | undefined;
  rent: number | string | null | undefined;
  padi: number | string | null | undefined;
  loadingCharge: number | string | null | undefined;
  commissionPercent: number | string | null | undefined;
}): number {
  const subtotal = sumMoney([Number(firstTotal) || 0]);
  const deductions = getVendorReceiptDeductionRows({
    cooli,
    rent,
    padi,
    loadingCharge,
    commissionPercent,
    firstTotal,
  }).reduce((sum, row) => sum + row.amount, 0);

  return round2(subtotal - deductions);
}