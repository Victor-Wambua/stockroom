import { useState } from 'preact/hooks';
import { locationProgress } from '../core/derive';
import { href, navigate } from '../app/router';
import type { Store } from '../app/store';
import { simulateTeamCount } from '../lib/demo';
import { Icon } from '../ui/Icon';
import { Button, Dialog, LinkButton, ProgressBar, sessionHref, usePage } from '../ui/parts';

export function Dashboard({ store }: { store: Store }) {
  const { def } = store.active!;
  usePage(def.name);
  const view = store.view!;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [msg, setMsg] = useState('');
  const counted = view.items.filter((i) => i.counted).length;
  const total = view.items.length;
  const progress = locationProgress(view);

  const simulate = async () => {
    const added = await store.mergeEvents(simulateTeamCount(def, Date.now()));
    setMsg(`Merged ${added} synthetic events from two demo counters.`);
  };

  return (
    <div class="screen narrow overview">
      <h1>{def.name}</h1>
      <p class="muted">
        {total.toLocaleString('en')} items · {def.currency} · {view.locations.length} locations
        {def.demo && ' · synthetic demo data'}
      </p>

      <div class="overview-grid">
        <section class="panel big-progress area-progress">
          <div class="stat-row">
            <span class="stat-num">{total === 0 ? 0 : Math.round((counted / total) * 100)}%</span>
            <span class="muted">
              {counted.toLocaleString('en')} of {total.toLocaleString('en')} items counted
            </span>
          </div>
          <ProgressBar value={counted} max={total} label="Overall progress" />
          <div class="actions">
            <LinkButton
              to={sessionHref(def.id, 'count')}
              variant="primary"
              icon="scan"
              class="btn-xl btn-block"
              data-testid="start-count"
            >
              {counted === 0 ? 'Start counting' : 'Keep counting'}
            </LinkButton>
          </div>
        </section>

        {view.conflicts.length > 0 && (
          <a class="banner banner-warn banner-link area-banner" href={sessionHref(def.id, 'sync')}>
            <Icon name="alert" />
            <span>
              <strong>{view.conflicts.length}</strong> counts need review: two people counted the
              same shelf differently.
            </span>
            <Icon name="chevron" />
          </a>
        )}

        <section class="panel area-loc">
          <h2>By location</h2>
          <ul class="loc-list">
            {progress.map((p) => (
              <li key={p.location}>
                <a
                  href={`${sessionHref(def.id, 'count')}?loc=${encodeURIComponent(p.location)}`}
                  class="loc-row"
                >
                  <span class="loc-name">{p.location}</span>
                  <span class="muted small">
                    {p.counted}/{p.total}
                  </span>
                  <ProgressBar value={p.counted} max={p.total} label={`${p.location} progress`} />
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section class="panel area-counters">
          <h2>Counters</h2>
          {view.contributors.length === 0 ? (
            <p class="muted">
              No counts yet. Each phone that counts shows up here after you merge its file.
            </p>
          ) : (
            <ul class="plain">
              {view.contributors.map((c) => (
                <li key={c.dev}>
                  <strong>{c.by}</strong>{' '}
                  <span class="muted small">
                    device {c.dev.slice(0, 6)} · {c.events} events
                    {c.dev === store.deviceId && ' · this phone'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section class="panel area-next">
          <h2>Next</h2>
          <div class="stack">
            <LinkButton to={sessionHref(def.id, 'report')} icon="list" class="btn-block">
              Variance report
            </LinkButton>
            <LinkButton to={sessionHref(def.id, 'sync')} icon="merge" class="btn-block">
              Share or merge counts
            </LinkButton>
            <LinkButton to={sessionHref(def.id, 'labels')} icon="tag" class="btn-block">
              Print barcode labels{def.demo ? ' (demo)' : ''}
            </LinkButton>
            {def.demo && (
              <Button
                icon="users"
                class="btn-block"
                onClick={() => void simulate()}
                data-testid="simulate"
              >
                Simulate two counters (demo)
              </Button>
            )}
          </div>
          {msg && (
            <p class="hint" role="status">
              {msg}
            </p>
          )}
        </section>

        <div class="area-delete">
          <Button variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)}>
            Delete this stock-take
          </Button>
        </div>
      </div>
      {confirmDelete && (
        <Dialog title="Delete this stock-take?" onClose={() => setConfirmDelete(false)}>
          <p>
            This removes <strong>{def.name}</strong> and all its counts from this phone. Counts
            already exported to other phones are not touched. This cannot be undone.
          </p>
          <div class="stack">
            <Button
              variant="danger"
              class="btn-block"
              onClick={async () => {
                await store.deleteSession(def.id);
                navigate(href());
              }}
            >
              Delete from this phone
            </Button>
            <Button class="btn-block" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
