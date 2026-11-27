import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { cue } from '../app/feedback';
import { sessionHref } from '../ui/parts';
import type { Store } from '../app/store';
import {
  lookup,
  looksLikeBarcode,
  scanTransition,
  searchItems,
  type ScanState,
} from '../core/scan';
import type { ItemView } from '../core/derive';
import type { SEvent } from '../core/types';
import { parseCents } from '../lib/money';
import { Camera, cameraSupported } from '../ui/Camera';
import { Icon } from '../ui/Icon';
import { Keypad } from '../ui/Keypad';
import { Badge, Button, Dialog, ProgressBar, usePage } from '../ui/parts';

type Status = { kind: 'idle' | 'ok' | 'bad' | 'info'; text: string };

const LOC_KEY = (sid: string) => `stockroom.loc.${sid}`;

function readLoc(sid: string): string | null {
  try {
    return localStorage.getItem(LOC_KEY(sid));
  } catch {
    return null;
  }
}

function describe(e: SEvent, view: { bySku: Record<string, ItemView> }): string {
  if (e.t === 'count') {
    const name = view.bySku[e.sku]?.name ?? e.sku;
    return `${e.op === 'set' ? `Set ${e.qty}` : e.qty >= 0 ? `+${e.qty}` : `${e.qty}`}  ${name}${e.round > 1 ? ' (recount)' : ` · ${e.loc}`}`;
  }
  if (e.t === 'item') return `New item ${e.item.name}`;
  if (e.t === 'link') return `Linked barcode to ${view.bySku[e.sku]?.name ?? e.sku}`;
  return 'Undo';
}

