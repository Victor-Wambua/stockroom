import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { StockDb } from '../../src/data/db';
import { count, def } from './helpers';

let n = 0;
let name: string;
beforeEach(() => {
  name = `test-db-${++n}`;
});

describe('StockDb (IndexedDB)', () => {
  it('stores and reads meta values', async () => {
    const db = await StockDb.open(name);
    expect(await db.getMeta('missing')).toBeUndefined();
    await db.setMeta('settings', { sound: true, nested: { a: 1 } });
    expect(await db.getMeta('settings')).toEqual({ sound: true, nested: { a: 1 } });
    db.close();
  });

  it('keeps sessions and events across a close and reopen', async () => {
    const d = def();
    let db = await StockDb.open(name);
    await db.putSession(d);
    await db.putEvents([count({ wall: 1 }), count({ wall: 2, qty: 4 })]);
    db.close();
    db = await StockDb.open(name);
    expect((await db.listSessions()).map((s) => s.id)).toEqual([d.id]);
    expect(await db.getSession(d.id)).toEqual(d);
    expect((await db.getEvents(d.id)).map((e) => e.wall).sort()).toEqual([1, 2]);
    db.close();
  });

  it('writing the same event twice stores one copy (idempotent)', async () => {
    const db = await StockDb.open(name);
    const e = count({ wall: 9 });
    await db.putEvents([e]);
    await db.putEvents([e, e]);
    expect(await db.getEvents(e.sid)).toHaveLength(1);
    db.close();
  });

  it('separates events by session and deletes a session with its events', async () => {
    const db = await StockDb.open(name);
    const a = def();
    const b = { ...def(), id: 'sess-0002', createdAt: 5 };
    await db.putSession(a);
    await db.putSession(b);
    await db.putEvents([count({ wall: 1 }), { ...count({ wall: 2 }), sid: b.id }]);
    expect(await db.getEvents(a.id)).toHaveLength(1);
    expect((await db.listSessions()).map((s) => s.id)).toEqual([b.id, a.id]); // newest first
    await db.deleteSession(a.id);
    expect(await db.getSession(a.id)).toBeUndefined();
    expect(await db.getEvents(a.id)).toEqual([]);
    expect(await db.getEvents(b.id)).toHaveLength(1);
    db.close();
  });

  it('handles a large batch of events', async () => {
    const db = await StockDb.open(name);
    const many = Array.from({ length: 5000 }, (_, i) => count({ wall: i + 1, dev: 'big' }));
    await db.putEvents(many);
    expect(await db.getEvents('sess-0001')).toHaveLength(5000);
    db.close();
  });
});
