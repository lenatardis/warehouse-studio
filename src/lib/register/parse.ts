/**
 * Ukraine's State Register of Medicines (Державний реєстр лікарських засобів),
 * as published by the Ministry of Health on data.gov.ua (CSV, `;`,
 * Windows-1251, CC BY 4.0). Pure functions: CSV rows → register entries.
 */
import { parseCsv } from '@/lib/csv-import';

export const REGISTER_SOURCE = {
  page: 'https://data.gov.ua/dataset/reestr_likarskyh_zasobiv_moz',
  csv: 'https://data.gov.ua/dataset/fded13b8-4e2c-4c48-bf14-65d0e3106463/resource/e97475e8-129e-4309-ae39-3ea1fcad7c1a/download/reestr.csv',
  licence: 'CC BY 4.0',
} as const;

export type Dispensing = 'RX' | 'OTC' | 'MIXED' | 'HOSPITAL' | 'UNKNOWN';

/** One registration certificate, as stored in the RegisterEntry table. */
export type RegisterRow = {
  regNumber: string;
  tradeName: string;
  inn: string | null;
  form: string;
  dispensing: Dispensing;
  dispensingText: string | null;
  composition: string | null;
  pharmGroup: string | null;
  atc: string | null;
  applicant: string | null;
  applicantCountry: string | null;
  manufacturer: string | null;
  manufacturerCountry: string | null;
  /** ISO dates (yyyy-mm-dd). `validUntil` null = no end date. */
  validFrom: string | null;
  validUntil: string | null;
  terminatedOn: string | null;
  terminationReason: string | null;
  shelfLifeMonths: number | null;
  shelfLifeText: string | null;
  instructionUrl: string | null;
};

/** Control characters (the file has a few, e.g. a lost "α"), runs of spaces, edges. */
export function clean(value: string | undefined): string | null {
  const v = (value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return v === '' ? null : v;
}

/** "за рецептом", "без рецепта", per-pack mixes, hospital-only. */
export function parseDispensing(text: string | null): Dispensing {
  const t = (text ?? '').toLowerCase();
  if (!t) return 'UNKNOWN';
  const rx = t.includes('за рецептом');
  const otc = t.includes('без рецепта');
  if (rx && otc) return 'MIXED';
  if (t.includes('стаціонар') || t.includes('спеціальних медичних закладах')) return 'HOSPITAL';
  if (otc) return 'OTC';
  if (rx) return 'RX';
  return 'UNKNOWN';
}

/** "28.06.2026" → "2026-06-28"; "необмежений" and anything else → null. */
export function parseDate(text: string | null): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text ?? '');
  if (!m) return null;
  const [, d, mo, y] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (date.getUTCDate() !== Number(d) || date.getUTCMonth() !== Number(mo) - 1) return null;
  return `${y}-${mo}-${d}`;
}

/** Value + unit columns: ("3", "рік") → 36, ("2,5", "рік") → 30, ("18", "місяць") → 18. */
export function parseShelfLife(value: string | null, unit: string | null): number | null {
  const n = Number((value ?? '').replace(',', '.'));
  if (!value || !Number.isFinite(n) || n <= 0) return null;
  const u = (unit ?? '').toLowerCase();
  if (u.startsWith('рік') || u.startsWith('рок')) return Math.round(n * 12);
  if (u.startsWith('місяц')) return Math.round(n);
  return null; // days or unknown: too short to matter for a warehouse check
}

const COLUMNS = {
  tradeName: 'Торгівельне найменування',
  inn: 'Міжнародне непатентоване найменування',
  form: 'Форма випуску',
  dispensing: 'Умови відпуску',
  composition: 'Склад (діючі)',
  pharmGroup: 'Фармакотерапевтична група',
  atc: 'Код АТС 1',
  applicant: 'Заявник: назва українською',
  applicantCountry: 'Заявник: країна',
  manufacturer: 'Виробник 1: назва українською',
  manufacturerCountry: 'Виробник 1: країна',
  regNumber: 'Номер Реєстраційного посвідчення',
  validFrom: 'Дата початку дії',
  validUntil: 'Дата закінчення',
  terminated: 'Дострокове припинення',
  terminatedOn: 'Дострокове припинення: останній день дії',
  terminationReason: 'Дострокове припинення: причина',
  instructionUrl: 'URL інструкції',
  shelfLife: 'Термін придатності',
  shelfLifeValue: 'Термін придатності: значення',
  shelfLifeUnit: 'Термін придатності: одиниця вимірювання',
} as const;

const isTerminated = (r: RegisterRow) => r.terminatedOn !== null;

/**
 * The register CSV → one entry per registration number. A number can appear
 * more than once (re-registrations, a terminated duplicate): the entry still
 * in force wins, then the most recent one.
 */
export function parseRegister(text: string): RegisterRow[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const index = new Map(header.map((h, i) => [h.trim(), i]));
  const col = (name: string) => {
    const i = index.get(name);
    if (i === undefined) throw new Error(`Register CSV: column "${name}" is missing`);
    return i;
  };
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, name]) => [k, col(name)])) as {
    [K in keyof typeof COLUMNS]: number;
  };

  const byNumber = new Map<string, RegisterRow>();
  for (const r of rows) {
    const get = (k: keyof typeof COLUMNS) => clean(r[at[k]]);
    const regNumber = get('regNumber');
    const tradeName = get('tradeName');
    const form = get('form');
    if (!regNumber || !tradeName || !form) continue;
    const terminated = get('terminated') === 'Так';
    const url = get('instructionUrl');
    const dispensingText = get('dispensing');
    const entry: RegisterRow = {
      regNumber,
      tradeName,
      inn: get('inn'),
      form,
      dispensing: parseDispensing(dispensingText),
      dispensingText,
      composition: get('composition'),
      pharmGroup: get('pharmGroup'),
      atc: get('atc'),
      applicant: get('applicant'),
      applicantCountry: get('applicantCountry'),
      manufacturer: get('manufacturer'),
      manufacturerCountry: get('manufacturerCountry'),
      validFrom: parseDate(get('validFrom')),
      validUntil: parseDate(get('validUntil')),
      // A termination without a date still counts: the day is unknown, so use validFrom.
      terminatedOn: terminated
        ? (parseDate(get('terminatedOn')) ?? parseDate(get('validFrom')) ?? '1970-01-01')
        : null,
      terminationReason: terminated ? get('terminationReason') : null,
      shelfLifeMonths: parseShelfLife(get('shelfLifeValue'), get('shelfLifeUnit')),
      shelfLifeText: get('shelfLife'),
      instructionUrl: url && /^https?:\/\//.test(url) ? url : null,
    };
    const prev = byNumber.get(regNumber);
    if (
      !prev ||
      (isTerminated(prev) && !isTerminated(entry)) ||
      (isTerminated(prev) === isTerminated(entry) &&
        (entry.validFrom ?? '') > (prev.validFrom ?? ''))
    ) {
      byNumber.set(regNumber, entry);
    }
  }
  return [...byNumber.values()].sort((a, b) => a.regNumber.localeCompare(b.regNumber));
}

/** Registration numbers look like UA/6313/02/02. */
export const REG_NUMBER = /^UA\/\d{3,6}\/\d{2}\/\d{2}$/;
