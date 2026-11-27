import { useRef, useState } from 'preact/hooks';
import type { ImportReport, Store } from '../app/store';
import type { Conflict } from '../core/derive';
import {
  buildCountFile,
  countFileName,
  parseCountFile,
  serializeCountFile,
} from '../lib/countFile';
import { Icon } from '../ui/Icon';
import { Keypad } from '../ui/Keypad';
import { Badge, Button, download, usePage } from '../ui/parts';

type Entry = { name: string; report?: ImportReport; error?: string };

export function Sync({ store }: { store: Store }) {
  usePage('Share and merge counts');
  const active = store.active!;
  const { def } = active;
  const view = store.view!;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [manual, setManual] = useState<Conflict | null>(null);
  const [note, setNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const mine = active.events.filter((e) => e.dev === store.deviceId).length;

  const makeFile = () => {
    const now = Date.now();
    const file = buildCountFile(
      def,
      active.events,
      { id: store.deviceId, name: store.counterName },
      now,
    );
    return { name: countFileName(def, store.counterName, now), text: serializeCountFile(file) };
  };

  const share = async () => {
    const { name, text } = makeFile();
    const f = new File([text], name, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [f] })) {
        await navigator.share({ files: [f], title: `${def.name} counts` });
        return setNote('Shared.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
    download(name, text, 'application/json');
    setNote('Sharing is not available here, so the file was downloaded instead.');
  };

  const importFiles = async (files: FileList | null) => {
    if (!files) return;
    const next: Entry[] = [];
    for (const file of Array.from(files)) {
      const parsed = parseCountFile(await file.text());
      if (!parsed.ok) {
        next.push({ name: file.name, error: parsed.error });
        continue;
      }
      if (parsed.file.session.id !== def.id) {
        next.push({
          name: file.name,
          error: `This file is from a different stock-take ("${parsed.file.session.name}"). Open it from the home screen to join that one.`,
        });
        continue;
      }
      next.push({ name: file.name, report: await store.importFile(parsed.file) });
    }
    setEntries((cur) => [...next, ...cur]);
    if (fileRef.current) fileRef.current.value = '';
  };

  const resolve = (c: Conflict, qty: number) => {
    store.dispatch({ type: 'resolve', sku: c.sku, loc: c.loc, round: c.round, qty });
  };

  return (
    <div class="screen narrow sync">
      <h1>Share and merge counts</h1>
      <p class="muted">
        No server. Each phone saves its counts as a small file. Send it to the lead phone (WhatsApp,
        Bluetooth, email, USB) and merge. Merging the same file twice does nothing, and the order
        does not matter.
      </p>

      <div class="sync-cols">
        <div class="sync-col">
          <section class="panel">
            <h2>Send this phone's counts</h2>
            <p class="muted">
              {mine.toLocaleString('en')} events from <strong>{store.counterName}</strong> · device{' '}
              {store.deviceId.slice(0, 6)}. The file includes everything merged here so far.
            </p>
            <div class="stack">
              <Button
                variant="primary"
                class="btn-block"
                icon="share"
                onClick={() => void share()}
                data-testid="share"
              >
                Share count file
              </Button>
              <Button
                class="btn-block"
                icon="download"
                onClick={() => {
                  const f = makeFile();
                  download(f.name, f.text, 'application/json');
                  setNote(`Downloaded ${f.name}`);
                }}
                data-testid="export-counts"
              >
                Download count file
              </Button>
            </div>
            {note && (
              <p class="hint" role="status">
                {note}
              </p>
            )}
          </section>

          <section class="panel">
            <h2>Merge counts from other phones</h2>
            <label class="file-drop">
              <span class="btn btn-primary btn-block">
                <Icon name="upload" /> Choose count files
              </span>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                multiple
                onChange={(e) => void importFiles((e.target as HTMLInputElement).files)}
                data-testid="import-counts"
              />
            </label>
            <ul class="plain" aria-live="polite" data-testid="import-log">
              {entries.map((e, i) => (
                <li key={i} class={e.error ? 'log-bad' : 'log-ok'}>
                  <strong>{e.name}</strong>:{' '}
                  {e.error ??
                    (e.report!.added === 0
                      ? `already merged, nothing new (from ${e.report!.from})`
                      : `merged ${e.report!.added} new events from ${e.report!.from}${e.report!.duplicates ? `, ${e.report!.duplicates} already here` : ''}`)}
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div class="sync-col">
          <section class="panel" aria-label="Contributors">
            <h2>Counters in this stock-take</h2>
            {view.contributors.length === 0 ? (
              <p class="muted">None yet.</p>
            ) : (
              <ul class="plain">
                {view.contributors.map((c) => (
                  <li key={c.dev} class="split">
                    <span>
                      <strong>{c.by}</strong>{' '}
                      <span class="muted small">device {c.dev.slice(0, 6)}</span>
                    </span>
                    <span class="muted">{c.events} events</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section class="panel" aria-label="Conflicts to review" data-testid="conflicts">
            <h2>Review ({view.conflicts.length})</h2>
            {view.conflicts.length === 0 ? (
              <p class="muted">
                No conflicts. Nobody counted the same item in the same place with different results.
              </p>
            ) : (
              <>
                <p class="muted">
                  The merge uses the most recent value until you decide. Your decision is saved as a
                  new event and travels with your file.
                </p>
                <ul class="conflicts">
                  {view.conflicts.map((c) => {
                    const item = view.bySku[c.sku];
                    const sets = [
                      ...new Set(c.candidates.filter((x) => x.op === 'set').map((x) => x.qty)),
                    ];
                    return (
                      <li key={c.key} class="conflict">
                        <div class="split">
                          <strong>{item?.name ?? c.sku}</strong>
                          <Badge tone="warn">
                            {c.kind === 'set' ? 'Different totals' : 'Counted twice?'}
                          </Badge>
                        </div>
                        <p class="muted small">
                          {c.round > 1 ? 'Recount' : c.loc} · currently {c.effective}
                        </p>
                        <ul class="plain small">
                          {summariseCandidates(c).map((x) => (
                            <li key={x}>{x}</li>
                          ))}
                        </ul>
                        <div class="row-wrap">
                          {c.kind === 'set' ? (
                            sets.map((q) => (
                              <Button key={q} onClick={() => resolve(c, q)}>
                                Use {q}
                              </Button>
                            ))
                          ) : (
                            <Button onClick={() => resolve(c, c.effective)}>
                              Accept {c.effective}
                            </Button>
                          )}
                          <Button variant="ghost" onClick={() => setManual(c)}>
                            Enter another number
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>
        </div>
      </div>
      {manual && (
        <Keypad
          title={view.bySku[manual.sku]?.name ?? manual.sku}
          hint="The number you decided is correct"
          confirmLabel="Save decision"
          onClose={() => setManual(null)}
          onConfirm={(n) => {
            resolve(manual, n);
            setManual(null);
          }}
        />
      )}
    </div>
  );
}

/** One line per counter: adds are summed, absolute counts show the latest. */
function summariseCandidates(c: Conflict): string[] {
  const by = new Map<string, { name: string; adds: number; n: number; set: number | null }>();
  for (const x of c.candidates) {
    const e = by.get(x.dev) ?? { name: x.by, adds: 0, n: 0, set: null };
    if (x.op === 'set') {
      e.set = x.qty;
      e.adds = 0;
      e.n = 0;
    } else {
      e.adds += x.qty;
      e.n++;
    }
    by.set(x.dev, e);
  }
  return [...by.values()].map((e) => {
    const parts = [e.set !== null ? `counted ${e.set}` : ''];
    if (e.n > 0) parts.push(`${e.adds >= 0 ? '+' : ''}${e.adds} in ${e.n} scans`);
    return `${e.name}: ${parts.filter(Boolean).join(', then ')}`;
  });
}
