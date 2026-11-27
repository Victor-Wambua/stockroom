import { useRef, useState } from 'preact/hooks';
import { href, navigate } from '../app/router';
import type { Store } from '../app/store';
import { demoSession } from '../lib/demo';
import { parseCountFile } from '../lib/countFile';
import { Icon } from '../ui/Icon';
import { Button, LinkButton, ProgressBar, usePage } from '../ui/parts';
import { useEffect } from 'preact/hooks';

export function Home({ store }: { store: Store }) {
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<Record<string, { counted: number; total: number }>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const entries = await Promise.all(
        store.sessions.map(async (s) => [s.id, await store.progressOf(s.id)] as const),
      );
      if (live) setProgress(Object.fromEntries(entries));
    })();
    return () => {
      live = false;
    };
  }, [store, store.sessions]);

  const loadDemo = async () => {
    const def = demoSession();
    await store.createSession(def);
    navigate(href('s', def.id));
  };

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    const parsed = parseCountFile(await file.text());
    if (!parsed.ok) return setError(parsed.error);
    const report = await store.importFile(parsed.file);
    navigate(href('s', report.sessionId));
  };

  const empty = store.sessions.length === 0;
  usePage(empty ? 'Stockroom' : 'Stock-takes');
  return (
    <div class={`screen narrow home${empty ? ' home-empty' : ''}`}>
      <section class="hero">
        <h1>{empty ? 'Count stock without closing the shop.' : 'Stock-takes'}</h1>
        {empty && (
          <p class="lead">
            Scan or tap to count on any phone, with or without signal. Merge several phones into one
            result, then see exactly where the books and the shelves disagree. Everything stays on
            this device.
          </p>
        )}
      </section>

      {empty ? (
        <div class="stack home-actions">
          <Button
            variant="primary"
            class="btn-block btn-xl"
            icon="boxes"
            onClick={loadDemo}
            data-testid="load-demo"
          >
            Load demo data
          </Button>
          <p class="hint">
            A made-up hardware store with 300 products and printable barcode labels. Nothing leaves
            your phone.
          </p>
          <LinkButton to={href('new')} icon="upload" class="btn-block">
            Import your stock list (CSV)
          </LinkButton>
          <Button icon="merge" class="btn-block" onClick={() => fileRef.current?.click()}>
            Open a count file from a colleague
          </Button>
        </div>
      ) : (
        <>
          <ul class="cards">
            {store.sessions.map((s) => {
              const p = progress[s.id];
              return (
                <li key={s.id} class="card card-link">
                  <a href={href('s', s.id)} class="card-main">
                    <span class="card-title">
                      {s.name}
                      {s.demo && <span class="demo-tag">Demo</span>}
                    </span>
                    <span class="muted">
                      {s.items.length.toLocaleString('en')} items ·{' '}
                      {new Date(s.createdAt).toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                    {p && (
                      <ProgressBar value={p.counted} max={p.total} label={`${s.name} progress`} />
                    )}
                    {p && (
                      <span class="muted small">
                        {p.counted} of {p.total} counted
                      </span>
                    )}
                  </a>
                  <Icon name="chevron" />
                </li>
              );
            })}
          </ul>
          <div class="stack">
            <LinkButton to={href('new')} variant="primary" icon="plus" class="btn-block">
              New stock-take
            </LinkButton>
            <Button icon="boxes" class="btn-block" onClick={loadDemo}>
              Load demo data
            </Button>
            <Button icon="merge" class="btn-block" onClick={() => fileRef.current?.click()}>
              Open a count file
            </Button>
          </div>
        </>
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => void openFile((e.target as HTMLInputElement).files?.[0])}
        aria-label="Count file"
        data-testid="join-file"
      />
      {error && (
        <p class="banner banner-bad home-err" role="alert">
          {error}
        </p>
      )}

      {empty && (
        <section class="steps" aria-label="How it works">
          <h2>How it works</h2>
          <ol>
            <li>
              <strong>Import</strong> your expected stock from a CSV: SKU, name, barcode, location,
              quantity, cost.
            </li>
            <li>
              <strong>Count</strong> with the phone camera, a Bluetooth scanner or the keypad. No
              signal needed.
            </li>
            <li>
              <strong>Merge</strong> each phone's count file on the lead's phone, review conflicts,
              recount the biggest gaps blind.
            </li>
            <li>
              <strong>Export</strong> the adjustments as a CSV for your books.
            </li>
          </ol>
        </section>
      )}
    </div>
  );
}
