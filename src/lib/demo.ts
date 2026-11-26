import { reduce, importEvents, type EngineState } from '../core/reducer';
import type { Item, SEvent, SessionDef } from '../core/types';
import { withCheckDigit } from './barcode';
import { mulberry32, randomId } from './prng';

type Family = [product: string, baseKes: number, variants: string[]];

/** [aisle, SKU prefix, families]. Hardware-store stock, all synthetic. */
const CATALOGUE: [string, string, Family[]][] = [
  [
    'Aisle 1 Fasteners',
    'FAS',
    [
      ['Wood screws', 180, ['3x20mm', '4x30mm', '4x40mm', '5x50mm', '5x70mm', '6x90mm']],
      ['Wire nails', 140, ['1 in', '2 in', '3 in', '4 in', '5 in']],
      ['Hex bolt', 25, ['M6x30', 'M8x40', 'M10x50', 'M12x60']],
      ['Hex nut', 8, ['M6', 'M8', 'M10', 'M12']],
      ['Flat washer', 5, ['M6', 'M8', 'M10', 'M12']],
      ['Wall plug', 120, ['6mm', '8mm', '10mm']],
      ['Self-tapping screw', 160, ['4x16mm', '5x25mm', '6x38mm']],
    ],
  ],
  [
    'Aisle 2 Plumbing',
    'PLU',
    [
      ['PVC pipe 3m', 320, ['1/2 in', '3/4 in', '1 in', '2 in', '4 in']],
      ['PVC elbow', 45, ['1/2 in', '3/4 in', '1 in', '2 in', '4 in']],
      ['PVC tee', 60, ['1/2 in', '3/4 in', '1 in', '2 in', '4 in']],
      ['Gate valve', 650, ['1/2 in', '3/4 in', '1 in']],
      ['Tap', 480, ['Basin', 'Kitchen', 'Garden', 'Bib']],
      ['Teflon tape', 40, ['Single', '10-pack']],
      ['Pipe clip', 15, ['1/2 in', '3/4 in', '1 in', '2 in']],
      ['Float valve', 520, ['1/2 in', '3/4 in']],
      ['Flexible hose', 260, ['30 cm', '45 cm', '60 cm']],
      ['Silicone sealant', 390, ['Clear', 'White', 'Black']],
    ],
  ],
  [
    'Aisle 3 Electrical',
    'ELE',
    [
      ['Twin and earth cable 100m', 6200, ['1.0mm', '1.5mm', '2.5mm', '4mm', '6mm']],
      ['Switch', 150, ['1-gang', '2-gang', '3-gang']],
      ['Socket', 260, ['Single', 'Double', 'Double switched']],
      ['LED bulb', 220, ['5W', '9W', '12W', '15W']],
      ['Circuit breaker', 540, ['10A', '16A', '20A', '32A', '40A']],
      ['Extension lead', 850, ['3 m', '5 m', '10 m']],
      ['Insulation tape', 60, ['Black', 'Red', 'Blue', 'Green']],
      ['Battery', 180, ['AA 4-pack', 'AAA 4-pack', '9V', 'D 2-pack']],
      ['Plug top', 130, ['13A', '15A']],
      ['Conduit pipe', 140, ['20mm', '25mm']],
      ['Light fitting', 700, ['Bulkhead', 'Batten 4ft', 'Spotlight GU10', 'Pendant']],
    ],
  ],
  [
    'Aisle 4 Paint',
    'PNT',
    [
      [
        'Emulsion paint',
        2900,
        [
          'Brilliant white 4L',
          'Magnolia 4L',
          'Sky blue 4L',
          'Sage green 4L',
          'Brilliant white 20L',
          'Magnolia 20L',
        ],
      ],
      ['Gloss paint', 900, ['White 1L', 'Black 1L', 'Red 1L', 'White 4L']],
      ['Wood stain', 780, ['Teak 1L', 'Mahogany 1L', 'Walnut 1L']],
      ['Paint brush', 90, ['1 in', '2 in', '3 in', '4 in']],
      ['Paint roller', 260, ['9 in', '4 in']],
      ['Sandpaper sheet', 30, ['80 grit', '120 grit', '180 grit', '240 grit']],
      ['Masking tape', 110, ['24mm', '48mm']],
      ['Thinners', 250, ['500ml', '1L', '5L']],
      ['Wall putty', 350, ['500g', '1kg']],
    ],
  ],
  [
    'Aisle 5 Tools',
    'TOL',
    [
      ['Claw hammer', 650, ['8oz', '16oz', '20oz']],
      ['Screwdriver', 180, ['Flat 6mm', 'Phillips PH1', 'Phillips PH2', 'Flat 3mm']],
      ['Spanner set', 1400, ['6-piece', '8-piece', '12-piece']],
      ['Tape measure', 320, ['3m', '5m', '8m']],
      ['Hacksaw blade', 60, ['12 in 18tpi', '12 in 24tpi']],
      ['Handsaw', 800, ['20 in', '22 in']],
      ['Pliers', 520, ['Combination', 'Long nose', 'Cutting']],
      ['Drill bit', 120, ['3mm', '4mm', '5mm', '6mm', '8mm', '10mm']],
      ['Spirit level', 450, ['30 cm', '60 cm', '120 cm']],
      ['Utility knife', 150, ['Standard', 'Heavy duty']],
      ['Padlock', 380, ['30mm', '40mm', '50mm', '60mm']],
      ['Work gloves', 140, ['S', 'M', 'L', 'XL']],
      ['Chisel', 340, ['12mm', '19mm', '25mm']],
      ['Trowel', 290, ['Pointing', 'Plastering']],
    ],
  ],
  [
    'Aisle 6 Garden',
    'GAR',
    [
      ['Garden hose 25m', 1900, ['1/2 in', '3/4 in']],
      ['Spade', 900, ['Round', 'Square']],
      ['Rake', 700, ['Garden', 'Leaf']],
      ['Wheelbarrow', 6800, ['65L', '90L']],
      ['Watering can', 480, ['5L', '10L']],
      ['Hoe', 420, ['Standard']],
      ['Pruning shears', 650, ['Standard', 'Heavy duty']],
      ['Fertiliser', 3600, ['CAN 25kg', 'NPK 17-17-17 25kg', 'DAP 25kg']],
      ['Plant pot', 150, ['15 cm', '25 cm', '35 cm']],
      ['Garden gloves', 130, ['M', 'L']],
      ['Panga', 550, ['18 in', '22 in']],
      ['Seeds', 80, ['Sukuma wiki', 'Tomato', 'Onion', 'Spinach']],
    ],
  ],
  [
    'Aisle 7 Ironmongery',
    'IRO',
    [
      ['Butt hinge', 70, ['2 in', '3 in', '4 in']],
      ['Door handle set', 1200, ['Chrome', 'Black', 'Brass']],
      ['Mortice lock', 950, ['2-lever', '3-lever', '5-lever']],
      ['Tower bolt', 110, ['4 in', '6 in', '8 in']],
      ['Shelf bracket', 90, ['6 in', '8 in', '10 in', '12 in']],
      ['Drawer slide', 380, ['300mm', '400mm', '500mm']],
      ['Hasp and staple', 160, ['4 in', '6 in']],
      ['Door closer', 1500, ['Light duty', 'Heavy duty']],
      ['Cabinet knob', 85, ['Chrome', 'Black']],
      ['Eye hook', 12, ['M4', 'M6']],
      ['Chain', 280, ['3mm', '5mm', '8mm']],
    ],
  ],
  [
    'Aisle 8 Cleaning',
    'CLN',
    [
      ['Broom', 250, ['Soft', 'Hard', 'Yard']],
      ['Mop', 420, ['Cotton', 'Sponge']],
      ['Bucket', 300, ['10L', '15L', '20L']],
      ['Bleach', 150, ['500ml', '1L', '5L']],
      ['Laundry soap bar', 120, ['1kg', 'Single']],
      ['Dustpan', 160, ['Plastic', 'Metal']],
      ['Sponge scourer', 70, ['3-pack', '10-pack']],
      ['Rubbish bags', 180, ['Roll of 20', 'Roll of 50']],
      ['Disinfectant', 260, ['500ml', '1L', '5L']],
      ['Floor cloth', 90, ['Single', '3-pack']],
    ],
  ],
  [
    'Aisle 9 Safety',
    'SAF',
    [
      ['Hard hat', 650, ['White', 'Yellow', 'Blue']],
      ['Safety boots', 2800, ['Size 40', 'Size 42', 'Size 44']],
      ['Safety goggles', 280, ['Clear', 'Tinted']],
      ['Dust mask', 30, ['Single', 'Box of 20']],
      ['Ear defenders', 900, ['Standard']],
      ['Reflective vest', 350, ['M', 'L', 'XL']],
      ['Fire extinguisher', 3800, ['2kg', '5kg', '9kg']],
      ['First aid kit', 1600, ['Small', 'Large']],
    ],
  ],
  [
    'Back store',
    'BLK',
    [
      ['Cement 50kg', 780, ['Standard', 'Rapid']],
      ['Iron sheet 3m', 950, ['Gauge 28', 'Gauge 30', 'Gauge 32']],
      ['Timber 3m', 420, ['2x2', '2x3', '2x4', '4x2']],
      ['Rebar 12m', 1450, ['Y8', 'Y10', 'Y12', 'Y16']],
      ['Barbed wire roll', 2900, ['Light', 'Heavy']],
      ['Chicken wire roll', 3200, ['3 ft', '4 ft', '6 ft']],
      ['Binding wire', 260, ['1 kg', '5 kg']],
      ['Roofing nails', 190, ['1 kg', '5 kg']],
    ],
  ],
];

