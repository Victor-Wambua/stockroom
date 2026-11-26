import type { SEvent, SessionDef } from '../core/types';

/**
 * Thin promise wrapper over IndexedDB. Three stores:
 *   meta      key/value (device id, settings, active session)
 *   sessions  SessionDef by id
 *   events    SEvent by id, indexed by session id (append-only: put is idempotent)
 */
const VERSION = 1;

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class StockDb {
  private constructor(private readonly db: IDBDatabase) {}

  static open(name = 'stockroom'): Promise<StockDb> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(name, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('meta');
        db.createObjectStore('sessions', { keyPath: 'id' });
        const events = db.createObjectStore('events', { keyPath: 'id' });
        events.createIndex('sid', 'sid');
      };
      req.onsuccess = () => resolve(new StockDb(req.result));
      req.onerror = () => reject(req.error ?? new Error('Could not open the local database'));
      req.onblocked = () => reject(new Error('The local database is blocked by another tab'));
    });
  }

  close(): void {
    this.db.close();
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const tx = this.db.transaction('meta', 'readonly');
    return (await wrap(tx.objectStore('meta').get(key))) as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put(value, key);
    await done(tx);
  }

  async putSession(def: SessionDef): Promise<void> {
    const tx = this.db.transaction('sessions', 'readwrite');
    tx.objectStore('sessions').put(def);
    await done(tx);
  }

  async getSession(id: string): Promise<SessionDef | undefined> {
    const tx = this.db.transaction('sessions', 'readonly');
    return (await wrap(tx.objectStore('sessions').get(id))) as SessionDef | undefined;
  }

  async listSessions(): Promise<SessionDef[]> {
    const tx = this.db.transaction('sessions', 'readonly');
    const all = (await wrap(tx.objectStore('sessions').getAll())) as SessionDef[];
    return all.sort((a, b) => b.createdAt - a.createdAt);
  }

  /** Writes events in one transaction. Re-writing an existing id is a no-op change. */
  async putEvents(events: readonly SEvent[]): Promise<void> {
    if (events.length === 0) return;
    const tx = this.db.transaction('events', 'readwrite');
    const store = tx.objectStore('events');
    for (const e of events) store.put(e);
    await done(tx);
  }

  async getEvents(sid: string): Promise<SEvent[]> {
    const tx = this.db.transaction('events', 'readonly');
    return (await wrap(tx.objectStore('events').index('sid').getAll(sid))) as SEvent[];
  }

  async deleteSession(id: string): Promise<void> {
    const tx = this.db.transaction(['sessions', 'events'], 'readwrite');
    tx.objectStore('sessions').delete(id);
    const store = tx.objectStore('events');
    const keys = await wrap(store.index('sid').getAllKeys(id));
    for (const k of keys) store.delete(k);
    await done(tx);
  }
}
