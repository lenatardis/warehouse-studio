import { describe, expect, it } from 'vitest';
import {
  clean,
  parseDate,
  parseDispensing,
  parseRegister,
  parseShelfLife,
} from '@/lib/register/parse';
import {
  exceedsShelfLife,
  latestExpiry,
  registrationState,
  rxMismatch,
} from '@/lib/register/checks';

const HEADER = [
  'ID',
  'Торгівельне найменування',
  'Міжнародне непатентоване найменування',
  'Форма випуску',
  'Умови відпуску',
  'Склад (діючі)',
  'Фармакотерапевтична група',
  'Код АТС 1',
  'Заявник: назва українською',
  'Заявник: країна',
  'Виробник 1: назва українською',
  'Виробник 1: країна ',
  'Номер Реєстраційного посвідчення',
  'Дата початку дії',
  'Дата закінчення',
  'Дострокове припинення',
  'Дострокове припинення: останній день дії',
  'Дострокове припинення: причина',
  'URL інструкції',
  'Термін придатності',
  'Термін придатності: значення',
  'Термін придатності: одиниця вимірювання',
];
const row = (o: Record<string, string>) =>
  HEADER.map((h) => `"${(o[h.trim()] ?? '').replace(/"/g, '""')}"`).join(';');
const csv = (...rows: Record<string, string>[]) =>
  [HEADER.map((h) => `"${h}"`).join(';'), ...rows.map(row)].join('\r\n');

const base = {
  'Торгівельне найменування': 'НУРОФЄН®',
  'Форма випуску': 'таблетки, вкриті оболонкою, по 200 мг',
  'Умови відпуску': 'без рецепта',
  'Номер Реєстраційного посвідчення': 'UA/6313/02/02',
  'Дата початку дії': '01.02.2020',
  'Дата закінчення': 'необмежений',
  'Дострокове припинення': 'Ні',
  'URL інструкції': 'http://www.drlz.com.ua/x.mht',
  'Термін придатності': '3 роки',
  'Термін придатності: значення': '3',
  'Термін придатності: одиниця вимірювання': 'рік',
};

describe('register parsing', () => {
  it('reads dispensing conditions', () => {
    expect(parseDispensing('без рецепта')).toBe('OTC');
    expect(parseDispensing('за рецептом')).toBe('RX');
    expect(parseDispensing('за рецептом: 50 мл /без рецепта: 25 мл')).toBe('MIXED');
    expect(parseDispensing('за рецептом (тільки в умовах стаціонару)')).toBe('HOSPITAL');
    expect(parseDispensing('')).toBe('UNKNOWN');
    expect(parseDispensing(null)).toBe('UNKNOWN');
  });

  it('reads dates and shelf life', () => {
    expect(parseDate('28.06.2026')).toBe('2026-06-28');
    expect(parseDate('31.02.2026')).toBeNull();
    expect(parseDate('необмежений')).toBeNull();
    expect(parseShelfLife('3', 'рік')).toBe(36);
    expect(parseShelfLife('2,5', 'рік')).toBe(30);
    expect(parseShelfLife('18', 'місяць')).toBe(18);
    expect(parseShelfLife('5', 'день')).toBeNull();
    expect(parseShelfLife('', 'рік')).toBeNull();
  });

  it('cleans control characters and spaces', () => {
    expect(clean('  ефіру \u007f-бромізовалеріанової\n кислоти ')).toBe(
      'ефіру -бромізовалеріанової кислоти',
    );
    expect(clean('   ')).toBeNull();
  });

  it('keeps one entry per number: the one in force, then the newest', () => {
    const rows = parseRegister(
      csv(
        {
          ...base,
          'Дострокове припинення': 'Так',
          'Дострокове припинення: останній день дії': '01.01.2024',
        },
        { ...base, 'Дата початку дії': '01.01.2019' },
        {
          ...base,
          'Номер Реєстраційного посвідчення': 'UA/1/01/01',
          'Дата закінчення': '28.06.2026',
          'Умови відпуску': 'за рецептом',
        },
        { ...base, 'Торгівельне найменування': '' },
      ),
    );
    expect(rows.map((r) => r.regNumber)).toEqual(['UA/1/01/01', 'UA/6313/02/02']);
    const nurofen = rows[1]!;
    expect(nurofen.terminatedOn).toBeNull();
    expect(nurofen.validFrom).toBe('2019-01-01');
    expect(nurofen.dispensing).toBe('OTC');
    expect(nurofen.shelfLifeMonths).toBe(36);
    expect(rows[0]!.validUntil).toBe('2026-06-28');
  });

  it('refuses a file without the register columns', () => {
    expect(() => parseRegister('"a";"b"\r\n"1";"2"')).toThrow(/column/);
  });
});

describe('register checks', () => {
  it('compares the Rx flag', () => {
    expect(rxMismatch(false, 'RX')).toBe(true);
    expect(rxMismatch(false, 'HOSPITAL')).toBe(true);
    expect(rxMismatch(true, 'OTC')).toBe(true);
    expect(rxMismatch(true, 'RX')).toBe(false);
    expect(rxMismatch(false, 'MIXED')).toBe(false);
    expect(rxMismatch(true, 'UNKNOWN')).toBe(false);
  });

  it('knows when a registration stops being valid (the last day still counts)', () => {
    const today = '2026-12-08';
    expect(registrationState({ validUntil: null, terminatedOn: null }, today)).toBe('valid');
    expect(registrationState({ validUntil: '2026-12-08', terminatedOn: null }, today)).toBe(
      'valid',
    );
    expect(registrationState({ validUntil: '2026-06-28', terminatedOn: null }, today)).toBe(
      'ended',
    );
    expect(registrationState({ validUntil: null, terminatedOn: '2025-01-01' }, today)).toBe(
      'terminated',
    );
  });

  it('works out the latest expiry from the shelf life', () => {
    expect(latestExpiry('2026-12-08', 36)).toBe('2029-12-08');
    expect(latestExpiry('2026-01-31', 1)).toBe('2026-02-28');
    expect(latestExpiry('2027-08-31', 30)).toBe('2030-02-28');
    expect(exceedsShelfLife('2029-12-08', '2026-12-08', 36)).toBe(false);
    expect(exceedsShelfLife('2029-12-09', '2026-12-08', 36)).toBe(true);
    expect(exceedsShelfLife('2099-01-01', '2026-12-08', null)).toBe(false);
  });
});

describe('register helpers for the catalogue', () => {
  it('decides the Rx flag only when the linked registrations agree', async () => {
    const { registerRx } = await import('@/lib/register/checks');
    expect(registerRx([])).toBeNull();
    expect(registerRx(['RX', 'HOSPITAL'])).toBe(true);
    expect(registerRx(['OTC', 'OTC'])).toBe(false);
    expect(registerRx(['OTC', 'RX'])).toBeNull();
    expect(registerRx(['MIXED'])).toBeNull();
  });

  it('folds the letters people mix up in Ukrainian names', async () => {
    const { foldName } = await import('@/lib/register/checks');
    expect(foldName('НУРОФЄН')).toBe(foldName('Нурофен'));
    expect(foldName('Ібупрофен')).toBe(foldName('ибупрофен'));
    expect(foldName("М'ята")).toBe('мята');
  });
});
