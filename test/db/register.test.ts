import { describe, expect, it } from 'vitest';
import { loadRegister, type RegisterFile } from '@/lib/register/load';
import type { RegisterRow } from '@/lib/register/parse';
import { saveVariant, type SaveVariantResult } from '@/lib/variants';
import { db, makeWarehouse, withCleanDatabase } from './helpers';

withCleanDatabase();
const code = (r: SaveVariantResult) => (r.ok ? 'OK' : r.error.code);

const entry = (regNumber: string, patch: Partial<RegisterRow> = {}): RegisterRow => ({
  regNumber,
  tradeName: 'ПАРАЦЕТАМОЛ',
  inn: 'Paracetamol',
  form: 'таблетки по 500 мг',
  dispensing: 'OTC',
  dispensingText: 'без рецепта',
  composition: null,
  pharmGroup: null,
  atc: 'N02BE01',
  applicant: null,
  applicantCountry: null,
  manufacturer: null,
  manufacturerCountry: null,
  validFrom: '2020-01-01',
  validUntil: null,
  terminatedOn: null,
  terminationReason: null,
  shelfLifeMonths: 48,
  shelfLifeText: '4 роки',
  instructionUrl: null,
  ...patch,
});
const file = (version: string, rows: RegisterRow[]): RegisterFile => ({
  source: 'https://data.gov.ua/',
  licence: 'CC BY 4.0',
  fetchedOn: '2026-12-08',
  latestRegistration: '2025-12-18',
  version,
  rows,
});

describe('loading the register', () => {
  it('loads, skips the same copy, updates and unlinks removed registrations', async () => {
    expect(await loadRegister(db, file('v1', [entry('UA/1/01/01'), entry('UA/2/01/01')]))).toEqual({
      loaded: true,
      rows: 2,
    });
    expect(await loadRegister(db, file('v1', []))).toEqual({ loaded: false, rows: 2 });

    const w = await makeWarehouse();
    await db.variant.update({ where: { id: w.v1.id }, data: { regNumber: 'UA/2/01/01' } });

    // A new copy: UA/1 changed, UA/2 is gone (the variant loses its link, nothing is deleted).
    await loadRegister(
      db,
      file('v2', [entry('UA/1/01/01', { dispensing: 'RX', validUntil: '2026-06-28' })]),
    );
    const ua1 = await db.registerEntry.findUniqueOrThrow({ where: { regNumber: 'UA/1/01/01' } });
    expect(ua1.dispensing).toBe('RX');
    expect(ua1.validUntil?.toISOString().slice(0, 10)).toBe('2026-06-28');
    expect(await db.registerEntry.count()).toBe(1);
    expect((await db.variant.findUniqueOrThrow({ where: { id: w.v1.id } })).regNumber).toBeNull();
    expect((await db.registerSource.findUniqueOrThrow({ where: { id: 1 } })).version).toBe('v2');
  });
});

describe('linking a variant', () => {
  it('links, refuses unknown numbers and no-op edits, unlinks', async () => {
    await loadRegister(db, file('v1', [entry('UA/1/01/01')]));
    const w = await makeWarehouse();
    const base = {
      productId: w.product.id,
      variantId: w.v1.id,
      attributes: { strength: '500 mg' },
    };

    expect(code(await saveVariant(db, { ...base, regNumber: 'UA/9/99/99' }))).toBe('UNKNOWN_REG');
    expect(code(await saveVariant(db, { ...base, regNumber: 'UA/1/01/01' }))).toBe('OK');
    expect(code(await saveVariant(db, { ...base, regNumber: 'UA/1/01/01' }))).toBe('UNCHANGED');
    // Leaving the link out keeps it.
    expect(code(await saveVariant(db, base))).toBe('UNCHANGED');
    expect(code(await saveVariant(db, { ...base, regNumber: null }))).toBe('OK');
    expect((await db.variant.findUniqueOrThrow({ where: { id: w.v1.id } })).regNumber).toBeNull();
  });
});
