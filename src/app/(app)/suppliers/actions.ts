'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@/lib/prisma';
import { forbidden, requireUser } from '@/lib/auth';
import { recordActivity } from '@/lib/activity';
import { Prisma } from '@/generated/prisma/client';
import type { ActionState } from '@/app/(app)/products/actions';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

async function parseSupplier(formData: FormData) {
  const t = await getTranslations('Suppliers');
  const parsed = z
    .object({
      name: z.string().trim().min(1, t('nameRequired')).max(120),
      nameUk: optionalText(120),
      contact: optionalText(200),
      notes: optionalText(1000),
    })
    .safeParse({
      name: formData.get('name') ?? '',
      nameUk: formData.get('nameUk') ?? '',
      contact: formData.get('contact') ?? '',
      notes: formData.get('notes') ?? '',
    });
  return { t, parsed };
}

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export async function createSupplier(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'suppliers');
  if (denied) return { ok: false, message: denied };
  const { t, parsed } = await parseSupplier(formData);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? t('failed') };
  try {
    await prisma.supplier.create({ data: parsed.data });
    await recordActivity(user, 'supplierChanged', { name: parsed.data.name });
  } catch (e) {
    return { ok: false, message: isUniqueViolation(e) ? t('nameTaken') : t('failed') };
  }
  revalidatePath('/suppliers');
  return { ok: true, message: t('created') };
}

export async function updateSupplier(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const denied = await forbidden(user, 'suppliers');
  if (denied) return { ok: false, message: denied };
  const { t, parsed } = await parseSupplier(formData);
  const id = Number(formData.get('id'));
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: t('failed') };
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? t('failed') };
  try {
    await prisma.supplier.update({ where: { id }, data: parsed.data });
    await recordActivity(user, 'supplierChanged', { name: parsed.data.name });
  } catch (e) {
    return { ok: false, message: isUniqueViolation(e) ? t('nameTaken') : t('failed') };
  }
  revalidatePath('/suppliers');
  revalidatePath(`/suppliers/${id}`);
  return { ok: true, message: t('saved') };
}
