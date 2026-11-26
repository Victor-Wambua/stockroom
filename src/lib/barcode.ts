/**
 * GTIN helpers: EAN-13, EAN-8 and UPC-A share one check-digit rule
 * (weights 3,1,3,1... counted from the digit next to the check digit).
 */

export type BarcodeKind = 'EAN-13' | 'EAN-8' | 'UPC-A';

const KIND_BY_LENGTH: Record<number, BarcodeKind> = { 13: 'EAN-13', 8: 'EAN-8', 12: 'UPC-A' };

/** Keep digits only. Scanners and spreadsheets add spaces, dashes and quotes. */
export function digitsOnly(code: string): string {
  return code.replace(/\D+/g, '');
}

/** Check digit for a payload of 7 (EAN-8), 11 (UPC-A) or 12 (EAN-13) digits. */
export function checkDigit(payload: string): number {
  if (!/^\d+$/.test(payload) || ![7, 11, 12].includes(payload.length)) {
    throw new RangeError('payload must be 7, 11 or 12 digits');
  }
  let sum = 0;
  for (let i = 0; i < payload.length; i++) {
    const digit = payload.charCodeAt(payload.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** Append the check digit to a 7, 11 or 12 digit payload. */
export function withCheckDigit(payload: string): string {
  return payload + String(checkDigit(payload));
}

/** Which symbology a digit string could be, by length. Does not check the digit. */
export function kindOf(code: string): BarcodeKind | null {
  return /^\d+$/.test(code) ? (KIND_BY_LENGTH[code.length] ?? null) : null;
}

/** True when the string is a complete EAN-13, EAN-8 or UPC-A with a correct check digit. */
export function isValidGtin(code: string): boolean {
  if (kindOf(code) === null) return false;
  const body = code.slice(0, -1);
  return checkDigit(body) === code.charCodeAt(code.length - 1) - 48;
}

/**
 * Canonical key for matching. A UPC-A is an EAN-13 with a leading zero, so a
 * scanner that reports either form finds the same item. Non-GTIN codes (shop
 * labels, Code 128 internal codes) are only trimmed and upper-cased.
 */
export function canonicalBarcode(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  if (/^[\d\s-]+$/.test(trimmed)) {
    const digits = digitsOnly(trimmed);
    return digits.length === 12 && isValidGtin(digits) ? '0' + digits : digits;
  }
  return trimmed.toUpperCase();
}
