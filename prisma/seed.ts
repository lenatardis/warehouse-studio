/**
 * Demo data for an electronics components distributor.
 *
 * Run with `pnpm db:seed`. It WIPES all stock tables and rebuilds them.
 * A seeded random generator makes the content identical on every run;
 * only the dates move, so the history always ends "recently".
 *
 * Accounts are kept (upserted, not wiped), so a reseed doesn't sign anyone out:
 * the demo account, and the owner's account from ADMIN_NAME / ADMIN_EMAIL /
 * ADMIN_PASSWORD when those are set (otherwise an existing owner account is
 * kept as it is). The demo history is attributed to the owner.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PrismaClient,
  type Currency,
  type Role,
  type UnitOfMeasure,
} from '../src/generated/prisma/client';
import { checkTotals } from '../src/lib/receipts';
import { centsToString, sumLinesCents, toCents } from '../src/lib/money';
import { hashPassword } from 'better-auth/crypto';
import { DEMO_USER } from '../src/lib/demo';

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

type Reason = 'RECEIPT' | 'RECEIPT_REVERSAL' | 'PICK' | 'MOVE' | 'ADJUST';
type SimMovement = {
  delta: number;
  reason: Reason;
  daysAgo: number;
  doc?: number;
  /** Shared by the two halves of a MOVE. */
  batch?: number;
  note?: string;
};
let moveBatches = 0;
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

