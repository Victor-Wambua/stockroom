import { isValidGtin } from './barcode';

/** Left-hand digit encodings. L = odd parity, G = even parity, R = right-hand. */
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
/** Parity pattern for digits 2-7, selected by the first digit. */
const PARITY = [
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

const START_END = '101';
const CENTRE = '01010';

/** The 95-module bar pattern for an EAN-13 (1 = bar, 0 = space). */
export function ean13Modules(code: string): string {
  if (code.length !== 13 || !isValidGtin(code)) {
    throw new RangeError('not a valid EAN-13');
  }
  const d = [...code].map(Number);
  const parity = PARITY[d[0]!]!;
  let bits = START_END;
  for (let i = 0; i < 6; i++) {
    const table = parity[i] === 'L' ? L : G;
    bits += table[d[i + 1]!]!;
  }
  bits += CENTRE;
  for (let i = 7; i < 13; i++) bits += R[d[i]!]!;
  return bits + START_END;
}

export interface SvgOptions {
  /** Pixel width of one module. Default 2. */
  module?: number;
  /** Bar height in modules. Default 50. */
  height?: number;
  title?: string;
}

/**
 * Standalone EAN-13 as an SVG string. Quiet zones (11 modules left, 7 right)
 * are included, and the digits are printed in the standard layout.
 * A UPC-A prints identically, so pass '0' + the 12 digits.
 */
export function ean13Svg(code: string, opts: SvgOptions = {}): string {
  const bits = ean13Modules(code);
  const m = opts.module ?? 2;
  const barH = (opts.height ?? 50) * m;
  const left = 11 * m;
  const width = (11 + 95 + 7) * m;
  const textH = 12 * m;
  const height = barH + textH + 4 * m;
  const guardExtra = 5 * m;

  const rects: string[] = [];
  let run = -1;
  for (let i = 0; i <= bits.length; i++) {
    const on = i < bits.length && bits[i] === '1';
    if (on && run < 0) run = i;
    if (!on && run >= 0) {
      const isGuard = run < 3 || (run >= 45 && run < 50) || run >= 92;
      const h = isGuard ? barH + guardExtra : barH;
      rects.push(`<rect x="${left + run * m}" y="0" width="${(i - run) * m}" height="${h}"/>`);
      run = -1;
    }
  }
  const fs = 10 * m;
  const y = barH + guardExtra + fs * 0.35;
  const first = `<text x="${left - 3 * m}" y="${y}" text-anchor="end">${code[0]}</text>`;
  const l = `<text x="${left + 3 * m}" y="${y}" textLength="${42 * m}" lengthAdjust="spacing">${code.slice(1, 7)}</text>`;
  const r = `<text x="${left + 50 * m}" y="${y}" textLength="${42 * m}" lengthAdjust="spacing">${code.slice(7)}</text>`;
  const title = opts.title ?? `EAN-13 barcode ${code}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height + guardExtra}" ` +
    `role="img" aria-label="${title}" shape-rendering="crispEdges">` +
    `<rect width="100%" height="100%" fill="#fff"/>` +
    `<g fill="#000">${rects.join('')}</g>` +
    `<g fill="#000" font-family="'Courier New',monospace" font-size="${fs}">${first}${l}${r}</g>` +
    `</svg>`
  );
}
