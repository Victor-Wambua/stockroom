import { useMemo, useState } from 'preact/hooks';
import { href, navigate } from '../app/router';
import type { Store } from '../app/store';
import { demoCsv } from '../lib/demo';
import { randomId } from '../lib/prng';
import { importStockCsv } from '../lib/stockImport';
import { BackLink, Badge, Button, download, usePage } from '../ui/parts';

const FIELD_LABEL = {
  sku: 'SKU',
  name: 'Name',
  barcode: 'Barcode',
  location: 'Location',
  expected: 'Expected qty',
  cost: 'Unit cost',
} as const;

export function NewSession({ store }: { store: Store }) {
  usePage('New stock-take');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [name, setName] = useState(
    () =>
      `Stock-take ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`,
  );
  const [currency, setCurrency] = useState('KES');
  const [extra, setExtra] = useState('');
  const [skipBad, setSkipBad] = useState(false);
  const [busy, setBusy] = useState(false);

  const result = useMemo(() => (text ? importStockCsv(text) : null), [text]);
  const rowErrors = result?.errors.filter((e) => e.line > 0) ?? [];
  const fileErrors = result?.errors.filter((e) => e.line === 0) ?? [];
  const headerBlocked = !!result && result.items.length === 0;
  const canCreate =
    !!result &&
    result.items.length > 0 &&
    (rowErrors.length === 0 || skipBad) &&
    /^[A-Za-z]{3}$/.test(currency) &&
    name.trim() !== '';

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setText(await file.text());
    setSkipBad(false);
  };

  const create = async () => {
    if (!result || !canCreate) return;
    setBusy(true);
    const locations = [
      ...new Set([
        ...result.locations,
        ...extra
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ]),
    ];
    const def = {
      id: randomId(6),
      name: name.trim(),
      createdAt: Date.now(),
      currency: currency.toUpperCase(),
      locations,
      items: result.items,
    };
    await store.createSession(def);
    navigate(href('s', def.id));
  };

  return (
    <div class="screen narrow">
      <BackLink to={href()}>All stock-takes</BackLink>
      <h1>New stock-take</h1>
      <p class="lead">Import what the books say you have. You will count against it.</p>

      <section class="panel">
        <h2>1. Expected stock</h2>
        <label class="file-drop">
          <span class="btn btn-primary btn-block">
            {fileName ? 'Choose another file' : 'Choose a CSV file'}
          </span>
          <input
            type="file"
            accept=".csv,text/csv,text/plain,.txt"
            onChange={(e) => void readFile((e.target as HTMLInputElement).files?.[0])}
            data-testid="csv-file"
          />
        </label>
        <p class="hint">
          Columns: <code>sku, name, barcode, location, expected qty, unit cost</code>. Barcode,
          location and cost are optional. Commas, semicolons and tabs all work, and so do UTF-8
          files from Excel.
        </p>
        <div class="row-wrap">
          <Button
            variant="ghost"
            onClick={() => {
              setText(demoCsv());
              setFileName('sample-stock.csv');
              setSkipBad(false);
            }}
          >
            Try the sample file
          </Button>
          <Button
            variant="ghost"
            onClick={() => download('stockroom-sample.csv', demoCsv(), 'text/csv')}
          >
            Download the sample
          </Button>
        </div>
        <details>
          <summary>Or paste CSV text</summary>
          <textarea
            class="paste"
            rows={5}
            aria-label="CSV text"
            value={text}
            onInput={(e) => {
              setText((e.target as HTMLTextAreaElement).value);
              setFileName('');
            }}
            placeholder={
              'sku,name,barcode,location,expected qty,unit cost\nA-100,Claw hammer,4006381333931,Aisle 1,12,650.00'
            }
          />
        </details>
      </section>

      {result && (
        <section class="panel" aria-live="polite" data-testid="import-result">
          <h2>2. Check the import</h2>
          {fileErrors.map((e) => (
            <p class="banner banner-bad" role="alert" key={e.message}>
              {e.message}
            </p>
          ))}
          {!headerBlocked && (
            <p>
              <strong>{result.items.length.toLocaleString('en')}</strong> of{' '}
              {result.rowsRead.toLocaleString('en')} rows are ready
              {rowErrors.length > 0 && (
                <>
                  ; <strong>{rowErrors.length}</strong> have errors
                </>
              )}
              {result.warnings.length > 0 && <>; {result.warnings.length} warnings</>}.
            </p>
          )}
          {Object.keys(result.mapping).length > 0 && (
            <p class="chips" aria-label="Detected columns">
              {(Object.keys(result.mapping) as (keyof typeof FIELD_LABEL)[]).map((f) => (
                <Badge key={f}>
                  {FIELD_LABEL[f]} ← {result.mapping[f]}
                </Badge>
              ))}
            </p>
          )}
          {rowErrors.length > 0 && (
            <>
              <h3>Rows with errors</h3>
              <ul class="issues">
                {rowErrors.slice(0, 50).map((e, i) => (
                  <li key={i}>
                    <span class="issue-line">Line {e.line}</span> {e.message}
                  </li>
                ))}
              </ul>
              {rowErrors.length > 50 && (
                <p class="muted small">…and {rowErrors.length - 50} more.</p>
              )}
              {result.items.length > 0 && (
                <label class="check">
                  <input
                    type="checkbox"
                    checked={skipBad}
                    onChange={(e) => setSkipBad((e.target as HTMLInputElement).checked)}
                  />
                  <span>
                    Skip these {rowErrors.length} rows and continue with the {result.items.length}{' '}
                    good ones
                  </span>
                </label>
              )}
            </>
          )}
          {result.warnings.length > 0 && (
            <details>
              <summary>{result.warnings.length} warnings (rows were still imported)</summary>
              <ul class="issues">
                {result.warnings.slice(0, 50).map((e, i) => (
                  <li key={i}>
                    <span class="issue-line">Line {e.line}</span> {e.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {result && !headerBlocked && (
        <section class="panel">
          <h2>3. Name it</h2>
          <label class="field">
            <span>Name</span>
            <input
              value={name}
              maxLength={120}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
            />
          </label>
          <label class="field">
            <span>Currency code</span>
            <input
              value={currency}
              maxLength={3}
              onInput={(e) => setCurrency((e.target as HTMLInputElement).value.toUpperCase())}
              aria-describedby="cur-hint"
            />
            <small id="cur-hint" class="muted">
              Three letters, e.g. KES, UGX, USD. Costs are stored in cents.
            </small>
          </label>
          <p>
            <strong>Locations found:</strong> {result.locations.join(', ')}
          </p>
          <label class="field">
            <span>Extra locations (optional, comma separated)</span>
            <input
              value={extra}
              onInput={(e) => setExtra((e.target as HTMLInputElement).value)}
              placeholder="Back room, Display window"
            />
          </label>
        </section>
      )}

      {result && (
        <Button
          variant="primary"
          class="btn-block btn-xl"
          disabled={!canCreate || busy}
          onClick={() => void create()}
          data-testid="create-session"
        >
          {canCreate
            ? `Create stock-take with ${result.items.length.toLocaleString('en')} items`
            : 'Fix the import to continue'}
        </Button>
      )}
    </div>
  );
}
