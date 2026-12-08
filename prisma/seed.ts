/**
 * Demo data for a pharmacy distributor's warehouse: medicines (prescription
 * and over the counter), vitamins, consumables, antiseptics, diagnostics,
 * hygiene, mother & baby, dermocosmetics and orthopedics.
 *
 * Medicine names are real products sold in Ukraine, used for illustration;
 * suppliers, prices, lot numbers and quantities are made up.
 *
 * Run with `pnpm db:seed`. It WIPES all stock tables and rebuilds them.
 * A seeded random generator makes the content identical on every run;
 * only the dates move, so the history always ends "recently" and the same
 * lots are always about to expire.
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
  type Category,
  type Currency,
  type Role,
  type Storage,
  type UnitOfMeasure,
} from '../src/generated/prisma/client';
import { checkTotals } from '../src/lib/receipts';
import { centsToString, sumLinesCents, toCents } from '../src/lib/money';
import { hashPassword } from 'better-auth/crypto';
import { DEMO_USER } from '../src/lib/demo';
import { today as kyivToday } from '../src/lib/lots';
import { loadRegister, readRegisterFileSync } from '../src/lib/register/load';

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

const rand = mulberry32(20261204);
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const chance = (p: number) => rand() < p;
function pick<T>(items: readonly T[]): T {
  const item = items[Math.floor(rand() * items.length)];
  if (item === undefined) throw new Error('pick() from an empty list');
  return item;
}

// ---------------------------------------------------------------------------
// Warehouses: aisle-rack-shelf codes, one zone per kind of goods
// ---------------------------------------------------------------------------

type Zone = 'A' | 'B' | 'C' | 'D' | 'K';
type ZoneDef = { racks: number; shelves: number; capacity: number; storage: Storage };

/** Each kind of goods lives in its own aisle; K is the cold chain. */
const STORAGE: Record<Zone, Storage> = { A: 'ROOM', B: 'ROOM', C: 'ROOM', D: 'ROOM', K: 'COLD' };

type WarehouseDef = {
  code: string;
  name: string;
  nameUk: string;
  city: string;
  cityUk: string;
  zones: Partial<Record<Zone, ZoneDef>>;
  /** Share of the catalogue it stocks, and its delivery/order sizes relative to the main one. */
  share: number;
  scale: number;
};

const WAREHOUSES: WarehouseDef[] = [
  {
    code: 'KYIV',
    name: 'Kyiv main warehouse',
    nameUk: 'Головний склад, Київ',
    city: 'Kyiv',
    cityUk: 'Київ',
    share: 1,
    scale: 1,
    zones: {
      A: { racks: 4, shelves: 3, capacity: 1200, storage: 'ROOM' }, // medicines, OTC
      B: { racks: 4, shelves: 3, capacity: 900, storage: 'ROOM' }, // medicines, Rx + vitamins
      C: { racks: 3, shelves: 3, capacity: 1200, storage: 'ROOM' }, // consumables, antiseptics
      D: { racks: 3, shelves: 3, capacity: 400, storage: 'ROOM' }, // devices, baby, cosmetics, ortho
      K: { racks: 2, shelves: 3, capacity: 300, storage: 'COLD' }, // pharmaceutical fridges
    },
  },
  {
    // A regional branch: a part of the range, smaller lots, restocked partly
    // by transfers from Kyiv.
    code: 'LVIV',
    name: 'Lviv branch',
    nameUk: 'Філія у Львові',
    city: 'Lviv',
    cityUk: 'Львів',
    share: 0.45,
    scale: 0.35,
    zones: {
      A: { racks: 3, shelves: 3, capacity: 500, storage: 'ROOM' }, // all medicines and vitamins
      C: { racks: 2, shelves: 3, capacity: 500, storage: 'ROOM' },
      D: { racks: 2, shelves: 2, capacity: 250, storage: 'ROOM' },
      K: { racks: 1, shelves: 3, capacity: 150, storage: 'COLD' },
    },
  },
];

/** The aisle a kind of goods uses in a warehouse (the branch keeps Rx medicines in A too). */
const zoneIn = (wh: number, zone: Zone): Zone => (WAREHOUSES[wh]!.zones[zone] ? zone : 'A');

const pad = (n: number) => String(n).padStart(2, '0');

const cellDefs = WAREHOUSES.flatMap((w, wh) =>
  (Object.keys(w.zones) as Zone[]).flatMap((zone) => {
    const { racks, shelves, capacity, storage } = w.zones[zone]!;
    return Array.from({ length: racks * shelves }, (_, i) => ({
      wh,
      zone,
      code: `${zone}-${pad(Math.floor(i / shelves) + 1)}-${pad((i % shelves) + 1)}`,
      capacity,
      storage,
    }));
  }),
);

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

type Attrs = Record<string, string | number>;
type ProductDef = {
  /** Seed-only key: the lot numbers' letters come from it. The SKU is an article code (skuOf). */
  key: string;
  name: string;
  nameUk: string;
  category: Category;
  zone: Zone;
  rx?: boolean;
  uom?: UnitOfMeasure;
  /** Typical delivery size and order (pick) size, in packs or pieces. */
  lot: [number, number];
  pickSize: [number, number];
  /** Shelf life on arrival, in months. */
  life: [number, number];
  /** Purchase price per pack/piece, UAH. */
  price: [number, number];
  variants: Attrs[];
};

const tabs = (strength: string, packs: number[], form = 'tablets') =>
  packs.map((pack) => ({ strength, form, pack }));

