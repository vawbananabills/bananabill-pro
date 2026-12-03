import { round2, sumMoney } from './money';

/**
 * Single source of truth for the customer (party) balance formula.
 *
 *   balance = opening_balance
 *           + Σ invoices.total
 *           − Σ payments(amount + discount)   // discount = "less amount" written off at clearing
 *           + Σ adjustments(additional → +, discount → −)
 *
 * Every view that shows a customer balance (customer list, new-invoice
 * previous balance, printed invoice previous balance, dashboard pending
 * amount) must use this helper so the numbers always agree.
 */

export interface BalanceInvoiceRow {
  total: number | string | null;
}

export interface BalancePaymentRow {
  amount: number | string | null;
  discount?: number | string | null;
}

export interface BalanceAdjustmentRow {
  amount: number | string | null;
  type: string;
}

/** Total payment credit for a set of payments (cash received + write-offs). */
export function sumPaymentCredits(payments: BalancePaymentRow[] | null | undefined): number {
  return sumMoney(
    (payments || []).map((p) => (Number(p.amount) || 0) + (Number(p.discount) || 0))
  );
}

/**
 * Net effect of party adjustments on the balance:
 * 'additional' charges increase what the customer owes,
 * 'discount' adjustments reduce it.
 */
export function adjustmentBalanceEffect(
  adjustments: BalanceAdjustmentRow[] | null | undefined
): number {
  return sumMoney(
    (adjustments || []).map((a) => {
      const amount = Number(a.amount) || 0;
      return a.type === 'additional' ? amount : -amount;
    })
  );
}

export function computeCustomerBalance({
  openingBalance = 0,
  invoices,
  payments,
  adjustments,
}: {
  openingBalance?: number | string | null;
  invoices?: BalanceInvoiceRow[] | null;
  payments?: BalancePaymentRow[] | null;
  adjustments?: BalanceAdjustmentRow[] | null;
}): number {
  const invoiceTotal = sumMoney((invoices || []).map((i) => Number(i.total) || 0));
  const paymentTotal = sumPaymentCredits(payments);
  const adjustmentEffect = adjustmentBalanceEffect(adjustments);
  return round2(
    (Number(openingBalance) || 0) + invoiceTotal - paymentTotal + adjustmentEffect
  );
}

/** Invoice payment status from its received amount (matches DB trigger logic). */
export function computeInvoiceStatus(receivedAmount: number, total: number): 'paid' | 'partial' | 'pending' {
  const received = Number(receivedAmount) || 0;
  const invoiceTotal = Number(total) || 0;
  if (received >= invoiceTotal) return 'paid';
  if (received > 0) return 'partial';
  return 'pending';
}