export function Count({ store, query }: { store: Store; query: URLSearchParams }) {
  usePage('Count items', { keepFocus: true });
  const { def } = store.active!;
  const view = store.view!;
  const locations = view.locations;
  const [loc, setLoc] = useState(() => {
    const wanted = query.get('loc') ?? readLoc(def.id);
    return wanted && locations.includes(wanted) ? wanted : (locations[0] ?? 'Unassigned');
  });
  const [scan, sdispatch] = useReducer(scanTransition, { kind: 'idle' } as ScanState);
  const [input, setInput] = useState('');
  const [status, setStatus] = useState<Status>({
    kind: 'idle',
    text: 'Ready. Scan a barcode or search for an item.',
  });
  const [flash, setFlash] = useState({ kind: '', n: 0 });
  const [tab, setTab] = useState<'scan' | 'todo'>('scan');
  const [camera, setCamera] = useState(false);
  const [typing, setTyping] = useState(() => matchMedia('(pointer: fine)').matches);
  const inputRef = useRef<HTMLInputElement>(null);
  const { sound, haptics } = store.settings;

  // Counting starts at the scan field, so a keyboard-wedge scanner works straight away.
  useEffect(() => inputRef.current?.focus(), []);

  useEffect(() => {
    try {
      localStorage.setItem(LOC_KEY(def.id), loc);
    } catch {
      /* storage may be blocked; the choice just isn't remembered */
    }
  }, [def.id, loc]);

  // Keyboard-wedge scanners type into whatever has focus. If nothing editable does, catch the burst.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
      if (document.querySelector('dialog[open]')) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'SELECT' ||
          t.isContentEditable)
      )
        return;
      inputRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const refocus = () => queueMicrotask(() => inputRef.current?.focus());
  const feedback = (kind: 'ok' | 'bad' | 'undo') => {
    cue(kind, { sound, haptics });
    if (kind !== 'undo') setFlash((f) => ({ kind, n: f.n + 1 }));
  };

  const addCount = (sku: string, op: 'add' | 'set', qty: number, announce = true): boolean => {
    const out = store.dispatch({ type: 'count', sku, loc, op, qty });
    if (out.error) {
      setStatus({ kind: 'bad', text: out.error });
      feedback('bad');
      return false;
    }
    const v = store.view!.bySku[sku]!;
    if (announce) {
      setStatus({ kind: 'ok', text: `${v.name}: ${v.byLocation[loc] ?? 0} counted in ${loc}` });
      feedback('ok');
    }
    return true;
  };

  const handleCode = (raw: string) => {
    const result = lookup(store.view!, raw);
    if (result.kind === 'empty') return;
    if (result.kind === 'item') {
      if (addCount(result.sku, 'add', 1)) sdispatch({ type: 'found', sku: result.sku });
      setInput('');
    } else if (looksLikeBarcode(raw)) {
      sdispatch({ type: 'unknown', code: result.canonical || result.code });
      setStatus({
        kind: 'bad',
        text: `Unknown barcode ${result.canonical || result.code}. ${
          result.gtinValid
            ? 'It is not in the stock list.'
            : 'The check digit is wrong, so it may be a misread. Scan it again.'
        } Link it to an item or add it as a new item.`,
      });
      feedback('bad');
      setInput('');
    }
    refocus();
  };

  const results = useMemo(
    () => (input.trim().length >= 2 && !looksLikeBarcode(input) ? searchItems(view, input, 6) : []),
    [view, input],
  );
  const item =
    scan.kind === 'item' || scan.kind === 'keypad' ? (view.bySku[scan.sku] ?? null) : null;
  const todo = view.items.filter((i) => !i.counted && i.location === loc);
  const here = view.items.filter((i) => i.location === loc);
  const example = here.find((i) => !i.counted) ?? view.items[0];
  const myEvents = useMemo(() => {
    const voided = new Set(
      store
        .active!.events.filter((e) => e.t === 'void')
        .map((e) => (e as { target: string }).target),
    );
    return store
      .active!.events.filter((e) => e.dev === store.deviceId && e.t !== 'void' && !voided.has(e.id))
      .slice(-5)
      .reverse();
  }, [store.active!.events]);

  const undo = () => {
    const out = store.dispatch({ type: 'undo' });
    if (out.error) setStatus({ kind: 'info', text: out.error });
    else {
      setStatus({ kind: 'info', text: 'Last action undone' });
      feedback('undo');
      sdispatch({ type: 'dismiss' });
    }
    refocus();
  };

  return (
    <div class="screen narrow count-screen">
      <div
        key={flash.n}
        class={flash.n === 0 ? '' : `flash flash-${flash.kind}`}
        aria-hidden="true"
      />
      <h1 class="count-h1">Count items</h1>
      <div class="count-grid">
        <div class="count-main">
          <div class="count-top">
            <label class="loc-picker">
              <span class="small muted">Counting in</span>
              <select
                value={loc}
                onChange={(e) => {
                  setLoc((e.target as HTMLSelectElement).value);
                  setTab('scan');
                }}
                data-testid="loc-select"
              >
                {locations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <div class="seg" role="group" aria-label="Counting view">
              <button
                type="button"
                aria-pressed={tab === 'scan'}
                class={tab === 'scan' ? 'seg-on' : ''}
                onClick={() => setTab('scan')}
              >
                Scan
              </button>
              <button
                type="button"
                aria-pressed={tab === 'todo'}
                class={tab === 'todo' ? 'seg-on' : ''}
                onClick={() => setTab('todo')}
                data-testid="todo-tab"
              >
                Not counted <span class="seg-n">({todo.length})</span>
              </button>
            </div>
          </div>

          {tab === 'scan' ? (
            <>
              <form
                class="scan-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = input.trim();
                  if (!text) return;
                  const r = lookup(view, text);
                  if (r.kind === 'item' || looksLikeBarcode(text)) handleCode(text);
                  else if (results.length === 1) {
                    sdispatch({ type: 'found', sku: results[0]!.sku });
                    setInput('');
                  } else if (results.length === 0) {
                    setStatus({
                      kind: 'bad',
                      text: `Nothing matches "${text}". Check the spelling, type the SKU, or scan the barcode.`,
                    });
                    feedback('bad');
                  } else {
                    setStatus({
                      kind: 'info',
                      text: `${results.length} items match "${text}". Pick one below, or type more of the name.`,
                    });
                  }
                }}
              >
                <label class="sr-only" for="scan-input">
                  Scan or type a barcode, SKU or item name
                </label>
                <input
                  id="scan-input"
                  ref={inputRef}
                  class="scan-input"
                  value={input}
                  onInput={(e) => setInput((e.target as HTMLInputElement).value)}
                  placeholder="Scan or type…"
                  inputMode={typing ? 'search' : 'none'}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellcheck={false}
                  enterKeyHint="go"
                  autoFocus
                  data-testid="scan-input"
                />
                <button
                  type="button"
                  class="icon-btn icon-btn-lg"
                  aria-label="On-screen keyboard"
                  title="Show or hide the on-screen keyboard"
                  aria-pressed={typing}
                  onClick={() => {
                    setTyping((t) => !t);
                    refocus();
                  }}
                >
                  <Icon name="keyboard" />
                </button>
                {cameraSupported() && (
                  <button
                    type="button"
                    class="icon-btn icon-btn-lg"
                    aria-label="Scan with camera"
                    title="Scan with the camera"
                    aria-pressed={camera}
                    onClick={() => setCamera((c) => !c)}
                    data-testid="camera-btn"
                  >
                    <Icon name="camera" />
                  </button>
                )}
              </form>

              {camera && (
                <Camera
                  onCode={handleCode}
                  onClose={() => {
                    setCamera(false);
                    refocus();
                  }}
                />
              )}

              <div
                class={`status status-${status.kind}`}
                role="status"
                aria-live="polite"
                data-testid="status"
                key={`${flash.n}-${status.text}`}
              >
                <Icon
                  name={status.kind === 'ok' ? 'check' : status.kind === 'bad' ? 'alert' : 'info'}
                />
                <span>{status.text}</span>
              </div>

              {input.trim().length >= 2 && !looksLikeBarcode(input) && results.length === 0 && (
                <p class="muted no-match">
                  No item matches &quot;{input.trim()}&quot;. Try the SKU or part of the name.
                </p>
              )}

              {results.length > 0 && (
                <ul class="results" aria-label="Matching items">
                  {results.map((r) => (
                    <li key={r.sku}>
                      <button
                        type="button"
                        class="result"
                        onClick={() => {
                          sdispatch({ type: 'found', sku: r.sku });
                          setInput('');
                          refocus();
                        }}
                      >
                        <span>
                          <strong>{r.name}</strong>
                          <span class="muted small">
                            {' '}
                            {r.sku} · {r.location}
                          </span>
                        </span>
                        <Icon name="chevron" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {item && (
                <section class="item-card" aria-label="Current item" data-testid="item-card">
                  <h2>{item.name}</h2>
                  <p class="muted small">
                    {item.sku}
                    {item.barcode && <> · {item.barcode}</>} · home {item.location}
                    {item.isNew && (
                      <>
                        {' '}
                        <Badge tone="warn">New item</Badge>
                      </>
                    )}
                  </p>
                  <div class="count-here">
                    <span class="count-num" data-testid="count-here">
                      {item.byLocation[loc] ?? 0}
                    </span>
                    <span class="muted">counted in {loc}</span>
                    {item.counted && Object.keys(item.byLocation).length > 1 && (
                      <span class="muted small">total {item.rounds[1] ?? 0}</span>
                    )}
                  </div>
                  <div class="item-actions">
                    <Button
                      class="btn-lg"
                      icon="minus"
                      aria-label="Subtract 1"
                      onClick={() => addCount(item.sku, 'add', -1)}
                      disabled={(item.byLocation[loc] ?? 0) <= 0}
                    >
                      1
                    </Button>
                    <Button
                      variant="primary"
                      class="btn-xl grow"
                      icon="plus"
                      onClick={() => {
                        addCount(item.sku, 'add', 1);
                        refocus();
                      }}
                      data-testid="plus-one"
                    >
                      Add 1
                    </Button>
                  </div>
                  <div class="item-actions">
                    <Button
                      class="grow"
                      icon="keypad"
                      onClick={() => sdispatch({ type: 'keypad', mode: 'set' })}
                      data-testid="set-total"
                    >
                      Set total
                    </Button>
                    <Button
                      class="grow"
                      icon="plus"
                      onClick={() => sdispatch({ type: 'keypad', mode: 'add' })}
                    >
                      Add a number
                    </Button>
                  </div>
                </section>
              )}

              {myEvents.length === 0 && !item && (
                <section class="howto" aria-labelledby="howto-h">
                  <h2 id="howto-h">How to count</h2>
                  <ol>
                    <li>
                      Scan a barcode with the camera or a scanner, or type a SKU, a barcode or part
                      of the name in the field above and press Enter.
                    </li>
                    <li>
                      The item opens with a count of 1. Tap <strong>Add 1</strong> for each further
                      one you see, or <strong>Set total</strong> to key in the number on the shelf.
                    </li>
                    <li>
                      Made a mistake? <strong>Undo</strong> takes back your last action.
                    </li>
                    <li>
                      The keyboard button beside the field shows or hides this device&apos;s
                      on-screen keyboard. Hide it when you scan, so it does not cover the screen.
                    </li>
                  </ol>
                  {example && (
                    <p class="howto-example">
                      Example from this stock list: <code>{example.sku}</code> is {example.name},
                      shelved in {example.location}.
                      <button
                        type="button"
                        class="linklike"
                        onClick={() => {
                          setInput(example.sku);
                          refocus();
                        }}
                      >
                        Type {example.sku} for me
                      </button>
                    </p>
                  )}
                </section>
              )}
            </>
          ) : (
            <section aria-label="Items not counted yet">
              <p class="muted">
                {todo.length === 0
                  ? `Everything that the books place in ${loc} has a count.`
                  : `${todo.length} of ${here.length} items homed in ${loc} have no count yet.`}
              </p>
              <ul class="results">
                {todo.slice(0, 100).map((r) => (
                  <li key={r.sku}>
                    <button
                      type="button"
                      class="result"
                      onClick={() => {
                        sdispatch({ type: 'found', sku: r.sku });
                        setTab('scan');
                        setStatus({ kind: 'info', text: `Selected ${r.name}` });
                      }}
                    >
                      <span>
                        <strong>{r.name}</strong>
                        <span class="muted small"> {r.sku}</span>
                      </span>
                      <Icon name="chevron" />
                    </button>
                  </li>
                ))}
              </ul>
              {todo.length > 100 && <p class="muted small">Showing the first 100.</p>}
            </section>
          )}
        </div>
        <aside
          aria-label="Count activity"
          class={`count-side${tab === 'todo' ? ' count-side-todo' : ''}`}
        >
          <section class="recent" aria-label="Your last actions">
            <div class="recent-head">
              <h2>Your last actions</h2>
              <Button
                icon="undo"
                onClick={undo}
                disabled={myEvents.length === 0}
                data-testid="undo"
              >
                Undo
              </Button>
            </div>
            {myEvents.length === 0 ? (
              <p class="muted small">Nothing counted on this phone yet.</p>
            ) : (
              <ol class="plain">
                {myEvents.map((e) => (
                  <li key={e.id}>{describe(e, view)}</li>
                ))}
              </ol>
            )}
          </section>
          <section class="loc-progress" aria-label="Progress in this location">
            <h2>{loc}</h2>
            <p class="muted small">
              {here.length - todo.length} of {here.length} items counted here
            </p>
            <ProgressBar
              value={here.length - todo.length}
              max={here.length}
              label={`${loc} progress`}
            />
          </section>
        </aside>
      </div>

      {scan.kind === 'keypad' && item && (
        <Keypad
          title={scan.mode === 'set' ? 'Set total' : 'Add a number'}
          hint={
            scan.mode === 'set'
              ? `Total of ${item.name} you counted in ${loc}`
              : `How many to add to ${item.name} in ${loc}`
          }
          initial={scan.mode === 'set' ? (item.byLocation[loc] ?? 0) : undefined}
          confirmLabel={scan.mode === 'set' ? 'Save total' : 'Add'}
          allowZero={scan.mode === 'set'}
          onClose={() => {
            sdispatch({ type: 'dismiss' });
            refocus();
          }}
          onConfirm={(n) => {
            addCount(item.sku, scan.mode === 'set' ? 'set' : 'add', n);
            sdispatch({ type: 'dismiss' });
            refocus();
          }}
        />
      )}

      {scan.kind === 'unknown' && (
        <UnknownBarcode
          store={store}
          code={scan.code}
          loc={loc}
          onClose={() => {
            sdispatch({ type: 'dismiss' });
            refocus();
          }}
          onResolved={(sku) => {
            const ok = addCount(sku, 'add', 1);
            sdispatch({ type: 'found', sku });
            if (!ok) return;
            refocus();
          }}
        />
      )}
      <p class="next-step">
        Finished counting? <a href={sessionHref(def.id, 'report')}>Go to the variance report</a>
      </p>
    </div>
  );
}

function UnknownBarcode({
  store,
  code,
  loc,
  onClose,
  onResolved,
}: {
  store: Store;
  code: string;
  loc: string;
  onClose: () => void;
  onResolved: (sku: string) => void;
}) {
  const [mode, setMode] = useState<'new' | 'link'>('link');
  const [name, setName] = useState('');
  const [sku, setSku] = useState(`NEW-${code.slice(-6)}`);
  const [cost, setCost] = useState('');
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const view = store.view!;
  const found = useMemo(() => searchItems(view, q, 6), [view, q]);

  const addNew = (e: Event) => {
    e.preventDefault();
    const cents = cost.trim() === '' ? null : parseCents(cost);
    if (cost.trim() !== '' && cents === null) return setErr('Cost is not a valid amount');
    const out = store.dispatch({
      type: 'addItem',
      item: {
        sku: sku.trim(),
        name,
        barcode: code,
        location: loc,
        expectedQty: 0,
        unitCostCents: cents,
      },
    });
    if (out.error) return setErr(out.error);
    onResolved(sku.trim());
  };

  const link = (target: string) => {
    const out = store.dispatch({ type: 'link', barcode: code, sku: target });
    if (out.error) return setErr(out.error);
    onResolved(target);
  };

  return (
    <Dialog title="Unknown barcode" onClose={onClose}>
      <p>
        <code class="code-chip">{code}</code> is not in the stock list.
      </p>
      <div class="seg" role="group" aria-label="What to do">
        <button
          type="button"
          aria-pressed={mode === 'link'}
          class={mode === 'link' ? 'seg-on' : ''}
          onClick={() => setMode('link')}
        >
          Link to an item
        </button>
        <button
          type="button"
          aria-pressed={mode === 'new'}
          class={mode === 'new' ? 'seg-on' : ''}
          onClick={() => setMode('new')}
          data-testid="mode-new"
        >
          Add as new item
        </button>
      </div>
      {mode === 'link' ? (
        <div class="stack">
          <label class="field">
            <span>Search the stock list</span>
            <input
              value={q}
              onInput={(e) => setQ((e.target as HTMLInputElement).value)}
              placeholder="Name or SKU"
              autoComplete="off"
              autoFocus
            />
          </label>
          <ul class="results">
            {found.map((r) => (
              <li key={r.sku}>
                <button type="button" class="result" onClick={() => link(r.sku)}>
                  <span>
                    <strong>{r.name}</strong> <span class="muted small">{r.sku}</span>
                  </span>
                  <span class="small">Link and count 1</span>
                </button>
              </li>
            ))}
          </ul>
          <p class="hint">
            Linking remembers this barcode for every later scan on this phone, and travels in your
            count file.
          </p>
        </div>
      ) : (
        <form class="stack" onSubmit={addNew}>
          <label class="field">
            <span>Item name</span>
            <input
              value={name}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              required
              maxLength={200}
              autoComplete="off"
              autoFocus
              data-testid="new-name"
            />
          </label>
          <label class="field">
            <span>SKU</span>
            <input
              value={sku}
              onInput={(e) => setSku((e.target as HTMLInputElement).value)}
              required
              maxLength={64}
              autoComplete="off"
            />
          </label>
          <label class="field">
            <span>Unit cost (optional)</span>
            <input
              value={cost}
              onInput={(e) => setCost((e.target as HTMLInputElement).value)}
              inputMode="decimal"
              autoComplete="off"
            />
          </label>
          <p class="hint">
            Expected stock is 0, so the variance report shows it as unexpected stock. It is counted
            once now, in {loc}.
          </p>
          <Button
            variant="primary"
            class="btn-block btn-lg"
            icon="plus"
            type="submit"
            data-testid="add-new"
          >
            Add item and count 1
          </Button>
        </form>
      )}
      {err && (
        <p class="banner banner-bad" role="alert">
          {err}
        </p>
      )}
    </Dialog>
  );
}