const CATALOGUE: ProductDef[] = [
  // --- Zone A: over-the-counter medicines ---
  {
    key: 'PARACETAMOL',
    nameUk: 'Парацетамол',
    name: 'Paracetamol',
    category: 'MEDICINES',
    zone: 'A',
    lot: [300, 700],
    pickSize: [10, 60],
    life: [24, 36],
    price: [9, 22],
    variants: [
      ...tabs('500 mg', [10, 20]),
      { strength: '120 mg/5 ml', form: 'syrup', volume: '100 ml' },
    ],
  },
  {
    key: 'NUROFEN',
    nameUk: 'Нурофен (ібупрофен)',
    name: 'Nurofen (ibuprofen)',
    category: 'MEDICINES',
    zone: 'A',
    lot: [150, 400],
    pickSize: [6, 40],
    life: [24, 36],
    price: [95, 210],
    variants: [
      ...tabs('200 mg', [12, 24], 'coated tablets'),
      { strength: '100 mg/5 ml', form: 'suspension for children', volume: '100 ml' },
    ],
  },
  {
    key: 'CITRAMON',
    nameUk: 'Цитрамон',
    name: 'Citramon',
    category: 'MEDICINES',
    zone: 'A',
    lot: [300, 800],
    pickSize: [20, 80],
    life: [24, 36],
    price: [8, 14],
    variants: [{ form: 'tablets', pack: 10 }],
  },
  {
    key: 'NO-SPA',
    nameUk: 'Но-шпа (дротаверин)',
    name: 'No-Spa (drotaverine)',
    category: 'MEDICINES',
    zone: 'A',
    lot: [150, 400],
    pickSize: [5, 30],
    life: [36, 48],
    price: [95, 290],
    variants: tabs('40 mg', [24, 64]),
  },
  {
    key: 'ANALGIN',
    nameUk: 'Анальгін (метамізол)',
    name: 'Analgin (metamizole)',
    category: 'MEDICINES',
    zone: 'A',
    lot: [200, 600],
    pickSize: [10, 50],
    life: [36, 48],
    price: [14, 24],
    variants: tabs('500 mg', [10]),
  },
  {
    key: 'ASPIRIN-CARDIO',
    nameUk: 'Аспірин Кардіо',
    name: 'Aspirin Cardio',
    category: 'MEDICINES',
    zone: 'A',
    lot: [100, 300],
    pickSize: [5, 30],
    life: [36, 48],
    price: [110, 210],
    variants: tabs('100 mg', [28, 56], 'enteric tablets'),
  },
  {
    key: 'VALIDOL',
    nameUk: 'Валідол',
    name: 'Validol',
    category: 'MEDICINES',
    zone: 'A',
    lot: [200, 500],
    pickSize: [10, 40],
    life: [24, 36],
    price: [12, 20],
    variants: [{ strength: '60 mg', form: 'sublingual tablets', pack: 10 }],
  },
  {
    key: 'CORVALOL',
    nameUk: 'Корвалол',
    name: 'Corvalol',
    category: 'MEDICINES',
    zone: 'A',
    lot: [150, 400],
    pickSize: [10, 40],
    life: [24, 30],
    price: [18, 35],
    variants: [
      { form: 'oral drops', volume: '25 ml' },
      { form: 'oral drops', volume: '50 ml' },
    ],
  },
  {
    key: 'LORATADINE',
    nameUk: 'Лоратадин',
    name: 'Loratadine',
    category: 'MEDICINES',
    zone: 'A',
    lot: [150, 400],
    pickSize: [5, 30],
    life: [24, 36],
    price: [25, 45],
    variants: tabs('10 mg', [10, 30]),
  },
  {
    key: 'SMECTA',
    nameUk: 'Смекта (діосмектит)',
    name: 'Smecta (diosmectite)',
    category: 'MEDICINES',
    zone: 'A',
    lot: [100, 300],
    pickSize: [5, 25],
    life: [36, 36],
    price: [140, 380],
    variants: [
      { strength: '3 g', form: 'sachets', pack: 10 },
      { strength: '3 g', form: 'sachets', pack: 30 },
    ],
  },
  {
    key: 'ENTEROSGEL',
    nameUk: 'Ентеросгель',
    name: 'Enterosgel',
    category: 'MEDICINES',
    zone: 'A',
    lot: [80, 200],
    pickSize: [4, 20],
    life: [24, 36],
    price: [260, 420],
    variants: [{ form: 'oral paste', weight: '225 g' }],
  },
  {
    key: 'MEZYM',
    nameUk: 'Мезим форте (панкреатин)',
    name: 'Mezym forte (pancreatin)',
    category: 'MEDICINES',
    zone: 'A',
    lot: [150, 400],
    pickSize: [5, 30],
    life: [24, 36],
    price: [65, 230],
    variants: tabs('10 000 units', [20, 80], 'coated tablets'),
  },
  {
    key: 'LINEX',
    nameUk: 'Лінекс',
    name: 'Linex',
    category: 'MEDICINES',
    zone: 'A',
    lot: [100, 250],
    pickSize: [4, 20],
    life: [18, 24],
    price: [190, 360],
    variants: [
      { form: 'capsules', pack: 16 },
      { form: 'capsules', pack: 32 },
    ],
  },
  {
    key: 'ACC',
    nameUk: 'АЦЦ (ацетилцистеїн)',
    name: 'ACC (acetylcysteine)',
    category: 'MEDICINES',
    zone: 'A',
    lot: [100, 300],
    pickSize: [5, 25],
    life: [24, 36],
    price: [150, 260],
    variants: [
      { strength: '200 mg', form: 'effervescent tablets', pack: 20 },
      { strength: '600 mg', form: 'effervescent tablets', pack: 10 },
    ],
  },
  {
    key: 'AMBROXOL',
    nameUk: 'Амброксол',
    name: 'Ambroxol',
    category: 'MEDICINES',
    zone: 'A',
    lot: [120, 300],
    pickSize: [5, 25],
    life: [24, 36],
    price: [45, 80],
    variants: [{ strength: '15 mg/5 ml', form: 'syrup', volume: '100 ml' }, ...tabs('30 mg', [20])],
  },
  {
    key: 'ACTIVATED-CHARCOAL',
    nameUk: 'Вугілля активоване',
    name: 'Activated charcoal',
    category: 'MEDICINES',
    zone: 'A',
    lot: [300, 800],
    pickSize: [20, 80],
    life: [36, 48],
    price: [5, 9],
    variants: tabs('250 mg', [10]),
  },
  {
    key: 'DICLOFENAC-GEL',
    nameUk: 'Диклофенак гель 1%',
    name: 'Diclofenac gel 1%',
    category: 'MEDICINES',
    zone: 'A',
    lot: [100, 300],
    pickSize: [5, 25],
    life: [24, 36],
    price: [45, 85],
    variants: [
      { form: 'gel', weight: '40 g' },
      { form: 'gel', weight: '100 g' },
    ],
  },

  // --- Zone B: prescription medicines and vitamins ---
  {
    key: 'AMOXICILLIN',
    nameUk: 'Амоксицилін',
    name: 'Amoxicillin',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [100, 300],
    pickSize: [5, 25],
    life: [24, 36],
    price: [70, 140],
    variants: [{ strength: '500 mg', form: 'capsules', pack: 16 }],
  },
  {
    key: 'AUGMENTIN',
    nameUk: 'Аугментин (амоксицилін/клавуланат)',
    name: 'Augmentin (amoxicillin/clavulanate)',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [80, 200],
    pickSize: [4, 20],
    life: [24, 24],
    price: [250, 330],
    variants: tabs('875/125 mg', [14], 'coated tablets'),
  },
  {
    key: 'AZITHROMYCIN',
    nameUk: 'Азитроміцин',
    name: 'Azithromycin',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [80, 250],
    pickSize: [4, 20],
    life: [24, 36],
    price: [90, 180],
    variants: tabs('500 mg', [3]),
  },
  {
    key: 'CIPROFLOXACIN',
    nameUk: 'Ципрофлоксацин',
    name: 'Ciprofloxacin',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [80, 200],
    pickSize: [4, 20],
    life: [36, 48],
    price: [40, 75],
    variants: tabs('500 mg', [10], 'coated tablets'),
  },
  {
    key: 'METFORMIN',
    nameUk: 'Метформін',
    name: 'Metformin',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [150, 400],
    pickSize: [10, 40],
    life: [36, 48],
    price: [65, 140],
    variants: [...tabs('850 mg', [60]), ...tabs('1000 mg', [60])],
  },
  {
    key: 'BISOPROLOL',
    nameUk: 'Бісопролол',
    name: 'Bisoprolol',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [150, 400],
    pickSize: [10, 40],
    life: [36, 48],
    price: [55, 120],
    variants: [...tabs('5 mg', [30]), ...tabs('10 mg', [30])],
  },
  {
    key: 'AMLODIPINE',
    nameUk: 'Амлодипін',
    name: 'Amlodipine',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [150, 400],
    pickSize: [10, 40],
    life: [36, 48],
    price: [40, 95],
    variants: [...tabs('5 mg', [30]), ...tabs('10 mg', [30])],
  },
  {
    key: 'ATORVASTATIN',
    nameUk: 'Аторвастатин',
    name: 'Atorvastatin',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [120, 350],
    pickSize: [10, 40],
    life: [24, 36],
    price: [85, 240],
    variants: [...tabs('20 mg', [30], 'coated tablets'), ...tabs('40 mg', [30], 'coated tablets')],
  },
  {
    key: 'L-THYROXIN',
    nameUk: 'L-тироксин (левотироксин)',
    name: 'L-Thyroxin (levothyroxine)',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [100, 300],
    pickSize: [5, 30],
    life: [24, 36],
    price: [60, 110],
    variants: [...tabs('50 mcg', [50]), ...tabs('100 mcg', [50])],
  },
  {
    key: 'OMEPRAZOLE',
    nameUk: 'Омепразол',
    name: 'Omeprazole',
    category: 'MEDICINES',
    zone: 'B',
    rx: true,
    lot: [150, 400],
    pickSize: [10, 40],
    life: [24, 36],
    price: [35, 90],
    variants: [{ strength: '20 mg', form: 'capsules', pack: 30 }],
  },
  {
    key: 'VIT-D3',
    nameUk: 'Вітамін D3',
    name: 'Vitamin D3',
    category: 'VITAMINS',
    zone: 'B',
    lot: [100, 300],
    pickSize: [5, 30],
    life: [24, 36],
    price: [140, 380],
    variants: [
      { strength: '15 000 IU/ml', form: 'oral drops', volume: '10 ml' },
      { strength: '2000 IU', form: 'tablets', pack: 60 },
    ],
  },
  {
    key: 'MAGNE-B6',
    nameUk: 'Магне-B6',
    name: 'Magne-B6',
    category: 'VITAMINS',
    zone: 'B',
    lot: [100, 300],
    pickSize: [5, 25],
    life: [24, 36],
    price: [230, 420],
    variants: [{ form: 'coated tablets', pack: 50 }],
  },
  {
    key: 'OMEGA-3',
    nameUk: "Омега-3, риб'ячий жир",
    name: 'Omega-3 fish oil',
    category: 'VITAMINS',
    zone: 'B',
    lot: [80, 250],
    pickSize: [4, 20],
    life: [18, 24],
    price: [180, 450],
    variants: [
      { strength: '1000 mg', form: 'capsules', pack: 60 },
      { strength: '1000 mg', form: 'capsules', pack: 120 },
    ],
  },
  {
    key: 'VIT-C',
    nameUk: 'Вітамін C',
    name: 'Vitamin C',
    category: 'VITAMINS',
    zone: 'B',
    lot: [150, 400],
    pickSize: [10, 40],
    life: [24, 24],
    price: [45, 120],
    variants: [{ strength: '500 mg', form: 'effervescent tablets', pack: 20 }],
  },
  {
    key: 'SUPRADYN',
    nameUk: 'Супрадин',
    name: 'Supradyn',
    category: 'VITAMINS',
    zone: 'B',
    lot: [60, 200],
    pickSize: [3, 15],
    life: [24, 36],
    price: [380, 560],
    variants: [
      { form: 'effervescent tablets', pack: 10 },
      { form: 'coated tablets', pack: 30 },
    ],
  },

  // --- Zone C: consumables and antiseptics (bulky, counted by the box) ---
  {
    key: 'SYRINGE',
    nameUk: 'Шприц одноразовий',
    name: 'Syringe, single use',
    category: 'CONSUMABLES',
    zone: 'C',
    uom: 'PCS',
    lot: [500, 1000],
    pickSize: [50, 200],
    life: [60, 60],
    price: [2, 5],
    variants: [{ volume: '2 ml' }, { volume: '5 ml' }, { volume: '10 ml' }],
  },
  {
    key: 'GLOVES-NITRILE',
    nameUk: 'Рукавички оглядові нітрилові',
    name: 'Nitrile examination gloves',
    category: 'CONSUMABLES',
    zone: 'C',
    lot: [80, 200],
    pickSize: [5, 20],
    life: [36, 60],
    price: [190, 320],
    variants: [
      { size: 'M', pack: 100 },
      { size: 'L', pack: 100 },
    ],
  },
  {
    key: 'MASK-3PLY',
    nameUk: 'Маска медична тришарова',
    name: 'Medical face mask, 3-ply',
    category: 'CONSUMABLES',
    zone: 'C',
    lot: [100, 300],
    pickSize: [5, 30],
    life: [36, 60],
    price: [45, 90],
    variants: [{ pack: 50 }],
  },
  {
    key: 'GAUZE-BANDAGE',
    nameUk: 'Бинт марлевий стерильний',
    name: 'Gauze bandage, sterile',
    category: 'CONSUMABLES',
    zone: 'C',
    uom: 'PCS',
    lot: [300, 700],
    pickSize: [20, 80],
    life: [60, 60],
    price: [12, 25],
    variants: [{ size: '5 m × 10 cm' }, { size: '7 m × 14 cm' }],
  },
  {
    key: 'IV-CATHETER',
    nameUk: 'Канюля внутрішньовенна',
    name: 'IV cannula',
    category: 'CONSUMABLES',
    zone: 'C',
    uom: 'PCS',
    lot: [300, 600],
    pickSize: [20, 100],
    life: [60, 60],
    price: [9, 18],
    variants: [{ gauge: '20G' }, { gauge: '22G' }],
  },
  {
    key: 'CHLORHEXIDINE',
    nameUk: 'Хлоргексидин 0,05%',
    name: 'Chlorhexidine 0.05%',
    category: 'ANTISEPTICS',
    zone: 'C',
    lot: [200, 500],
    pickSize: [10, 60],
    life: [24, 36],
    price: [16, 45],
    variants: [{ volume: '100 ml' }, { volume: '500 ml' }],
  },
  {
    key: 'HYDROGEN-PEROXIDE',
    nameUk: 'Перекис водню 3%',
    name: 'Hydrogen peroxide 3%',
    category: 'ANTISEPTICS',
    zone: 'C',
    lot: [200, 500],
    pickSize: [10, 60],
    life: [24, 24],
    price: [10, 16],
    variants: [{ volume: '100 ml' }],
  },
  {
    key: 'ETHANOL-70',
    nameUk: 'Спирт етиловий 70%',
    name: 'Ethyl alcohol 70%',
    category: 'ANTISEPTICS',
    zone: 'C',
    lot: [150, 400],
    pickSize: [10, 50],
    life: [60, 60],
    price: [28, 50],
    variants: [{ volume: '100 ml' }],
  },
  {
    key: 'IODINE',
    nameUk: 'Йоду розчин 5%',
    name: 'Iodine solution 5%',
    category: 'ANTISEPTICS',
    zone: 'C',
    lot: [200, 500],
    pickSize: [10, 50],
    life: [36, 60],
    price: [12, 22],
    variants: [{ volume: '20 ml' }],
  },
  {
    key: 'SANITIZER',
    nameUk: 'Антисептичний гель для рук',
    name: 'Hand sanitizer gel',
    category: 'ANTISEPTICS',
    zone: 'C',
    lot: [100, 300],
    pickSize: [5, 30],
    life: [24, 36],
    price: [60, 140],
    variants: [{ volume: '100 ml' }, { volume: '500 ml' }],
  },
  {
    key: 'COTTON-PADS',
    nameUk: 'Ватні диски',
    name: 'Cotton pads',
    category: 'HYGIENE',
    zone: 'C',
    lot: [150, 400],
    pickSize: [10, 40],
    life: [60, 60],
    price: [25, 45],
    variants: [{ pack: 120 }],
  },
  {
    key: 'COTTON-WOOL',
    nameUk: 'Вата медична стерильна',
    name: 'Cotton wool, sterile',
    category: 'HYGIENE',
    zone: 'C',
    lot: [150, 400],
    pickSize: [10, 40],
    life: [60, 60],
    price: [30, 55],
    variants: [{ weight: '100 g' }],
  },

  // --- Zone D: devices and tests, mother & baby, dermocosmetics, orthopedics ---
  {
    key: 'ACCU-CHEK-STRIPS',
    nameUk: 'Тест-смужки Акку-Чек Актив',
    name: 'Accu-Chek Active test strips',
    category: 'DIAGNOSTICS',
    zone: 'D',
    lot: [40, 120],
    pickSize: [2, 15],
    life: [12, 18],
    price: [560, 720],
    variants: [{ pack: 50 }],
  },
  {
    key: 'THERMOMETER',
    nameUk: 'Термометр електронний',
    name: 'Digital thermometer',
    category: 'DIAGNOSTICS',
    zone: 'D',
    uom: 'PCS',
    lot: [40, 120],
    pickSize: [2, 10],
    life: [60, 60],
    price: [110, 220],
    variants: [{ tip: 'rigid' }, { tip: 'flexible' }],
  },
  {
    key: 'OMRON-M2',
    nameUk: 'Тонометр Omron M2',
    name: 'Omron M2 blood pressure monitor',
    category: 'DIAGNOSTICS',
    zone: 'D',
    uom: 'PCS',
    lot: [10, 30],
    pickSize: [1, 4],
    life: [60, 60],
    price: [1300, 1650],
    variants: [{ cuff: '22–32 cm' }],
  },
  {
    key: 'PREGNANCY-TEST',
    nameUk: 'Тест на вагітність',
    name: 'Pregnancy test',
    category: 'DIAGNOSTICS',
    zone: 'D',
    uom: 'PCS',
    lot: [100, 300],
    pickSize: [5, 30],
    life: [18, 24],
    price: [25, 70],
    variants: [{ format: 'strip' }, { format: 'midstream' }],
  },
  {
    key: 'COVID-AG-TEST',
    nameUk: 'Експрес-тест на антиген COVID-19',
    name: 'COVID-19 rapid antigen test',
    category: 'DIAGNOSTICS',
    zone: 'D',
    uom: 'PCS',
    lot: [60, 200],
    pickSize: [5, 25],
    life: [12, 18],
    price: [55, 110],
    variants: [{ sample: 'nasal swab' }],
  },
  {
    key: 'NAN-1',
    nameUk: 'Дитяча суміш NAN Optipro 1',
    name: 'NAN Optipro 1 infant formula',
    category: 'MOTHER_BABY',
    zone: 'D',
    lot: [40, 120],
    pickSize: [2, 12],
    life: [12, 18],
    price: [430, 560],
    variants: [{ weight: '400 g' }, { weight: '800 g' }],
  },
  {
    key: 'PAMPERS-ACTIVE',
    nameUk: 'Підгузки Pampers Active Baby',
    name: 'Pampers Active Baby diapers',
    category: 'MOTHER_BABY',
    zone: 'D',
    lot: [30, 80],
    pickSize: [2, 8],
    life: [36, 60],
    price: [480, 680],
    variants: [
      { size: 3, pack: 66 },
      { size: 4, pack: 58 },
    ],
  },
  {
    key: 'BEPANTHEN',
    nameUk: 'Бепантен мазь',
    name: 'Bepanthen ointment',
    category: 'MOTHER_BABY',
    zone: 'D',
    lot: [60, 200],
    pickSize: [3, 15],
    life: [24, 36],
    price: [180, 320],
    variants: [
      { strength: '5%', weight: '30 g' },
      { strength: '5%', weight: '100 g' },
    ],
  },
  {
    key: 'CICAPLAST-B5',
    nameUk: 'Бальзам La Roche-Posay Cicaplast B5',
    name: 'La Roche-Posay Cicaplast Baume B5',
    category: 'DERMOCOSMETICS',
    zone: 'D',
    lot: [30, 90],
    pickSize: [2, 8],
    life: [24, 36],
    price: [420, 640],
    variants: [{ volume: '40 ml' }, { volume: '100 ml' }],
  },
  {
    key: 'SENSIBIO-H2O',
    nameUk: 'Міцелярна вода Bioderma Sensibio H2O',
    name: 'Bioderma Sensibio H2O micellar water',
    category: 'DERMOCOSMETICS',
    zone: 'D',
    lot: [30, 90],
    pickSize: [2, 8],
    life: [24, 36],
    price: [380, 720],
    variants: [{ volume: '250 ml' }, { volume: '500 ml' }],
  },
  {
    key: 'PANTHENOL-SPRAY',
    nameUk: 'Пантенол спрей',
    name: 'Panthenol spray',
    category: 'DERMOCOSMETICS',
    zone: 'D',
    lot: [60, 160],
    pickSize: [3, 15],
    life: [24, 36],
    price: [150, 230],
    variants: [{ strength: '5%', weight: '130 g' }],
  },
  {
    key: 'KNEE-SUPPORT',
    nameUk: 'Бандаж колінний еластичний',
    name: 'Elastic knee support',
    category: 'ORTHOPEDICS',
    zone: 'D',
    uom: 'PCS',
    lot: [20, 60],
    pickSize: [1, 5],
    life: [60, 60],
    price: [260, 420],
    variants: [{ size: 'M' }, { size: 'L' }],
  },
  {
    key: 'COMPRESSION-STOCKINGS',
    nameUk: 'Панчохи компресійні, 1 клас',
    name: 'Compression stockings, class 1',
    category: 'ORTHOPEDICS',
    zone: 'D',
    uom: 'PCS',
    lot: [20, 60],
    pickSize: [1, 5],
    life: [60, 60],
    price: [650, 950],
    variants: [{ size: 2 }, { size: 3 }, { size: 4 }],
  },
  {
    key: 'ELASTIC-BANDAGE',
    nameUk: 'Бинт еластичний',
    name: 'Elastic bandage',
    category: 'ORTHOPEDICS',
    zone: 'D',
    uom: 'PCS',
    lot: [60, 160],
    pickSize: [3, 15],
    life: [60, 60],
    price: [45, 90],
    variants: [{ size: '1.5 m × 8 cm' }, { size: '3 m × 10 cm' }],
  },

  // --- Zone K: cold chain, 2–8 °C ---
  {
    key: 'INSULIN-GLARGINE',
    nameUk: 'Інсулін гларгін',
    name: 'Insulin glargine',
    category: 'MEDICINES',
    zone: 'K',
    rx: true,
    lot: [30, 90],
    pickSize: [2, 10],
    life: [18, 30],
    price: [1500, 2100],
    variants: [{ strength: '100 U/ml', form: 'pre-filled pens', pack: '5 × 3 ml' }],
  },
  {
    key: 'INSULIN-ASPART',
    nameUk: 'Інсулін аспарт',
    name: 'Insulin aspart',
    category: 'MEDICINES',
    zone: 'K',
    rx: true,
    lot: [30, 90],
    pickSize: [2, 10],
    life: [18, 30],
    price: [1100, 1600],
    variants: [{ strength: '100 U/ml', form: 'pre-filled pens', pack: '5 × 3 ml' }],
  },
  {
    key: 'VAXIGRIP-TETRA',
    nameUk: 'Ваксігрип Тетра (вакцина від грипу)',
    name: 'Vaxigrip Tetra (influenza vaccine)',
    category: 'MEDICINES',
    zone: 'K',
    rx: true,
    uom: 'PCS',
    lot: [40, 120],
    pickSize: [2, 15],
    life: [8, 12],
    price: [420, 560],
    variants: [{ dose: '0.5 ml', form: 'pre-filled syringe' }],
  },
  {
    key: 'VIFERON',
    nameUk: 'Віферон (інтерферон альфа-2b)',
    name: 'Viferon (interferon alfa-2b)',
    category: 'MEDICINES',
    zone: 'K',
    lot: [40, 120],
    pickSize: [2, 12],
    life: [18, 24],
    price: [260, 420],
    variants: [
      { strength: '150 000 IU', form: 'suppositories', pack: 10 },
      { strength: '500 000 IU', form: 'suppositories', pack: 10 },
    ],
  },
  {
    key: 'LACTOBACTERIN',
    nameUk: 'Лактобактерин',
    name: 'Lactobacterin',
    category: 'MEDICINES',
    zone: 'K',
    lot: [50, 150],
    pickSize: [3, 15],
    life: [12, 12],
    price: [70, 120],
    variants: [{ form: 'lyophilisate', pack: '10 vials' }],
  },
];

