import { useMemo, useState } from 'preact/hooks';
import type { Store } from '../app/store';
import { buildVariance, type VarianceRow } from '../core/variance';
import { adjustmentCsv, varianceCsv } from '../lib/exportFiles';
import { formatBps, formatSigned, parseCents } from '../lib/money';
import { Icon } from '../ui/Icon';
import { Badge, Button, download, LinkButton, sessionHref, useMedia, usePage } from '../ui/parts';

type Filter = 'flagged' | 'short' | 'over' | 'uncounted' | 'all';

export function Report({ store }: { store: Store }) {
  usePage('Variance report');
  const wide = useMedia('(min-width: 900px)');
  const { def } = store.active!;
  const view = store.view!;
  const { thresholds, uncountedAsZero } = store.settings;
  const [filter, setFilter] = useState<Filter>('flagged');
  const [limit, setLimit] = useState(40);
  const cur = def.currency;

  const report = useMemo(
    () => buildVariance(view, thresholds, { uncountedAsZero }),
    [view, thresholds, uncountedAsZero],
  );
  const { summary: s } = report;
  const countedAny = view.items.some((i) => i.counted);

  const rows = report.rows.filter((r) => {
    switch (filter) {
      case 'flagged':
        return r.flagged;
      case 'short':
        return r.counted && r.varianceQty < 0;
      case 'over':
        return r.counted && r.varianceQty > 0;
      case 'uncounted':
        return !r.counted;
      default:
        return true;
    }
  });
  const changed = report.rows.filter((r) => r.counted && r.varianceQty !== 0);
  const money = (c: number) => formatSigned(c, cur);

  if (!countedAny && !uncountedAsZero) {
    return (
      <div class="screen narrow">
        <h1>Variance report</h1>
        <div class="empty">
          <Icon name="list" size={36} />
          <h3>Nothing counted yet</h3>
          <p>Count some items, or merge a colleague's count file, and the report fills in here.</p>
          <LinkButton to={sessionHref(def.id, 'count')} variant="primary" icon="scan">
            Start counting
          </LinkButton>
        </div>
      </div>
    );
  }

  const when = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const filters: { key: Filter; label: string; n: number }[] = [
    { key: 'flagged', label: 'Flagged', n: s.flagged },
    { key: 'short', label: 'Short', n: s.short },
    { key: 'over', label: 'Over', n: s.over },
    { key: 'uncounted', label: 'Not counted', n: s.itemsUncounted },
    { key: 'all', label: 'All', n: s.itemsTotal },
  ];

  return (
    <div class="screen report">
      <div class="no-print">
        <h1>Variance report</h1>
        <p class="muted">
          Expected stock from the books against what was counted. Biggest value at risk first.
        </p>
      </div>

      <section class="print-only print-head">
        <h1>{def.name}: variance report</h1>
        <p>
          Printed {when}. {s.itemsIncluded} of {s.itemsTotal} items counted
          {uncountedAsZero ? ' (uncounted items treated as zero)' : ''}. Flag rule:{' '}
          {formatBps(thresholds.pctBps).replace('+', '')} or {money(thresholds.valueCents)}.
          {def.demo ? ' Synthetic demo data.' : ''}
        </p>
      </section>

      {view.conflicts.length > 0 && (
        <a class="banner banner-warn banner-link no-print" href={sessionHref(def.id, 'sync')}>
          <Icon name="alert" />
          <span>
            {view.conflicts.length} counts have unresolved conflicts. The report uses the latest
            value until you review them.
          </span>
          <Icon name="chevron" />
        </a>
      )}

      <section class="summary" aria-label="Summary" data-testid="summary">
        <div class="tile tile-bad">
          <span class="tile-label">Shrinkage (value short)</span>
          <span class="tile-num" data-testid="shrink">
            {money(-s.shrinkCents)}
          </span>
          <span class="tile-sub">
            {s.shrinkBps === null
              ? ''
              : `${formatBps(s.shrinkBps).replace('+', '')} of counted stock value`}{' '}
            · {s.unitsShort} units
          </span>
        </div>
        <div class="tile">
          <span class="tile-label">Net variance</span>
          <span class="tile-num" data-testid="net">
            {money(s.netVarianceCents)}
          </span>
          <span class="tile-sub">
            overage {money(s.overageCents)} · {s.unitsOver} units
          </span>
        </div>
        <div class="tile">
          <span class="tile-label">Flagged items</span>
          <span class="tile-num" data-testid="flagged-count">
            {s.flagged}
          </span>
          <span class="tile-sub">
            {s.short} short · {s.over} over · {s.matched} match
          </span>
        </div>
        <div class="tile">
          <span class="tile-label">Counted</span>
          <span class="tile-num">
            {s.itemsIncluded}
            <small>/{s.itemsTotal}</small>
          </span>
          <span class="tile-sub">
            {s.itemsUncounted} not counted
            {s.itemsWithoutCost ? ` · ${s.itemsWithoutCost} without cost` : ''}
          </span>
        </div>
      </section>

      <div class="report-top">
        <section class="panel no-print area-rules">
          <h2>Rules</h2>
          <div class="rules">
            <label class="field">
              <span>Flag at % or more</span>
              <input
                inputMode="decimal"
                autoComplete="off"
                defaultValue={String(thresholds.pctBps / 100)}
                aria-label="Flag when variance is at least this percentage"
                onChange={(e) => {
                  const n = Number((e.target as HTMLInputElement).value.replace(',', '.'));
                  if (Number.isFinite(n) && n >= 0 && n <= 100)
                    void store.updateSettings({
                      thresholds: { ...thresholds, pctBps: Math.round(n * 100) },
                    });
                }}
              />
            </label>
            <label class="field">
              <span>or value ({cur}) of</span>
              <input
                inputMode="decimal"
                autoComplete="off"
                defaultValue={String(thresholds.valueCents / 100)}
                aria-label="Flag when variance value is at least this amount"
                onChange={(e) => {
                  const c = parseCents((e.target as HTMLInputElement).value);
                  if (c !== null)
                    void store.updateSettings({ thresholds: { ...thresholds, valueCents: c } });
                }}
              />
            </label>
          </div>
          <label class="check">
            <input
              type="checkbox"
              checked={uncountedAsZero}
              onChange={(e) =>
                void store.updateSettings({
                  uncountedAsZero: (e.target as HTMLInputElement).checked,
                })
              }
            />
            <span>
              Treat items nobody counted as zero on hand. Leave off until the count is finished.
            </span>
          </label>
        </section>

        <section class="actions-row no-print area-actions" aria-label="Actions">
          <LinkButton
            to={sessionHref(def.id, 'recount')}
            icon="eye"
            variant="primary"
            data-testid="recount-link"
          >
            Blind recount top variances
          </LinkButton>
          <Button
            icon="download"
            onClick={() =>
              download(
                `${slug(def.name)}-adjustments.csv`,
                adjustmentCsv(def, report.rows, uncountedAsZero),
                'text/csv',
              )
            }
            data-testid="export-adjustments"
          >
            Adjustments CSV ({changed.length})
          </Button>
          <Button
            icon="download"
            onClick={() =>
              download(`${slug(def.name)}-variance.csv`, varianceCsv(def, report.rows), 'text/csv')
            }
          >
            Full variance CSV
          </Button>
          <Button icon="print" onClick={() => window.print()}>
            Print report
          </Button>
        </section>

        {report.byLocation.some((l) => l.shrinkCents > 0) && (
          <section class="panel no-print area-shrink">
            <h2>Shrinkage by location</h2>
            <ul class="plain">
              {report.byLocation
                .filter((l) => l.shrinkCents > 0)
                .slice(0, 6)
                .map((l) => (
                  <li key={l.location} class="split">
                    <span>{l.location}</span>
                    <strong>{money(-l.shrinkCents)}</strong>
                  </li>
                ))}
            </ul>
          </section>
        )}
      </div>

      <div class="no-print">
        <div class="chips-row" role="group" aria-label="Filter items">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              class={filter === f.key ? 'chip chip-on' : 'chip'}
              onClick={() => {
                setFilter(f.key);
                setLimit(40);
              }}
              data-testid={`filter-${f.key}`}
            >
              {f.label} <span class="chip-n">{f.n}</span>
            </button>
          ))}
        </div>
        {rows.length === 0 ? (
          <p class="muted pad">Nothing in this view.</p>
        ) : wide ? (
          <VarianceTable rows={rows.slice(0, limit)} money={money} />
        ) : (
          <ol class="vlist" data-testid="variance-list">
            {rows.slice(0, limit).map((r) => (
              <VarianceCard key={r.sku} r={r} money={money} />
            ))}
          </ol>
        )}
        {rows.length > limit && (
          <Button class="btn-block" onClick={() => setLimit((l) => l + 60)}>
            Show more ({rows.length - limit} left)
          </Button>
        )}
      </div>

      <table class="print-only ptable">
        <thead>
          <tr>
            <th>SKU</th>
            <th>Item</th>
            <th>Location</th>
            <th>Expected</th>
            <th>Counted</th>
            <th>Var</th>
            <th>Var %</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {report.rows
            .filter((r) => r.counted && r.varianceQty !== 0)
            .map((r) => (
              <tr key={r.sku} class={r.flagged ? 'flag' : ''}>
                <td>{r.sku}</td>
                <td>{r.name}</td>
                <td>{r.location}</td>
                <td>{r.expectedQty}</td>
                <td>{r.countedQty}</td>
                <td>{r.varianceQty}</td>
                <td>{formatBps(r.varianceBps)}</td>
                <td>{money(r.varianceValueCents)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'stock-take';

function statusOf(r: VarianceRow): { word: string; mark: string } {
  if (!r.counted) return { word: 'Not counted', mark: '' };
  if (r.varianceQty === 0) return { word: 'Match', mark: '=' };
  return r.varianceQty < 0 ? { word: 'Short', mark: '▼' } : { word: 'Over', mark: '▲' };
}

/** Wide screens: a real table. The status column spells the result out, so colour is never the only signal. */
function VarianceTable({ rows, money }: { rows: VarianceRow[]; money: (c: number) => string }) {
  return (
    <div class="table-wrap" role="region" aria-label="Variance table" tabIndex={0}>
      <table class="vtable" data-testid="variance-list">
        <caption class="sr-only">Items by variance, largest value at risk first</caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col" class="num">
              Expected
            </th>
            <th scope="col" class="num">
              Counted
            </th>
            <th scope="col" class="num">
              Variance
            </th>
            <th scope="col" class="num">
              %
            </th>
            <th scope="col" class="num">
              Value
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const short = r.varianceQty < 0;
            const st = statusOf(r);
            const bad = r.counted && short;
            return (
              <tr key={r.sku} data-sku={r.sku} class={r.flagged ? 'vrow-flag' : ''}>
                <th scope="row">
                  {r.name}
                  <span class="vsku muted small">
                    {r.sku} · {r.location}
                  </span>
                  {r.flagged && <span class="small flag-why">Flagged: {r.reasons.join(', ')}</span>}
                  {r.firstCount !== null && (
                    <span class="small muted vnote">
                      First count {r.firstCount}, recount {r.countedQty}
                    </span>
                  )}
                </th>
                <td class="num">{r.expectedQty}</td>
                <td class="num">{r.counted ? r.countedQty : '–'}</td>
                <td class={`num${bad ? ' neg' : ''}`}>
                  {r.counted ? (r.varianceQty > 0 ? '+' : '') + r.varianceQty : '–'}
                  <span
                    class={`vstatus${r.counted && r.varianceQty !== 0 ? (short ? ' neg' : ' over') : ''}`}
                  >
                    {st.mark && <span aria-hidden="true">{st.mark} </span>}
                    {st.word}
                  </span>
                </td>
                <td class="num">{r.counted ? formatBps(r.varianceBps) : '–'}</td>
                <td class={`num${bad ? ' neg' : ''}`}>
                  {r.counted && r.unitCostCents !== null ? money(r.varianceValueCents) : '–'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function VarianceCard({ r, money }: { r: VarianceRow; money: (c: number) => string }) {
  const short = r.varianceQty < 0;
  return (
    <li class={`vcard ${r.flagged ? 'vcard-flag' : ''}`} data-sku={r.sku}>
      <div class="vcard-head">
        <div>
          <strong>{r.name}</strong>
          <div class="muted small">
            {r.sku} · {r.location}
          </div>
        </div>
        {!r.counted ? (
          <Badge>Not counted</Badge>
        ) : r.varianceQty === 0 ? (
          <Badge tone="ok">Match</Badge>
        ) : (
          <Badge tone={short ? 'bad' : 'warn'}>{short ? '▼ Short' : '▲ Over'}</Badge>
        )}
      </div>
      <dl class="vnums">
        <div>
          <dt>Expected</dt>
          <dd>{r.expectedQty}</dd>
        </div>
        <div>
          <dt>Counted</dt>
          <dd>{r.counted ? r.countedQty : '–'}</dd>
        </div>
        <div>
          <dt>Variance</dt>
          <dd class={short ? 'neg' : ''}>
            {r.counted ? (r.varianceQty > 0 ? '+' : '') + r.varianceQty : '–'}
          </dd>
        </div>
        <div>
          <dt>Value</dt>
          <dd class={short ? 'neg' : ''}>
            {r.counted && r.unitCostCents !== null ? money(r.varianceValueCents) : '–'}
          </dd>
        </div>
        <div>
          <dt>%</dt>
          <dd>{r.counted ? formatBps(r.varianceBps) : '–'}</dd>
        </div>
      </dl>
      {r.firstCount !== null && (
        <p class="small muted">
          Recounted: first count {r.firstCount}, recount {r.countedQty}.
        </p>
      )}
      {r.flagged && <p class="small flag-why">Flagged: {r.reasons.join(', ')}</p>}
    </li>
  );
}
