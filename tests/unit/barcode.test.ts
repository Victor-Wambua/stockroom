import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  canonicalBarcode,
  checkDigit,
  isValidGtin,
  kindOf,
  withCheckDigit,
} from '../../src/lib/barcode';
import { ean13Modules, ean13Svg } from '../../src/lib/barcodeSvg';

describe('check digits', () => {
  it('matches published EAN-13 examples', () => {
    expect(withCheckDigit('400638133393')).toBe('4006381333931'); // Wikipedia EAN-13 example
    expect(withCheckDigit('590123412345')).toBe('5901234123457');
    expect(withCheckDigit('978030640615')).toBe('9780306406157'); // ISBN-13 is an EAN-13
  });
  it('matches published EAN-8 and UPC-A examples', () => {
    expect(withCheckDigit('9638507')).toBe('96385074');
    expect(withCheckDigit('7351353')).toBe('73513537'); // Wikipedia EAN-8 example
    expect(withCheckDigit('03600029145')).toBe('036000291452'); // classic UPC-A example
  });
  it('validates by length and check digit', () => {
    expect(isValidGtin('4006381333931')).toBe(true);
    expect(isValidGtin('4006381333932')).toBe(false);
    expect(isValidGtin('96385074')).toBe(true);
    expect(isValidGtin('036000291452')).toBe(true);
    expect(isValidGtin('036000291453')).toBe(false);
    expect(isValidGtin('12345')).toBe(false);
    expect(isValidGtin('40063813339a1')).toBe(false);
    expect(isValidGtin('')).toBe(false);
  });
  it('rejects bad payloads', () => {
    expect(() => checkDigit('123')).toThrow(RangeError);
    expect(() => checkDigit('12345678901x')).toThrow(RangeError);
  });
  it('classifies by length', () => {
    expect(kindOf('4006381333931')).toBe('EAN-13');
    expect(kindOf('96385074')).toBe('EAN-8');
    expect(kindOf('036000291452')).toBe('UPC-A');
    expect(kindOf('1234')).toBeNull();
  });
  it('property: appending the generated digit always validates, any other digit never does', () => {
    const payload = (n: number) => fc.stringMatching(new RegExp(`^\\d{${n}}$`));
    fc.assert(
      fc.property(
        fc.constantFrom(7, 11, 12).chain((n) => payload(n)),
        (p) => {
          const full = withCheckDigit(p);
          expect(isValidGtin(full)).toBe(true);
          const good = Number(full.at(-1));
          for (let d = 0; d < 10; d++) {
            if (d !== good) expect(isValidGtin(p + d)).toBe(false);
          }
        },
      ),
    );
  });
  it('property: a single changed digit is always detected', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^\d{12}$/),
        fc.integer({ min: 0, max: 11 }),
        fc.integer({ min: 1, max: 9 }),
        (p, pos, delta) => {
          const full = withCheckDigit(p);
          const changed = (Number(full[pos]) + delta) % 10;
          const bad = full.slice(0, pos) + changed + full.slice(pos + 1);
          expect(isValidGtin(bad)).toBe(false);
        },
      ),
    );
  });
});

describe('canonicalBarcode', () => {
  it('maps a valid UPC-A to its EAN-13 form', () => {
    expect(canonicalBarcode('036000291452')).toBe('0036000291452');
    expect(canonicalBarcode('0036000291452')).toBe('0036000291452');
  });
  it('strips spaces and dashes from numeric codes, upper-cases internal codes', () => {
    expect(canonicalBarcode(' 4006381 333931 ')).toBe('4006381333931');
    expect(canonicalBarcode('ab-12')).toBe('AB-12');
    expect(canonicalBarcode('')).toBe('');
  });
  it('leaves an invalid 12-digit code alone rather than guessing', () => {
    expect(canonicalBarcode('036000291453')).toBe('036000291453');
  });
});

describe('EAN-13 renderer', () => {
  it('produces 95 modules with correct guards', () => {
    const bits = ean13Modules('4006381333931');
    expect(bits).toHaveLength(95);
    expect(bits.startsWith('101')).toBe(true);
    expect(bits.endsWith('101')).toBe(true);
    expect(bits.slice(45, 50)).toBe('01010');
  });
  it('matches a known encoding', () => {
    // 4006381333931: first digit 4 selects parity LGLLGG for digits 0,0,6,3,8,1; right side 3,3,3,9,3,1
    const left = ['0001101', '0100111', '0101111', '0111101', '0001001', '0110011'];
    const right = ['1000010', '1000010', '1000010', '1110100', '1000010', '1100110'];
    expect(ean13Modules('4006381333931')).toBe(
      '101' + left.join('') + '01010' + right.join('') + '101',
    );
  });
  it('rejects invalid codes and always emits well-formed SVG', () => {
    expect(() => ean13Modules('4006381333932')).toThrow();
    const svg = ean13Svg('4006381333931');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('4006381333931'.slice(7));
  });
  it('property: every bar pattern for a valid code is 95 modules and decodes back to the digits', () => {
    const L = [
      '0001101',
      '0011001',
      '0010011',
      '0111101',
      '0100011',
      '0110001',
      '0101111',
      '0111011',
      '0110111',
      '0001011',
    ];
    const G = [
      '0100111',
      '0110011',
      '0011011',
      '0100001',
      '0011101',
      '0111001',
      '0000101',
      '0010001',
      '0001001',
      '0010111',
    ];
    const R = [
      '1110010',
      '1100110',
      '1101100',
      '1000010',
      '1011100',
      '1001110',
      '1010000',
      '1000100',
      '1001000',
      '1110100',
    ];
    const parity = [
      'LLLLLL',
      'LLGLGG',
      'LLGGLG',
      'LLGGGL',
      'LGLLGG',
      'LGGLLG',
      'LGGGLL',
      'LGLGLG',
      'LGLGGL',
      'LGGLGL',
    ];
    fc.assert(
      fc.property(fc.stringMatching(/^\d{12}$/), (p) => {
        const code = withCheckDigit(p);
        const bits = ean13Modules(code);
        expect(bits).toHaveLength(95);
        // Independent decoder: read the 6+6 symbols and rebuild the first digit from parity.
        let digits = '';
        let pat = '';
        for (let i = 0; i < 6; i++) {
          const sym = bits.slice(3 + i * 7, 10 + i * 7);
          const l = L.indexOf(sym);
          const g = G.indexOf(sym);
          expect(l >= 0 || g >= 0).toBe(true);
          digits += l >= 0 ? l : g;
          pat += l >= 0 ? 'L' : 'G';
        }
        for (let i = 0; i < 6; i++) digits += R.indexOf(bits.slice(50 + i * 7, 57 + i * 7));
        expect(parity.indexOf(pat) + digits).toBe(code);
      }),
    );
  });
});
