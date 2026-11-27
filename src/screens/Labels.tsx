import { useMemo, useState } from 'preact/hooks';
import type { Store } from '../app/store';
import { ean13Svg } from '../lib/barcodeSvg';
import { isValidGtin } from '../lib/barcode';
import { BackLink, Button, sessionHref, usePage } from '../ui/parts';

/** Printable EAN-13 labels, so the scanner flow can be tried with a real phone camera or scanner. */
export function Labels({ store }: { store: Store }) {
  usePage('Barcode labels');
  const { def } = store.active!;
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(24);
  const labelled = useMemo(
    () => def.items.filter((i) => i.barcode.length === 13 && isValidGtin(i.barcode)),
    [def],
  );
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t
      ? labelled.filter((i) => i.name.toLowerCase().includes(t) || i.sku.toLowerCase().includes(t))
      : labelled;
  }, [labelled, q]);

  return (
    <div class="screen labels">
      <div class="no-print">
        <BackLink to={sessionHref(def.id)}>Overview</BackLink>
        <h1>Barcode labels</h1>
        <p class="muted">
          {labelled.length} items have a valid EAN-13. Open this page on a laptop and point a phone
          camera or scanner at the screen, or print the sheet. The demo codes use the in-store
          range, so they cannot clash with real products.
        </p>
        <div class="row-wrap">
          <label class="field grow">
            <span>Find an item</span>
            <input
              value={q}
              onInput={(e) => setQ((e.target as HTMLInputElement).value)}
              placeholder="Name or SKU"
              autoComplete="off"
            />
          </label>
          <Button
            icon="print"
            variant="primary"
            onClick={() => {
              setLimit(labelled.length);
              setTimeout(() => window.print(), 50);
            }}
          >
            Print all labels
          </Button>
        </div>
      </div>
      <ul class="label-grid" data-testid="labels">
        {shown.slice(0, limit).map((i) => (
          <li key={i.sku} class="label">
            <div class="label-name">{i.name}</div>
            <div
              class="label-bars"
              dangerouslySetInnerHTML={{
                __html: ean13Svg(i.barcode, {
                  title: `Barcode ${i.barcode} for ${i.name.replace(/[<>&"]/g, '')}`,
                }),
              }}
            />
            <div class="label-sku">{i.sku}</div>
          </li>
        ))}
      </ul>
      {shown.length > limit && (
        <div class="no-print">
          <Button class="btn-block" onClick={() => setLimit((l) => l + 24)}>
            Show more ({shown.length - limit} left)
          </Button>
        </div>
      )}
    </div>
  );
}