/**
 * Barcodes in the 20-29 prefix range, which GS1 reserves for in-store use,
 * so a demo label can never collide with a real product.
 */
function demoBarcode(n: number): string {
  return withCheckDigit('2' + String(1_000_000 + n * 37).padStart(11, '0'));
}

export function demoItems(): Item[] {
  const rnd = mulberry32(2026);
  const items: Item[] = [];
  let n = 0;
  for (const [aisle, prefix, families] of CATALOGUE) {
    let seq = 0;
    for (const [product, baseKes, variants] of families) {
      variants.forEach((variant, idx) => {
        n++;
        seq++;
        const costKes = baseKes * (1 + 0.22 * idx);
        const unitCostCents = Math.round(costKes * 100);
        const ceiling = Math.max(4, Math.round(3200 / Math.pow(costKes, 0.65)));
        const expectedQty = 1 + Math.floor(rnd() * ceiling);
        items.push({
          sku: `${prefix}-${String(seq).padStart(4, '0')}`,
          name: `${product} ${variant}`,
          // Every 17th item is sold loose, so it has no barcode and is counted by search.
          barcode: n % 17 === 0 ? '' : demoBarcode(n),
          location: aisle,
          expectedQty,
          unitCostCents,
        });
      });
    }
  }
  return items;
}

