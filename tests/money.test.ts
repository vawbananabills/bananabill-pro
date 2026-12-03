import { describe, expect, it } from 'bun:test';
import {
  clampToTotal,
  computeInvoiceTotal,
  parseAmount,
  round2,
  sumMoney,
} from '../src/utils/money';

describe('round2', () => {
  it('rounds to paise', () => {
    expect(round2(123.456)).toBe(123.46);
    expect(round2(12.345)).toBe(12.35);
    expect(round2(0.1 + 0.2)).toBe(0.3);
  });

  it('normalises -0 and non-finite values', () => {
    expect(round2(-0.0001)).toBe(0);
    expect(Object.is(round2(-0.0001), -0)).toBe(false);
    expect(round2(NaN)).toBe(0);
    expect(round2(Infinity)).toBe(0);
  });
});

describe('parseAmount', () => {
  it('clamps negatives to zero (no negative rates/weights/discounts)', () => {
    expect(parseAmount(-5)).toBe(0);
    expect(parseAmount('-12.5')).toBe(0);
  });

  it('turns empty/invalid input into 0', () => {
    expect(parseAmount('')).toBe(0);
    expect(parseAmount('abc')).toBe(0);
    expect(parseAmount(null)).toBe(0);
    expect(parseAmount(undefined)).toBe(0);
  });

  it('rounds valid amounts to paise', () => {
    expect(parseAmount('12.345')).toBe(12.35);
    expect(parseAmount(1234.5678)).toBe(1234.57);
    expect(parseAmount('100')).toBe(100);
  });
});

describe('sumMoney', () => {
  it('sums without float drift', () => {
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney([10.1, 20.2, 5.5])).toBe(35.8);
  });

  it('ignores null/undefined/NaN entries', () => {
    expect(sumMoney([1, null, undefined, 2])).toBe(3);
  });
});

describe('computeInvoiceTotal', () => {
  it('never goes negative when discount exceeds subtotal', () => {
    expect(computeInvoiceTotal(100, 150, 0)).toBe(0);
  });

  it('adds other charges and rounds to paise', () => {
    expect(computeInvoiceTotal(1000, 100, 50)).toBe(950);
    expect(computeInvoiceTotal(1000.005, 0, 0)).toBe(1000.01);
  });
});

describe('clampToTotal', () => {
  it('caps a received amount at the invoice total', () => {
    expect(clampToTotal(5000, 1000)).toBe(1000);
    expect(clampToTotal(400, 1000)).toBe(400);
    expect(clampToTotal(-10, 1000)).toBe(0);
  });
});