const variantProduct: ProductDef[] = [];
let variantKey = 0;
for (const product of CATALOGUE) {
  for (let v = 0; v < product.variants.length; v++, variantKey++) {
    variantProduct[variantKey] = product;
    const placed = placeReceipt(product.zone, int(...product.lot));
    if (!placed) continue;

    const unit: SimUnit = { variantKey, cellIdx: placed.cellIdx, qty: 0, moves: [] };
    units.push(unit);
    const book = (u: SimUnit, delta: number, reason: Reason, daysAgo: number) => {
      u.qty += delta;
      fill[u.cellIdx] = (fill[u.cellIdx] ?? 0) + delta;
      u.moves.push({ delta, reason, daysAgo });
    };

    const start = int(60, 90);
    book(unit, placed.qty, 'RECEIPT', start);

    // Picks, with an occasional restock and inventory correction, spread
    // evenly up to yesterday, so recent weeks are as busy as older ones.
    const days = Array.from({ length: int(2, 7) }, () => int(1, start - 1)).sort((a, b) => b - a);
    let day = start;
    for (const eventDay of days) {
      day = eventDay;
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
        unit.moves.at(-1)!.batch = second.moves.at(-1)!.batch = moveBatches++;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Receipt documents: every RECEIPT movement above belongs to one
// ---------------------------------------------------------------------------
// (All random draws below happen after the stock simulation, so adding
// documents doesn't change the stock itself.)

type SupplierDef = {
  name: string;
  contact: string;
  currency: Currency;
  prefix: string;
  zones: Zone[];
};
const SUPPLIERS: SupplierDef[] = [
  {
    name: 'Voltex Components',
    contact: 'orders@voltex.example',
    currency: 'EUR',
    prefix: 'VX',
    zones: ['A'],
  },
  {
    name: 'Dnipro Electro Supply',
    contact: '+380 56 000 0000',
    currency: 'UAH',
    prefix: 'DES',
    zones: ['A', 'B'],
  },
  {
    name: 'Pacific Rim Parts',
    contact: 'sales@pacificrim.example',
    currency: 'USD',
    prefix: 'PRP',
    zones: ['B'],
  },
  {
    name: 'Reel & Wire Co.',
    contact: 'reelwire@example.com',
    currency: 'UAH',
    prefix: 'RW',
    zones: ['C'],
  },
];

/** Typical USD price per unit (or per metre), by SKU prefix. */
const PRICE_USD: [prefix: string, min: number, max: number][] = [
  ['RES-TF', 0.004, 0.01],
  ['RES-MF', 0.015, 0.03],
  ['CAP-MLCC', 0.01, 0.05],
  ['CAP-EL', 0.08, 0.3],
  ['LED', 0.02, 0.05],
  ['FUSE', 0.1, 0.4],
  ['DIO', 0.03, 0.08],
  ['TR', 0.03, 0.05],
  ['FET', 0.6, 0.9],
  ['CON-JST', 0.04, 0.08],
  ['CON-PIN', 0.2, 0.35],
  ['CON-TB', 0.15, 0.3],
  ['CON-USBC', 0.25, 0.4],
  ['CON-DC', 0.2, 0.35],
  ['CON-RJ45', 1.0, 1.5],
  ['MCU-STM32', 2.5, 3.2],
  ['MCU-ESP32', 3.0, 4.5],
  ['MCU-RP2040', 0.8, 1.0],
  ['SEN-BME', 3.5, 4.5],
  ['SEN-DS18', 1.2, 2.2],
  ['REL-SPDT', 0.8, 1.1],
  ['REL-SSR', 5.5, 7.5],
  ['PSU-DIN-24', 18, 45],
  ['PSU-DIN-12', 16, 30],
  ['PSU-ADP', 4, 6],
  ['DCDC', 1.4, 2.0],
  ['DISP', 2.6, 3.4],
  ['BAT', 2.8, 4.0],
  ['CAB-CAT6', 0.3, 0.45],
  ['CAB-SIL', 0.2, 0.4],
  ['CAB-PWR', 0.8, 1.1],
  ['CAB-RIBBON', 0.5, 0.9],
  ['CAB-COAX', 0.6, 0.8],
  ['HST', 0.3, 0.6],
];
const usdPrice = variantProduct.map((p) => {
  const [, min, max] = PRICE_USD.find(([prefix]) => p.sku.startsWith(prefix)) ?? ['', 0.1, 1];
  return min + rand() * (max - min);
});

/** UAH per unit of currency on a given day: a gentle, repeatable wobble. */
const rateOn = (currency: Currency, daysAgo: number) =>
  currency === 'UAH'
    ? 1
    : Number(((currency === 'USD' ? 41.2 : 47.9) + Math.sin(daysAgo / 9) * 0.35).toFixed(4));

/** Price per unit in the document's currency: 4 decimals abroad, 2 in UAH. */
const priceIn = (currency: Currency, usd: number, daysAgo: number) => {
  const value = currency === 'USD' ? usd : (usd * 41.2) / rateOn(currency, daysAgo);
  return currency === 'UAH' ? (usd * rateOn('USD', daysAgo)).toFixed(2) : value.toFixed(4);
};

type SimLine = { unitIdx: number; qty: number; unitPrice: string };
type SimDoc = {
  supplier: number;
  number: string;
  daysAgo: number;
  status: 'DRAFT' | 'POSTED' | 'CANCELLED';
  lines: SimLine[];
  docTotal: string;
  comment?: string;
};
const docs: SimDoc[] = [];
const docSeq = SUPPLIERS.map(() => int(1200, 4800));
const newDoc = (supplier: number, daysAgo: number, status: SimDoc['status']): SimDoc => {
  const s = SUPPLIERS[supplier]!;
  docSeq[supplier]! += int(3, 40);
  return {
    supplier,
    number: `${s.prefix}-${docSeq[supplier]}`,
    daysAgo,
    status,
    lines: [],
    docTotal: '0',
  };
};

// Deliveries arrive weekly: receipts in the same week and zone share one
// document, dated on the week's first delivery day.
const byWeek = new Map<string, { zone: Zone; refs: { unitIdx: number; move: SimMovement }[] }>();
units.forEach((u, unitIdx) => {
  const zone = cellDefs[u.cellIdx]!.zone;
  for (const move of u.moves) {
    if (move.reason !== 'RECEIPT') continue;
    const key = `${zone}/${Math.ceil(move.daysAgo / 7)}`;
    const group = byWeek.get(key) ?? { zone, refs: [] };
    group.refs.push({ unitIdx, move });
    byWeek.set(key, group);
  }
});
for (const { zone, refs } of [...byWeek.values()]) {
  const day = Math.max(...refs.map((r) => r.move.daysAgo));
  const candidates = SUPPLIERS.map((s, i) => ({ s, i })).filter(({ s }) => s.zones.includes(zone));
  const doc = newDoc(pick(candidates).i, day, 'POSTED');
  const currency = SUPPLIERS[doc.supplier]!.currency;
  for (const { unitIdx, move } of refs) {
    move.daysAgo = day; // the stock arrives when the document is posted
    move.doc = docs.length;
    const usd = usdPrice[units[unitIdx]!.variantKey]!;
    doc.lines.push({ unitIdx, qty: move.delta, unitPrice: priceIn(currency, usd, day) });
  }
  docs.push(doc);
}

const total = (lines: SimLine[]) => centsToString(sumLinesCents(lines));
for (const doc of docs) doc.docTotal = total(doc.lines);

// A cancelled receipt: posted by mistake, reversed the next day (net zero stock).
{
  const unitIdx = units.findIndex((u) => cellDefs[u.cellIdx]!.zone === 'A' && u.qty > 0);
  const doc = newDoc(1, 40, 'CANCELLED');
  const qty = 200;
  doc.lines.push({
    unitIdx,
    qty,
    unitPrice: priceIn('UAH', usdPrice[units[unitIdx]!.variantKey]!, 40),
  });
  doc.docTotal = total(doc.lines);
  doc.comment = 'Posted twice by mistake — cancelled, see the original document.';
  units[unitIdx]!.moves.push(
    { delta: qty, reason: 'RECEIPT', daysAgo: 40, doc: docs.length },
    { delta: -qty, reason: 'RECEIPT_REVERSAL', daysAgo: 39, doc: docs.length },
  );
  docs.push(doc);
}

// Notes, as people would type them: order numbers on picks, reasons on
// adjustments and moves.
{
  let order = int(10200, 10900);
  const down = ['Damaged in handling', 'Stocktake: short', 'Sample for QA'];
  const up = ['Stocktake: found', 'Miscount at receipt corrected', 'Returned by customer'];
  for (const u of units)
    for (const m of u.moves) {
      if (m.reason === 'PICK') m.note = `SO-${(order += int(1, 9))}`;
      else if (m.reason === 'ADJUST') m.note = pick(m.delta < 0 ? down : up);
      else if (m.reason === 'MOVE') m.note = 'Re-slotting';
    }
}

/** A stable UUID per move, so reseeds give identical data. */
const batchUuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

// Two drafts to try in the UI: one ready to post, one with a typo in its total.
const draftLines = (zone: Zone, count: number, currency: Currency): SimLine[] =>
  units
    .map((u, unitIdx) => ({ u, unitIdx }))
    .filter(({ u }) => cellDefs[u.cellIdx]!.zone === zone && u.qty > 0)
    .slice(0, count)
    .map(({ u, unitIdx }) => {
      const p = variantProduct[u.variantKey]!;
      const cell = cellDefs[u.cellIdx]!;
      const room = cell.capacity - (fill[u.cellIdx] ?? 0);
      return {
        unitIdx,
        qty: Math.max(1, Math.min(int(...p.lot), Math.floor(room / count))),
        unitPrice: priceIn(currency, usdPrice[u.variantKey]!, 0),
      };
    });
{
  const ready = newDoc(2, 1, 'DRAFT');
  ready.lines = draftLines('B', 3, 'USD');
  ready.docTotal = total(ready.lines);
  docs.push(ready);

  const typo = newDoc(0, 0, 'DRAFT');
  typo.lines = draftLines('A', 2, 'EUR');
  typo.docTotal = centsToString(toCents(total(typo.lines)) + 120n);
  typo.comment = 'Check the total against the paper invoice.';
  docs.push(typo);
}

// ---------------------------------------------------------------------------
// Write to the database
// ---------------------------------------------------------------------------

/** Create the account, or reset its name and password; returns its id. */
async function upsertUser(name: string, email: string, password: string, role: Role) {
  const user = await prisma.user.upsert({
    where: { email },
    create: { id: crypto.randomUUID(), name, email, emailVerified: true, role },
    update: { name, role },
    select: { id: true },
  });
  const hash = await hashPassword(password);
  const credential = await prisma.account.findFirst({
    where: { userId: user.id, providerId: 'credential' },
    select: { id: true },
  });
  if (credential) {
    await prisma.account.update({ where: { id: credential.id }, data: { password: hash } });
  } else {
    await prisma.account.create({
      data: {
        id: crypto.randomUUID(),
        userId: user.id,
        accountId: user.id,
        providerId: 'credential',
        password: hash,
      },
    });
  }
  return user.id;
}

async function seedUsers() {
  await upsertUser(DEMO_USER.name, DEMO_USER.email, DEMO_USER.password, 'STOREKEEPER');
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    if (ADMIN_PASSWORD.length < 12)
      throw new Error('ADMIN_PASSWORD must be at least 12 characters');
    return upsertUser(
      ADMIN_NAME || 'Admin',
      ADMIN_EMAIL.trim().toLowerCase(),
      ADMIN_PASSWORD,
      'ADMIN',
    );
  }
  // Without ADMIN_* (e.g. the scheduled reseed, which only gets the database
  // address), keep the owner's existing account untouched and credit the demo
  // history to it. The owner is the one account that isn't the demo one.
  const owner = await prisma.user.findFirst({
    where: { email: { not: DEMO_USER.email } },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (!owner) {
    console.warn('  No owner account (set ADMIN_EMAIL / ADMIN_PASSWORD to create one).');
    return null;
  }
  await prisma.user.update({ where: { id: owner.id }, data: { role: 'ADMIN' } });
  return owner.id;
}

async function main() {
  const host = new URL(url!).hostname;
  console.log(`Seeding ${host} …`);

  const ownerId = await seedUsers();

  await prisma.$executeRawUnsafe(
    'TRUNCATE "Activity", "Presence", "Payment", "Movement", "ReceiptLine", "Receipt", "Supplier", "Unit", "Cell", "Variant", "Product" RESTART IDENTITY CASCADE',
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

  const suppliers = await prisma.supplier.createManyAndReturn({
    data: SUPPLIERS.map(({ name, contact }) => ({ name, contact })),
    select: { id: true },
  });

  // Documents in date order, so their ids follow the calendar.
  const docOrder = docs.map((_, i) => i).sort((a, b) => docs[b]!.daysAgo - docs[a]!.daysAgo);
  const postedAt = docs.map((d) => at(d.daysAgo));
  const receipts = await prisma.receipt.createManyAndReturn({
    data: docOrder.map((i) => {
      const d = docs[i]!;
      const currency = SUPPLIERS[d.supplier]!.currency;
      const when = postedAt[i]!;
      return {
        number: d.number,
        date: new Date(Date.UTC(when.getFullYear(), when.getMonth(), when.getDate())),
        supplierId: suppliers[d.supplier]!.id,
        currency,
        exchangeRate: rateOn(currency, d.daysAgo).toString(),
        docTotal: d.docTotal,
        comment: d.comment ?? null,
        status: d.status,
        postedAt: d.status === 'DRAFT' ? null : when,
        cancelledAt: d.status === 'CANCELLED' ? at(d.daysAgo - 1) : null,
        createdAt: when,
        createdById: ownerId,
      };
    }),
    select: { id: true },
  });
  const receiptId = new Map(docOrder.map((docIdx, k) => [docIdx, receipts[k]!.id]));

  await prisma.receiptLine.createMany({
    data: docs.flatMap((d, docIdx) =>
      d.lines.map((l, position) => ({
        receiptId: receiptId.get(docIdx)!,
        position: position + 1,
        variantId: variants[units[l.unitIdx]!.variantKey]!.id,
        cellId: cells[units[l.unitIdx]!.cellIdx]!.id,
        qty: l.qty,
        unitPrice: l.unitPrice,
      })),
    ),
  });

  // Payments to suppliers: older deliveries are paid, recent ones partly or
  // not yet (a separate random stream, so the stock history stays the same).
  const payRand = mulberry32(7);
  const payments = docs.flatMap((d, docIdx) => {
    if (d.status !== 'POSTED') return [];
    const roll = payRand();
    const share =
      d.daysAgo > 35
        ? 1
        : d.daysAgo > 14
          ? roll < 0.5
            ? 1
            : roll < 0.8
              ? 0.5
              : 0
          : roll < 0.3
            ? 0.4
            : 0;
    if (share === 0) return [];
    const cents = (toCents(d.docTotal) * BigInt(Math.round(share * 100))) / 100n;
    if (cents <= 0n) return [];
    const daysAfter = 7 + Math.floor(payRand() * 18);
    const paidAt = at(Math.max(1, d.daysAgo - daysAfter));
    return [
      {
        receiptId: receiptId.get(docIdx)!,
        date: new Date(Date.UTC(paidAt.getFullYear(), paidAt.getMonth(), paidAt.getDate())),
        amount: centsToString(cents),
        note: `PP-${String(10000 + docIdx * 37).slice(-5)}`,
        createdById: ownerId,
      },
    ];
  });
  await prisma.payment.createMany({ data: payments });

  // Both halves of a move happen at the same moment.
  const batchTime = new Map<number, Date>();
  const timeOf = (m: SimMovement) => {
    if (m.batch === undefined) return at(m.daysAgo);
    if (!batchTime.has(m.batch)) batchTime.set(m.batch, at(m.daysAgo));
    return batchTime.get(m.batch)!;
  };
  const movements = units.flatMap((u, i) =>
    u.moves.map((m) => ({
      unitId: unitRows[i]!.id,
      delta: m.delta,
      reason: m.reason,
      note: m.note ?? null,
      batchId: m.batch === undefined ? null : batchUuid(m.batch),
      receiptId: m.doc === undefined ? null : receiptId.get(m.doc)!,
      createdById: ownerId,
      // Receipt movements happen when their document is posted (or cancelled).
      createdAt:
        m.doc === undefined
          ? timeOf(m)
          : m.reason === 'RECEIPT_REVERSAL'
            ? at(m.daysAgo)
            : postedAt[m.doc]!,
    })),
  );
  // Insert in time order, so ids follow the history.
  movements.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  await prisma.movement.createMany({ data: movements });

  const full = cellDefs.filter((c, i) => (fill[i] ?? 0) / c.capacity >= 0.85).length;
  const empty = fill.filter((f) => f === 0).length;
  console.log(
    `✓ ${products.length} products, ${variants.length} variants, ${cells.length} cells ` +
      `(${full} ≥85% full, ${empty} empty), ${unitRows.length} stock units, ${movements.length} movements, ` +
      `${suppliers.length} suppliers, ${receipts.length} receipts, ${payments.length} payments`,
  );
  const mismatched = docs.filter((d) => !checkTotals(d.docTotal, d.lines).ok).length;
  console.log(
    `  receipts whose total doesn't match their lines: ${mismatched} (expected 1, the typo draft)`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