export function demoSession(now = Date.now()): SessionDef {
  const items = demoItems();
  return {
    id: `demo-${randomId(5)}`,
    name: 'Demo hardware store',
    createdAt: now,
    currency: 'KES',
    locations: [...new Set(items.map((i) => i.location))],
    items,
    demo: true,
  };
}

/** CSV of the demo books, so the import screen can be tried with it. */
export function demoCsv(): string {
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows = [['sku', 'name', 'barcode', 'location', 'expected qty', 'unit cost']];
  for (const i of demoItems()) {
    rows.push([
      i.sku,
      i.name,
      i.barcode,
      i.location,
      String(i.expectedQty),
      ((i.unitCostCents ?? 0) / 100).toFixed(2),
    ]);
  }
  return rows.map((r) => r.map(q).join(',')).join('\n') + '\n';
}

/**
 * Synthetic count by two devices, built through the real reducer and merge so it
 * exercises the same code a real two-phone count would. Counter A walks aisles 1-5,
 * counter B walks aisles 5-9 and the back store; aisle 5 is deliberately counted by both.
 */
export function simulateTeamCount(def: SessionDef, now: number): SEvent[] {
  const rnd = mulberry32(77);
  const mk = (dev: string, by: string): EngineState => ({ def, events: [], dev, by });
  let a = mk('demo-counter-a', 'Wanjiru (demo)');
  let b = mk('demo-counter-b', 'Otieno (demo)');
  let t = now - 3_600_000;
  const step = () => (t += 1500 + Math.floor(rnd() * 4000));

  const countAs = (s: EngineState, sku: string, loc: string, qty: number): EngineState => {
    if (qty <= 3) {
      for (let i = 0; i < qty; i++)
        s = reduce(s, { type: 'count', sku, loc, op: 'add', qty: 1 }, step()).state;
      if (qty === 0) s = reduce(s, { type: 'count', sku, loc, op: 'set', qty: 0 }, step()).state;
      return s;
    }
    return reduce(s, { type: 'count', sku, loc, op: 'set', qty }, step()).state;
  };

  const aisleNo = (loc: string) => (loc.startsWith('Aisle ') ? Number(loc.slice(6, 7)) : 10);
  let shortCount = 0;
  for (const item of def.items) {
    if (rnd() < 0.12) continue; // not reached yet: left uncounted
    const roll = rnd();
    let qty = item.expectedQty;
    if (roll > 0.72 && roll <= 0.9) qty = Math.max(0, qty - 1 - Math.floor(rnd() * 2));
    else if (roll > 0.9 && roll <= 0.96) qty = qty + 1;
    else if (roll > 0.96 && item.expectedQty >= 4 && shortCount < 12) {
      qty = Math.max(0, Math.round(qty * (0.4 + rnd() * 0.3)));
      shortCount++;
    }
    const n = aisleNo(item.location);
    const doneByA = n <= 5;
    const doneByB = n >= 5;
    if (doneByA) a = countAs(a, item.sku, item.location, qty);
    if (doneByB) {
      // Where both counted aisle 5, B disagrees on a few items.
      const bq = n === 5 && rnd() < 0.25 ? qty + 2 : qty;
      b = countAs(b, item.sku, item.location, bq);
    }
  }
  return importEvents(a, b.events).state.events;
}
