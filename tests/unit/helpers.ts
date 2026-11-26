import type { CountEvent, Item, SEvent, SessionDef } from '../../src/core/types';

export const item = (sku: string, over: Partial<Item> = {}): Item => ({
  sku,
  name: `Item ${sku}`,
  barcode: '',
  location: 'A',
  expectedQty: 10,
  unitCostCents: 100,
  ...over,
});

export const def = (items: Item[] = [item('S1'), item('S2'), item('S3')]): SessionDef => ({
  id: 'sess-0001',
  name: 'Test count',
  createdAt: 0,
  currency: 'KES',
  locations: ['A', 'B'],
  items,
});

let seq = 0;
export function count(over: Partial<CountEvent> & { dev?: string } = {}): CountEvent {
  seq++;
  const dev = over.dev ?? 'd1';
  const wall = over.wall ?? seq;
  const logical = over.logical ?? 0;
  return {
    t: 'count',
    id: `${dev}-${wall.toString(36)}-${logical}`,
    sid: 'sess-0001',
    dev,
    wall,
    logical,
    by: dev,
    sku: 'S1',
    loc: 'A',
    round: 1,
    op: 'add',
    qty: 1,
    ...over,
  };
}

export const voidOf = (target: SEvent, wall: number, dev = 'd1'): SEvent => ({
  t: 'void',
  id: `${dev}-${wall.toString(36)}-0`,
  sid: 'sess-0001',
  dev,
  wall,
  logical: 0,
  by: dev,
  target: target.id,
});