/**
 * Registration certificates in the State Register of Medicines, per variant
 * (same order as `variants`; null = not linked). Chosen by hand: one brand
 * has many registrations (forms, strengths, manufacturers). Some products
 * show the register checks on purpose: ethanol 70% and the vitamin D3 drops
 * are prescription-only in the register, Corvalol depends on the pack, and
 * the amoxicillin registration has ended.
 */
const REGISTRATIONS: Record<string, (string | null)[]> = {
  PARACETAMOL: ['UA/4369/01/03', 'UA/4369/01/03', 'UA/11525/01/01'],
  NUROFEN: ['UA/6313/02/02', 'UA/6313/02/02', 'UA/8233/01/01'],
  CITRAMON: ['UA/6550/01/01'],
  'NO-SPA': ['UA/0391/01/02', 'UA/0391/01/02'],
  ANALGIN: ['UA/8299/01/01'],
  'ASPIRIN-CARDIO': ['UA/7802/01/01', 'UA/7802/01/01'],
  VALIDOL: ['UA/2993/01/01'],
  CORVALOL: ['UA/2554/01/01', 'UA/2554/01/01'],
  LORATADINE: ['UA/5404/01/01', 'UA/5404/01/01'],
  SMECTA: ['UA/10103/01/01', 'UA/10103/01/01'],
  ENTEROSGEL: ['UA/4415/02/01'],
  MEZYM: ['UA/7977/01/01', 'UA/7977/01/01'],
  LINEX: ['UA/14267/01/01', 'UA/14267/01/01'],
  ACC: ['UA/8272/01/02', 'UA/6568/01/01'],
  AMBROXOL: ['UA/8134/01/01', 'UA/0438/01/01'],
  'ACTIVATED-CHARCOAL': ['UA/9148/01/01'],
  'DICLOFENAC-GEL': ['UA/0708/02/01', 'UA/0708/02/01'],
  AMOXICILLIN: ['UA/18798/01/02'],
  AUGMENTIN: ['UA/0987/02/01'],
  AZITHROMYCIN: ['UA/0137/02/01'],
  CIPROFLOXACIN: ['UA/8660/01/02'],
  METFORMIN: ['UA/15739/01/02', 'UA/15739/01/03'],
  BISOPROLOL: ['UA/14025/01/02', 'UA/14025/01/03'],
  AMLODIPINE: ['UA/1427/01/01', 'UA/1427/01/02'],
  ATORVASTATIN: ['UA/16377/01/02', 'UA/16377/01/03'],
  'L-THYROXIN': ['UA/2551/01/02', 'UA/2551/01/03'],
  OMEPRAZOLE: ['UA/0966/01/01'],
  'VIT-D3': ['UA/16441/01/01', null],
  'MAGNE-B6': ['UA/5476/02/01'],
  CHLORHEXIDINE: ['UA/14616/01/01', 'UA/14616/01/01'],
  'HYDROGEN-PEROXIDE': ['UA/15006/01/01'],
  'ETHANOL-70': ['UA/17310/01/01'],
  IODINE: ['UA/3043/01/01'],
  BEPANTHEN: ['UA/4157/02/01', 'UA/4157/02/01'],
  'PANTHENOL-SPRAY': ['UA/15317/01/01'],
  'INSULIN-GLARGINE': ['UA/8106/01/01'],
  'INSULIN-ASPART': ['UA/4863/01/01'],
  'VAXIGRIP-TETRA': ['UA/16141/01/01'],
};

