'use server';

import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { Prisma } from '@/generated/prisma/client';

export type ActionState = { ok: boolean; message: string };

type T = Awaited<ReturnType<typeof getTranslations<'Actions'>>>;

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

// Schemas are built per request, so validation messages use the visitor's language.
const productFields = (t: T) => ({
  sku: z.string().trim().min(1, t('skuRequired')),
  name: z.string().trim().min(1, t('nameRequired')),
});

export async function createProduct(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getTranslations('Actions');
  const parsed = z.object(productFields(t)).safeParse({
    sku: formData.get('sku'),
    name: formData.get('name'),
  });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? t('createFailed') };
  }

  try {
    await prisma.product.create({ data: parsed.data });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, message: t('skuTaken') };
    return { ok: false, message: t('createFailed') };
  }

  revalidatePath('/');
  return { ok: true, message: t('created') };
}

export async function updateProduct(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = await getTranslations('Actions');
  const parsed = z
    .object({ id: z.coerce.number().int().positive(), ...productFields(t) })
    .safeParse({
      id: formData.get('id'),
      sku: formData.get('sku'),
      name: formData.get('name'),
    });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? t('updateFailed') };
  }

  const { id, sku, name } = parsed.data;

  try {
    await prisma.product.update({
      where: { id },
      data: { sku, name },
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, message: t('skuTaken') };
    return { ok: false, message: t('updateFailed') };
  }

  revalidatePath('/');
  revalidatePath(`/products/${id}`);
  return { ok: true, message: t('saved') };
}

export async function deleteProduct(id: number): Promise<void> {
  await prisma.product.delete({ where: { id } });
  revalidatePath('/');
}
