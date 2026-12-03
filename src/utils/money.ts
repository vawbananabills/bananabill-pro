/**
 * Money helpers shared by invoice entry, payment dialogs and reports.
 *
 * All stored money values are DECIMAL(12,2)-style values, so every computed
 * amount must be rounded to 2 decimal places (paise) before it is displayed
 * or sent to the database. This prevents float drift such as
 * `123.45 * 34.56 = 4266.431999999999` from leaking into totals.
 */

/** Round to 2 decimal places (paise), normalising -0 to 0. */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Parse a user-entered money/quantity value.
 * NaN/empty becomes 0, negatives are clamped to 0 (weights, rates, discounts
 * and received amounts can never be negative in this app), and the result is
 * rounded to 2 decimal places.
 */
export function parseAmount(value: unknown): number {
  const num = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, round2(num));
}

/** Sum a list of money values without float drift. */
export function sumMoney(values: Array<number | string | null | undefined>): number {
  return round2(
    values.reduce<number>((sum, value) => {
      const num = typeof value === 'number' ? value : Number(value ?? 0);
      return sum + (Number.isFinite(num) ? num : 0);
    }, 0)
  );
}

/**
 * Compute an invoice grand total from its parts, always clamped so the
 * result can never go negative (e.g. discount greater than subtotal).
 */
export function computeInvoiceTotal(
  subtotal: number,
  discount: number,
  otherCharges: number
): number {
  return Math.max(0, round2(subtotal - discount + otherCharges));
}

/**
 * Clamp a payment/received amount to an invoice total so `received` can
 * never exceed `total`.
 */
export function clampToTotal(received: number, total: number): number {
  return Math.min(Math.max(0, round2(received)), Math.max(0, round2(total)));
}