const REGISTER = readRegisterFileSync();
/** Lots never keep longer than the registered shelf life (the receipt editor checks it). */
const lifeCap = (() => {
  const months = new Map(REGISTER.rows.map((r) => [r.regNumber, r.shelfLifeMonths]));
  const cap = new Map<string, number>();
  for (const [key, regs] of Object.entries(REGISTRATIONS)) {
    const lives = regs.flatMap((n) => (n && months.get(n) ? [months.get(n)!] : []));
    if (lives.length) cap.set(key, Math.min(...lives));
  }
  return cap;
})();

/** Article codes as a distributor numbers them: category prefix + a number within it (MED-101). */
const SKU_PREFIX: Record<Category, string> = {
  MEDICINES: 'MED',
  VITAMINS: 'VIT',
  CONSUMABLES: 'CON',
  ANTISEPTICS: 'ANT',
  DIAGNOSTICS: 'DIA',
  HYGIENE: 'HYG',
  MOTHER_BABY: 'BAB',
  DERMOCOSMETICS: 'DER',
  ORTHOPEDICS: 'ORT',
};
const skuOf = new Map<string, string>();
{
  const next = new Map<Category, number>();
  for (const p of CATALOGUE) {
    const n = (next.get(p.category) ?? 100) + 1;
    next.set(p.category, n);
    skuOf.set(p.key, `${SKU_PREFIX[p.category]}-${n}`);
  }
}

