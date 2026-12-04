/**
 * Variants: the technical attributes that tell versions of a product apart
 * (package, tolerance, length…), stored as a flat JSON object of strings.
 *
 * A variant (or product) can only be deleted while nothing has ever happened
 * to it: no stock, no movements, no receipt lines. Once it has history, the
 * movement log has to stay intact.
 */
import type { Prisma, PrismaClient } from '@/generated/prisma/client';

type Tx = Prisma.TransactionClient;
export type Attributes = Record<string, string>;

export const MAX_ATTRIBUTES = 8;
export const MAX_KEY = 30;
export const MAX_VALUE = 60;

/**
 * The order a pharmacist reads a variant in: strength, then form, then pack
 * size. The database (jsonb) keeps keys sorted alphabetically, so without
 * this "500 mg tablets ×20" would read "form · pack · strength".
 */
const KEY_ORDER = ['strength', 'dose', 'form', 'volume', 'weight', 'size', 'pack'];
const rank = (key: string) => {
  const i = KEY_ORDER.indexOf(key);
  return i < 0 ? KEY_ORDER.length : i;
};
const ordered = (attributes: object) =>
  Object.entries(attributes).sort(([a], [b]) => rank(a) - rank(b));

// Attribute names and common values in Ukrainian. Attributes are data typed
// in English; the Ukrainian UI shows them through this dictionary, and
// anything it doesn't know is shown as typed.
const UK_KEYS: Record<string, string> = {
  strength: 'дозування',
  dose: 'доза',
  form: 'форма',
  volume: "об'єм",
  weight: 'маса',
  size: 'розмір',
  pack: 'упаковка',
  gauge: 'калібр',
  tip: 'наконечник',
  cuff: 'манжета',
  format: 'формат',
  sample: 'зразок',
  coating: 'оболонка',
};
const UK_VALUES: Record<string, string> = {
  tablets: 'таблетки',
  'coated tablets': 'таблетки, вкриті оболонкою',
  'enteric tablets': 'кишковорозчинні таблетки',
  'effervescent tablets': 'шипучі таблетки',
  'sublingual tablets': 'сублінгвальні таблетки',
  capsules: 'капсули',
  syrup: 'сироп',
  'suspension for children': 'суспензія для дітей',
  'oral drops': 'краплі оральні',
  sachets: 'саше',
  'oral paste': 'паста оральна',
  gel: 'гель',
  'pre-filled pens': 'шприц-ручки',
  'pre-filled syringe': 'попередньо заповнений шприц',
  suppositories: 'супозиторії',
  lyophilisate: 'ліофілізат',
  rigid: 'жорсткий',
  flexible: 'гнучкий',
  strip: 'тест-смужка',
  midstream: 'струминний',
  'nasal swab': 'мазок з носа',
  film: 'плівкова',
};
/** Units inside values: "500 mg" → "500 мг", "5 × 3 ml" → "5 × 3 мл". */
const UK_UNITS: [RegExp, string][] = [
  [/\bU\/ml\b/g, 'ОД/мл'],
  [/\bmcg\b/g, 'мкг'],
  [/\bmg\b/g, 'мг'],
  [/\bml\b/g, 'мл'],
  [/\bIU\b/g, 'МО'],
  [/\bunits\b/g, 'ОД'],
  [/\bvials\b/g, 'флаконів'],
  [/\bcm\b/g, 'см'],
  [/\bm\b/g, 'м'],
  [/\bg\b/g, 'г'],
];
const ukValue = (value: string) =>
  UK_VALUES[value] ?? UK_UNITS.reduce((v, [unit, uk]) => v.replace(unit, uk), value);

/**
 * `{ strength: "500 mg", form: "tablets", pack: "20" }` →
 * `strength 500 mg · form tablets · pack 20`, or in Ukrainian
 * `дозування 500 мг · форма таблетки · упаковка 20`.
 */
export function formatAttributes(attributes: unknown, locale = 'en'): string {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return '-';
  const uk = locale === 'uk';
  const parts = ordered(attributes).map(([key, value]) => {
    const k = uk ? (UK_KEYS[key] ?? key.replace(/_/g, ' ')) : key.replace(/_/g, ' ');
    return `${k} ${uk ? ukValue(String(value)) : String(value)}`;
  });
  return parts.length ? parts.join(' · ') : '-';
}

/** Attributes from the database as editable key/value pairs. */
export function toPairs(attributes: unknown): { key: string; value: string }[] {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return [];
  return ordered(attributes).map(([key, value]) => ({
    key: key.replace(/_/g, ' '),
    value: String(value),
  }));
}

export type AttributesError =
  | { code: 'EMPTY' }
  | { code: 'TOO_MANY' }
  | { code: 'KEY_REQUIRED' }
  | { code: 'VALUE_REQUIRED'; key: string }
  | { code: 'TOO_LONG' }
  | { code: 'DUPLICATE_KEY'; key: string };

/**
 * Pairs typed by a person → a clean attributes object. Keys are lower-cased
 * with spaces as underscores ("Max current" → `max_current`), so the same
 * attribute is spelled the same way on every variant. Fully blank rows are
 * ignored.
 */
