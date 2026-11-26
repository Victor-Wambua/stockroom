/** Money is always an integer count of minor units (cents). Never a float. */

export const MAX_CENTS = 100_000_000; // 1,000,000.00 per unit
export const MAX_QTY = 10_000_000;

/**
 * Parse a user-typed amount such as "1,250.50", "1.250,50", "KES 40", "12,5" into cents.
 * Returns null when it cannot be read unambiguously.
 */
export function parseCents(input: string): number | null {
  // An optional currency prefix (KES, Ksh, $) is fine; any other stray character is not.
  if (!/^(?:[A-Za-z]{3}\.?|ksh\.?|[$€£])?\s*\d[\d.,\s]*$/i.test(input.trim())) return null;
  let s = input.replace(/[^\d.,]/g, '');
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let decimalSep = '';
  if (lastDot >= 0 && lastComma >= 0) {
    decimalSep = lastDot > lastComma ? '.' : ',';
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const parts = s.split(sep);
    const tail = parts[parts.length - 1] ?? '';
    // "1,250" has a 3-digit tail and several groups: thousands. "12,5" or "12,50": decimals.
    const isThousands = parts.length > 2 || (tail.length === 3 && parts[0] !== '0');
    decimalSep = isThousands ? '' : sep;
  }
  if (decimalSep) {
    const idx = s.lastIndexOf(decimalSep);
    const whole = s.slice(0, idx).replace(/[.,]/g, '');
    const frac = s.slice(idx + 1).replace(/[.,]/g, '');
    if (frac.length > 2 || (whole === '' && frac === '')) return null;
    s = `${whole || '0'}.${frac.padEnd(2, '0')}`;
  } else {
    s = `${s.replace(/[.,]/g, '')}.00`;
  }
  const [w = '0', f = '00'] = s.split('.');
  const cents = Number(w) * 100 + Number(f);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatCents(cents: number, currency = 'KES'): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = String(abs % 100).padStart(2, '0');
  return `${currency} ${sign}${whole}.${frac}`;
}

/** Plain decimal for CSV export, no currency or grouping: -1250.50 */
export function centsToDecimal(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Basis points (1/100 of a percent) as "-4.25%". */
export function formatBps(bps: number | null): string {
  if (bps === null) return 'n/a';
  const sign = bps < 0 ? '-' : bps > 0 ? '+' : '';
  const abs = Math.abs(bps);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}%`;
}

/** For display: a true minus sign in front of the currency, "−KES 1,250.50". */
export function formatSigned(cents: number, currency = 'KES'): string {
  return cents < 0 ? `\u2212${formatCents(-cents, currency)}` : formatCents(cents, currency);
}
