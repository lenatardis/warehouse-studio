/**
 * Demo data for an electronics components distributor.
 *
 * Run with `pnpm db:seed`. It WIPES all stock tables and rebuilds them.
 * A seeded random generator makes the content identical on every run;
 * only the dates move, so the history always ends "recently".
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type UnitOfMeasure } from '../src/generated/prisma/client';

const url = process.env.DIRECT_URL;
if (!url) throw new Error('DIRECT_URL is not set (see .env.example)');

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

// ---------------------------------------------------------------------------
// Deterministic randomness
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261203);
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const chance = (p: number) => rand() < p;
function pick<T>(items: readonly T[]): T {
  const item = items[Math.floor(rand() * items.length)];
  if (item === undefined) throw new Error('pick() from an empty list');
  return item;
}

// ---------------------------------------------------------------------------
// Warehouse layout: aisle-rack-shelf codes, one zone per kind of goods
// ---------------------------------------------------------------------------

type Zone = 'A' | 'B' | 'C';

const ZONES: Record<Zone, { racks: number; shelves: number; capacity: number }> = {
  A: { racks: 4, shelves: 3, capacity: 5000 }, // small parts bins (pcs)
  B: { racks: 3, shelves: 3, capacity: 400 }, // modules, PSUs, relays (pcs)
  C: { racks: 3, shelves: 3, capacity: 600 }, // cable reels (metres)
};

const pad = (n: number) => String(n).padStart(2, '0');

const cellDefs = (Object.keys(ZONES) as Zone[]).flatMap((zone) => {
  const { racks, shelves, capacity } = ZONES[zone];
  return Array.from({ length: racks * shelves }, (_, i) => ({
    zone,
    code: `${zone}-${pad(Math.floor(i / shelves) + 1)}-${pad((i % shelves) + 1)}`,
    capacity,
  }));
});

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

type Attrs = Record<string, string | number>;
type ProductDef = {
  sku: string;
  name: string;
  zone: Zone;
  uom?: UnitOfMeasure;
  /** Typical receipt size and pick size for this item. */
  lot: [number, number];
  pickSize: [number, number];
  variants: Attrs[];
};

const smd = (packages: string[], extra: Attrs = {}) =>
  packages.map((p) => ({ package: p, ...extra }));