export function normalizeAttributes(
  pairs: { key: string; value: string }[],
): { ok: true; attributes: Attributes } | { ok: false; error: AttributesError } {
  const fail = (error: AttributesError) => ({ ok: false as const, error });
  const rows = pairs
    .map((p) => ({
      key: p.key.trim().replace(/\s+/g, '_').toLowerCase(),
      value: p.value.trim().replace(/\s+/g, ' '),
    }))
    .filter((p) => p.key || p.value);

  if (rows.length === 0) return fail({ code: 'EMPTY' });
  if (rows.length > MAX_ATTRIBUTES) return fail({ code: 'TOO_MANY' });

  const attributes: Attributes = {};
  for (const { key, value } of rows) {
    if (!key) return fail({ code: 'KEY_REQUIRED' });
    const label = key.replace(/_/g, ' ');
    if (!value) return fail({ code: 'VALUE_REQUIRED', key: label });
    if (key.length > MAX_KEY || value.length > MAX_VALUE) return fail({ code: 'TOO_LONG' });
    if (Object.hasOwn(attributes, key)) return fail({ code: 'DUPLICATE_KEY', key: label });
    attributes[key] = value;
  }
  return { ok: true, attributes };
}

/** Order-independent identity of an attributes object. */
function sameAttributes(a: unknown, b: Attributes): boolean {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return false;
  const left = Object.entries(a as Record<string, unknown>);
  const keys = Object.keys(b);
  return left.length === keys.length && left.every(([k, v]) => b[k] === String(v));
}

export type SaveVariantError =
  { code: 'NOT_FOUND' } | { code: 'DUPLICATE' } | { code: 'UNCHANGED' };

export type SaveVariantResult =
  { ok: true; variantId: number } | { ok: false; error: SaveVariantError };

/**
 * Create a variant (no `variantId`) or change one's attributes. Two variants
 * of one product can't have the same attributes: the product row is locked,
 * so two people adding the same variant at once can't both succeed.
 */
export async function saveVariant(
  db: PrismaClient,
  input: { productId: number; variantId?: number; attributes: Attributes },
): Promise<SaveVariantResult> {
  return db.$transaction(async (tx) => {
    const product = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM "Product" WHERE id = ${input.productId} FOR UPDATE`;
    if (product.length === 0) return { ok: false, error: { code: 'NOT_FOUND' } };

    const variants = await tx.variant.findMany({
      where: { productId: input.productId },
      select: { id: true, attributes: true },
    });

    if (input.variantId !== undefined) {
      const current = variants.find((v) => v.id === input.variantId);
      if (!current) return { ok: false, error: { code: 'NOT_FOUND' } };
      if (sameAttributes(current.attributes, input.attributes)) {
        return { ok: false, error: { code: 'UNCHANGED' } };
      }
    }
    if (
      variants.some(
        (v) => v.id !== input.variantId && sameAttributes(v.attributes, input.attributes),
      )
    ) {
      return { ok: false, error: { code: 'DUPLICATE' } };
    }

    const saved =
      input.variantId === undefined
        ? await tx.variant.create({
            data: { productId: input.productId, attributes: input.attributes },
            select: { id: true },
          })
        : await tx.variant.update({
            where: { id: input.variantId },
            data: { attributes: input.attributes },
            select: { id: true },
          });
    return { ok: true, variantId: saved.id };
  });
}

export type DeleteError =
  | { code: 'NOT_FOUND' }
  | { code: 'HAS_STOCK'; qty: number }
  | { code: 'HAS_HISTORY' }
  | { code: 'IN_RECEIPTS' };

export type DeleteResult = { ok: true } | { ok: false; error: DeleteError };

/** Why these variants can't be deleted, or null if they can. Call with the variant rows locked. */
async function blocker(tx: Tx, variantIds: number[]): Promise<DeleteError | null> {
  if (variantIds.length === 0) return null;
  const [stock, history, lines] = await Promise.all([
    tx.unit.aggregate({ where: { variantId: { in: variantIds } }, _sum: { qty: true } }),
    tx.movement.count({ where: { unit: { variantId: { in: variantIds } } } }),
    tx.receiptLine.count({ where: { variantId: { in: variantIds } } }),
  ]);
  const qty = stock._sum.qty ?? 0;
  if (qty > 0) return { code: 'HAS_STOCK', qty };
  if (history > 0) return { code: 'HAS_HISTORY' };
  if (lines > 0) return { code: 'IN_RECEIPTS' };
  return null;
}

/**
 * Locking the variant rows FOR UPDATE waits for any transaction that is
 * inserting stock for them (a receipt being posted holds a key-share lock on
 * the variant), and makes later ones wait for us. So the check below can't be
 * overtaken by new stock, and deleting can never cascade into movements.
 */
async function lockVariants(tx: Tx, where: { id: number } | { productId: number }) {
  const rows =
    'id' in where
      ? await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM "Variant" WHERE id = ${where.id} ORDER BY id FOR UPDATE`
      : await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM "Variant" WHERE "productId" = ${where.productId} ORDER BY id FOR UPDATE`;
  return rows.map((r) => r.id);
}

export async function deleteVariant(db: PrismaClient, variantId: number): Promise<DeleteResult> {
  return db.$transaction(async (tx) => {
    const ids = await lockVariants(tx, { id: variantId });
    if (ids.length === 0) return { ok: false, error: { code: 'NOT_FOUND' } };
    const error = await blocker(tx, ids);
    if (error) return { ok: false, error };
    await tx.variant.delete({ where: { id: variantId } });
    return { ok: true };
  });
}

/** Delete a product with all its variants, only if none of them has any history. */
export async function deleteProduct(db: PrismaClient, productId: number): Promise<DeleteResult> {
  return db.$transaction(async (tx) => {
    // Lock the product first, so no variant can be added while we check.
    const product = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM "Product" WHERE id = ${productId} FOR UPDATE`;
    if (product.length === 0) return { ok: false, error: { code: 'NOT_FOUND' } };
    const error = await blocker(tx, await lockVariants(tx, { productId }));
    if (error) return { ok: false, error };
    await tx.product.delete({ where: { id: productId } });
    return { ok: true };
  });
}
