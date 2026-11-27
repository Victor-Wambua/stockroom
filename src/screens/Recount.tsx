import { useState } from 'preact/hooks';
import type { Store } from '../app/store';
import { recountQueue } from '../core/recount';
import { Icon } from '../ui/Icon';
import { Keypad } from '../ui/Keypad';
import { BackLink, Badge, Button, sessionHref, usePage } from '../ui/parts';
import { cue } from '../app/feedback';

/**
 * Blind recount: the list shows what to recount, never what was counted or expected.
 * The counter writes an independent total; the report then compares it with the first count.
 */
export function Recount({ store }: { store: Store }) {
  usePage('Blind recount');
  const { def } = store.active!;
  const view = store.view!;
  const [limit, setLimit] = useState(10);
  const [open, setOpen] = useState<string | null>(null);
  const queue = recountQueue(view, store.settings.thresholds, limit);
  const done = queue.filter((r) => (view.bySku[r.sku]?.round ?? 0) >= 2).length;
  const target = open ? view.bySku[open] : null;

  return (
    <div class="screen narrow">
      <BackLink to={sessionHref(def.id, 'report')}>Variance report</BackLink>
      <h1>Blind recount</h1>
      <p class="banner banner-info">
        <Icon name="eyeoff" />
        <span>
          Counts and expected quantities are hidden on purpose. Count what you see, in all
          locations, and enter the total. Someone who sees the first number tends to confirm it.
        </span>
      </p>
      <label class="field inline">
        <span>Recount the top</span>
        <select
          value={limit}
          onChange={(e) => setLimit(Number((e.target as HTMLSelectElement).value))}
          aria-label="How many items"
        >
          {[5, 10, 20, 40].map((n) => (
            <option key={n} value={n}>
              {n} variances
            </option>
          ))}
        </select>
      </label>
      <p class="muted" data-testid="recount-progress">
        {done} of {queue.length} recounted
      </p>
      {queue.length === 0 ? (
        <div class="empty">
          <Icon name="check" size={36} />
          <h3>No flagged items</h3>
          <p>Nothing is over the flag thresholds, so there is nothing to recount.</p>
        </div>
      ) : (
        <ol class="results">
          {queue.map((r) => {
            const v = view.bySku[r.sku]!;
            const recounted = v.round >= 2;
            return (
              <li key={r.sku}>
                <button
                  type="button"
                  class="result"
                  onClick={() => setOpen(r.sku)}
                  data-testid="recount-item"
                >
                  <span>
                    <strong>{v.name}</strong>
                    <span class="muted small">
                      {' '}
                      {v.sku} · usually in {v.location}
                    </span>
                  </span>
                  {recounted ? (
                    <Badge tone="ok">Recounted</Badge>
                  ) : (
                    <span class="small">Count</span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {target && (
        <Keypad
          title={target.name}
          hint="Total you count now, all locations together"
          confirmLabel="Save recount"
          onClose={() => setOpen(null)}
          onConfirm={(n) => {
            const out = store.dispatch({
              type: 'count',
              sku: target.sku,
              loc: '*',
              op: 'set',
              qty: n,
              round: 2,
            });
            if (!out.error) cue('ok', store.settings);
            setOpen(null);
          }}
        />
      )}
      <Button
        class="btn-block"
        variant="ghost"
        onClick={() => (location.hash = sessionHref(def.id, 'report'))}
      >
        Back to the report
      </Button>
    </div>
  );
}
