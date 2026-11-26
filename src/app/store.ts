import { useEffect, useReducer } from 'preact/hooks';
import { deriveView, type SessionView } from '../core/derive';
import { importEvents, reduce, type Action, type EngineState, type Outcome } from '../core/reducer';
import { mergeEvents } from '../core/merge';
import { DEFAULT_THRESHOLDS, type SEvent, type SessionDef, type Thresholds } from '../core/types';
import { StockDb } from '../data/db';
import type { CountFile } from '../lib/countFile';
import { randomId } from '../lib/prng';

export interface Settings {
  counterName: string;
  sound: boolean;
  haptics: boolean;
  theme: 'system' | 'light' | 'dark';
  thresholds: Thresholds;
  uncountedAsZero: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  counterName: '',
  sound: true,
  haptics: true,
  theme: 'system',
  thresholds: DEFAULT_THRESHOLDS,
  uncountedAsZero: false,
};

export interface ImportReport {
  sessionId: string;
  sessionName: string;
  from: string;
  /** joined: this device did not have the session and created it from the file. */
  kind: 'joined' | 'merged';
  added: number;
  duplicates: number;
}

type Listener = () => void;

/**
 * App state: settings, the list of sessions, and one open session (definition + merged log).
 * Every change to a session goes through the pure reducer and is persisted as events.
 */
export class Store {
  settings: Settings = DEFAULT_SETTINGS;
  sessions: SessionDef[] = [];
  active: EngineState | null = null;
  deviceId = '';
  ready = false;
  persistError: string | null = null;
  private listeners = new Set<Listener>();
  private cachedView: { events: unknown; view: SessionView } | null = null;

  private constructor(private readonly db: StockDb) {}

  static async init(dbName?: string): Promise<Store> {
    const db = await StockDb.open(dbName);
    const store = new Store(db);
    let id = await db.getMeta<string>('deviceId');
    if (!id) {
      id = randomId(4);
      await db.setMeta('deviceId', id);
    }
    store.deviceId = id;
    const saved = await db.getMeta<Partial<Settings>>('settings');
    store.settings = {
      ...DEFAULT_SETTINGS,
      ...saved,
      thresholds: { ...DEFAULT_THRESHOLDS, ...saved?.thresholds },
    };
    store.sessions = await db.listSessions();
    store.ready = true;
    return store;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  get counterName(): string {
    return this.settings.counterName.trim() || `Counter ${this.deviceId.slice(0, 4)}`;
  }

  get view(): SessionView | null {
    if (!this.active) return null;
    if (this.cachedView?.events !== this.active.events) {
      this.cachedView = {
        events: this.active.events,
        view: deriveView(this.active.def, this.active.events),
      };
    }
    return this.cachedView.view;
  }

  async updateSettings(patch: Partial<Settings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    if (this.active) this.active = { ...this.active, by: this.counterName };
    this.emit();
    await this.persist(() => this.db.setMeta('settings', this.settings));
  }

  private async persist(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
      this.persistError = null;
    } catch (err) {
      this.persistError = err instanceof Error ? err.message : 'Could not save to this device';
      this.emit();
    }
  }

  async openSession(id: string): Promise<boolean> {
    if (this.active?.def.id === id) return true;
    const def = this.sessions.find((s) => s.id === id) ?? (await this.db.getSession(id));
    if (!def) {
      this.active = null;
      this.emit();
      return false;
    }
    const events = await this.db.getEvents(id);
    this.active = { def, events: mergeEvents(events), dev: this.deviceId, by: this.counterName };
    this.emit();
    return true;
  }

  closeSession(): void {
    if (this.active) {
      this.active = null;
      this.emit();
    }
  }

  /** Create a session from imported books (or a demo) and open it. */
  async createSession(def: SessionDef, events: SEvent[] = []): Promise<void> {
    await this.persist(async () => {
      await this.db.putSession(def);
      await this.db.putEvents(events);
    });
    this.sessions = [def, ...this.sessions.filter((s) => s.id !== def.id)];
    this.active = { def, events: mergeEvents(events), dev: this.deviceId, by: this.counterName };
    this.emit();
  }

  dispatch(action: Action, now = Date.now()): Outcome {
    if (!this.active) return { state: null as never, emitted: [], error: 'No stock-take is open' };
    const out = reduce(this.active, action, now);
    if (out.error) return out;
    this.active = out.state;
    this.emit();
    void this.persist(() => this.db.putEvents(out.emitted));
    return out;
  }

  /** Merge a count file from another device. Creates the session when this device has not seen it. */
  async importFile(file: CountFile): Promise<ImportReport> {
    const from = file.device.name || file.device.id || 'another device';
    const existing = this.sessions.find((s) => s.id === file.session.id);
    if (!existing) {
      await this.createSession(file.session, file.events);
      return {
        sessionId: file.session.id,
        sessionName: file.session.name,
        from,
        kind: 'joined',
        added: file.events.length,
        duplicates: 0,
      };
    }
    if (this.active?.def.id !== existing.id) await this.openSession(existing.id);
    const before = this.active!;
    const { state, added } = importEvents(before, file.events);
    this.active = state;
    this.emit();
    await this.persist(() => this.db.putEvents(state.events));
    return {
      sessionId: existing.id,
      sessionName: existing.name,
      from,
      kind: 'merged',
      added,
      duplicates: file.events.length - added,
    };
  }

  /** Merge events produced locally (the demo simulator) through the same path as a file. */
  async mergeEvents(events: SEvent[]): Promise<number> {
    if (!this.active) return 0;
    const { state, added } = importEvents(this.active, events);
    this.active = state;
    this.emit();
    await this.persist(() => this.db.putEvents(events));
    return added;
  }

  async deleteSession(id: string): Promise<void> {
    await this.db.deleteSession(id);
    this.sessions = this.sessions.filter((s) => s.id !== id);
    if (this.active?.def.id === id) this.active = null;
    this.emit();
  }

  async progressOf(id: string): Promise<{ counted: number; total: number }> {
    const def = this.sessions.find((s) => s.id === id);
    if (!def) return { counted: 0, total: 0 };
    const view = deriveView(def, await this.db.getEvents(id));
    return { counted: view.items.filter((i) => i.counted).length, total: view.items.length };
  }
}

export function useStore(store: Store): Store {
  const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => store.subscribe(force as () => void), [store]);
  return store;
}