const CATALOGUE: ProductDef[] = [
  // --- Zone A: passives, discretes, connectors ---
  {
    sku: 'RES-TF-10K',
    name: 'Thick film resistor 10 kΩ',
    zone: 'A',
    lot: [1000, 2500],
    pickSize: [50, 400],
    variants: smd(['0603', '0805', '1206'], { tolerance: '1%' }),
  },
  {
    sku: 'RES-TF-1K',
    name: 'Thick film resistor 1 kΩ',
    zone: 'A',
    lot: [1000, 2500],
    pickSize: [50, 400],
    variants: smd(['0603', '0805'], { tolerance: '1%' }),
  },
  {
    sku: 'RES-TF-4K7',
    name: 'Thick film resistor 4.7 kΩ',
    zone: 'A',
    lot: [800, 2000],
    pickSize: [50, 300],
    variants: smd(['0805', '1206'], { tolerance: '1%' }),
  },
  {
    sku: 'RES-TF-100R',
    name: 'Thick film resistor 100 Ω',
    zone: 'A',
    lot: [800, 2000],
    pickSize: [50, 300],
    variants: smd(['0805'], { tolerance: '5%' }),
  },
  {
    sku: 'RES-MF-220R',
    name: 'Metal film resistor 220 Ω, THT',
    zone: 'A',
    lot: [300, 1000],
    pickSize: [20, 150],
    variants: [{ power: '0.25 W' }, { power: '0.6 W' }],
  },
  {
    sku: 'CAP-MLCC-100N',
    name: 'MLCC capacitor 100 nF',
    zone: 'A',
    lot: [1000, 3000],
    pickSize: [100, 500],
    variants: smd(['0603', '0805'], { voltage: '50 V', dielectric: 'X7R' }),
  },
  {
    sku: 'CAP-MLCC-10U',
    name: 'MLCC capacitor 10 µF',
    zone: 'A',
    lot: [500, 1500],
    pickSize: [50, 300],
    variants: [
      { package: '0805', voltage: '25 V' },
      { package: '1206', voltage: '50 V' },
    ],
  },
  {
    sku: 'CAP-EL-470U',
    name: 'Electrolytic capacitor 470 µF',
    zone: 'A',
    lot: [200, 600],
    pickSize: [10, 80],
    variants: [{ voltage: '16 V' }, { voltage: '25 V' }, { voltage: '35 V' }],
  },
  {
    sku: 'CAP-EL-100U',
    name: 'Electrolytic capacitor 100 µF',
    zone: 'A',
    lot: [200, 600],
    pickSize: [10, 80],
    variants: [{ voltage: '25 V' }, { voltage: '63 V' }],
  },
  {
    sku: 'LED-SMD-0805',
    name: 'SMD LED 0805',
    zone: 'A',
    lot: [500, 1500],
    pickSize: [20, 200],
    variants: [{ wavelength_nm: 625 }, { wavelength_nm: 525 }, { wavelength_nm: 470 }],
  },
  {
    sku: 'LED-THT-5MM',
    name: 'LED 5 mm, THT',
    zone: 'A',
    lot: [300, 1000],
    pickSize: [20, 150],
    variants: [{ wavelength_nm: 625 }, { wavelength_nm: 590 }],
  },
  {
    sku: 'FUSE-5X20',
    name: 'Glass fuse 5×20 mm, fast-blow',
    zone: 'A',
    lot: [200, 500],
    pickSize: [10, 60],
    variants: [{ current: '1 A' }, { current: '2 A' }, { current: '5 A' }],
  },
  {
    sku: 'FUSE-PTC-1206',
    name: 'Resettable PTC fuse 1206',
    zone: 'A',
    lot: [300, 800],
    pickSize: [20, 100],
    variants: [{ hold_current: '0.5 A' }, { hold_current: '1.1 A' }],
  },
  {
    sku: 'DIO-1N4007',
    name: 'Rectifier diode 1N4007',
    zone: 'A',
    lot: [500, 1500],
    pickSize: [20, 200],
    variants: [{ package: 'DO-41' }],
  },
  {
    sku: 'DIO-SS34',
    name: 'Schottky diode SS34',
    zone: 'A',
    lot: [500, 1500],
    pickSize: [20, 200],
    variants: [{ package: 'SMA' }],
  },
  {
    sku: 'TR-BC547',
    name: 'NPN transistor BC547',
    zone: 'A',
    lot: [300, 1000],
    pickSize: [20, 150],
    variants: [{ package: 'TO-92' }],
  },
  {
    sku: 'FET-IRLZ44N',
    name: 'N-channel MOSFET IRLZ44N',
    zone: 'A',
    lot: [100, 300],
    pickSize: [5, 40],
    variants: [{ package: 'TO-220' }],
  },
  {
    sku: 'CON-JST-XH',
    name: 'JST XH connector housing',
    zone: 'A',
    lot: [300, 1000],
    pickSize: [20, 150],
    variants: [{ pins: 2 }, { pins: 3 }, { pins: 4 }],
  },
  {
    sku: 'CON-PIN-254',
    name: 'Pin header 2.54 mm',
    zone: 'A',
    lot: [200, 600],
    pickSize: [10, 80],
    variants: [{ layout: '1×40' }, { layout: '2×40' }],
  },
  {
    sku: 'CON-TB-508',
    name: 'PCB terminal block 5.08 mm',
    zone: 'A',
    lot: [200, 600],
    pickSize: [10, 80],
    variants: [{ poles: 2 }, { poles: 3 }],
  },
  {
    sku: 'CON-USBC',
    name: 'USB-C receptacle, SMD',
    zone: 'A',
    lot: [200, 500],
    pickSize: [10, 60],
    variants: [{ pins: 16 }, { pins: 24 }],
  },
  {
    sku: 'CON-DC-21',
    name: 'DC barrel jack 2.1 mm',
    zone: 'A',
    lot: [100, 400],
    pickSize: [5, 50],
    variants: [{ mounting: 'THT' }, { mounting: 'panel' }],
  },
  {
    sku: 'CON-RJ45-MAG',
    name: 'RJ45 jack with magnetics',
    zone: 'A',
    lot: [100, 300],
    pickSize: [5, 40],
    variants: [{ shielded: 'yes' }],
  },

  // --- Zone B: active modules, power, relays ---
  {
    sku: 'MCU-STM32F103',
    name: 'STM32F103C8T6 microcontroller',
    zone: 'B',
    lot: [40, 120],
    pickSize: [2, 20],
    variants: [{ package: 'LQFP-48' }],
  },
  {
    sku: 'MCU-ESP32-WROOM',
    name: 'ESP32-WROOM-32E module',
    zone: 'B',
    lot: [30, 100],
    pickSize: [2, 15],
    variants: [{ flash: '4 MB' }, { flash: '8 MB' }, { flash: '16 MB' }],
  },
  {
    sku: 'MCU-RP2040',
    name: 'RP2040 microcontroller',
    zone: 'B',
    lot: [40, 120],
    pickSize: [2, 20],
    variants: [{ package: 'QFN-56' }],
  },
  {
    sku: 'SEN-BME280',
    name: 'BME280 environmental sensor module',
    zone: 'B',
    lot: [20, 80],
    pickSize: [1, 10],
    variants: [{ interface: 'I²C' }, { interface: 'SPI' }],
  },
  {
    sku: 'SEN-DS18B20',
    name: 'DS18B20 temperature sensor',
    zone: 'B',
    lot: [30, 100],
    pickSize: [2, 15],
    variants: [{ form: 'TO-92' }, { form: 'waterproof probe', lead_m: 1 }],
  },
  {
    sku: 'REL-SPDT-10A',
    name: 'Relay SPDT, 10 A',
    zone: 'B',
    lot: [30, 100],
    pickSize: [2, 15],
    variants: [{ coil: '5 V' }, { coil: '12 V' }, { coil: '24 V' }],
  },
  {
    sku: 'REL-SSR-25A',
    name: 'Solid state relay 25 A',
    zone: 'B',
    lot: [10, 40],
    pickSize: [1, 6],
    variants: [{ control: '3–32 V DC' }, { control: '90–280 V AC' }],
  },
  {
    sku: 'PSU-DIN-24V',
    name: 'DIN rail power supply 24 V',
    zone: 'B',
    lot: [8, 30],
    pickSize: [1, 5],
    variants: [{ power: '30 W' }, { power: '60 W' }, { power: '120 W' }],
  },
  {
    sku: 'PSU-DIN-12V',
    name: 'DIN rail power supply 12 V',
    zone: 'B',
    lot: [8, 30],
    pickSize: [1, 5],
    variants: [{ power: '30 W' }, { power: '60 W' }],
  },
  {
    sku: 'PSU-ADP-12V',
    name: 'Plug-in power adapter 12 V',
    zone: 'B',
    lot: [20, 60],
    pickSize: [1, 8],
    variants: [
      { current: '1 A', plug: 'EU' },
      { current: '2 A', plug: 'EU' },
    ],
  },
  {
    sku: 'DCDC-BUCK',
    name: 'Buck converter module',
    zone: 'B',
    lot: [30, 100],
    pickSize: [2, 15],
    variants: [{ output: '3.3 V' }, { output: '5 V' }, { output: 'adjustable' }],
  },
  {
    sku: 'DISP-OLED-096',
    name: 'OLED display 0.96″ 128×64',
    zone: 'B',
    lot: [20, 60],
    pickSize: [1, 8],
    variants: [{ interface: 'I²C' }, { interface: 'SPI' }],
  },
  {
    sku: 'BAT-18650',
    name: 'Li-ion cell 18650',
    zone: 'B',
    lot: [40, 120],
    pickSize: [2, 20],
    variants: [{ capacity: '2600 mAh' }, { capacity: '3500 mAh' }],
  },

  // --- Zone C: cable and tubing, counted in metres ---
  {
    sku: 'CAB-CAT6-UTP',
    name: 'U/UTP Cat 6 cable',
    zone: 'C',
    uom: 'M',
    lot: [305, 610],
    pickSize: [10, 90],
    variants: [
      { jacket: 'PVC', reel_m: 305 },
      { jacket: 'LSZH', reel_m: 305 },
    ],
  },
  {
    sku: 'CAB-SIL-WIRE',
    name: 'Silicone hook-up wire',
    zone: 'C',
    uom: 'M',
    lot: [100, 300],
    pickSize: [5, 40],
    variants: [{ gauge: '18 AWG' }, { gauge: '22 AWG' }, { gauge: '24 AWG' }],
  },
  {
    sku: 'CAB-PWR-3X15',
    name: 'Power cable 3×1.5 mm²',
    zone: 'C',
    uom: 'M',
    lot: [100, 200],
    pickSize: [5, 30],
    variants: [{ type: 'H05VV-F' }, { type: 'H07RN-F' }],
  },
  {
    sku: 'CAB-RIBBON-127',
    name: 'Ribbon cable, 1.27 mm pitch',
    zone: 'C',
    uom: 'M',
    lot: [30, 100],
    pickSize: [1, 10],
    variants: [{ wires: 10 }, { wires: 20 }, { wires: 40 }],
  },
  {
    sku: 'CAB-COAX-RG58',
    name: 'Coaxial cable RG58, 50 Ω',
    zone: 'C',
    uom: 'M',
    lot: [100, 200],
    pickSize: [5, 30],
    variants: [{ jacket: 'PVC' }],
  },
  {
    sku: 'HST-2TO1',
    name: 'Heat-shrink tubing 2:1',
    zone: 'C',
    uom: 'M',
    lot: [50, 150],
    pickSize: [1, 10],
    variants: [{ diameter: '3 mm' }, { diameter: '6 mm' }, { diameter: '12 mm' }],
  },
];

