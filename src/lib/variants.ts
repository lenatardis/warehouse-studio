/**
 * Variants: the technical attributes that tell versions of a product apart
 * (package, tolerance, length…), stored as a flat JSON object of strings.
 *
 * A variant (or product) can only be deleted while nothing has ever happened
 * to it: no stock, no movements, no receipt lines. Once it has history, the
 * movement log has to stay intact.
 */
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import {
  attributeLabel,
  canonicalKey,
  canonicalValue,
  localValue,
  ordered,
} from './attribute-names';

type Tx = Prisma.TransactionClient;
export type Attributes = Record<string, string>;

export const MAX_ATTRIBUTES = 8;
export const MAX_KEY = 30;
export const MAX_VALUE = 60;

/**
 * `{ strength: "500 mg", form: "tablets", pack: "20" }` →
 * `strength 500 mg · form tablets · pack 20`, or in Ukrainian
 * `дозування 500 мг · форма таблетки · упаковка 20`.
 */
export function formatAttributes(attributes: unknown, locale = 'en'): string {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return '-';
  const parts = ordered(attributes).map(
    ([key, value]) => `${attributeLabel(key, locale)} ${localValue(String(value), locale)}`,
  );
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
      key: canonicalKey(p.key),
      value: canonicalValue(p.value.trim().replace(/\s+/g, ' ')),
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
  { code: 'NOT_FOUND' } | { code: 'DUPLICATE' } | { code: 'UNCHANGED' } | { code: 'UNKNOWN_REG' };

export type SaveVariantResult =
  { ok: true; variantId: number } | { ok: false; error: SaveVariantError };

/**
 * Create a variant (no `variantId`) or change one's attributes. Two variants
 * of one product can't have the same attributes: the product row is locked,
 * so two people adding the same variant at once can't both succeed.
 */
export async function saveVariant(
  db: PrismaClient,
  input: {
    productId: number;
    variantId?: number;
    attributes: Attributes;
    /** Registration in the State Register of Medicines; null unlinks, undefined keeps it. */
    regNumber?: string | null;
  },
): Promise<SaveVariantResult> {
  return db.$transaction(async (tx) => {
    const product = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM "Product" WHERE id = ${input.productId} FOR UPDATE`;
    if (product.length === 0) return { ok: false, error: { code: 'NOT_FOUND' } };

    const variants = await tx.variant.findMany({
      where: { productId: input.productId },
      select: { id: true, attributes: true, regNumber: true },
    });

    if (input.regNumber) {
      const known = await tx.registerEntry.count({ where: { regNumber: input.regNumber } });
      if (!known) return { ok: false, error: { code: 'UNKNOWN_REG' } };
    }

    if (input.variantId !== undefined) {
      const current = variants.find((v) => v.id === input.variantId);
      if (!current) return { ok: false, error: { code: 'NOT_FOUND' } };
      if (
        sameAttributes(current.attributes, input.attributes) &&
        (input.regNumber === undefined || input.regNumber === current.regNumber)
      ) {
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
            data: {
              productId: input.productId,
              attributes: input.attributes,
              regNumber: input.regNumber ?? null,
            },
            select: { id: true },
          })
        : await tx.variant.update({
            where: { id: input.variantId },
            data: { attributes: input.attributes, regNumber: input.regNumber },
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
