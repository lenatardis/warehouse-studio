'use server';

import { prisma } from '@/lib/prisma';
import { forbidden, requireUser } from '@/lib/auth';
import { recordActivity } from '@/lib/activity';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Category, Prisma, Storage, UnitOfMeasure } from '@/generated/prisma/client';
import {
  MAX_ATTRIBUTES,
  MAX_KEY,
  MAX_VALUE,
  deleteProduct as deleteProductWithCheck,
  deleteVariant,
  normalizeAttributes,
  saveVariant,
  type DeleteError,
} from '@/lib/variants';
import { REG_NUMBER } from '@/lib/register/parse';
import { foldName, registerRx } from '@/lib/register/checks';

export type ActionState = {
  ok: boolean;
  message: string;
  /** A created record's id. */ id?: number;
};

type T = Awaited<ReturnType<typeof getTranslations<'Actions'>>>;

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

// Schemas are built per request, so validation messages use the visitor's language.
const productFields = (t: T) => ({
  sku: z.string().trim().min(1, t('skuRequired')),
  name: z.string().trim().min(1, t('nameRequired')),
});

export async function createProduct(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'catalog');
  if (denied) return { ok: false, message: denied };
  const t = await getTranslations('Actions');
  const parsed = z
    .object({ ...productFields(t), category: z.enum(Category).catch('MEDICINES') })
    .safeParse({
      sku: formData.get('sku'),
      name: formData.get('name'),
      category: formData.get('category'),
    });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? t('createFailed') };
  }

  let id: number;
  try {
    id = (await prisma.product.create({ data: parsed.data, select: { id: true } })).id;
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, message: t('skuTaken') };
    return { ok: false, message: t('createFailed') };
  }

  revalidatePath('/products');
  revalidatePath('/');
  await recordActivity(user, 'productChanged');
  return { ok: true, message: t('created'), id };
}

export async function updateProduct(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'catalog');
  if (denied) return { ok: false, message: denied };
  const t = await getTranslations('Actions');
  // The inline edit in the list sends only SKU and name; the product page sends everything.
  const full = formData.has('category');
  const parsed = z
    .object({
      id: z.coerce.number().int().positive(),
      ...productFields(t),
      category: z.enum(Category).optional(),
      storage: z.enum(Storage).optional(),
      uom: z.enum(UnitOfMeasure).optional(),
      rx: z.boolean().optional(),
      nameUk: z
        .string()
        .trim()
        .max(200)
        .transform((v) => v || null)
        .optional(),
    })
    .safeParse({
      id: formData.get('id'),
      sku: formData.get('sku'),
      name: formData.get('name'),
      ...(full && {
        category: formData.get('category'),
        storage: formData.get('storage'),
        uom: formData.get('uom'),
        rx: formData.get('rx') === 'on',
        nameUk: String(formData.get('nameUk') ?? ''),
      }),
    });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? t('updateFailed') };
  }

  const { id, ...data } = parsed.data;

  try {
    // Changing the storage condition would leave stock in the wrong kind of
    // cell: refused while any is stored in a cell of the other kind.
    if (data.storage) {
      const misplaced = await prisma.unit.count({
        where: {
          qty: { gt: 0 },
          variant: { productId: id },
          cell: { storage: { not: data.storage } },
        },
      });
      if (misplaced > 0) return { ok: false, message: t('storageInUse') };
    }
    // The register decides the Rx flag when the linked registrations agree.
    if (data.rx !== undefined) {
      const fromRegister = await registerRxOfProduct(id);
      if (fromRegister !== null) data.rx = fromRegister;
    }
    await prisma.product.update({ where: { id }, data });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, message: t('skuTaken') };
    return { ok: false, message: t('updateFailed') };
  }

  revalidatePath('/products');
  revalidatePath('/');
  revalidatePath(`/products/${id}`);
  await recordActivity(user, 'productChanged');
  return { ok: true, message: t('saved') };
}

/** Maps a refused delete to a message for the person. */
function deleteMessage(t: T, e: DeleteError, n: (x: number) => string): string {
  switch (e.code) {
    case 'NOT_FOUND':
      return t('notFound');
    case 'HAS_STOCK':
      return t('deleteHasStock', { qty: n(e.qty) });
    case 'HAS_HISTORY':
      return t('deleteHasHistory');
    case 'IN_RECEIPTS':
      return t('deleteInReceipts');
  }
}

export async function deleteProduct(id: number): Promise<ActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'catalog');
  if (denied) return { ok: false, message: denied };
  const [t, format] = await Promise.all([getTranslations('Actions'), getFormatter()]);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: t('notFound') };
  try {
    const r = await deleteProductWithCheck(prisma, id);
    if (!r.ok) return { ok: false, message: deleteMessage(t, r.error, format.number) };
  } catch (e) {
    console.error('deleteProduct failed', e);
    return { ok: false, message: t('deleteFailed') };
  }
  revalidatePath('/products');
  revalidatePath('/');
  await recordActivity(user, 'productChanged');
  return { ok: true, message: t('productDeleted') };
}

const VariantInput = z.object({
  productId: z.number().int().positive(),
  variantId: z.number().int().positive().optional(),
  pairs: z.array(z.object({ key: z.string().max(200), value: z.string().max(200) })).max(50),
  regNumber: z.string().regex(REG_NUMBER).nullable().optional(),
});
export type VariantInput = z.input<typeof VariantInput>;