// ---------------------------------------------------------------------------
// Stock history simulation
// ---------------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
const today = new Date();
today.setHours(0, 0, 0, 0);
/** A working-hours timestamp `daysAgo` days back. */
const at = (daysAgo: number) =>
  new Date(today.getTime() - daysAgo * DAY + int(8, 17) * 3600_000 + int(0, 59) * 60_000);

type SimMovement = { delta: number; reason: string; daysAgo: number };
type SimUnit = { variantKey: number; cellIdx: number; qty: number; moves: SimMovement[] };

const fill = cellDefs.map(() => 0);
const units: SimUnit[] = [];

function placeReceipt(zone: Zone, wanted: number, exclude?: number) {
  const candidates = cellDefs
    .map((c, i) => ({ c, i }))
    .filter(
      ({ c, i }) => c.zone === zone && i !== exclude && c.capacity - (fill[i] ?? 0) >= wanted / 4,
    );
  if (candidates.length === 0) return null;
  const { c, i } = pick(candidates);
  const qty = Math.min(wanted, c.capacity - (fill[i] ?? 0));
  return { cellIdx: i, qty };
}

let variantKey = 0;
for (const product of CATALOGUE) {
  for (let v = 0; v < product.variants.length; v++, variantKey++) {
    const placed = placeReceipt(product.zone, int(...product.lot));
    if (!placed) continue;

    const unit: SimUnit = { variantKey, cellIdx: placed.cellIdx, qty: 0, moves: [] };
    units.push(unit);
    const book = (u: SimUnit, delta: number, reason: string, daysAgo: number) => {
      u.qty += delta;
      fill[u.cellIdx] = (fill[u.cellIdx] ?? 0) + delta;
      u.moves.push({ delta, reason, daysAgo });
    };

    let day = int(60, 90);
    book(unit, placed.qty, 'RECEIPT', day);

    // Picks, with an occasional restock and inventory correction.
    const events = int(2, 7);
    for (let e = 0; e < events && day > 1; e++) {
      day -= int(1, Math.max(1, Math.floor(day / (events - e + 1))));
      if (chance(0.12)) {
        const delta = chance(0.5) ? -int(1, 5) : int(1, 3);
        if (unit.qty + delta >= 0) book(unit, delta, 'ADJUST', day);
      } else if (chance(0.15) && unit.qty < placed.qty / 2) {
        const cell = cellDefs[unit.cellIdx];
        const room = (cell?.capacity ?? 0) - (fill[unit.cellIdx] ?? 0);
        const qty = Math.min(int(...product.lot), room);
        if (qty > 0) book(unit, qty, 'RECEIPT', day);
      } else {
        const qty = Math.min(int(...product.pickSize), unit.qty);
        if (qty > 0) book(unit, -qty, 'PICK', day);
      }
    }

    // Some stock gets split across two cells: a MOVE is two movements at once.
    if (chance(0.15) && unit.qty > 10 && day > 1) {
      const target = placeReceipt(product.zone, Math.floor(unit.qty / 3), unit.cellIdx);
      if (target) {
        const second: SimUnit = { variantKey, cellIdx: target.cellIdx, qty: 0, moves: [] };
        units.push(second);
        const moveDay = int(1, day - 1);
        book(unit, -target.qty, 'MOVE', moveDay);
        book(second, target.qty, 'MOVE', moveDay);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Write to the database
// ---------------------------------------------------------------------------

async function main() {
  const host = new URL(url!).hostname;
  console.log(`Seeding ${host} …`);

  await prisma.$executeRawUnsafe(
    'TRUNCATE "Movement", "Unit", "Cell", "Variant", "Product" RESTART IDENTITY CASCADE',
  );

  const products = await prisma.product.createManyAndReturn({
    data: CATALOGUE.map(({ sku, name, uom }) => ({ sku, name, uom: uom ?? 'PCS' })),
    select: { id: true, sku: true },
  });
  const productId = new Map(products.map((p) => [p.sku, p.id]));

  const variantRows = CATALOGUE.flatMap((p) =>
    p.variants.map((attributes) => ({ productId: productId.get(p.sku)!, attributes })),
  );
  const variants = await prisma.variant.createManyAndReturn({
    data: variantRows,
    select: { id: true },
  });

  const cells = await prisma.cell.createManyAndReturn({
    data: cellDefs.map(({ code, capacity }) => ({ code, capacity })),
    select: { id: true },
  });

  const unitRows = await prisma.unit.createManyAndReturn({
    data: units.map((u) => ({
      variantId: variants[u.variantKey]!.id,
      cellId: cells[u.cellIdx]!.id,
      qty: u.qty,
    })),
    select: { id: true },
  });

  const movements = units.flatMap((u, i) =>
    u.moves.map((m) => ({
      unitId: unitRows[i]!.id,
      delta: m.delta,
      reason: m.reason,
      createdAt: at(m.daysAgo),
    })),
  );
  // Insert in time order, so ids follow the history.
  movements.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  await prisma.movement.createMany({ data: movements });

  const full = cellDefs.filter((c, i) => (fill[i] ?? 0) / c.capacity >= 0.85).length;
  const empty = fill.filter((f) => f === 0).length;
  console.log(
    `✓ ${products.length} products, ${variants.length} variants, ${cells.length} cells ` +
      `(${full} ≥85% full, ${empty} empty), ${unitRows.length} stock units, ${movements.length} movements`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