// ---------------------------------------------------------------------------
// Stock history simulation, per lot
// ---------------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
const today = new Date();
today.setHours(0, 0, 0, 0);
/** A working-hours timestamp `daysAgo` days back. */
const at = (daysAgo: number) =>
  new Date(today.getTime() - daysAgo * DAY + int(8, 17) * 3600_000 + int(0, 59) * 60_000);
/** A calendar date `days` from today in Kyiv (UTC midnight, as @db.Date stores it). */
const dateIn = (days: number) => new Date(kyivToday().getTime() + days * DAY);

type Reason =
  'RECEIPT' | 'RECEIPT_REVERSAL' | 'PICK' | 'MOVE' | 'ADJUST' | 'TRANSFER_OUT' | 'TRANSFER_IN';
type SimMovement = {
  delta: number;
  reason: Reason;
  daysAgo: number;
  doc?: number;
  /** Shared by the two halves of a MOVE. */
  batch?: number;
  /** The transfer document (TRANSFER_OUT / TRANSFER_IN). */
  transfer?: number;
  note?: string;
};
let moveBatches = 0;

/** A manufacturer's lot: `expiresIn` is days from today (negative = expired). */
type SimLot = { variantKey: number; number: string; expiresIn: number };
type SimUnit = {
  variantKey: number;
  lotIdx: number;
  cellIdx: number;
  qty: number;
  moves: SimMovement[];
};

const fill = cellDefs.map(() => 0);
const lots: SimLot[] = [];
const units: SimUnit[] = [];

/** Lot numbers as manufacturers print them: letters, year+month of production, a serial. */
let lotSerial = 0;
function lotNumber(sku: string, daysAgo: number) {
  const letters = sku.replace(/[^A-Z]/g, '').slice(0, 2);
  const made = new Date(today.getTime() - (daysAgo + int(30, 150)) * DAY);
  const serial = 100 + ((lotSerial++ * 37) % 900);
  return `${letters}${String(made.getFullYear()).slice(2)}${pad(made.getMonth() + 1)}${serial}`;
}
function newLot(variantKey: number, sku: string, daysAgo: number, expiresIn: number) {
  lots.push({ variantKey, number: lotNumber(sku, daysAgo), expiresIn });
  return lots.length - 1;
}

/** A cell in warehouse `wh` for goods of `zone` with room for at least a quarter of `wanted`. */
function placeReceipt(wh: number, zone: Zone, wanted: number, exclude?: number) {
  const aisle = zoneIn(wh, zone);
  const candidates = cellDefs
    .map((c, i) => ({ c, i }))
    .filter(
      ({ c, i }) =>
        c.wh === wh &&
        c.zone === aisle &&
        i !== exclude &&
        c.capacity - (fill[i] ?? 0) >= wanted / 4,
    );
  if (candidates.length === 0) return null;
  const { c, i } = pick(candidates);
  const qty = Math.min(wanted, c.capacity - (fill[i] ?? 0));
  return { cellIdx: i, qty };
}

function book(u: SimUnit, delta: number, reason: Reason, daysAgo: number) {
  u.qty += delta;
  fill[u.cellIdx] = (fill[u.cellIdx] ?? 0) + delta;
  u.moves.push({ delta, reason, daysAgo });
}

/** Remaining shelf life of a fresh delivery, in days. */
const freshLife = (p: ProductDef) =>
  Math.min(int(...p.life), lifeCap.get(p.key) ?? Infinity) * 30 - int(0, 60);