export async function saveVariantAction(input: VariantInput): Promise<ActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'catalog');
  if (denied) return { ok: false, message: denied };
  const t = await getTranslations('Actions');
  const parsed = VariantInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: t('variantFailed') };
  const { productId, variantId, pairs, regNumber } = parsed.data;

  const attrs = normalizeAttributes(pairs);
  if (!attrs.ok) {
    const e = attrs.error;
    switch (e.code) {
      case 'EMPTY':
        return { ok: false, message: t('attrsEmpty') };
      case 'TOO_MANY':
        return { ok: false, message: t('attrsTooMany', { max: MAX_ATTRIBUTES }) };
      case 'KEY_REQUIRED':
        return { ok: false, message: t('attrKeyRequired') };
      case 'VALUE_REQUIRED':
        return { ok: false, message: t('attrValueRequired', { key: e.key }) };
      case 'TOO_LONG':
        return { ok: false, message: t('attrTooLong', { key: MAX_KEY, value: MAX_VALUE }) };
      case 'DUPLICATE_KEY':
        return { ok: false, message: t('attrDuplicateKey', { key: e.key }) };
    }
  }

  try {
    const r = await saveVariant(prisma, {
      productId,
      variantId,
      attributes: attrs.attributes,
      regNumber,
    });
    if (!r.ok) {
      switch (r.error.code) {
        case 'NOT_FOUND':
          return { ok: false, message: t('notFound') };
        case 'DUPLICATE':
          return { ok: false, message: t('variantDuplicate') };
        case 'UNCHANGED':
          return { ok: false, message: t('variantUnchanged') };
        case 'UNKNOWN_REG':
          return { ok: false, message: t('unknownRegNumber') };
      }
    }
  } catch (e) {
    console.error('saveVariant failed', e);
    return { ok: false, message: t('variantFailed') };
  }

  revalidatePath(`/products/${productId}`);
  revalidatePath('/cells', 'layout');
  revalidatePath('/receipts', 'layout');
  await recordActivity(user, 'productChanged');
  return { ok: true, message: variantId ? t('variantSaved') : t('variantAdded') };
}

export async function deleteVariantAction(
  productId: number,
  variantId: number,
): Promise<ActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'catalog');
  if (denied) return { ok: false, message: denied };
  const [t, format] = await Promise.all([getTranslations('Actions'), getFormatter()]);
  if (!Number.isInteger(variantId) || variantId <= 0) return { ok: false, message: t('notFound') };
  try {
    const r = await deleteVariant(prisma, variantId);
    if (!r.ok) return { ok: false, message: deleteMessage(t, r.error, format.number) };
  } catch (e) {
    console.error('deleteVariant failed', e);
    return { ok: false, message: t('deleteFailed') };
  }
  revalidatePath(`/products/${productId}`);
  await recordActivity(user, 'productChanged');
  return { ok: true, message: t('variantDeleted') };
}

export type RegisterMatch = {
  regNumber: string;
  tradeName: string;
  form: string;
  dispensing: string;
  /** Registration ended or withdrawn. */
  inactive: boolean;
};

/**
 * Search the State Register of Medicines by trade name (spelling-tolerant:
 * see foldName), international name or registration number. At most 8 matches.
 */
export async function searchRegisterAction(query: string): Promise<RegisterMatch[]> {
  const user = await requireUser();
  if (await forbidden(user, 'catalog')) return [];
  const q = z.string().trim().min(2).max(60).safeParse(query);
  if (!q.success) return [];
  const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = /^ua\//i.test(q.data)
    ? await prisma.$queryRaw<RegisterRowLite[]>`
        SELECT "regNumber", "tradeName", form, dispensing::text, "validUntil", "terminatedOn"
        FROM "RegisterEntry" WHERE "regNumber" LIKE ${`${q.data.toUpperCase().replace(/[\\%_]/g, '')}%`}
        ORDER BY "terminatedOn" DESC NULLS FIRST, "tradeName", "regNumber" LIMIT 8`
    : await prisma.$queryRaw<RegisterRowLite[]>`
        SELECT "regNumber", "tradeName", form, dispensing::text, "validUntil", "terminatedOn"
        FROM "RegisterEntry"
        WHERE translate(lower("tradeName"), 'єїіґʼ’''\`', 'еииг') LIKE ${like(foldName(q.data))}
           OR lower(coalesce(inn, '')) LIKE ${like(q.data.toLowerCase())}
        ORDER BY "terminatedOn" DESC NULLS FIRST, "tradeName", "regNumber" LIMIT 8`;
  const now = new Date();
  return rows.map((r) => ({
    regNumber: r.regNumber,
    tradeName: r.tradeName,
    form: r.form.length > 90 ? `${r.form.slice(0, 90)}…` : r.form,
    dispensing: r.dispensing,
    inactive: Boolean(r.terminatedOn || (r.validUntil && r.validUntil < now)),
  }));
}

type RegisterRowLite = {
  regNumber: string;
  tradeName: string;
  form: string;
  dispensing: string;
  validUntil: Date | null;
  terminatedOn: Date | null;
};

/** Set a product's Rx flag to what its linked registrations say (when they agree). */
export async function applyRegisterRxAction(productId: number): Promise<ActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'catalog');
  if (denied) return { ok: false, message: denied };
  const t = await getTranslations('Actions');
  if (!Number.isInteger(productId) || productId <= 0) return { ok: false, message: t('notFound') };
  const rx = await registerRxOfProduct(productId);
  if (rx === null) return { ok: false, message: t('registerRxUndecided') };
  await prisma.product.update({ where: { id: productId }, data: { rx } });
  revalidatePath('/products');
  revalidatePath(`/products/${productId}`);
  await recordActivity(user, 'productChanged');
  return { ok: true, message: t('registerRxApplied') };
}

async function registerRxOfProduct(productId: number) {
  const linked = await prisma.registerEntry.findMany({
    where: { variants: { some: { productId } } },
    select: { dispensing: true },
  });
  return registerRx(linked.map((r) => r.dispensing));
}
