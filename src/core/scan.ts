import { canonicalBarcode, digitsOnly, isValidGtin } from '../lib/barcode';
import type { SessionView } from './derive';

export type Lookup =
  | { kind: 'item'; sku: string; via: 'barcode' | 'sku' }
  | { kind: 'unknown'; code: string; canonical: string; gtinValid: boolean }
  | { kind: 'empty' };

/** Resolve what a scanner (or the keyboard) typed: barcode first, then SKU. */
export function lookup(view: SessionView, raw: string): Lookup {
  const code = raw.trim();
  if (code === '') return { kind: 'empty' };
  const canonical = canonicalBarcode(code);
  const viaBarcode = view.barcodes[canonical];
  if (viaBarcode && view.bySku[viaBarcode])
    return { kind: 'item', sku: viaBarcode, via: 'barcode' };
  const lower = code.toLowerCase();
  for (const it of view.items) {
    if (it.sku.toLowerCase() === lower) return { kind: 'item', sku: it.sku, via: 'sku' };
  }
  const digits = digitsOnly(code);
  return {
    kind: 'unknown',
    code,
    canonical,
    gtinValid: /^[\d\s-]+$/.test(code) && isValidGtin(digits),
  };
}

/** Looks like something a scanner would send, as opposed to a search word. */
export function looksLikeBarcode(raw: string): boolean {
  return /^\d{6,}$/.test(raw.trim().replace(/[\s-]/g, ''));
}

export function searchItems(view: SessionView, query: string, limit = 8) {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const scored: { score: number; item: SessionView['items'][number] }[] = [];
  for (const item of view.items) {
    const name = item.name.toLowerCase();
    const sku = item.sku.toLowerCase();
    let score = 0;
    let ok = true;
    for (const t of tokens) {
      if (sku === t) score += 100;
      else if (sku.startsWith(t)) score += 40;
      else if (name.startsWith(t)) score += 30;
      else if (name.includes(` ${t}`)) score += 20;
      else if (name.includes(t) || sku.includes(t) || item.barcode.includes(t)) score += 10;
      else ok = false;
    }
    if (ok) scored.push({ score, item });
  }
  scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
  return scored.slice(0, limit).map((s) => s.item);
}

/** State machine for the count screen. Pure, so the flow can be tested without a browser. */
export type ScanState =
  | { kind: 'idle' }
  | { kind: 'item'; sku: string }
  | { kind: 'keypad'; sku: string; mode: 'set' | 'add' }
  | { kind: 'unknown'; code: string };

export type ScanEvent =
  | { type: 'found'; sku: string }
  | { type: 'unknown'; code: string }
  | { type: 'keypad'; mode: 'set' | 'add' }
  | { type: 'dismiss' };

export function scanTransition(state: ScanState, event: ScanEvent): ScanState {
  switch (event.type) {
    case 'found':
      // A new scan always wins, even while the keypad is open.
      return { kind: 'item', sku: event.sku };
    case 'unknown':
      return { kind: 'unknown', code: event.code };
    case 'keypad':
      return state.kind === 'item' || state.kind === 'keypad'
        ? { kind: 'keypad', sku: state.sku, mode: event.mode }
        : state;
    case 'dismiss':
      if (state.kind === 'keypad') return { kind: 'item', sku: state.sku };
      return { kind: 'idle' };
  }
}