const variantProduct: ProductDef[] = [];
for (const [wh, warehouse] of WAREHOUSES.entries()) {
  let variantKey = 0;
  const scaled = ([min, max]: [number, number]): [number, number] => [
    Math.max(1, Math.round(min * warehouse.scale)),
    Math.max(1, Math.round(max * warehouse.scale)),
  ];
  for (const product of CATALOGUE) {
    for (let v = 0; v < product.variants.length; v++, variantKey++) {
      variantProduct[variantKey] = product;
      if (wh > 0 && !chance(warehouse.share)) continue;
      const lotSize = scaled(product.lot);
      const pickSize = scaled(product.pickSize);
      const placed = placeReceipt(wh, product.zone, int(...lotSize));
      if (!placed) continue;

      // A few lots are about to expire, and a few already have (slow movers
      // nobody picked in time): the dashboard's expiry list needs them.
      const start = int(60, 90);
      const fate = chance(0.05) ? 'expired' : chance(0.12) ? 'soon' : 'normal';
      const firstExpiry =
        fate === 'expired'
          ? -int(3, 30)
          : fate === 'soon'
            ? int(10, 85)
            : Math.max(150, freshLife(product) - start);
      const first: SimUnit = {
        variantKey,
        lotIdx: newLot(variantKey, product.key, start, firstExpiry),
        cellIdx: placed.cellIdx,
        qty: 0,
        moves: [],
      };
      units.push(first);
      book(first, placed.qty, 'RECEIPT', start);
      const mine = [first];

      /** FEFO: the unit whose lot expires first, among lots not expired on that day. */
      const fefo = (day: number) =>
        mine
          .filter((u) => u.qty > 0 && lots[u.lotIdx]!.expiresIn >= -day)
          .sort((a, b) => lots[a.lotIdx]!.expiresIn - lots[b.lotIdx]!.expiresIn)[0];

      // Events up to yesterday, spread evenly, so recent weeks are as busy as older ones.
      const days = Array.from({ length: int(3, 8) }, () => int(1, start - 1)).sort((a, b) => b - a);
      const expiredAgo = -firstExpiry;
      let day = start;
      for (const eventDay of days) {
        day = eventDay;
        // A slow mover: nothing happened to it until its first lot expired.
        if (fate === 'expired' && eventDay >= expiredAgo) continue;
        const current = fefo(day);
        const sellable = mine
          .filter((u) => lots[u.lotIdx]!.expiresIn >= -day)
          .reduce((s, u) => s + u.qty, 0);

        if (!current || (chance(0.2) && sellable < placed.qty / 2)) {
          // Restock: a new lot, into the current cell if it fits, else another one.
          const wanted = int(...lotSize);
          const near = current ?? first;
          const room = cellDefs[near.cellIdx]!.capacity - (fill[near.cellIdx] ?? 0);
          const target =
            room >= wanted
              ? { cellIdx: near.cellIdx, qty: wanted }
              : placeReceipt(wh, product.zone, wanted);
          if (!target) continue;
          const unit: SimUnit = {
            variantKey,
            lotIdx: newLot(variantKey, product.key, day, freshLife(product) - day),
            cellIdx: target.cellIdx,
            qty: 0,
            moves: [],
          };
          units.push(unit);
          mine.push(unit);
          book(unit, target.qty, 'RECEIPT', day);
        } else if (chance(0.1)) {
          const delta = chance(0.6) ? -int(1, 4) : int(1, 2);
          if (current.qty + delta >= 0) book(current, delta, 'ADJUST', day);
        } else {
          const qty = Math.min(int(...pickSize), current.qty);
          if (qty > 0) book(current, -qty, 'PICK', day);
        }
      }

      // Some stock gets split across two cells: a MOVE is two movements at once.
      const biggest = [...mine].sort((a, b) => b.qty - a.qty)[0]!;
      if (chance(0.15) && biggest.qty > 20 && day > 1) {
        const target = placeReceipt(wh, product.zone, Math.floor(biggest.qty / 3), biggest.cellIdx);
        if (target) {
          const second: SimUnit = {
            variantKey,
            lotIdx: biggest.lotIdx,
            cellIdx: target.cellIdx,
            qty: 0,
            moves: [],
          };
          units.push(second);
          const moveDay = int(1, day - 1);
          book(biggest, -target.qty, 'MOVE', moveDay);
          book(second, target.qty, 'MOVE', moveDay);
          biggest.moves.at(-1)!.batch = second.moves.at(-1)!.batch = moveBatches++;
        }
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
  nameUk: string;
  contact: string;
  currency: Currency;
  prefix: string;
  zones: Zone[];
};
// Fictional companies: no real distributor's name.
const SUPPLIERS: SupplierDef[] = [
  {
    name: 'Arnica Pharm Trade',
    nameUk: 'Арніка Фарм Трейд',
    contact: 'orders@arnica-pharm.example',
    currency: 'UAH',
    prefix: 'APT',
    zones: ['A', 'B'],
  },
  {
    name: 'Polissia Pharma Distribution',
    nameUk: 'Полісся Фарма Дистрибуція',
    contact: '+380 44 000 0000',
    currency: 'UAH',
    prefix: 'PPD',
    zones: ['A', 'B', 'K'],
  },
  {
    name: 'EuroMed Import',
    nameUk: 'ЄвроМед Імпорт',
    contact: 'supply@euromed-import.example',
    currency: 'EUR',
    prefix: 'EMI',
    zones: ['K', 'D'],
  },
  {
    name: 'Kalyna Medical Supply',
    nameUk: 'Калина Медичне Постачання',
    contact: 'kalyna.medical@example.com',
    currency: 'UAH',
    prefix: 'KMS',
    zones: ['C', 'D'],
  },
  {
    name: 'Sterilux Consumables',
    nameUk: 'Стерилюкс Витратні Матеріали',
    contact: 'sales@sterilux.example',
    currency: 'USD',
    prefix: 'STX',
    zones: ['C'],
  },
];

/** Purchase price per pack in UAH, one per variant. */
const uahPrice = variantProduct.map((p) => p.price[0] + rand() * (p.price[1] - p.price[0]));

/** UAH per unit of currency on a given day: a gentle, repeatable wobble. */
const rateOn = (currency: Currency, daysAgo: number) =>
  currency === 'UAH'
    ? 1
    : Number(((currency === 'USD' ? 41.4 : 48.3) + Math.sin(daysAgo / 9) * 0.35).toFixed(4));

/** Price per unit in the document's currency: 4 decimals abroad, 2 in UAH. */
const priceIn = (currency: Currency, uah: number, daysAgo: number) =>
  currency === 'UAH' ? uah.toFixed(2) : (uah / rateOn(currency, daysAgo)).toFixed(4);

type SimLine = {
  unitIdx: number;
  qty: number;
  unitPrice: string;
  /** For draft lines with a lot that doesn't exist yet. */
  newLot?: { number: string; expiresIn: number };
};
type SimDoc = {
  /** The warehouse it delivers to. */
  wh: number;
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
const newDoc = (supplier: number, daysAgo: number, status: SimDoc['status'], wh = 0): SimDoc => {
  const s = SUPPLIERS[supplier]!;
  docSeq[supplier]! += int(3, 40);
  return {
    wh,
    supplier,
    number: `${s.prefix}-${docSeq[supplier]}`,
    daysAgo,
    status,
    lines: [],
    docTotal: '0',
  };
};

// Deliveries arrive weekly: receipts in the same week, warehouse and zone
// share one document, dated on the week's first delivery day.
const byWeek = new Map<
  string,
  { wh: number; zone: Zone; refs: { unitIdx: number; move: SimMovement }[] }
>();
units.forEach((u, unitIdx) => {
  const { wh, zone } = cellDefs[u.cellIdx]!;
  for (const move of u.moves) {
    if (move.reason !== 'RECEIPT') continue;
    const key = `${wh}/${zone}/${Math.ceil(move.daysAgo / 7)}`;
    const group = byWeek.get(key) ?? { wh, zone, refs: [] };
    group.refs.push({ unitIdx, move });
    byWeek.set(key, group);
  }
});
for (const { wh, zone, refs } of [...byWeek.values()]) {
  const day = Math.max(...refs.map((r) => r.move.daysAgo));
  const candidates = SUPPLIERS.map((s, i) => ({ s, i })).filter(({ s }) => s.zones.includes(zone));
  const doc = newDoc(pick(candidates).i, day, 'POSTED', wh);
  const currency = SUPPLIERS[doc.supplier]!.currency;
  for (const { unitIdx, move } of refs) {
    move.daysAgo = day; // the stock arrives when the document is posted
    move.doc = docs.length;
    const uah = uahPrice[units[unitIdx]!.variantKey]!;
    doc.lines.push({ unitIdx, qty: move.delta, unitPrice: priceIn(currency, uah, day) });
  }
  docs.push(doc);
}

const total = (lines: SimLine[]) => centsToString(sumLinesCents(lines));
for (const doc of docs) doc.docTotal = total(doc.lines);

// A cancelled receipt: posted by mistake, reversed the next day (net zero stock).
{
  const unitIdx = units.findIndex(
    (u) =>
      cellDefs[u.cellIdx]!.wh === 0 &&
      cellDefs[u.cellIdx]!.zone === 'A' &&
      u.qty > 0 &&
      lots[u.lotIdx]!.expiresIn > 200,
  );
  const doc = newDoc(0, 40, 'CANCELLED');
  const qty = 100;
  doc.lines.push({
    unitIdx,
    qty,
    unitPrice: priceIn('UAH', uahPrice[units[unitIdx]!.variantKey]!, 40),
  });
  doc.docTotal = total(doc.lines);
  doc.comment = 'Posted twice by mistake - cancelled, see the original document.';
  units[unitIdx]!.moves.push(
    { delta: qty, reason: 'RECEIPT', daysAgo: 40, doc: docs.length },
    { delta: -qty, reason: 'RECEIPT_REVERSAL', daysAgo: 39, doc: docs.length },
  );
  docs.push(doc);
}

// Notes, as people would type them: pharmacy order numbers on picks, reasons
// on adjustments and moves.
{
  let order = int(10200, 10900);
  const down = ['Stocktake: short', 'Damaged packaging', 'Broken in handling'];
  const up = ['Stocktake: found', 'Miscount at receipt corrected', 'Returned by pharmacy'];
  for (const u of units)
    for (const m of u.moves) {
      if (m.reason === 'PICK') m.note = `SO-${(order += int(1, 9))}`;
      else if (m.reason === 'ADJUST') m.note = pick(m.delta < 0 ? down : up);
      else if (m.reason === 'MOVE') m.note = 'Re-slotting';
    }
}

/** A stable UUID per move, so reseeds give identical data. */
const batchUuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

// Two drafts to try in the UI: one ready to post (fresh lots into the
// fridges), one with a typo in its total.
const draftLines = (zone: Zone, count: number, currency: Currency): SimLine[] =>
  units
    .map((u, unitIdx) => ({ u, unitIdx }))
    .filter(
      ({ u }) => cellDefs[u.cellIdx]!.wh === 0 && cellDefs[u.cellIdx]!.zone === zone && u.qty > 0,
    )
    .filter(({ u }, i, all) => all.findIndex((x) => x.u.variantKey === u.variantKey) === i)
    .slice(0, count)
    .map(({ u, unitIdx }) => {
      const p = variantProduct[u.variantKey]!;
      const cell = cellDefs[u.cellIdx]!;
      const room = cell.capacity - (fill[u.cellIdx] ?? 0);
      const expiresIn = freshLife(p);
      return {
        unitIdx,
        qty: Math.max(1, Math.min(int(...p.lot), Math.floor(room / count))),
        unitPrice: priceIn(currency, uahPrice[u.variantKey]!, 0),
        newLot: { number: '', expiresIn },
      };
    });
{
  const ready = newDoc(2, 1, 'DRAFT');
  ready.lines = draftLines('K', 3, 'EUR');
  ready.docTotal = total(ready.lines);
  docs.push(ready);

  const typo = newDoc(0, 0, 'DRAFT');
  typo.lines = draftLines('A', 2, 'UAH');
  typo.docTotal = centsToString(toCents(total(typo.lines)) + 120n);
  typo.comment = 'Check the total against the paper invoice.';
  docs.push(typo);

  // New lot numbers for the drafts: they become lots when the draft is posted.
  for (const line of [...ready.lines, ...typo.lines])
    line.newLot!.number = lotNumber(variantProduct[units[line.unitIdx]!.variantKey]!.key, 0);
}
// ---------------------------------------------------------------------------
// Transfers from Kyiv to the Lviv branch: received ones in the history, one
// in transit, one draft
// ---------------------------------------------------------------------------

type SimTransfer = {
  status: 'DRAFT' | 'SHIPPED' | 'RECEIVED';
  /** Days ago: created / shipped / received. */
  created: number;
  shipped?: number;
  received?: number;
  lines: { from: number; to?: number; qty: number }[];
  comment?: string;
};
const transfers: SimTransfer[] = [];
{
  // Kyiv stock with a long shelf life left, in aisles the branch has room in.
  const sendable = units
    .map((u, i) => ({ u, i }))
    .filter(
      ({ u }) => cellDefs[u.cellIdx]!.wh === 0 && u.qty >= 40 && lots[u.lotIdx]!.expiresIn > 180,
    );
  const plan: [SimTransfer['status'], number][] = [
    ['RECEIVED', int(40, 55)],
    ['RECEIVED', int(25, 35)],
    ['RECEIVED', int(10, 18)],
    ['SHIPPED', 1],
    ['DRAFT', 0],
  ];
  for (const [status, day] of plan) {
    const tr: SimTransfer = { status, created: day + 1, lines: [] };
    if (status !== 'DRAFT') tr.shipped = day;
    if (status === 'RECEIVED') tr.received = Math.max(1, day - 1);
    if (status === 'SHIPPED') tr.comment = 'Weekly restock of the branch';
    for (let n = int(2, 3); n > 0 && sendable.length > 0; n--) {
      const { u, i } = sendable.splice(int(0, sendable.length - 1), 1)[0]!;
      const qty = Math.min(60, Math.floor(u.qty / 4));
      const line: SimTransfer['lines'][number] = { from: i, qty };

      // Where it lands in Lviv: next to the same lot if the branch has it,
      // else a cell with room. No room: the line isn't sent.
      let dest: SimUnit | undefined;
      if (status === 'RECEIVED') {
        dest = units.find(
          (x) =>
            x.lotIdx === u.lotIdx &&
            cellDefs[x.cellIdx]!.wh === 1 &&
            cellDefs[x.cellIdx]!.capacity - (fill[x.cellIdx] ?? 0) >= qty,
        );
        if (!dest) {
          const place = placeReceipt(1, cellDefs[u.cellIdx]!.zone, qty * 4);
          if (!place || place.qty < qty) continue;
          dest = {
            variantKey: u.variantKey,
            lotIdx: u.lotIdx,
            cellIdx: place.cellIdx,
            qty: 0,
            moves: [],
          };
          units.push(dest);
        }
      }

      if (status !== 'DRAFT') {
        book(u, -qty, 'TRANSFER_OUT', tr.shipped!);
        u.moves.at(-1)!.transfer = transfers.length;
      }
      if (dest) {
        book(dest, qty, 'TRANSFER_IN', tr.received!);
        dest.moves.at(-1)!.transfer = transfers.length;
        line.to = units.indexOf(dest);
      }
      tr.lines.push(line);
    }
    transfers.push(tr);
  }
}

// ---------------------------------------------------------------------------
// Write to the database
// ---------------------------------------------------------------------------

/** Create the account, or reset its name and password; returns its id. */
async function upsertUser(
  name: string,
  nameUk: string | null,
  email: string,
  password: string,
  role: Role,
) {
  const user = await prisma.user.upsert({
    where: { email },
    create: { id: crypto.randomUUID(), name, nameUk, email, emailVerified: true, role },
    update: { name, nameUk, role },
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

/**
 * The owner's name in Ukrainian: ADMIN_NAME_UK if set, else a translation of
 * the default name "Warehouse admin" (a real person's name stays as it is).
 */
const ownerNameUk = (name: string) =>
  process.env.ADMIN_NAME_UK || (name === 'Warehouse admin' ? 'Адміністратор складу' : null);

async function seedUsers() {
  await upsertUser(
    DEMO_USER.name,
    'Демо-відвідувач',
    DEMO_USER.email,
    DEMO_USER.password,
    'STOREKEEPER',
  );
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    if (ADMIN_PASSWORD.length < 12)
      throw new Error('ADMIN_PASSWORD must be at least 12 characters');
    const name = ADMIN_NAME || 'Admin';
    return upsertUser(
      name,
      ownerNameUk(name),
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
    select: { id: true, name: true, nameUk: true },
  });
  if (!owner) {
    console.warn('  No owner account (set ADMIN_EMAIL / ADMIN_PASSWORD to create one).');
    return null;
  }
  await prisma.user.update({
    where: { id: owner.id },
    data: { role: 'ADMIN', nameUk: owner.nameUk ?? ownerNameUk(owner.name) },
  });
  return owner.id;
}

async function seedRegister() {
  const { loaded, rows } = await loadRegister(prisma, REGISTER);
  console.log(
    `  Register of medicines: ${rows} registrations${loaded ? ' loaded' : ' (already loaded)'}.`,
  );
}

async function main() {
  const host = new URL(url!).hostname;
  console.log(`Seeding ${host} …`);

  const ownerId = await seedUsers();
  await seedRegister();

  await prisma.$executeRawUnsafe(
    'TRUNCATE "Activity", "Presence", "Payment", "Movement", "TransferLine", "Transfer", "ReceiptLine", "Receipt", "Supplier", "Unit", "Lot", "Cell", "Warehouse", "Variant", "Product" RESTART IDENTITY CASCADE',
  );

  const products = await prisma.product.createManyAndReturn({
    data: CATALOGUE.map(({ key, name, nameUk, category, rx, uom, zone }) => ({
      sku: skuOf.get(key)!,
      name,
      nameUk,
      category,
      rx: rx ?? false,
      storage: STORAGE[zone],
      uom: uom ?? 'PACK',
    })),
    select: { id: true, sku: true },
  });
  const productId = new Map(products.map((p) => [p.sku, p.id]));

  const variantRows = CATALOGUE.flatMap((p) =>
    p.variants.map((attributes, i) => ({
      productId: productId.get(skuOf.get(p.key)!)!,
      attributes,
      regNumber: REGISTRATIONS[p.key]?.[i] ?? null,
    })),
  );
  const variants = await prisma.variant.createManyAndReturn({
    data: variantRows,
    select: { id: true },
  });

  const warehouses = await prisma.warehouse.createManyAndReturn({
    data: WAREHOUSES.map(({ code, name, nameUk, city, cityUk }) => ({
      code,
      name,
      nameUk,
      city,
      cityUk,
    })),
    select: { id: true },
  });
  const cells = await prisma.cell.createManyAndReturn({
    data: cellDefs.map(({ wh, code, capacity, storage }) => ({
      warehouseId: warehouses[wh]!.id,
      code,
      capacity,
      storage,
    })),
    select: { id: true },
  });

  const lotRows = await prisma.lot.createManyAndReturn({
    data: lots.map((l) => ({
      variantId: variants[l.variantKey]!.id,
      number: l.number,
      expiresAt: dateIn(l.expiresIn),
    })),
    select: { id: true },
  });

  const unitRows = await prisma.unit.createManyAndReturn({
    data: units.map((u) => ({
      variantId: variants[u.variantKey]!.id,
      lotId: lotRows[u.lotIdx]!.id,
      cellId: cells[u.cellIdx]!.id,
      qty: u.qty,
    })),
    select: { id: true },
  });

  const suppliers = await prisma.supplier.createManyAndReturn({
    data: SUPPLIERS.map(({ name, nameUk, contact }) => ({ name, nameUk, contact })),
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
        warehouseId: warehouses[d.wh]!.id,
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
      d.lines.map((l, position) => {
        const unit = units[l.unitIdx]!;
        const lot = l.newLot ?? lots[unit.lotIdx]!;
        return {
          receiptId: receiptId.get(docIdx)!,
          position: position + 1,
          variantId: variants[unit.variantKey]!.id,
          cellId: cells[unit.cellIdx]!.id,
          qty: l.qty,
          unitPrice: l.unitPrice,
          lotNumber: lot.number,
          expiresAt: dateIn(lot.expiresIn),
        };
      }),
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

  // Transfers, numbered in the order they were created.
  const transferOrder = transfers
    .map((_, i) => i)
    .sort((a, b) => transfers[b]!.created - transfers[a]!.created);
  const transferId = new Map<number, number>();
  // One moment per step, shared by the document and its movements.
  const transferTime = transfers.map((tr) => ({
    created: at(tr.created),
    shipped: tr.shipped === undefined ? null : at(tr.shipped),
    received: tr.received === undefined ? null : at(tr.received),
  }));
  for (const [k, i] of transferOrder.entries()) {
    const tr = transfers[i]!;
    const created = await prisma.transfer.create({
      data: {
        number: `TR-${String(k + 1).padStart(4, '0')}`,
        fromWarehouseId: warehouses[0]!.id,
        toWarehouseId: warehouses[1]!.id,
        status: tr.status,
        comment: tr.comment ?? null,
        createdAt: transferTime[i]!.created,
        shippedAt: transferTime[i]!.shipped,
        receivedAt: transferTime[i]!.received,
        createdById: ownerId,
        lines: {
          create: tr.lines.map((l, position) => ({
            position: position + 1,
            lotId: lotRows[units[l.from]!.lotIdx]!.id,
            fromCellId: cells[units[l.from]!.cellIdx]!.id,
            toCellId: l.to === undefined ? null : cells[units[l.to]!.cellIdx]!.id,
            qty: l.qty,
          })),
        },
      },
      select: { id: true },
    });
    transferId.set(i, created.id);
  }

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
      transferId: m.transfer === undefined ? null : transferId.get(m.transfer)!,
      createdById: ownerId,
      // Receipt movements happen when their document is posted (or cancelled).
      createdAt:
        m.transfer !== undefined
          ? (m.reason === 'TRANSFER_OUT'
              ? transferTime[m.transfer]!.shipped
              : transferTime[m.transfer]!.received)!
          : m.doc === undefined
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
  const inStock = (pred: (l: SimLot) => boolean) =>
    new Set(units.filter((u) => u.qty > 0 && pred(lots[u.lotIdx]!)).map((u) => u.lotIdx)).size;
  console.log(
    `✓ ${products.length} products, ${variants.length} variants, ${cells.length} cells ` +
      `(${full} ≥85% full, ${empty} empty), ${lotRows.length} lots, ${unitRows.length} stock units, ` +
      `${movements.length} movements, ${suppliers.length} suppliers, ${receipts.length} receipts, ` +
      `${payments.length} payments, ${transfers.length} transfers`,
  );
  for (const [wh, w] of WAREHOUSES.entries())
    console.log(
      `  ${w.code}: ${cellDefs.filter((c) => c.wh === wh).length} cells, ` +
        `${units.filter((u) => cellDefs[u.cellIdx]!.wh === wh && u.qty > 0).length} stock records`,
    );
  console.log(
    `  lots in stock: ${inStock((l) => l.expiresIn < 0)} expired, ` +
      `${inStock((l) => l.expiresIn >= 0 && l.expiresIn <= 90)} expiring within 90 days`,
  );
  const mismatched = docs.filter((d) => !checkTotals(d.docTotal, d.lines).ok).length;
  console.log(
    `  receipts whose total doesn't match their lines: ${mismatched} (expected 1, the typo draft)`,
  );
  const overfull = cellDefs.filter((c, i) => (fill[i] ?? 0) > c.capacity).length;
  if (overfull > 0) throw new Error(`${overfull} cells are over capacity`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
