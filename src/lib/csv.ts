/**
 * RFC 4180 style CSV reader that copes with what spreadsheets really export:
 * a UTF-8 BOM, CRLF or LF, quoted fields with commas, doubled quotes and
 * embedded newlines, semicolon / tab / pipe delimiters, and an Excel "sep=;" hint.
 */

export interface CsvRow {
  /** 1-based physical line on which the record starts, for error messages. */
  line: number;
  cells: string[];
}

export interface CsvResult {
  rows: CsvRow[];
  delimiter: string;
  errors: { line: number; message: string }[];
}

const CANDIDATES = [',', ';', '\t', '|'];

/** Pick the delimiter that appears most often on the first line, outside quotes. */
export function detectDelimiter(text: string): string {
  const counts = new Map<string, number>(CANDIDATES.map((c) => [c, 0]));
  let inQuotes = false;
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    else if (!inQuotes && counts.has(ch)) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let best = ',';
  let bestCount = 0;
  for (const c of CANDIDATES) {
    const n = counts.get(c) ?? 0;
    if (n > bestCount) {
      best = c;
      bestCount = n;
    }
  }
  return best;
}

export function parseCsv(input: string, forcedDelimiter?: string): CsvResult {
  let text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  let firstLine = 1;
  let delimiter = forcedDelimiter;

  const sep = /^sep=(.)\r?\n/i.exec(text);
  if (sep) {
    delimiter ??= sep[1];
    text = text.slice(sep[0].length);
    firstLine = 2;
  }
  delimiter ??= detectDelimiter(text);

  const rows: CsvRow[] = [];
  const errors: CsvResult['errors'] = [];
  let cells: string[] = [];
  let field = '';
  let inQuotes = false;
  let quoteStartLine = 0;
  let line = firstLine;
  let recordLine = firstLine;
  let fieldWasQuoted = false;

  const endField = () => {
    cells.push(field);
    field = '';
    fieldWasQuoted = false;
  };
  const endRecord = () => {
    endField();
    const blank = cells.length === 1 && cells[0]!.trim() === '';
    if (!blank) rows.push({ line: recordLine, cells });
    cells = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else {
        if (ch === '\n') line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === '' && !fieldWasQuoted) {
      inQuotes = true;
      fieldWasQuoted = true;
      quoteStartLine = line;
    } else if (ch === delimiter) {
      endField();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRecord();
      line++;
      recordLine = line;
    } else {
      // A stray quote in the middle of an unquoted field is kept literally.
      field += ch;
    }
  }
  if (inQuotes) {
    errors.push({ line: quoteStartLine, message: 'Quoted field is never closed' });
  }
  if (field !== '' || cells.length > 0 || fieldWasQuoted) endRecord();

  return { rows, delimiter, errors };
}

/** Serialise rows for export. Always quotes only when needed; CRLF line ends for Excel. */
export function toCsv(rows: string[][], opts: { bom?: boolean } = {}): string {
  const esc = (v: string) => (/[",\r\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const body = rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
  return (opts.bom ? '﻿' : '') + body;
}

/**
 * Neutralise spreadsheet formula injection in a text cell. Cells that begin with
 * = + - @ (or a tab / CR) would be executed by Excel or Sheets when the file is opened.
 */
export function safeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}
