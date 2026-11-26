import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  centsToDecimal,
  formatBps,
  formatCents,
  formatSigned,
  parseCents,
} from '../../src/lib/money';

describe('parseCents', () => {
  it.each([
    ['12', 1200],
    ['12.5', 1250],
    ['12.50', 1250],
    ['12,5', 1250],
    ['1,250.50', 125050],
    ['1.250,50', 125050],
    ['1,250', 125000],
    ['KES 40', 4000],
    ['0.99', 99],
    ['0,05', 5],
    ['1 000', 100000],
  ])('%s -> %d', (input, cents) => expect(parseCents(input)).toBe(cents));
  it.each(['', 'abc', '-5', '1.234,567', '0.125'])('rejects %j', (input) =>
    expect(parseCents(input)).toBeNull(),
  );
  it('property: round-trips through centsToDecimal exactly', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_000 }),
        (c) => parseCents(centsToDecimal(c)) === c,
      ),
    );
  });
});

describe('formatting', () => {
  it('formats cents with grouping and sign', () => {
    expect(formatCents(125050)).toBe('KES 1,250.50');
    expect(formatCents(-5)).toBe('KES -0.05');
    expect(formatCents(0, 'USD')).toBe('USD 0.00');
    expect(centsToDecimal(-1250)).toBe('-12.50');
    expect(formatSigned(-125050)).toBe('\u2212KES 1,250.50');
    expect(formatSigned(5, 'USD')).toBe('USD 0.05');
  });
  it('formats basis points', () => {
    expect(formatBps(-425)).toBe('-4.25%');
    expect(formatBps(1000)).toBe('+10.00%');
    expect(formatBps(0)).toBe('0.00%');
    expect(formatBps(null)).toBe('n/a');
  });
});
