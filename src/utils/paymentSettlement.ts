import { round2 } from './money';

/**
 * Payment settlement helpers — shared by the Payments page dialog and the
 * global "Record Payment" dialog.
 *
 * "Less Amount" (stored in payments.discount) is the option used to round
 * off / reduce a bill while clearing it: the customer pays slightly less
 * than the outstanding balance and the difference is written off so the
 * invoice closes as fully paid.
 */

export interface SettlementInvoice {
  id: string;
  total: number | string | null;
  received_amount: number | string | null;
}

export interface SettlementDraftPayment {
  invoice_id: string | null;
  amount: number;
  discount: number;
}

export interface SettlementPlan {
  /** One payment row per selected invoice (cash + less amount). */
  drafts: SettlementDraftPayment[];
  /** Cash left after allocating to invoices (goes to an advance payment). */
  unallocatedCash: number;
  /** Less amount that could not be applied to any selected invoice. */
  unusedLess: number;
  /** Cash actually allocated to invoices. */
  allocatedCash: number;
}

/** Outstanding balance of an invoice (never negative). */
export function invoiceOutstandingBalance(invoice: SettlementInvoice): number {
  return Math.max(0, round2((Number(invoice.total) || 0) - (Number(invoice.received_amount) || 0)));
}

/**
 * Build the payment rows for clearing the selected invoices.
 *
 * - Cash (`cashAmount`) is allocated across the selected invoices following
 *   `allocations` (each capped at the invoice's outstanding balance by the
 *   caller's allocation UI).
 * - `lessAmount` (the "Less Amount" round-off) is then applied on top as
 *   `discount` on those invoice payments, capped at each invoice's remaining
 *   room so received can never exceed the invoice total.
 * - Anything left over becomes a single unlinked advance payment row.
 */
export function planInvoiceSettlement({
  cashAmount,
  lessAmount,
  allocations,
  invoices,
}: {
  cashAmount: number;
  lessAmount: number;
  allocations: Record<string, number>;
  invoices: SettlementInvoice[];
}): SettlementPlan {
  const cash = Math.max(0, round2(Number.isFinite(cashAmount) ? cashAmount : 0));
  const less = Math.max(0, round2(Number.isFinite(lessAmount) ? lessAmount : 0));

  const drafts: SettlementDraftPayment[] = [];
  let allocatedCash = 0;
  let remainingCash = cash;

  for (const [invoiceId, allocated] of Object.entries(allocations)) {
    // Never allocate more cash than was entered (manual allocations are
    // capped in the UI, but stale/edited state must not overshoot either).
    const requested = Math.max(0, round2(Number.isFinite(allocated) ? allocated : 0));
    const amount = Math.min(requested, remainingCash);
    if (amount <= 0) continue;
    drafts.push({ invoice_id: invoiceId, amount, discount: 0 });
    allocatedCash = round2(allocatedCash + amount);
    remainingCash = round2(remainingCash - amount);
  }

  // Apply the less amount on top of the cash allocations
  let lessLeft = less;
  for (const draft of drafts) {
    if (lessLeft <= 0) break;
    const invoice = invoices.find((inv) => inv.id === draft.invoice_id);
    if (!invoice) continue;
    const balance = invoiceOutstandingBalance(invoice);
    const room = Math.max(0, round2(balance - draft.amount));
    const apply = Math.min(lessLeft, room);
    if (apply > 0) {
      draft.discount = round2(apply);
      lessLeft = round2(lessLeft - apply);
    }
  }

  const unallocatedCash = Math.max(0, round2(cash - allocatedCash));
  const unusedLess = Math.max(0, lessLeft);

  return { drafts, unallocatedCash, unusedLess, allocatedCash };
}

/**
 * How much "Less Amount" is needed to round `balance` down to the nearest
 * `step` (default ₹10) — e.g. balance 1003 → less 3 → customer pays 1000.
 */
export function roundOffLessAmount(balance: number, step = 10): number {
  const value = Math.max(0, round2(balance));
  if (step <= 0) return 0;
  return round2(value - Math.floor(value / step) * step);
}